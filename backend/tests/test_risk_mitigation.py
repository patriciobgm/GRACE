from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.monitoring.models import MonitoringAlert
from apps.monitoring.services import reconcile_alerts
from apps.organization.models import Office
from apps.risks.models import Risk, RiskCategory


@pytest.fixture
def risk_case(db):
    office = Office.objects.create(code="RISK-OFF", name="Risk Office")
    other_office = Office.objects.create(code="OTHER-OFF", name="Other Office")

    def account(username, assigned_office, role=User.Role.RISK_OWNER):
        user = User.objects.create_user(
            username=username, email=f"{username}@risk.example", office=assigned_office, role=role,
        )
        client = APIClient()
        client.force_authenticate(user)
        return user, client

    risk_owner, owner_client = account("owner", office)
    assignee, assignee_client = account("assignee", office)
    outsider, outsider_client = account("outsider", other_office)
    admin, admin_client = account("manager", other_office, User.Role.GRC_ADMIN)
    auditor, auditor_client = account("auditor", office, User.Role.AUDITOR)
    today = timezone.localdate()
    risk = Risk.objects.create(
        risk_code="TEST-RSK-1", title="Test Risk", category=RiskCategory.objects.create(name="Test Category"),
        office=office, risk_owner=risk_owner, created_by=admin, date_identified=today,
        likelihood=4, impact=4, residual_likelihood=3, residual_impact=4, review_date=today + timedelta(days=10),
        inherent_risk_score=16, inherent_risk_level="HIGH", residual_risk_score=12, residual_risk_level="HIGH",
    )
    return risk, assignee, outsider, auditor, owner_client, assignee_client, outsider_client, admin_client, auditor_client


def test_mitigation_assignment_completion_and_residual_history(risk_case):
    risk, assignee, outsider, auditor, owner, worker, other, admin, reader = risk_case
    detail = f"/api/v1/risks/{risk.pk}/"
    actions = "/api/v1/risk-mitigations/"
    payload = {
        "risk": str(risk.pk), "responsible_user": str(assignee.pk),
        "target_date": str(timezone.localdate() - timedelta(days=1)), "action": "Validate backup workflow.",
    }
    assert reader.get(detail).status_code == 200
    assert not reader.get(detail).data["can_manage_mitigations"]
    options = owner.get(f"{detail}mitigation-assignees/").data
    assert {str(entry["id"]) for entry in options} == {str(risk.risk_owner_id), str(assignee.pk)}
    assert reader.get(f"{detail}mitigation-assignees/").status_code == 403
    assert worker.post(actions, payload).status_code == 403
    assert other.post(actions, payload).status_code == 404
    assert admin.post(actions, {**payload, "responsible_user": str(outsider.pk)}).status_code == 400
    assert owner.post(actions, {**payload, "responsible_user": str(auditor.pk)}).status_code == 400
    assignment = owner.post(actions, payload)
    assert assignment.status_code == 201, assignment.data
    record = assignment.data
    action = f"{actions}{record['id']}/"
    assert record["overdue"]
    assert record["status"] == "NOT_STARTED"
    assert record["completion_percentage"] == 0
    assert not record["can_update_progress"]
    assert worker.get(action).data["can_update_progress"]
    assert other.get(action).status_code == 404
    assert other.get(actions, {"risk": risk.pk}).data["count"] == 0
    assert admin.delete(detail).status_code == 400
    assert admin.delete(action).status_code == 405

    assert reconcile_alerts().created == 1
    alert = MonitoringAlert.objects.get(alert_type="MITIGATION_OVERDUE", related_entity_id=record["id"])
    alert_url = f"/api/v1/monitoring/alerts/{alert.pk}/"
    assert worker.get(alert_url).data["related_entity_id"] == record["id"]
    assert other.get(alert_url).status_code == 404
    assert worker.patch(alert_url, {"status": "ACKNOWLEDGED"}, format="json").status_code == 200
    assert reconcile_alerts().created == 0

    progress = {"completion_percentage": 60, "remarks": "Trial completed, final sign-off pending."}
    assert owner.patch(action, progress, format="json").status_code == 403
    assert reader.patch(action, progress, format="json").status_code == 403
    assert worker.patch(action, {**progress, "risk": str(risk.pk)}, format="json").status_code == 400
    assert worker.patch(action, {"completion_percentage": 100}, format="json").status_code == 400
    updated = worker.patch(action, progress, format="json")
    assert updated.status_code == 200
    assert updated.data["status"] == "IN_PROGRESS"
    assert updated.data["overdue"]
    assert reconcile_alerts().resolved == 0

    completion = worker.patch(action, {"completion_percentage": 100, "remarks": "Signed off."}, format="json")
    assert completion.status_code == 200
    assert completion.data["status"] == "COMPLETED"
    assert completion.data["completed_at"]
    assert not completion.data["overdue"]
    assert worker.patch(action, progress, format="json").status_code == 400
    assert reconcile_alerts().resolved == 1
    assert reconcile_alerts().resolved == 0
    alert.refresh_from_db()
    assert alert.status == "RESOLVED"
    resolution = worker.get(f"{alert_url}activity/").data[-1]
    assert resolution["description"] == "The mitigation was marked completed."

    risk.refresh_from_db()
    assert risk.residual_risk_score == 12
    reassess = {"residual_likelihood": 2, "residual_impact": 3, "remarks": "The tested control reduces exposure."}
    assert worker.post(f"{detail}reassess-residual/", reassess).status_code == 403
    assert owner.patch(detail, {"residual_likelihood": 2}, format="json").status_code == 400
    assert owner.post(f"{detail}reassess-residual/", {**reassess, "residual_impact": 6}).status_code == 400
    assessed = owner.post(f"{detail}reassess-residual/", reassess)
    assert assessed.status_code == 200
    assert assessed.data["inherent_risk_score"] == 16
    assert assessed.data["residual_risk_score"] == 6
    history = worker.get(f"{detail}activity/").data["results"]
    assert [event["action"] for event in history] == [
        "RESIDUAL_RISK_REASSESSED", "MITIGATION_COMPLETED", "MITIGATION_PROGRESS_UPDATED", "MITIGATION_ASSIGNED",
    ]
    assert history[0]["changes"]["before"]["score"] == 12
    assert history[0]["changes"]["after"]["score"] == 6
    assert history[0]["changes"]["remarks"] == reassess["remarks"]
    assert history[1]["actor_name"] == "assignee"
    assert other.get("/api/v1/audit/", {"entity_type": "RiskMitigationAction"}).data["count"] == 0


def test_risk_manager_can_cancel_an_active_mitigation(risk_case):
    risk, assignee, _, _, owner, worker, _, _, _ = risk_case
    route = "/api/v1/risk-mitigations/"
    action = owner.post(route, {
        "risk": str(risk.pk), "responsible_user": str(assignee.pk),
        "target_date": str(timezone.localdate()), "action": "Replace obsolete checklist.",
    })
    detail = f"{route}{action.data['id']}/"
    cancellation = {"status": "CANCELLED", "remarks": "Superseded by another control."}
    assert worker.patch(detail, cancellation, format="json").status_code == 403
    result = owner.patch(detail, cancellation, format="json")
    assert result.status_code == 200
    assert result.data["status"] == "CANCELLED"
    assert not result.data["completed_at"]
