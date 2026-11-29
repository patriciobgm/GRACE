from django.db.models import CharField, Q, Value
from django.db.models.functions import Cast, Replace

from apps.accounts.models import User
from .models import GovernanceDecision, GovernanceKPI, StrategicObjective


RECORD_ROLES = {User.Role.GRC_ADMIN, User.Role.SYSTEM_ADMIN}
VERIFY_ROLES = {User.Role.GRC_ADMIN, User.Role.EXECUTIVE}
OVERSIGHT_ROLES = RECORD_ROLES | VERIFY_ROLES | {User.Role.AUDITOR}
ASSIGNEE_ROLES = {User.Role.GRC_ADMIN, User.Role.EXECUTIVE, User.Role.COMPLIANCE_OFFICER, User.Role.RISK_OWNER}


def visible_decisions(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role in OVERSIGHT_ROLES:
        return queryset
    scope = Q(responsible_person=user)
    if user.office_id:
        scope |= Q(responsible_office_id=user.office_id)
    return queryset.filter(scope)


def visible_objectives(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role in OVERSIGHT_ROLES:
        return queryset
    return queryset.filter(responsible_office_id=user.office_id)


def can_record_measurement(user, objective):
    return objective.status in objective.MONITORED_STATUSES and (
        user.role == User.Role.GRC_ADMIN or (
            user.role in ASSIGNEE_ROLES and user.office_id == objective.responsible_office_id
        )
    )


def assignable_users(office_id):
    return User.objects.filter(is_active=True, office_id=office_id, role__in=ASSIGNEE_ROLES)


def can_submit_work(user, decision):
    return (user.role in ASSIGNEE_ROLES and decision.responsible_person_id == user.pk
            and decision.status not in (*decision.TERMINAL_STATUSES, decision.Status.PENDING_VERIFICATION))


def can_verify_completion(user, submission):
    return user.role in VERIFY_ROLES and submission.submitted_by_id != user.pk


def visible_governance_history(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role in OVERSIGHT_ROLES:
        return queryset
    decisions = visible_decisions(GovernanceDecision.objects.all(), user)
    objectives = visible_objectives(StrategicObjective.objects.all(), user)
    kpis = GovernanceKPI.objects.filter(strategic_objective__in=objectives)
    entities = {"GovernanceDecision": decisions, "StrategicObjective": objectives, "GovernanceKPI": kpis}
    scope = ~Q(entity_type__in=entities.keys())
    for kind, rows in entities.items():
        keys = rows.annotate(history_key=Replace(Cast("pk", CharField()), Value("-"), Value(""))).values("history_key")
        scope |= Q(entity_type=kind, governance_history_key__in=keys)
    return queryset.annotate(governance_history_key=Replace("entity_id", Value("-"), Value(""))).filter(scope)
