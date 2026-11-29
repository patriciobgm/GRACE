from calendar import monthrange
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Exists, OuterRef, Prefetch

from .models import GovernanceKPIMeasurement, StrategicObjective

def calculate_kpi_status(current, target, warning, critical):
    current, target, warning, critical = map(Decimal, map(str, (current, target, warning, critical)))
    ascending = target >= warning >= critical
    if ascending:
        return "ON_TRACK" if current >= target else "WATCH" if current >= warning else "AT_RISK"
    return "ON_TRACK" if current <= target else "WATCH" if current <= warning else "AT_RISK"

def update_kpi_status(kpi):
    kpi.status = calculate_kpi_status(kpi.current_value, kpi.target_value, kpi.warning_threshold, kpi.critical_threshold)
    kpi.save(update_fields=["status", "last_updated_at", "updated_at"])
    return kpi


def reporting_interval(frequency):
    return {"monthly": 1, "quarterly": 3, "annual": 12, "annually": 12, "yearly": 12}.get(
        frequency.strip().lower()
    )


def period_end_for(day, interval):
    month = ((day.month - 1) // interval + 1) * interval
    return date(day.year, month, monthrange(day.year, month)[1])


def expected_period_end(kpi, today):
    interval = reporting_interval(kpi.reporting_frequency)
    if not interval:
        return None
    cutoff = min(today - timedelta(days=1), kpi.strategic_objective.target_date)
    end = period_end_for(cutoff, interval)
    if end > cutoff:
        start = end.replace(month=end.month - interval + 1, day=1)
        if start == date.min:
            return None
        end = start - timedelta(days=1)
    return end if end >= kpi.strategic_objective.start_date else None


def measurement_assessment(kpi, value):
    status = calculate_kpi_status(value, kpi.target_value, kpi.warning_threshold, kpi.critical_threshold)
    higher = kpi.target_value >= kpi.warning_threshold >= kpi.critical_threshold
    critical = value <= kpi.critical_threshold if higher else value >= kpi.critical_threshold
    return {
        "version": "threshold-v1", "status": status, "direction": "HIGHER_IS_BETTER" if higher else "LOWER_IS_BETTER",
        "target": str(kpi.target_value), "warning": str(kpi.warning_threshold), "critical": str(kpi.critical_threshold),
        "alert_severity": ("CRITICAL" if critical else "HIGH") if status == "AT_RISK" else None,
    }


def with_latest_measurement(queryset):
    return queryset.prefetch_related(Prefetch(
        "measurements", queryset=GovernanceKPIMeasurement.objects.select_related("recorded_by").order_by("-period_end", "-pk")[:1],
        to_attr="latest_measurements",
    ))


def latest_measurement(kpi):
    if hasattr(kpi, "latest_measurements"):
        return next(iter(kpi.latest_measurements), None)
    return kpi.measurements.first()


def measurement_is_missing(kpi, latest, today):
    expected = expected_period_end(kpi, today)
    return bool(expected and (latest is None or latest.period_end < expected))


def measured_active_kpis(queryset):
    return queryset.filter(
        Exists(GovernanceKPIMeasurement.objects.filter(kpi_id=OuterRef("pk"))),
        strategic_objective__status__in=StrategicObjective.MONITORED_STATUSES,
    )

