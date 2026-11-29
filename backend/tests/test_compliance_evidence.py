from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import Resolver404, resolve
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.ai_support.models import AIAnalysis
from apps.compliance.models import ComplianceObligation
from apps.core.models import Attachment
from apps.monitoring.models import MonitoringAlert
from apps.monitoring.services import reconcile_alerts
from apps.organization.models import Office
from apps.risks.models import Risk, RiskCategory


@pytest.fixture
def compliance_case(db, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.AI_PROVIDER = "mock"
    office = Office.objects.create(code="OFF-A", name="Office A")
    other_office = Office.objects.create(code="OFF-B", name="Office B")
    owner = User.objects.create_user(username="owner", email="owner@example.test", office=office)
    outsider = User.objects.create_user(username="other", email="other@example.test", office=other_office)
    reviewer = User.objects.create_user(
        username="reviewer", email="reviewer@example.test", office=other_office,
        role=User.Role.COMPLIANCE_OFFICER,
    )
    auditor = User.objects.create_user(
        username="auditor", email="auditor@example.test", office=office, role=User.Role.AUDITOR,
    )
    obligation = ComplianceObligation.objects.create(
        obligation_code="CMP-TEST", title="Evidence Review", source_type="INTERNAL_STANDARD",
        source_reference="TEST-REF", responsible_office=office, responsible_person=owner,
        effective_date=timezone.localdate(), due_date=timezone.localdate(), status="ACTIVE",
        frequency="Annual", risk_level="LOW", requirements="Submit the signed checklist.", created_by=reviewer,
    )
    return obligation, owner, outsider, reviewer, auditor


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.mark.django_db(transaction=True)
def test_submission_review_and_activity(compliance_case):
    obligation, owner, outsider, reviewer, auditor = compliance_case
    submitter = client_for(owner)
    reviewer_client = client_for(reviewer)
    outside_client = client_for(outsider)
    auditor_client = client_for(auditor)
    detail = f"/api/v1/compliance/obligations/{obligation.pk}/"
    evidence_list = "/api/v1/compliance/evidence/"
    document = b"%PDF-1.4 sample data"

    assert submitter.get(detail).data["can_submit_evidence"]
    assert not auditor_client.get(detail).data["can_submit_evidence"]
    assert outside_client.get(detail).status_code == 404
    assert submitter.patch(detail, {"status": "COMPLETED"}, format="json").status_code == 403
    assert outside_client.post(evidence_list, {"obligation": str(obligation.pk), "title": "Outside"}).status_code == 400

    submission = submitter.post(evidence_list, {
        "obligation": str(obligation.pk), "title": "Signed Checklist",
        "file": SimpleUploadedFile("checklist.pdf", document, content_type="application/pdf"),
        "review_status": "ACCEPTED", "review_remarks": "Attempted preapproval",
    }, format="multipart")
    assert submission.status_code == 201, submission.data
    assert submission.data["review_status"] == "PENDING_REVIEW"
    assert submission.data["reviewed_by"] is None
    assert submission.data["review_remarks"] == ""
    evidence = f"{evidence_list}{submission.data['id']}/"
    assert reviewer_client.get(evidence).data["can_review"]
    assert not submitter.get(evidence).data["can_review"]
    assert outside_client.get(evidence_list, {"obligation": str(obligation.pk)}).data["count"] == 0
    assert outside_client.get(evidence).status_code == 404
    assert outside_client.get(f"{evidence}download/").status_code == 404
    assert APIClient().get(f"{evidence}download/").status_code == 401
    attachment = Attachment.objects.get(pk=submission.data["attachment"])
    with pytest.raises(Resolver404):
        resolve(attachment.file.url)
    assert outside_client.get(f"/api/v1/attachments/{attachment.pk}/download/").status_code == 404
    file_response = reviewer_client.get(f"{evidence}download/")
    assert file_response.status_code == 200
    assert b"".join(file_response.streaming_content) == document
    file_response.close()

    review = f"{evidence}review/"
    assert submitter.post(review, {"review_status": "ACCEPTED"}).status_code == 403
    assert auditor_client.post(review, {"review_status": "ACCEPTED"}).status_code == 403
    assert reviewer_client.patch(evidence, {"review_status": "ACCEPTED"}, format="json").status_code == 405
    assert reviewer_client.post(review, {"review_status": "NEEDS_REVISION"}).status_code == 400
    decision = reviewer_client.post(review, {
        "review_status": "NEEDS_REVISION", "review_remarks": "Include the signature page.",
    })
    assert decision.status_code == 200
    assert decision.data["reviewed_by"] == reviewer.pk
    assert decision.data["reviewed_at"]
    assert not decision.data["can_review"]
    assert reviewer_client.post(review, {"review_status": "ACCEPTED"}).status_code == 400
    assert reviewer_client.delete(detail).status_code == 400

    events = submitter.get(f"{detail}activity/").data["results"]
    assert [event["action"] for event in events] == ["EVIDENCE_REVIEWED", "EVIDENCE_SUBMITTED"]
    assert [event["actor_name"] for event in events] == ["reviewer", "owner"]
    assert outside_client.get(f"{detail}activity/").status_code == 404
    for route in ("activity", "audit"):
        params = {"entity_type": "ComplianceEvidence"}
        assert outside_client.get(f"/api/v1/{route}/", params).data["count"] == 0
        assert submitter.get(f"/api/v1/{route}/", params).data["count"] == 2

    revision = submitter.post(evidence_list, {
        "obligation": str(obligation.pk), "title": "Revised Checklist",
        "file": SimpleUploadedFile("revised.pdf", document, content_type="application/pdf"),
    }, format="multipart")
    assert revision.status_code == 201
    revised_review = f"{evidence_list}{revision.data['id']}/review/"
    assert reviewer_client.post(revised_review, {"review_status": "ACCEPTED"}).status_code == 200
    assert submitter.get(evidence).data["review_status"] == "NEEDS_REVISION"
    assert submitter.get(f"{evidence_list}{revision.data['id']}/").data["review_status"] == "ACCEPTED"


def test_compliance_advisories_follow_obligation_access(compliance_case):
    obligation, owner, outsider, _, _ = compliance_case
    payload = {"analysis_type": "COMPLIANCE", "entity_id": str(obligation.pk)}
    outside_client = client_for(outsider)
    assert outside_client.post("/api/v1/ai/analyses/generate/", payload).status_code == 404
    owner_client = client_for(owner)
    analysis = owner_client.post("/api/v1/ai/analyses/generate/", payload)
    assert analysis.status_code == 201
    assert analysis.data["input_snapshot"]["due_date"] == obligation.due_date.isoformat()
    assert outside_client.get(f"/api/v1/ai/analyses/{analysis.data['id']}/").status_code == 404
    assert outside_client.get("/api/v1/ai/analyses/").data["count"] == 0


def test_advisory_snapshot_baseline_and_review_are_traceable(compliance_case):
    obligation, owner, outsider, reviewer, _ = compliance_case
    obligation.due_date = timezone.localdate() - timedelta(days=1)
    obligation.save(update_fields=["due_date"])
    reconcile_alerts()
    owner_client = client_for(owner)
    office_reviewer = client_for(reviewer)
    executive = client_for(User.objects.create_user(
        username="executive", email="executive@example.test", role=User.Role.EXECUTIVE,
    ))
    with patch("apps.ai_support.services.get_provider") as provider:
        provider.return_value.name = "mock"
        provider.return_value.generate.return_value = "Original demo recommendation."
        result = owner_client.post("/api/v1/ai/analyses/generate/", {
            "analysis_type": "COMPLIANCE", "entity_id": str(obligation.pk),
        })
        assert result.status_code == 201
        snapshot = result.data["input_snapshot"]
        assert provider.return_value.generate.call_args.kwargs["facts"] == snapshot
    assert snapshot["overdue"]
    assert len(snapshot["active_alerts"]) == 2
    assert snapshot["accepted_evidence_count"] == 0
    sources = result.data["evidence_references"]
    assert sources[0]["id"] == str(obligation.pk)
    assert {source["id"] for source in sources[1:]} == {alert["id"] for alert in snapshot["active_alerts"]}
    assert "0 of 0 evidence submissions" in result.data["rule_based_baseline"]["summary"]

    url = f"/api/v1/ai/analyses/{result.data['id']}/"
    review_url = f"{url}review/"
    assert not owner_client.get(url).data["can_review"]
    assert executive.get(url).data["can_review"]
    assert client_for(outsider).get(url).status_code == 404
    decision = {"status": "ACCEPTED_WITH_MODIFICATION", "comments": "The due date needs follow-up."}
    assert office_reviewer.post(review_url, decision).status_code == 403
    assert executive.post(review_url, {"status": "ACCEPTED", "comments": "  "}).status_code == 400
    assert executive.post(review_url, decision).status_code == 400
    decision["final_management_note"] = "Confirm the requirements before closing the obligation."
    saved = executive.post(review_url, decision)
    assert saved.status_code == 200, saved.data
    assert executive.post(review_url, decision).status_code == 400
    assert not saved.data["can_review"]
    assert saved.data["reviewed_by_name"] == "executive"
    assert saved.data["reviewer_comments"] == decision["comments"]
    assert saved.data["final_management_note"] == decision["final_management_note"]
    assert saved.data["generated_response"] == "Original demo recommendation."
    assert saved.data["input_snapshot"] == snapshot
    assert saved.data["rule_based_baseline"] == result.data["rule_based_baseline"]


def test_risk_and_executive_advisories_use_source_permissions(compliance_case):
    obligation, owner, outsider, reviewer, _ = compliance_case
    risk = Risk.objects.create(
        risk_code="RISK-TEST", title="Office Risk", category=RiskCategory.objects.create(name="Testing"),
        office=owner.office, risk_owner=owner, created_by=reviewer, date_identified=timezone.localdate(),
        review_date=timezone.localdate(), likelihood=5, impact=5, residual_likelihood=3, residual_impact=3,
        inherent_risk_score=25, residual_risk_score=9, inherent_risk_level="CRITICAL", residual_risk_level="MODERATE",
    )
    payload = {"analysis_type": "RISK", "entity_id": str(risk.pk)}
    route = "/api/v1/ai/analyses/"
    owner_client, outside_client, reviewer_client = map(client_for, (owner, outsider, reviewer))
    assert outside_client.post(f"{route}generate/", payload).status_code == 404
    own = owner_client.post(f"{route}generate/", payload)
    assert own.status_code == 201
    assert own.data["evidence_references"][0]["id"] == str(risk.pk)
    assert outside_client.get(f"{route}{own.data['id']}/").status_code == 404

    obligation.due_date = timezone.localdate() - timedelta(days=1)
    obligation.save(update_fields=["due_date"])
    reconcile_alerts()
    brief = {"analysis_type": "EXECUTIVE_BRIEF"}
    assert owner_client.post(f"{route}generate/", brief).status_code == 403
    executive = reviewer_client.post(f"{route}generate/", brief)
    assert executive.status_code == 201
    assert {source["type"] for source in executive.data["evidence_references"]} == {
        "Risk", "ComplianceObligation", "MonitoringAlert",
    }
    assert owner_client.get(f"{route}{executive.data['id']}/").status_code == 404
    assert outside_client.get(route).data["count"] == 0
    assert outside_client.get("/api/v1/dashboard/").data["ai"]["pending_human_review"] == 0

    legacy = AIAnalysis.objects.create(
        analysis_type="RISK", requested_by=owner, related_entity_type="Risk",
        related_entity_id=str(risk.pk), input_snapshot={"title": risk.title},
        provider="mock", generated_response="Archived", evidence_references=[risk.risk_code],
    )
    archived = owner_client.get(f"{route}{legacy.pk}/")
    assert archived.status_code == 200
    assert archived.data["rule_based_baseline"] == {}
    assert archived.data["evidence_references"] == [risk.risk_code]


def test_monitoring_reconciles_acknowledged_compliance_alerts(compliance_case):
    obligation, owner, outsider, reviewer, auditor = compliance_case
    obligation.due_date = timezone.localdate() - timedelta(days=1)
    obligation.save(update_fields=["due_date"])
    manager = User.objects.create_user(
        username="manager", email="manager@example.test", role=User.Role.GRC_ADMIN,
    )
    manager_client, submitter, outside_client, reviewer_client, auditor_client = map(
        client_for, (manager, owner, outsider, reviewer, auditor),
    )
    run_url = "/api/v1/monitoring/run/"
    assert auditor_client.post(run_url).status_code == 403
    first = manager_client.post(run_url)
    assert (first.data["created_alerts"], first.data["resolved_alerts"]) == (2, 0)
    missing = MonitoringAlert.objects.get(alert_type="EVIDENCE_MISSING")
    overdue = MonitoringAlert.objects.get(alert_type="COMPLIANCE_OVERDUE")
    monitor = f"/api/v1/monitoring/alerts/{missing.pk}/"
    assert submitter.get(monitor).data["related_entity_id"] == str(obligation.pk)
    assert outside_client.get(monitor).status_code == 404
    assert outside_client.get(f"{monitor}activity/").status_code == 404
    assert outside_client.get("/api/v1/dashboard/").data["monitoring"]["active_alerts"] == 0
    assert outside_client.get("/api/v1/audit/", {"entity_type": "MonitoringAlert"}).data["count"] == 0
    acknowledge = {"status": "ACKNOWLEDGED"}
    assert auditor_client.patch(monitor, acknowledge).status_code == 403
    assert submitter.patch(monitor, {"status": "RESOLVED"}).status_code == 400
    assert submitter.patch(monitor, acknowledge).status_code == 200
    assert manager_client.patch(monitor, acknowledge).data["acknowledged_by_name"] == "owner"
    assert manager_client.get("/api/v1/dashboard/").data["monitoring"]["active_alerts"] == 2

    for review_status in ("REJECTED", "ACCEPTED"):
        evidence = submitter.post("/api/v1/compliance/evidence/", {
            "obligation": str(obligation.pk), "title": f"Checklist for {review_status}",
        })
        assert evidence.status_code == 201
        result = reconcile_alerts()
        assert (result.created, result.resolved) == (0, 0)
        review = reviewer_client.post(f"/api/v1/compliance/evidence/{evidence.data['id']}/review/", {
            "review_status": review_status, "review_remarks": "Evidence checked.",
        })
        assert review.status_code == 200
        if review_status == "REJECTED":
            assert reconcile_alerts().resolved == 0

    result = reconcile_alerts()
    assert (result.created, result.resolved) == (0, 1)
    missing.refresh_from_db()
    overdue.refresh_from_db()
    assert missing.status == "RESOLVED"
    assert missing.acknowledged_by == owner
    assert missing.resolved_at
    assert overdue.status == "OPEN"
    assert submitter.patch(monitor, acknowledge).status_code == 400
    history = submitter.get(f"{monitor}activity/").data
    assert [event["action"] for event in history] == ["ALERT_RAISED", "ALERT_ACKNOWLEDGED", "ALERT_RESOLVED"]
    assert [event["actor_name"] for event in history] == ["manager", "owner", None]
    assert "Accepted evidence" in history[-1]["description"]

    detail = f"/api/v1/compliance/obligations/{obligation.pk}/"
    assert reviewer_client.patch(detail, {"status": "COMPLETED"}).status_code == 200
    assert reconcile_alerts().resolved == 1
    assert reconcile_alerts().resolved == 0
    assert reviewer_client.patch(detail, {"status": "ACTIVE"}).status_code == 200
    assert reconcile_alerts().created == 1
    assert MonitoringAlert.objects.filter(fingerprint=overdue.fingerprint, status="OPEN").exclude(pk=overdue.pk).count() == 1


@pytest.mark.django_db
def test_overdue_obligations_match_scoped_dashboard(compliance_case):
    obligation, owner, outsider, reviewer, _ = compliance_case
    obligation.due_date = timezone.localdate() - timedelta(days=1)
    obligation.save(update_fields=["due_date"])

    for user, expected in [(owner, 1), (outsider, 0), (reviewer, 1)]:
        client = client_for(user)
        dashboard = client.get("/api/v1/dashboard/").data
        register = client.get("/api/v1/compliance/obligations/", {"overdue": "true"}).data
        assert dashboard["compliance"]["overdue_obligations"] == register["count"] == expected

    obligation.status = ComplianceObligation.Status.COMPLETED
    obligation.save(update_fields=["status"])
    client = client_for(owner)
    assert client.get("/api/v1/dashboard/").data["compliance"]["overdue_obligations"] == 0
    assert client.get("/api/v1/compliance/obligations/", {"overdue": "true"}).data["count"] == 0


@pytest.mark.django_db
def test_report_preview_and_csv_require_grc_admin(compliance_case):
    obligation, _, _, reviewer, _ = compliance_case
    obligation.title = "=1+2"
    obligation.save(update_fields=["title"])
    admin = User.objects.create_user(username="report-admin", email="report@example.test", role=User.Role.GRC_ADMIN)
    endpoint = "/api/v1/reports/compliance-obligations/"

    for client, status in [(APIClient(), 401), (client_for(reviewer), 403)]:
        assert client.get(endpoint).status_code == status
        assert client.get(endpoint, {"download": "csv"}).status_code == status

    client = client_for(admin)
    preview = client.get(endpoint)
    assert preview.status_code == 200
    assert preview.data["count"] == 1
    assert "obligation_code" in preview.data["columns"]
    assert preview.data["results"][0]["title"] == "=1+2"

    export = client.get(endpoint, {"download": "csv"})
    assert export.status_code == 200
    assert export["Content-Type"].startswith("text/csv")
    assert 'filename="grace-compliance-obligations.csv"' in export["Content-Disposition"]
    assert b"CMP-TEST,'=1+2" in export.content
