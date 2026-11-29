from django.db.models import CharField, Q, Value
from django.db.models.functions import Cast, Replace

from apps.accounts.models import User
from .models import Risk, RiskMitigationAction


MITIGATION_ROLES = {User.Role.GRC_ADMIN, User.Role.COMPLIANCE_OFFICER, User.Role.RISK_OWNER}


def visible_risks(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role == User.Role.RISK_OWNER:
        if user.office_id:
            return queryset.filter(office_id=user.office_id)
        return queryset.filter(risk_owner=user)
    return queryset


def visible_mitigations(queryset, user):
    return queryset.filter(risk__in=visible_risks(Risk.objects.all(), user))


def can_manage_risk(user, risk):
    return user.role == User.Role.GRC_ADMIN or (
        user.role == User.Role.RISK_OWNER and risk.risk_owner_id == user.pk
    )


def can_update_mitigation(user, mitigation):
    return user.role == User.Role.GRC_ADMIN or (
        user.role in MITIGATION_ROLES and mitigation.responsible_user_id == user.pk
    )


def assignable_users(risk):
    return User.objects.filter(is_active=True, office_id=risk.office_id, role__in=MITIGATION_ROLES)


def risk_history(queryset, risk):
    mitigations = risk.mitigations.annotate(
        history_key=Replace(Cast("pk", CharField()), Value("-"), Value(""))
    ).values("history_key")
    return queryset.annotate(risk_history_key=Replace("entity_id", Value("-"), Value(""))).filter(
        Q(entity_type="Risk", entity_id=str(risk.pk)) |
        Q(entity_type="RiskMitigationAction", risk_history_key__in=mitigations)
    )


def visible_risk_history(queryset, user):
    if not user.is_authenticated:
        return queryset.none()
    if user.role != User.Role.RISK_OWNER:
        return queryset
    risks = visible_risks(Risk.objects.all(), user)
    mitigations = RiskMitigationAction.objects.filter(risk__in=risks)
    scope = ~Q(entity_type__in=["Risk", "RiskMitigationAction"])
    for kind, records in (("Risk", risks), ("RiskMitigationAction", mitigations)):
        keys = records.annotate(history_key=Replace(Cast("pk", CharField()), Value("-"), Value(""))).values("history_key")
        scope |= Q(entity_type=kind, risk_history_key__in=keys)
    return queryset.annotate(risk_history_key=Replace("entity_id", Value("-"), Value(""))).filter(scope)
