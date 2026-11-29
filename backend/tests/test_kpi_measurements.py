from datetime import date

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.governance.models import GovernanceKPI, StrategicObjective
from apps.governance.services import expected_period_end, measurement_assessment
from apps.monitoring.models import MonitoringAlert
from apps.monitoring.services import reconcile_alerts
from apps.organization.models import Office


@pytest.fixture
def kpi_case(db, monkeypatch):
    monkeypatch.setattr(timezone, "localdate", lambda *args, **kwargs: date(2026, 6, 10))
    office = Office.objects.create(code="KPI-OFF", name="Reporting Office")
    other_office = Office.objects.create(code="KPI-OTHER", name="Other Office")

    def account(name, role, user_office):
        user = User.objects.create_user(username=name, email=f"{name}@grace.test", role=role, office=user_office)
        client = APIClient()
        client.force_authenticate(user)
        return user, client

    manager, admin = account("kpi-admin", User.Role.GRC_ADMIN, office)
    recorder, staff = account("kpi-staff", User.Role.RISK_OWNER, office)
    _, outsider = account("kpi-other", User.Role.COMPLIANCE_OFFICER, other_office)
    _, auditor = account("kpi-auditor", User.Role.AUDITOR, office)
    objective = StrategicObjective.objects.create(
        objective_code="OBJ-KPI", title="Improve Review Coverage", responsible_office=office,
        start_date=date(2026, 3, 1), target_date=date(2026, 12, 31), status="ACTIVE", created_by=manager,
    )
    kpi = GovernanceKPI.objects.create(
        strategic_objective=objective, name="Review Coverage", unit_of_measure="percent",
        baseline_value=40, target_value=90, current_value=40, warning_threshold=70,
        critical_threshold=50, reporting_frequency="Monthly", status="AT_RISK",
    )
    return objective, kpi, recorder, admin, staff, outsider, auditor


def test_measurements_separate_missing_data_from_performance(kpi_case):
    objective, kpi, _, admin, staff, outsider, auditor = kpi_case
    url = f"/api/v1/governance/kpis/{kpi.pk}/"
    measurements = f"{url}measurements/"
    assert outsider.get(f"/api/v1/governance/objectives/{objective.pk}/").status_code == 404
    assert outsider.get(url).status_code == 404
    assert APIClient().get(measurements).status_code == 401
    initial = staff.get(url).data
    assert initial["latest_measurement"] is None
    assert initial["reporting_state"]["status"] == "MISSING"
    assert reconcile_alerts().created == 1
    missing = MonitoringAlert.objects.get(alert_type="KPI_MEASUREMENT_MISSING")
    assert missing.due_date == date(2026, 5, 31)
    assert not MonitoringAlert.objects.filter(alert_type="KPI_AT_RISK").exists()
    alert_route = f"/api/v1/monitoring/alerts/{missing.pk}/"
    assert outsider.get(alert_route).status_code == 404

    overdue = {"period_end": "2026-04-30", "value": "45", "source_reference": "APR-REGISTER-01"}
    assert auditor.post(measurements, overdue).status_code == 403
    assert outsider.post(measurements, overdue).status_code == 404
    assert staff.post(measurements, {**overdue, "source_reference": "  "}).status_code == 400
    assert staff.post(measurements, {**overdue, "period_end": "2026-04-29"}).status_code == 400
    assert staff.post(measurements, {**overdue, "period_end": "2026-06-30"}).status_code == 400
    low = staff.post(measurements, overdue)
    assert low.status_code == 201, low.data
    assert low.data["assessment"]["status"] == "AT_RISK"
    assert low.data["assessment"]["alert_severity"] == "CRITICAL"
    assert staff.post(measurements, overdue).status_code == 400
    assert reconcile_alerts().created == 1
    at_risk = MonitoringAlert.objects.get(alert_type="KPI_AT_RISK")
    assert at_risk.severity == "CRITICAL"
    assert at_risk.due_date == date(2026, 4, 30)
    assert "below the warning threshold of 70.00" in at_risk.description
    assert "APR-REGISTER-01" in at_risk.description
    assert staff.get(url).data["reporting_state"]["status"] == "MISSING"
    assert admin.patch(url, {"warning_threshold": "65"}, format="json").status_code == 400
    assert admin.patch(url, {"current_value": "95"}, format="json").status_code == 400

    good = {"period_end": "2026-05-31", "value": "95", "source_reference": "MAY-REGISTER-02"}
    assert staff.post(measurements, good).data["assessment"]["status"] == "ON_TRACK"
    assert reconcile_alerts().resolved == 2
    assert reconcile_alerts().resolved == 0
    assert staff.get(url).data["reporting_state"]["status"] == "REPORTED"
    assert staff.post(measurements, {**overdue, "period_end": "2026-03-31"}).status_code == 201
    assert staff.get(url).data["latest_measurement"]["source_reference"] == "MAY-REGISTER-02"
    assert reconcile_alerts().created == 0
    assert staff.get(measurements, {"period_end": "2026-04-30"}).data["results"][0]["source_reference"] == "APR-REGISTER-01"
    assert [item["source_reference"] for item in staff.get(measurements).data["results"]][:2] == [
        "MAY-REGISTER-02", "APR-REGISTER-01",
    ]
    assert admin.delete(url).status_code == 400
    assert outsider.get("/api/v1/audit/", {"entity_type": "GovernanceKPI"}).data["count"] == 0


def test_calendar_boundaries_and_lower_is_better(kpi_case):
    _, kpi, _, _, _, _, _ = kpi_case
    kpi.reporting_frequency = "Quarterly"
    assert expected_period_end(kpi, date(2026, 6, 30)) == date(2026, 3, 31)
    assert expected_period_end(kpi, date(2026, 7, 1)) == date(2026, 6, 30)
    kpi.reporting_frequency = "Annual"
    assert expected_period_end(kpi, date(2026, 6, 30)) is None
    assert expected_period_end(kpi, date(2027, 1, 1)) == date(2026, 12, 31)
    kpi.target_value, kpi.warning_threshold, kpi.critical_threshold = 5, 10, 15
    assert measurement_assessment(kpi, 5)["status"] == "ON_TRACK"
    assert measurement_assessment(kpi, 10)["status"] == "WATCH"
    assert measurement_assessment(kpi, 11)["alert_severity"] == "HIGH"
    assert measurement_assessment(kpi, 15)["alert_severity"] == "CRITICAL"


def test_governance_decisions_can_link_to_an_objective_in_their_office(kpi_case):
    objective, _, recorder, admin, staff, outsider, _ = kpi_case
    payload = {
        "decision_number": "LINK-KPI", "source": "Committee", "meeting_reference": "MTG-KPI",
        "decision_date": "2026-06-01", "subject": "Improve review coverage", "description": "Plan",
        "responsible_office": str(objective.responsible_office_id), "responsible_person": str(recorder.pk),
        "required_action": "Update the review checklist", "deadline": "2026-07-01",
        "strategic_objective": str(objective.pk),
    }
    url = "/api/v1/governance/decisions/"
    created = admin.post(url, payload)
    assert created.status_code == 201, created.data
    assert created.data["objective_title"] == objective.title
    assert staff.get(url, {"strategic_objective": objective.pk}).data["count"] == 1
    assert outsider.get(url, {"strategic_objective": objective.pk}).data["count"] == 0
