from datetime import timedelta

from django.utils import timezone

from apps.compliance.models import ComplianceEvidence, ComplianceFinding, ComplianceObligation, CorrectiveAction
from apps.governance.access import visible_decisions, visible_objectives
from apps.governance.models import GovernanceDecision, GovernanceKPI, StrategicObjective
from apps.governance.services import measured_active_kpis
from apps.monitoring.access import visible_alerts
from apps.monitoring.models import MonitoringAlert
from apps.monitoring.rules import MONITORED_OBLIGATION_STATUSES
from apps.risks.models import Risk, RiskIndicator, RiskMitigationAction
from .models import AIAnalysis


def active_alerts():
    return MonitoringAlert.objects.filter(status__in=MonitoringAlert.ACTIVE_STATUSES)


def executive_facts(today, user):
    obligations = ComplianceObligation.objects.filter(status__in=MONITORED_OBLIGATION_STATUSES)
    overdue_obligations = obligations.filter(due_date__lt=today)
    risks = Risk.objects.exclude(status=Risk.Status.CLOSED)
    critical_risks = risks.filter(inherent_risk_level="CRITICAL")
    critical_alerts = visible_alerts(active_alerts(), user).filter(severity=MonitoringAlert.Severity.CRITICAL)
    decisions = visible_decisions(GovernanceDecision.objects.all(), user)
    objectives = visible_objectives(StrategicObjective.objects.all(), user)
    kpis = measured_active_kpis(GovernanceKPI.objects.filter(strategic_objective__in=objectives))
    return {
        "critical_risks": critical_risks.count(),
        "high_risks": risks.filter(inherent_risk_level="HIGH").count(),
        "overdue_mitigations": RiskMitigationAction.objects.filter(target_date__lt=today).exclude(
            status__in=["COMPLETED", "CANCELLED"]
        ).count(),
        "warning_critical_kris": RiskIndicator.objects.filter(status__in=["WARNING", "CRITICAL"]).count(),
        "compliance_due_30_days": obligations.filter(due_date__range=(today, today + timedelta(days=30))).count(),
        "overdue_obligations": overdue_obligations.count(),
        "open_findings": ComplianceFinding.objects.exclude(status="CLOSED").count(),
        "overdue_corrective_actions": CorrectiveAction.objects.filter(target_date__lt=today).exclude(
            status__in=["COMPLETED", "CANCELLED"]
        ).count(),
        "kpis_at_risk": kpis.filter(status="AT_RISK").count(),
        "governance_actions_overdue": decisions.filter(deadline__lt=today).exclude(
            status__in=["COMPLETED", "CANCELLED"]
        ).count(),
        "critical_alerts": critical_alerts.count(),
        "source_examples": [
            *[_source("Risk", row, row.risk_code) for row in critical_risks.order_by("risk_code")[:5]],
            *[_source("ComplianceObligation", row, row.obligation_code)
              for row in overdue_obligations.order_by("due_date", "obligation_code")[:5]],
            *[_source("MonitoringAlert", row) for row in critical_alerts.order_by("-generated_at", "-pk")[:5]],
        ],
    }


def _source(record_type, record, code=None):
    result = {"type": record_type, "id": str(record.pk), "title": record.title}
    if code:
        result["code"] = code
    return result


def build_snapshot(analysis_type, entity, user):
    today = timezone.localdate()
    if analysis_type == AIAnalysis.Type.EXECUTIVE_BRIEF and entity is None:
        facts = executive_facts(today, user)
        return {"as_of_date": today, **facts}, facts["source_examples"]

    if analysis_type == AIAnalysis.Type.RISK and isinstance(entity, Risk):
        return {
            "as_of_date": today, "risk_code": entity.risk_code, "title": entity.title,
            "description": entity.description, "cause": entity.cause, "potential_impact": entity.potential_impact,
            "existing_controls": entity.existing_controls, "score": entity.inherent_risk_score,
            "level": entity.inherent_risk_level, "status": entity.status, "review_date": entity.review_date,
            "mitigations": list(entity.mitigations.order_by("pk").values("action", "status", "target_date")),
            "indicators": list(entity.indicators.order_by("pk").values("name", "current_value", "status")),
        }, [_source("Risk", entity, entity.risk_code)]

    if analysis_type == AIAnalysis.Type.COMPLIANCE and isinstance(entity, ComplianceObligation):
        alerts = active_alerts().filter(
            related_entity_type="ComplianceObligation", related_entity_id=str(entity.pk),
        ).order_by("-generated_at", "-pk")
        sources = [_source("ComplianceObligation", entity, entity.obligation_code)]
        alert_facts = []
        for alert in alerts:
            source = _source("MonitoringAlert", alert)
            sources.append(source)
            alert_facts.append({**source, "severity": alert.severity, "status": alert.status})
        evidence = list(entity.evidence.order_by("pk").values("title", "review_status"))
        return {
            "as_of_date": today, "obligation_code": entity.obligation_code, "title": entity.title,
            "description": entity.description, "requirements": entity.requirements,
            "due_date": entity.due_date, "status": entity.status,
            "overdue": entity.status in MONITORED_OBLIGATION_STATUSES and entity.due_date < today,
            "evidence": evidence,
            "accepted_evidence_count": sum(row["review_status"] == ComplianceEvidence.ReviewStatus.ACCEPTED for row in evidence),
            "findings": list(entity.findings.order_by("finding_number").values("finding_number", "severity", "status")),
            "active_alerts": alert_facts,
        }, sources

    raise ValueError("Analysis type and entity do not match")


def rule_based_summary(analysis_type, facts):
    if analysis_type == AIAnalysis.Type.EXECUTIVE_BRIEF:
        summary = (
            f"As of {facts['as_of_date']}, GRACE records {facts['critical_risks']} critical risks, "
            f"{facts['high_risks']} high risks, {facts['overdue_obligations']} overdue obligations, "
            f"{facts['overdue_mitigations']} overdue mitigations, and {facts['critical_alerts']} active critical alerts."
        )
    elif analysis_type == AIAnalysis.Type.RISK:
        summary = (
            f"{facts['risk_code']} has an inherent risk score of {facts['score']} ({facts['level']}). "
            f"Review is scheduled for {facts['review_date']}. The record contains "
            f"{len(facts['mitigations'])} mitigation actions and {len(facts['indicators'])} indicators."
        )
    else:
        deadline = f" It was overdue as of {facts['as_of_date']}." if facts["overdue"] else ""
        summary = (
            f"{facts['obligation_code']} is {facts['status']} and has a due date of {facts['due_date']}.{deadline} "
            f"{facts['accepted_evidence_count']} of {len(facts['evidence'])} evidence submissions have been accepted. "
            f"The snapshot includes {len(facts['active_alerts'])} active alerts."
        )
    return {"version": "rules-v1", "summary": summary}
