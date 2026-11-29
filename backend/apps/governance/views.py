from django.db import transaction
from django.db.models import F
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import decorators, mixins, permissions, response, serializers, status, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError
from apps.accounts.permissions import IsGRCManagerOrReadOnly
from apps.core.models import ActivityHistory
from apps.core.serializers import ActivityHistorySerializer, AttachmentSerializer
from apps.core.services import record_activity
from apps.core.views import attachment_download
from apps.organization.models import Office
from .access import RECORD_ROLES, assignable_users, can_record_measurement, can_submit_work, can_verify_completion, visible_decisions, visible_objectives
from .models import GovernanceCompletionSubmission, GovernanceKPIMeasurement, StrategicObjective, GovernanceKPI, GovernanceDecision
from .serializers import (
    DecisionCompletionSerializer, DecisionProgressSerializer, GovernanceDecisionSerializer, GovernanceKPISerializer,
    KPIMeasurementSerializer, RecordKPIMeasurementSerializer, StrategicObjectiveSerializer,
    SubmitDecisionCompletionSerializer, VerifyDecisionCompletionSerializer,
)
from .services import latest_measurement, measurement_assessment, with_latest_measurement
class TrackedViewSet(viewsets.ModelViewSet):
    permission_classes=[IsGRCManagerOrReadOnly]
    def perform_create(self,serializer):
        kwargs={"created_by":self.request.user} if "created_by" in [f.name for f in serializer.Meta.model._meta.fields] else {}
        obj=serializer.save(**kwargs); record_activity(actor=self.request.user,instance=obj,action="CREATE",description=f"Created {obj.__class__.__name__}",request=self.request)
    def perform_update(self,serializer):
        obj=serializer.save(); record_activity(actor=self.request.user,instance=obj,action="UPDATE",description=f"Updated {obj.__class__.__name__}",request=self.request)
class StrategicObjectiveViewSet(TrackedViewSet):
    queryset=StrategicObjective.objects.select_related("responsible_office","created_by"); serializer_class=StrategicObjectiveSerializer
    filterset_fields=["status","priority","responsible_office"]; search_fields=["objective_code","title","description"]; ordering_fields=["target_date","priority","created_at"]

    def get_queryset(self):
        return visible_objectives(super().get_queryset(), self.request.user).order_by("objective_code")

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        objective = get_object_or_404(StrategicObjective.objects.select_for_update(), pk=self.get_object().pk)
        serializer = self.get_serializer(objective, data=request.data, partial=kwargs.get("partial", False))
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return response.Response(serializer.data)

    def perform_update(self, serializer):
        data = serializer.validated_data
        objective = serializer.instance
        if "responsible_office" in data and objective.decisions.exclude(responsible_office=data["responsible_office"]).exists():
            raise ValidationError("Unlink decisions in other offices before changing the responsible office.")
        measurements = GovernanceKPIMeasurement.objects.filter(kpi__strategic_objective=objective)
        start = data.get("start_date", objective.start_date)
        target = data.get("target_date", objective.target_date)
        if measurements.filter(period_end__lt=start).exists() or measurements.filter(period_end__gt=target).exists():
            raise ValidationError("The objective dates must include its recorded measurement periods.")
        super().perform_update(serializer)

    @transaction.atomic
    def perform_destroy(self, instance):
        instance = get_object_or_404(StrategicObjective.objects.select_for_update(), pk=instance.pk)
        if instance.decisions.exists() or instance.kpis.filter(measurements__isnull=False).exists():
            raise ValidationError("This objective has linked decisions or recorded measurements.")
        super().perform_destroy(instance)


class GovernanceKPIViewSet(TrackedViewSet):
    queryset=GovernanceKPI.objects.select_related("strategic_objective"); serializer_class=GovernanceKPISerializer
    filterset_fields=["status","strategic_objective"]; search_fields=["name","description"]

    def get_queryset(self):
        objectives = visible_objectives(StrategicObjective.objects.all(), self.request.user)
        return with_latest_measurement(
            super().get_queryset().filter(strategic_objective__in=objectives).order_by("name", "pk")
        )

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        kpi = get_object_or_404(GovernanceKPI.objects.select_for_update(), pk=self.get_object().pk)
        serializer = self.get_serializer(kpi, data=request.data, partial=kwargs.get("partial", False))
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return response.Response(serializer.data)

    @transaction.atomic
    def perform_destroy(self, instance):
        instance = get_object_or_404(GovernanceKPI.objects.select_for_update(), pk=instance.pk)
        if instance.measurements.exists():
            raise ValidationError("A KPI with recorded measurements cannot be deleted.")
        super().perform_destroy(instance)

    @extend_schema(methods=["GET"], responses=KPIMeasurementSerializer(many=True))
    @extend_schema(methods=["POST"], request=RecordKPIMeasurementSerializer, responses={201: KPIMeasurementSerializer})
    @decorators.action(detail=True, methods=["get", "post"], permission_classes=[permissions.IsAuthenticated])
    def measurements(self, request, pk=None):
        if request.method == "POST":
            return self._record_measurement(request)
        rows = self.get_object().measurements.select_related("recorded_by")
        period = request.query_params.get("period_end")
        if period:
            rows = rows.filter(period_end=serializers.DateField().run_validation(period))
        page = self.paginate_queryset(rows)
        if page is not None:
            return self.get_paginated_response(KPIMeasurementSerializer(page, many=True).data)
        return response.Response(KPIMeasurementSerializer(rows, many=True).data)

    @transaction.atomic
    def _record_measurement(self, request):
        visible = self.get_object()
        objective = get_object_or_404(StrategicObjective.objects.select_for_update(), pk=visible.strategic_objective_id)
        kpi = get_object_or_404(GovernanceKPI.objects.select_for_update(), pk=visible.pk)
        if kpi.strategic_objective_id != objective.pk:
            raise ValidationError("The KPI assignment changed. Reload it before recording a measurement.")
        if not can_record_measurement(request.user, objective):
            raise PermissionDenied("Only authorized staff can record measurements for an active objective in their office.")
        kpi.strategic_objective = objective
        if not (kpi.target_value > kpi.warning_threshold > kpi.critical_threshold
                or kpi.target_value < kpi.warning_threshold < kpi.critical_threshold):
            raise ValidationError("Configure three distinct, ordered KPI thresholds before recording a measurement.")
        form = RecordKPIMeasurementSerializer(data=request.data, context={"kpi": kpi})
        form.is_valid(raise_exception=True)
        latest = latest_measurement(kpi)
        data = form.validated_data
        assessment = measurement_assessment(kpi, data["value"])
        measurement = kpi.measurements.create(recorded_by=request.user, assessment=assessment, **data)
        if latest is None or measurement.period_end > latest.period_end:
            kpi.current_value = measurement.value
            kpi.status = assessment["status"]
            kpi.save(update_fields=["current_value", "status", "last_updated_at", "updated_at"])
        record_activity(
            actor=request.user, instance=kpi, action="KPI_MEASUREMENT_RECORDED",
            description=f"Recorded KPI measurement for the period ending {measurement.period_end}.",
            changes={"measurement_id": str(measurement.pk), "source_reference": measurement.source_reference,
                     "value": str(measurement.value), "assessment": assessment}, request=request,
        )
        return response.Response(KPIMeasurementSerializer(measurement).data, status=status.HTTP_201_CREATED)


class GovernanceDecisionViewSet(mixins.CreateModelMixin, mixins.UpdateModelMixin, viewsets.ReadOnlyModelViewSet):
    queryset=GovernanceDecision.objects.select_related("responsible_office","responsible_person","created_by","strategic_objective"); serializer_class=GovernanceDecisionSerializer
    filterset_fields=["status","responsible_office","responsible_person","strategic_objective"]; search_fields=["decision_number","subject","description","required_action"]; ordering_fields=["deadline","decision_date","created_at"]

    def get_queryset(self):
        return visible_decisions(super().get_queryset(), self.request.user).order_by("-decision_date", "-pk")

    def _require_record_manager(self):
        if self.request.user.role not in RECORD_ROLES:
            raise PermissionDenied("Your role cannot record or edit decisions.")

    def _locked_decision(self):
        visible = self.get_object()
        return get_object_or_404(
            visible_decisions(GovernanceDecision.objects.select_for_update(), self.request.user), pk=visible.pk,
        )

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        self._require_record_manager()
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        decision = serializer.save(created_by=self.request.user)
        record_activity(
            actor=self.request.user, instance=decision, action="DECISION_RECORDED",
            description=f"Recorded and assigned decision {decision.decision_number}.",
            changes={"after": self._assignment(decision)}, request=self.request,
        )

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        self._require_record_manager()
        decision = self._locked_decision()
        if decision.status in (*decision.TERMINAL_STATUSES, decision.Status.PENDING_VERIFICATION):
            raise ValidationError("Decision details are locked during verification and after closure.")
        serializer = self.get_serializer(decision, data=request.data, partial=kwargs.get("partial", False))
        serializer.is_valid(raise_exception=True)
        before = self._assignment(decision)
        decision = serializer.save()
        after = self._assignment(decision)
        record_activity(
            actor=request.user, instance=decision, action="DECISION_UPDATED",
            description="Updated the decision assignment or deadline." if before != after else "Updated decision details.",
            changes={"before": before, "after": after}, request=request,
        )
        return response.Response(serializer.data)

    @staticmethod
    def _assignment(decision):
        person = decision.responsible_person
        return {"assignee": person.get_full_name() or person.username, "assignee_id": str(person.pk),
                "office": decision.responsible_office.name, "office_id": str(decision.responsible_office_id),
                "objective_id": str(decision.strategic_objective_id) if decision.strategic_objective_id else None,
                "deadline": decision.deadline.isoformat()}

    @decorators.action(detail=False, methods=["get"], url_path="assignment-options")
    def assignment_options(self, request):
        self._require_record_manager()
        offices = Office.objects.filter(is_active=True).order_by("name", "pk")
        office_id = request.query_params.get("office")
        if not office_id:
            return response.Response(list(offices.values("id", "name")))
        office = get_object_or_404(offices, pk=office_id)
        users = assignable_users(office.pk).order_by("first_name", "last_name", "username")
        return response.Response([{"id": user.pk, "name": user.get_full_name() or user.username} for user in users])

    @decorators.action(detail=False, methods=["get"], url_path="objective-options")
    def objective_options(self, request):
        self._require_record_manager()
        office_id = request.query_params.get("office")
        if not office_id:
            return response.Response([])
        office = get_object_or_404(Office.objects.all(), pk=office_id)
        objectives = visible_objectives(StrategicObjective.objects.filter(responsible_office=office), request.user)
        return response.Response(list(objectives.order_by("objective_code").values("id", name=F("title"))))

    @extend_schema(request=DecisionProgressSerializer, responses=GovernanceDecisionSerializer)
    @decorators.action(detail=True, methods=["post"])
    @transaction.atomic
    def progress(self, request, pk=None):
        decision = self._locked_decision()
        if not can_submit_work(request.user, decision):
            raise PermissionDenied("Only the assigned person can update a decision open for follow-through.")
        form = DecisionProgressSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        before = {"progress_percentage": decision.progress_percentage, "status": decision.status}
        decision.progress_percentage = form.validated_data["progress_percentage"]
        decision.remarks = form.validated_data["remarks"]
        decision.status = decision.Status.IN_PROGRESS
        decision.save(update_fields=["progress_percentage", "remarks", "status", "updated_at"])
        record_activity(
            actor=request.user, instance=decision, action="DECISION_PROGRESS_RECORDED",
            description=f"Recorded progress at {decision.progress_percentage}%.",
            changes={"before": before, "after": {"progress_percentage": decision.progress_percentage,
                                                 "status": decision.status}, "remarks": decision.remarks},
            request=request,
        )
        return response.Response(self.get_serializer(decision).data)

    @extend_schema(methods=["GET"], responses=DecisionCompletionSerializer(many=True))
    @extend_schema(methods=["POST"], request=SubmitDecisionCompletionSerializer,
                   responses={201: DecisionCompletionSerializer})
    @decorators.action(detail=True, methods=["get", "post"], url_path="completion-submissions")
    def completion_submissions(self, request, pk=None):
        if request.method == "POST":
            return self._submit_completion(request)
        rows = self.get_object().completion_submissions.select_related(
            "decision", "submitted_by", "reviewed_by", "attachment",
        ).order_by("-created_at", "-pk")
        page = self.paginate_queryset(rows)
        if page is not None:
            return self.get_paginated_response(DecisionCompletionSerializer(
                page, many=True, context=self.get_serializer_context()
            ).data)
        return response.Response(DecisionCompletionSerializer(rows, many=True, context=self.get_serializer_context()).data)

    @transaction.atomic
    def _submit_completion(self, request):
        decision = self._locked_decision()
        if not can_submit_work(request.user, decision):
            raise PermissionDenied("Only the assigned person can submit a decision open for follow-through.")
        form = SubmitDecisionCompletionSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        attachment = None
        if "file" in data:
            attachment = AttachmentSerializer(context=self.get_serializer_context()).create({"file": data["file"]})
        submission = decision.completion_submissions.create(
            submitted_by=request.user, remarks=data.get("remarks", ""), attachment=attachment,
        )
        decision.status = decision.Status.PENDING_VERIFICATION
        decision.save(update_fields=["status", "updated_at"])
        record_activity(
            actor=request.user, instance=decision, action="DECISION_COMPLETION_SUBMITTED",
            description="Submitted completion for independent verification.",
            changes={"submission_id": str(submission.pk), "remarks": submission.remarks}, request=request,
        )
        return response.Response(DecisionCompletionSerializer(submission, context=self.get_serializer_context()).data,
                                 status=status.HTTP_201_CREATED)

    @extend_schema(request=VerifyDecisionCompletionSerializer, responses=GovernanceDecisionSerializer)
    @decorators.action(detail=True, methods=["post"], url_path="verify-completion")
    @transaction.atomic
    def verify_completion(self, request, pk=None):
        decision = self._locked_decision()
        form = VerifyDecisionCompletionSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        submission = get_object_or_404(decision.completion_submissions.all(), pk=data["submission_id"])
        if not can_verify_completion(request.user, submission):
            raise PermissionDenied("Only an authorized reviewer other than the submitter can verify completion.")
        if decision.status != decision.Status.PENDING_VERIFICATION or submission.status != submission.Status.PENDING:
            raise ValidationError("This submission is no longer awaiting verification.")
        verified = data["status"] == submission.Status.VERIFIED
        submission.status = data["status"]
        submission.reviewed_by = request.user
        submission.reviewed_at = timezone.now()
        submission.review_remarks = data.get("remarks", "")
        submission.save(update_fields=["status", "reviewed_by", "reviewed_at", "review_remarks", "updated_at"])

        if verified:
            decision.status = decision.Status.COMPLETED
            decision.progress_percentage = 100
            decision.completion_date = timezone.localdate(submission.reviewed_at)
            action, description = "DECISION_COMPLETION_VERIFIED", "Verified completion and closed the decision."
        else:
            decision.status = decision.Status.IN_PROGRESS
            action, description = "DECISION_COMPLETION_RETURNED", "Returned the completion submission for revision."
        decision.save(update_fields=["status", "progress_percentage", "completion_date", "updated_at"])
        record_activity(
            actor=request.user, instance=decision, action=action, description=description,
            changes={"submission_id": str(submission.pk), "remarks": submission.review_remarks}, request=request,
        )
        return response.Response(self.get_serializer(decision).data)

    @decorators.action(detail=True, methods=["get"], url_path=r"completion-evidence/(?P<submission_id>[0-9a-fA-F-]+)")
    def completion_evidence(self, request, pk=None, submission_id=None):
        submission = get_object_or_404(
            self.get_object().completion_submissions.select_related("attachment"), pk=submission_id,
        )
        if not submission.attachment:
            raise Http404
        return attachment_download(submission.attachment)

    @decorators.action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        entries = ActivityHistory.objects.filter(
            entity_type="GovernanceDecision", entity_id=str(self.get_object().pk),
        ).select_related("actor").order_by("-created_at", "-pk")
        page = self.paginate_queryset(entries)
        if page is not None:
            return self.get_paginated_response(ActivityHistorySerializer(page, many=True).data)
        return response.Response(ActivityHistorySerializer(entries, many=True).data)

