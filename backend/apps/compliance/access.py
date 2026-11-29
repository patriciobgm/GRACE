from django.db.models import CharField, Q, Value
from django.db.models.functions import Cast, Replace

from apps.accounts.models import User
from .models import ComplianceEvidence, ComplianceFinding, ComplianceObligation, CorrectiveAction


REVIEW_ROLES = {User.Role.GRC_ADMIN, User.Role.COMPLIANCE_OFFICER}
OVERSIGHT_ROLES = REVIEW_ROLES | {User.Role.EXECUTIVE, User.Role.AUDITOR}


def visible_obligations(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role in OVERSIGHT_ROLES:
        return queryset
    scope = Q(responsible_person=user)
    if user.office_id:
        scope |= Q(responsible_office_id=user.office_id)
    return queryset.filter(scope)


def can_submit_evidence(user, obligation):
    if obligation.status in {obligation.Status.COMPLETED, obligation.Status.CANCELLED}:
        return False
    if user.role in {User.Role.AUDITOR, User.Role.SYSTEM_ADMIN}:
        return False
    return obligation.responsible_person_id == user.pk or (
        user.role == User.Role.RISK_OWNER and user.office_id == obligation.responsible_office_id
    )


def can_review_evidence(user, evidence):
    return user.role in REVIEW_ROLES and evidence.submitted_by_id != user.pk


def visible_compliance_history(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role in OVERSIGHT_ROLES:
        return queryset
    obligations = visible_obligations(ComplianceObligation.objects.all(), user)
    entities = {
        "ComplianceObligation": obligations,
        "ComplianceEvidence": ComplianceEvidence.objects.filter(obligation__in=obligations),
        "ComplianceFinding": ComplianceFinding.objects.filter(obligation__in=obligations),
        "CorrectiveAction": CorrectiveAction.objects.filter(finding__obligation__in=obligations),
    }
    visible = ~Q(entity_type__in=entities.keys())
    for kind, records in entities.items():
        # UUIDs are stored as text in history, with hyphens on all databases.
        keys = records.annotate(history_key=Replace(Cast("pk", CharField()), Value("-"), Value(""))).values("history_key")
        visible |= Q(entity_type=kind, normalized_entity_id__in=keys)
    return queryset.annotate(normalized_entity_id=Replace("entity_id", Value("-"), Value(""))).filter(visible)
