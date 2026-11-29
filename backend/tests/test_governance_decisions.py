from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.monitoring.models import MonitoringAlert
from apps.monitoring.services import reconcile_alerts
from apps.organization.models import Office


@pytest.fixture
def decision_case(db, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    office = Office.objects.create(code="GOV-A", name="Decision Office")
    other_office = Office.objects.create(code="GOV-B", name="Other Office")

    def account(username, role, assigned_office=office):
        user = User.objects.create_user(
            username=username, email=f"{username}@governance.example", role=role, office=assigned_office,
        )
        client = APIClient()
        client.force_authenticate(user)
        return user, client

    assignee, owner = account("assignee", User.Role.GRC_ADMIN)
    _, registrar = account("registrar", User.Role.SYSTEM_ADMIN)
    _, verifier = account("verifier", User.Role.EXECUTIVE, other_office)
    _, peer = account("peer", User.Role.RISK_OWNER)
    _, outsider = account("outsider", User.Role.COMPLIANCE_OFFICER, other_office)
    today = timezone.localdate()
    payload = {
        "decision_number": "GOV-TEST-1", "source": "Executive Committee", "meeting_reference": "MTG-TEST-1",
        "decision_date": (today - timedelta(days=7)).isoformat(), "subject": "Record Verified Follow-Through",
        "description": "A test decision", "responsible_office": str(office.pk), "responsible_person": str(assignee.pk),
        "required_action": "File an approved report", "deadline": (today - timedelta(days=1)).isoformat(),
    }
    return payload, registrar, owner, verifier, peer, outsider


@pytest.mark.django_db(transaction=True)
def test_governance_decision_completion_requires_independent_verification(decision_case):
    payload, registrar, owner, verifier, peer, outsider = decision_case
    route = "/api/v1/governance/decisions/"
    assert peer.post(route, payload).status_code == 403
    assert registrar.post(route, {**payload, "deadline": "2000-01-01"}).status_code == 400
    assert registrar.post(route, {**payload, "status": "COMPLETED"}).status_code == 400
    created = registrar.post(route, payload)
    assert created.status_code == 201, created.data
    assert created.data["status"] == "PENDING"
    assert created.data["effective_status"] == "OVERDUE"
    detail = f"{route}{created.data['id']}/"
    options = registrar.get(f"{route}assignment-options/", {"office": payload["responsible_office"]})
    assert payload["responsible_person"] in {str(option["id"]) for option in options.data}
    assert outsider.get(detail).status_code == 404
    assert outsider.get(route).data["count"] == 0
    assert peer.get(detail).status_code == 200
    assert not peer.get(detail).data["can_submit_work"]
    assert registrar.patch(detail, {"subject": "Updated Decision Subject"}, format="json").status_code == 200

    assert reconcile_alerts().created == 1
    alert = MonitoringAlert.objects.get(alert_type="GOVERNANCE_ACTION_OVERDUE")
    alert_url = f"/api/v1/monitoring/alerts/{alert.pk}/"
    assert owner.get(alert_url).data["related_entity_id"] == created.data["id"]
    assert outsider.get(alert_url).status_code == 404
    assert outsider.get("/api/v1/audit/", {"entity_type": "MonitoringAlert"}).data["count"] == 0
    assert owner.patch(alert_url, {"status": "ACKNOWLEDGED"}, format="json").status_code == 200

    progress = {"progress_percentage": 75, "remarks": "Filed the initial report."}
    assert peer.post(f"{detail}progress/", progress).status_code == 403
    assert owner.post(f"{detail}progress/", {**progress, "progress_percentage": 100}).status_code == 400
    assert owner.post(f"{detail}progress/", progress).data["progress_percentage"] == 75
    submission_route = f"{detail}completion-submissions/"
    assert owner.post(submission_route, {}).status_code == 400
    content = b"%PDF-1.4 sample completion evidence"
    first = owner.post(submission_route, {
        "file": SimpleUploadedFile("completion.pdf", content, content_type="application/pdf"),
    }, format="multipart")
    assert first.status_code == 201, first.data
    assert first.data["filename"] == "completion.pdf"
    assert not first.data["can_verify"]
    first_id = first.data["id"]
    assert owner.get(detail).data["status"] == "PENDING_VERIFICATION"
    assert owner.get(detail).data["effective_status"] == "OVERDUE"
    assert owner.post(submission_route, {"remarks": "Duplicate"}).status_code == 403
    assert registrar.patch(detail, {"subject": "Locked Details"}, format="json").status_code == 400
    assert reconcile_alerts().resolved == 0
    download_url = f"{detail}completion-evidence/{first_id}/"
    assert outsider.get(download_url).status_code == 404
    download = verifier.get(download_url)
    assert download.status_code == 200
    assert b"".join(download.streaming_content) == content
    download.close()

    verification = f"{detail}verify-completion/"
    approval = {"submission_id": first_id, "status": "VERIFIED"}
    assert owner.post(verification, approval).status_code == 403
    assert registrar.post(verification, approval).status_code == 403
    assert verifier.post(verification, {**approval, "status": "RETURNED"}).status_code == 400
    returned = verifier.post(verification, {**approval, "status": "RETURNED", "remarks": "Attach the verified copy."})
    assert returned.data["status"] == "IN_PROGRESS"
    assert reconcile_alerts().resolved == 0
    revised = owner.post(submission_route, {"remarks": "The verified copy is in the meeting file."})
    assert revised.status_code == 201
    assert verifier.post(verification, approval).status_code == 400
    completed = verifier.post(verification, {**approval, "submission_id": revised.data["id"]})
    assert completed.status_code == 200
    assert completed.data["status"] == "COMPLETED"
    assert completed.data["progress_percentage"] == 100
    assert completed.data["completion_date"] == timezone.localdate().isoformat()
    assert reconcile_alerts().resolved == 1
    assert reconcile_alerts().resolved == 0
    assert owner.get(alert_url).data["status"] == "RESOLVED"
    assert "decision was marked completed" in owner.get(f"{alert_url}activity/").data[-1]["description"]

    submissions = owner.get(submission_route).data["results"]
    assert [entry["status"] for entry in submissions] == ["VERIFIED", "RETURNED"]
    assert submissions[0]["reviewed_by_name"] == "verifier"
    assert submissions[1]["filename"] == "completion.pdf"
    history = owner.get(f"{detail}activity/").data["results"]
    assert [event["action"] for event in history] == [
        "DECISION_COMPLETION_VERIFIED", "DECISION_COMPLETION_SUBMITTED", "DECISION_COMPLETION_RETURNED",
        "DECISION_COMPLETION_SUBMITTED", "DECISION_PROGRESS_RECORDED", "DECISION_UPDATED", "DECISION_RECORDED",
    ]
    assert history[0]["actor_name"] == "verifier"
    assert history[-1]["changes"]["after"]["assignee_id"] == payload["responsible_person"]
    assert outsider.get("/api/v1/audit/", {"entity_type": "GovernanceDecision"}).data["count"] == 0
