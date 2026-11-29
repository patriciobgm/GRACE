from django.db.models import CharField, Q, Value
from django.db.models.functions import Cast, Replace

from apps.accounts.models import User
from apps.compliance.access import OVERSIGHT_ROLES, REVIEW_ROLES, visible_obligations
from apps.compliance.models import ComplianceObligation, CorrectiveAction
from apps.governance.access import visible_decisions, visible_objectives
from apps.governance.models import GovernanceDecision, GovernanceKPI, StrategicObjective
from apps.risks.access import visible_mitigations
from apps.risks.models import RiskMitigationAction
from .models import MonitoringAlert


def visible_alerts(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    queryset = queryset.annotate(source_key=Replace("related_entity_id", Value("-"), Value("")))
    decisions = visible_decisions(GovernanceDecision.objects.all(), user)
    objectives = visible_objectives(StrategicObjective.objects.all(), user)
    kpis = GovernanceKPI.objects.filter(strategic_objective__in=objectives)
    governance_scope = Q(related_entity_type="GovernanceDecision", source_key__in=_normalized_ids(decisions))
    governance_scope |= Q(related_entity_type="GovernanceKPI", source_key__in=_normalized_ids(kpis))
    governance_types = ["GovernanceDecision", "GovernanceKPI"]
    if user.role in OVERSIGHT_ROLES:
        return queryset.filter(~Q(related_entity_type__in=governance_types) | governance_scope)

    obligations = visible_obligations(ComplianceObligation.objects.all(), user)
    corrective_actions = CorrectiveAction.objects.filter(finding__obligation__in=obligations)
    mitigations = visible_mitigations(RiskMitigationAction.objects.all(), user)
    scope = Q(related_entity_type="ComplianceObligation", source_key__in=_normalized_ids(obligations))
    scope |= Q(related_entity_type="CorrectiveAction", source_key__in=_normalized_ids(corrective_actions))
    scope |= Q(related_entity_type="RiskMitigationAction", source_key__in=_normalized_ids(mitigations))
    scope |= governance_scope
    if user.office_id:
        scope |= Q(office_id=user.office_id) & ~Q(
            related_entity_type__in=["ComplianceObligation", "CorrectiveAction", "RiskMitigationAction", *governance_types]
        )
    return queryset.filter(scope)


def visible_alert_history(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    alerts = visible_alerts(MonitoringAlert.objects.all(), user)
    return queryset.annotate(alert_key=Replace("entity_id", Value("-"), Value(""))).filter(
        ~Q(entity_type="MonitoringAlert") | Q(alert_key__in=_normalized_ids(alerts))
    )


def can_acknowledge_alert(user):
    return user.role in REVIEW_ROLES or user.role == User.Role.RISK_OWNER


def _normalized_ids(queryset):
    return queryset.annotate(normalized_pk=Replace(Cast("pk", CharField()), Value("-"), Value(""))).values("normalized_pk")
