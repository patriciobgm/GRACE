from dataclasses import dataclass
from datetime import timedelta
from django.db.models import Exists, OuterRef
from django.utils import timezone
from apps.governance.models import GovernanceDecision, GovernanceKPI, StrategicObjective
from apps.governance.services import expected_period_end, latest_measurement, with_latest_measurement
from apps.risks.models import Risk, RiskIndicator, RiskMitigationAction
from apps.compliance.models import ComplianceEvidence, ComplianceObligation, CorrectiveAction

MONITORED_OBLIGATION_STATUSES = (
    ComplianceObligation.Status.ACTIVE, ComplianceObligation.Status.DUE_SOON, ComplianceObligation.Status.OVERDUE,
)

RESOLUTION_REASONS = {
    "RISK_CRITICAL": "The risk is no longer active at a critical level.",
    "RISK_REVIEW_OVERDUE": "The risk review no longer meets the overdue rule.",
    "MITIGATION_OVERDUE": "The mitigation no longer meets the overdue rule.",
    "KRI_WARNING": "The indicator is no longer at warning level.",
    "KRI_CRITICAL": "The indicator is no longer at critical level.",
    "GOVERNANCE_ACTION_OVERDUE": "The governance action no longer meets the overdue rule.",
    "KPI_AT_RISK": "The KPI is no longer classified as at risk.",
    "KPI_MEASUREMENT_MISSING": "The expected reporting period has a measurement or is no longer monitored.",
    "COMPLIANCE_OVERDUE": "The obligation is no longer both active and past its deadline.",
    "COMPLIANCE_DUE_SOON": "The obligation is outside the active 30-day reminder window.",
    "EVIDENCE_MISSING": "Accepted evidence is now on file or the obligation is no longer active.",
    "CORRECTIVE_ACTION_OVERDUE": "The corrective action no longer meets the overdue rule.",
}

OBLIGATION_RULES = {"COMPLIANCE_OVERDUE", "COMPLIANCE_DUE_SOON", "EVIDENCE_MISSING"}


def obligation_resolution_reason(alert, obligation):
    if obligation is None:
        return "The source obligation is no longer in the register."
    if obligation.status not in MONITORED_OBLIGATION_STATUSES:
        return f"The obligation status changed to {obligation.get_status_display()}."
    if alert.alert_type == "EVIDENCE_MISSING":
        return "Accepted evidence is now on file."
    return RESOLUTION_REASONS[alert.alert_type]

@dataclass
class AlertCondition:
    alert_type: str; severity: str; title: str; description: str; entity: object; office: object = None; due_date: object = None

class MonitoringRule:
    def evaluate(self): raise NotImplementedError

class CoreRules(MonitoringRule):
    def evaluate(self):
        today, conditions = timezone.localdate(), []
        for item in Risk.objects.filter(status__in=["OPEN","MONITORING","TREATING"], inherent_risk_level="CRITICAL"):
            conditions.append(AlertCondition("RISK_CRITICAL","CRITICAL","Critical risk requires review",f"{item.risk_code}: {item.title}",item,item.office,item.review_date))
        for item in Risk.objects.filter(status__in=["OPEN","MONITORING","TREATING"], review_date__lt=today):
            conditions.append(AlertCondition("RISK_REVIEW_OVERDUE","HIGH","Risk review overdue",f"Review is overdue for {item.risk_code}.",item,item.office,item.review_date))
        for item in RiskMitigationAction.objects.filter(target_date__lt=today).exclude(status__in=RiskMitigationAction.TERMINAL_STATUSES):
            conditions.append(AlertCondition("MITIGATION_OVERDUE","HIGH","Mitigation action is overdue",item.action,item,item.responsible_office,item.target_date))
        for item in RiskIndicator.objects.filter(status__in=["WARNING","CRITICAL"]):
            conditions.append(AlertCondition(f"KRI_{item.status}","CRITICAL" if item.status=="CRITICAL" else "WARNING",f"Risk indicator is {item.status.lower()}",item.name,item,item.risk.office,item.measurement_date))
        for item in GovernanceDecision.objects.filter(deadline__lt=today).exclude(status__in=GovernanceDecision.TERMINAL_STATUSES):
            conditions.append(AlertCondition("GOVERNANCE_ACTION_OVERDUE","HIGH","Governance action overdue",item.subject,item,item.responsible_office,item.deadline))
        kpis = GovernanceKPI.objects.filter(strategic_objective__status__in=StrategicObjective.MONITORED_STATUSES)
        for item in with_latest_measurement(kpis.select_related("strategic_objective__responsible_office")):
            latest = latest_measurement(item)
            office = item.strategic_objective.responsible_office
            if latest and latest.assessment["status"] == GovernanceKPI.Status.AT_RISK:
                assessment = latest.assessment
                comparison = "below" if assessment["direction"] == "HIGHER_IS_BETTER" else "above"
                details = (f"{item.name}: {latest.value} {item.unit_of_measure} is {comparison} the warning threshold "
                           f"of {assessment['warning']} for the period ending {latest.period_end}. "
                           f"Target: {assessment['target']}. Critical threshold: {assessment['critical']}. "
                           f"Source: {latest.source_reference}.")
                conditions.append(AlertCondition(
                    "KPI_AT_RISK", assessment["alert_severity"], "KPI is at risk", details, item, office, latest.period_end,
                ))
            expected = expected_period_end(item, today)
            if expected and (latest is None or latest.period_end < expected):
                conditions.append(AlertCondition(
                    "KPI_MEASUREMENT_MISSING", "WARNING", "KPI measurement missing",
                    f"{item.name}: no measurement is recorded for the reporting period ending {expected}.",
                    item, office, expected,
                ))
        obligations = ComplianceObligation.objects.filter(status__in=MONITORED_OBLIGATION_STATUSES)
        for item in obligations.filter(due_date__lt=today):
            conditions.append(AlertCondition("COMPLIANCE_OVERDUE","CRITICAL","Compliance obligation overdue",item.title,item,item.responsible_office,item.due_date))
        for item in obligations.filter(due_date__range=(today,today+timedelta(days=30))):
            conditions.append(AlertCondition("COMPLIANCE_DUE_SOON","WARNING","Compliance obligation due soon",item.title,item,item.responsible_office,item.due_date))
        accepted_evidence = ComplianceEvidence.objects.filter(
            obligation=OuterRef("pk"), review_status=ComplianceEvidence.ReviewStatus.ACCEPTED,
        )
        for item in obligations.filter(~Exists(accepted_evidence)):
            conditions.append(AlertCondition("EVIDENCE_MISSING","WARNING","Accepted compliance evidence missing",item.title,item,item.responsible_office,item.due_date))
        for item in CorrectiveAction.objects.filter(target_date__lt=today).exclude(status__in=["COMPLETED","CANCELLED"]):
            conditions.append(AlertCondition("CORRECTIVE_ACTION_OVERDUE","HIGH","Corrective action overdue",item.action,item,item.responsible_office,item.target_date))
        return conditions

