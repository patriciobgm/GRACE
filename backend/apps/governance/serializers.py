from django.utils import timezone
from rest_framework import serializers
from apps.core.serializers import AttachmentSerializer
from .access import RECORD_ROLES, assignable_users, can_record_measurement, can_submit_work, can_verify_completion
from .models import GovernanceCompletionSubmission, StrategicObjective, GovernanceKPI, GovernanceDecision, GovernanceKPIMeasurement
from .services import expected_period_end, latest_measurement, measurement_is_missing, period_end_for, reporting_interval


class StrategicObjectiveSerializer(serializers.ModelSerializer):
    office_name = serializers.CharField(source="responsible_office.name", read_only=True)

    class Meta: model=StrategicObjective; fields="__all__"; read_only_fields=["created_by"]
    def validate(self,data):
        if data.get("target_date",getattr(self.instance,"target_date",None)) < data.get("start_date",getattr(self.instance,"start_date",None)): raise serializers.ValidationError("Target date cannot precede start date.")
        return data
class KPIMeasurementSerializer(serializers.ModelSerializer):
    recorded_by_name = serializers.SerializerMethodField()

    class Meta:
        model = GovernanceKPIMeasurement
        fields = ["id", "period_end", "value", "source_reference", "notes", "assessment", "created_at", "recorded_by_name"]

    def get_recorded_by_name(self, obj):
        return obj.recorded_by.get_full_name() or obj.recorded_by.username


class RecordKPIMeasurementSerializer(serializers.Serializer):
    period_end = serializers.DateField()
    value = serializers.DecimalField(max_digits=14, decimal_places=2)
    source_reference = serializers.CharField(max_length=255)
    notes = serializers.CharField(required=False, allow_blank=True)

    def validate_period_end(self, end):
        kpi = self.context["kpi"]
        interval = reporting_interval(kpi.reporting_frequency)
        expected = expected_period_end(kpi, timezone.localdate())
        if not interval or not expected or end > expected or end < kpi.strategic_objective.start_date:
            raise serializers.ValidationError("Choose a closed reporting period within the objective's dates.")
        if period_end_for(end, interval) != end:
            raise serializers.ValidationError("Use the final day of the configured calendar reporting period.")
        if kpi.measurements.filter(period_end=end).exists():
            raise serializers.ValidationError("A measurement already exists for this period.")
        return end


class GovernanceKPISerializer(serializers.ModelSerializer):
    objective_title = serializers.CharField(source="strategic_objective.title", read_only=True)
    reporting_state = serializers.SerializerMethodField()
    can_record_measurement = serializers.SerializerMethodField()
    latest_measurement = serializers.SerializerMethodField()

    class Meta:
        model = GovernanceKPI
        fields = "__all__"
        read_only_fields = ["status", "current_value", "last_updated_at"]

    def get_latest_measurement(self, obj):
        latest = latest_measurement(obj)
        return KPIMeasurementSerializer(latest).data if latest else None

    def get_reporting_state(self, obj):
        today = timezone.localdate()
        expected = expected_period_end(obj, today)
        if obj.strategic_objective.status not in StrategicObjective.MONITORED_STATUSES:
            state = "INACTIVE"
        elif not reporting_interval(obj.reporting_frequency):
            state = "UNSUPPORTED_SCHEDULE"
        elif measurement_is_missing(obj, latest_measurement(obj), today):
            state = "MISSING"
        else:
            state = "REPORTED" if expected else "NOT_DUE"
        return {"status": state, "expected_period_end": expected}

    def get_can_record_measurement(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and can_record_measurement(request.user, obj.strategic_objective)
                    and expected_period_end(obj, timezone.localdate()))

    def validate(self, data):
        if "current_value" in self.initial_data or "status" in self.initial_data:
            raise serializers.ValidationError("Use KPI Measurements to record actual performance.")
        if self.instance and self.instance.measurements.exists():
            for field in ("strategic_objective", "unit_of_measure", "reporting_frequency", "baseline_value",
                          "target_value", "warning_threshold", "critical_threshold"):
                if field in data and data[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: "Define a new KPI to change these rules after a measurement."})
        target, warning, critical = (
            data.get(field, getattr(self.instance, field, None))
            for field in ("target_value", "warning_threshold", "critical_threshold")
        )
        if not (target > warning > critical or target < warning < critical):
            raise serializers.ValidationError({"warning_threshold": "Use three distinct thresholds ordered by performance."})
        frequency = data.get("reporting_frequency", getattr(self.instance, "reporting_frequency", ""))
        if not reporting_interval(frequency):
            raise serializers.ValidationError({"reporting_frequency": "Use Monthly, Quarterly, or Annual."})
        return data

    def create(self, data):
        return super().create({**data, "current_value": data["baseline_value"]})


class GovernanceDecisionSerializer(serializers.ModelSerializer):
    effective_status = serializers.CharField(read_only=True)
    office_name = serializers.CharField(source="responsible_office.name", read_only=True)
    responsible_person_name = serializers.SerializerMethodField()
    can_submit_work = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    objective_title = serializers.CharField(source="strategic_objective.title", read_only=True, default=None)

    class Meta:
        model = GovernanceDecision
        fields = "__all__"
        read_only_fields = ["created_by", "status", "completion_date", "progress_percentage", "remarks"]
        extra_kwargs = {"meeting_reference": {"required": True, "allow_blank": False}}

    def get_responsible_person_name(self, obj):
        return obj.responsible_person.get_full_name() or obj.responsible_person.username

    def get_can_submit_work(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and can_submit_work(request.user, obj))

    def get_can_edit(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and request.user.role in RECORD_ROLES
                    and obj.status not in (*obj.TERMINAL_STATUSES, obj.Status.PENDING_VERIFICATION))

    def validate(self, data):
        if set(self.initial_data) & {"status", "completion_date", "progress_percentage", "remarks"}:
            raise serializers.ValidationError("Use the decision workflow to record progress and completion.")
        if data.get("deadline", getattr(self.instance, "deadline", None)) < data.get(
            "decision_date", getattr(self.instance, "decision_date", None)
        ):
            raise serializers.ValidationError({"deadline": "The deadline cannot precede the decision date."})
        if self.instance is None or {"responsible_office", "responsible_person"} & data.keys():
            office = data.get("responsible_office", getattr(self.instance, "responsible_office", None))
            person = data.get("responsible_person", getattr(self.instance, "responsible_person", None))
            if not office.is_active or not assignable_users(office.pk).filter(pk=person.pk).exists():
                raise serializers.ValidationError({"responsible_person": "Choose an eligible active user in the responsible office."})
        objective = data.get("strategic_objective", getattr(self.instance, "strategic_objective", None))
        office_id = data["responsible_office"].pk if "responsible_office" in data else self.instance.responsible_office_id
        if objective and objective.responsible_office_id != office_id:
            raise serializers.ValidationError({"strategic_objective": "Choose an objective in the responsible office."})
        return data


class DecisionProgressSerializer(serializers.Serializer):
    progress_percentage = serializers.IntegerField(min_value=0, max_value=99)
    remarks = serializers.CharField()


class SubmitDecisionCompletionSerializer(serializers.Serializer):
    remarks = serializers.CharField(required=False, allow_blank=True)
    file = serializers.FileField(required=False)

    def validate_file(self, file):
        return AttachmentSerializer().validate_file(file)

    def validate(self, data):
        if not data.get("remarks") and not data.get("file"):
            raise serializers.ValidationError("Provide completion remarks or supporting evidence.")
        return data


class DecisionCompletionSerializer(serializers.ModelSerializer):
    filename = serializers.CharField(source="attachment.original_filename", read_only=True, default=None)
    submitted_by_name = serializers.SerializerMethodField()
    reviewed_by_name = serializers.SerializerMethodField()
    can_verify = serializers.SerializerMethodField()

    class Meta:
        model = GovernanceCompletionSubmission
        fields = ["id", "created_at", "remarks", "filename", "status", "submitted_by_name", "reviewed_by_name",
                  "reviewed_at", "review_remarks", "can_verify"]

    def get_submitted_by_name(self, obj):
        return obj.submitted_by.get_full_name() or obj.submitted_by.username

    def get_reviewed_by_name(self, obj):
        user = obj.reviewed_by
        return (user.get_full_name() or user.username) if user else None

    def get_can_verify(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and obj.status == obj.Status.PENDING
                    and obj.decision.status == GovernanceDecision.Status.PENDING_VERIFICATION
                    and can_verify_completion(request.user, obj))


class VerifyDecisionCompletionSerializer(serializers.Serializer):
    submission_id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=[
        GovernanceCompletionSubmission.Status.VERIFIED, GovernanceCompletionSubmission.Status.RETURNED,
    ])
    remarks = serializers.CharField(required=False, allow_blank=True)

    def validate(self, data):
        if data["status"] == GovernanceCompletionSubmission.Status.RETURNED and not data.get("remarks"):
            raise serializers.ValidationError({"remarks": "Explain what must be revised."})
        return data

