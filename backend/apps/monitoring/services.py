import logging
from dataclasses import dataclass

from django.db import connection, transaction
from django.utils import timezone

from apps.compliance.models import ComplianceObligation
from apps.core.services import record_activity
from apps.governance.models import GovernanceDecision
from apps.risks.models import RiskMitigationAction
from .models import MonitoringAlert
from .rules import CoreRules, OBLIGATION_RULES, RESOLUTION_REASONS, obligation_resolution_reason

logger = logging.getLogger(__name__)
MONITORING_LOCK_ID = 0x4752414345


@dataclass(frozen=True)
class MonitoringResult:
    created: int
    resolved: int


@transaction.atomic
def reconcile_alerts(*, actor=None, request=None):
    if connection.vendor == "postgresql":
        # Serialize scheduler and API runs across workers, including runs with no alerts yet.
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [MONITORING_LOCK_ID])

    active = MonitoringAlert.objects.select_for_update().filter(status__in=MonitoringAlert.ACTIVE_STATUSES)
    previous = {alert.fingerprint: alert for alert in active.order_by("pk")}
    created = 0
    resolved = 0
    for condition in CoreRules().evaluate():
        entity_type = condition.entity.__class__.__name__
        fingerprint = f"{condition.alert_type}:{entity_type}:{condition.entity.pk}"
        details = {
            "severity": condition.severity, "title": condition.title, "description": condition.description,
            "office_id": condition.office.pk if condition.office else None, "due_date": condition.due_date,
        }
        alert = previous.pop(fingerprint, None)
        if alert is None:
            alert = MonitoringAlert.objects.create(
                fingerprint=fingerprint, alert_type=condition.alert_type, related_entity_type=entity_type,
                related_entity_id=str(condition.entity.pk), **details,
            )
            record_activity(
                actor=actor, instance=alert, action="ALERT_RAISED",
                description=(condition.description if condition.alert_type.startswith("KPI_")
                             else f"Monitoring rule triggered: {alert.title}."),
                request=request,
            )
            created += 1
        else:
            changed = [field for field, value in details.items() if getattr(alert, field) != value]
            for field in changed:
                setattr(alert, field, details[field])
            if changed:
                alert.save(update_fields=[*changed, "updated_at"])
                if alert.alert_type.startswith("KPI_") and {"due_date", "severity", "description"}.intersection(changed):
                    record_activity(actor=actor, instance=alert, action="ALERT_CONDITION_UPDATED",
                                    description=condition.description, request=request)

    obligation_ids = [alert.related_entity_id for alert in previous.values() if alert.alert_type in OBLIGATION_RULES]
    obligations = {str(pk): obligation for pk, obligation in ComplianceObligation.objects.in_bulk(obligation_ids).items()}
    mitigation_ids = [alert.related_entity_id for alert in previous.values() if alert.alert_type == "MITIGATION_OVERDUE"]
    mitigations = {str(pk): action for pk, action in RiskMitigationAction.objects.in_bulk(mitigation_ids).items()}
    decision_ids = [alert.related_entity_id for alert in previous.values() if alert.alert_type == "GOVERNANCE_ACTION_OVERDUE"]
    decisions = {str(pk): decision for pk, decision in GovernanceDecision.objects.in_bulk(decision_ids).items()}
    for alert in previous.values():
        reason = RESOLUTION_REASONS.get(alert.alert_type)
        if reason is None:
            continue
        if alert.alert_type in OBLIGATION_RULES:
            reason = obligation_resolution_reason(alert, obligations.get(alert.related_entity_id))
        elif alert.alert_type == "MITIGATION_OVERDUE":
            mitigation = mitigations.get(alert.related_entity_id)
            if mitigation and mitigation.status in mitigation.TERMINAL_STATUSES:
                reason = f"The mitigation was marked {mitigation.get_status_display().lower()}."
        elif alert.alert_type == "GOVERNANCE_ACTION_OVERDUE":
            decision = decisions.get(alert.related_entity_id)
            if decision and decision.status in decision.TERMINAL_STATUSES:
                reason = f"The governance decision was marked {decision.get_status_display().lower()}."
        former_status = alert.status
        alert.status = MonitoringAlert.Status.RESOLVED
        alert.resolved_at = timezone.now()
        alert.save(update_fields=["status", "resolved_at", "updated_at"])
        record_activity(
            actor=actor, instance=alert, action="ALERT_RESOLVED", description=reason,
            changes={"before": {"status": former_status}, "after": {"status": alert.status}}, request=request,
        )
        resolved += 1

    logger.info("GRACE monitoring completed: %s new, %s resolved", created, resolved)
    return MonitoringResult(created=created, resolved=resolved)


def run_monitoring():
    return reconcile_alerts().created


def acknowledge_alert(alert, *, actor, request=None):
    # The caller locks the row before checking permissions and calling this transition.
    alert.status = MonitoringAlert.Status.ACKNOWLEDGED
    alert.acknowledged_by = actor
    alert.acknowledged_at = timezone.now()
    alert.save(update_fields=["status", "acknowledged_by", "acknowledged_at", "updated_at"])
    record_activity(
        actor=actor, instance=alert, action="ALERT_ACKNOWLEDGED", description="Alert acknowledged.",
        changes={"before": {"status": MonitoringAlert.Status.OPEN}, "after": {"status": alert.status}},
        request=request,
    )
