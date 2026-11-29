from django.db.models import CharField, Q, Value
from django.db.models.functions import Cast, Replace

from apps.compliance.access import OVERSIGHT_ROLES, visible_obligations
from apps.compliance.models import ComplianceObligation
from apps.governance.access import OVERSIGHT_ROLES as GOVERNANCE_OVERSIGHT_ROLES
from apps.risks.access import visible_risks
from apps.risks.models import Risk
from .models import AIAnalysis


def can_access_executive_brief(user):
    return user.is_authenticated and user.role in OVERSIGHT_ROLES


def visible_analyses(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    risks = visible_risks(Risk.objects.all(), user)
    obligations = visible_obligations(ComplianceObligation.objects.all(), user)
    scope = Q(analysis_type=AIAnalysis.Type.RISK, source_key__in=_source_keys(risks))
    scope |= Q(analysis_type=AIAnalysis.Type.COMPLIANCE, source_key__in=_source_keys(obligations))
    if can_access_executive_brief(user):
        executive_briefs = Q(analysis_type=AIAnalysis.Type.EXECUTIVE_BRIEF)
        if user.role not in GOVERNANCE_OVERSIGHT_ROLES:
            executive_briefs &= Q(requested_by=user)
        scope |= executive_briefs
    return queryset.annotate(source_key=Replace("related_entity_id", Value("-"), Value(""))).filter(scope)


def _source_keys(queryset):
    return queryset.annotate(normalized_pk=Replace(Cast("pk", CharField()), Value("-"), Value(""))).values("normalized_pk")
