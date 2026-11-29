from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import decorators, response, status, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError
from apps.accounts.models import User
from apps.accounts.permissions import IsGRCManagerOrReadOnly
from apps.core.models import ActivityHistory
from apps.core.serializers import ActivityHistorySerializer
from apps.core.services import record_activity
from .access import assignable_users, can_manage_risk, can_update_mitigation, risk_history, visible_mitigations, visible_risks
from .models import RiskCategory,Risk,RiskMitigationAction,RiskIndicator
from .serializers import (
    AssignMitigationSerializer, MitigationProgressSerializer, ResidualReassessmentSerializer,
    RiskCategorySerializer, RiskIndicatorSerializer, RiskMitigationSerializer, RiskSerializer,
)
from .services import assess_risk


def residual_state(risk):
    return {
        "likelihood": risk.residual_likelihood, "impact": risk.residual_impact,
        "score": risk.residual_risk_score, "level": risk.residual_risk_level,
    }


def require_risk_manager(user, risk):
    if not can_manage_risk(user, risk):
        raise PermissionDenied("Only the assigned risk owner or a GRC administrator can manage this risk.")


class RiskCategoryViewSet(viewsets.ModelViewSet):
    queryset=RiskCategory.objects.all(); serializer_class=RiskCategorySerializer; permission_classes=[IsGRCManagerOrReadOnly]; search_fields=["name","description"]; filterset_fields=["is_active"]
class RiskViewSet(viewsets.ModelViewSet):
    queryset=Risk.objects.none()
    serializer_class=RiskSerializer; filterset_fields=["office","category","status","inherent_risk_level","date_identified","likelihood","impact"]; search_fields=["risk_code","title","description","cause","potential_impact"]; ordering_fields=["risk_code","date_identified","review_date","inherent_risk_score","created_at"]
    def get_queryset(self):
        qs=Risk.objects.select_related("category","office","risk_owner","created_by")
        if getattr(self,"swagger_fake_view",False): return qs.none()
        risks = visible_risks(qs, self.request.user)
        if self.request.query_params.get("active") == "true":
            risks = risks.exclude(status=Risk.Status.CLOSED)
        return risks.order_by("risk_code")
    @transaction.atomic
    def perform_create(self,serializer):
        obj=serializer.save(created_by=self.request.user); record_activity(actor=self.request.user,instance=obj,action="RISK_CREATED",description=f"Created {obj.risk_code} with score {obj.inherent_risk_score} ({obj.inherent_risk_level})",request=self.request)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        visible = self.get_object()
        instance = get_object_or_404(visible_risks(Risk.objects.select_for_update(), request.user), pk=visible.pk)
        require_risk_manager(request.user, instance)
        serializer = self.get_serializer(instance, data=request.data, partial=kwargs.get("partial", False))
        serializer.is_valid(raise_exception=True)
        for field in ("residual_likelihood", "residual_impact"):
            if serializer.validated_data.get(field, getattr(instance, field)) != getattr(instance, field):
                raise ValidationError({field: "Use Residual Risk Reassessment to record the reason for a change."})
        if request.user.role != User.Role.GRC_ADMIN:
            for field in ("office", "risk_owner"):
                if serializer.validated_data.get(field, getattr(instance, field)) != getattr(instance, field):
                    raise PermissionDenied("Only a GRC administrator can change the risk owner or office.")
        before = {"score": instance.inherent_risk_score, "level": instance.inherent_risk_level}
        risk = serializer.save()
        record_activity(actor=request.user, instance=risk, action="RISK_UPDATED", description=f"Updated {risk.risk_code}",
                        changes={"before": before, "after": {"score": risk.inherent_risk_score, "level": risk.inherent_risk_level}},
                        request=request)
        return response.Response(serializer.data)

    @transaction.atomic
    def perform_destroy(self, instance):
        if self.request.user.role != User.Role.GRC_ADMIN:
            raise PermissionDenied("Only a GRC administrator can delete a risk.")
        risk = get_object_or_404(Risk.objects.select_for_update(), pk=instance.pk)
        if risk.mitigations.exists():
            raise ValidationError("A risk with mitigations cannot be deleted. Close it to retain its history.")
        risk.delete()

    @decorators.action(detail=True, methods=["get"], url_path="mitigation-assignees")
    def mitigation_assignees(self, request, pk=None):
        risk = self.get_object()
        require_risk_manager(request.user, risk)
        users = assignable_users(risk).order_by("first_name", "last_name", "username")
        return response.Response([{"id": user.pk, "name": user.get_full_name() or user.username} for user in users])

    @extend_schema(request=ResidualReassessmentSerializer, responses=RiskSerializer)
    @decorators.action(detail=True, methods=["post"], url_path="reassess-residual")
    @transaction.atomic
    def reassess_residual(self, request, pk=None):
        visible = self.get_object()
        risk = get_object_or_404(visible_risks(Risk.objects.select_for_update(), request.user), pk=visible.pk)
        require_risk_manager(request.user, risk)
        if risk.status == Risk.Status.CLOSED:
            raise ValidationError("A closed risk cannot be reassessed.")
        form = ResidualReassessmentSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        before = residual_state(risk)
        risk.residual_likelihood = form.validated_data["residual_likelihood"]
        risk.residual_impact = form.validated_data["residual_impact"]
        assess_risk(risk)
        after = residual_state(risk)
        record_activity(
            actor=request.user, instance=risk, action="RESIDUAL_RISK_REASSESSED",
            description=f"Residual risk reassessed: {before['score']} → {after['score']}.",
            changes={"before": before, "after": after, "remarks": form.validated_data["remarks"]}, request=request,
        )
        return response.Response(self.get_serializer(risk).data)

    @decorators.action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        entries = risk_history(ActivityHistory.objects.select_related("actor"), self.get_object())
        page = self.paginate_queryset(entries.order_by("-created_at", "-pk"))
        if page is not None:
            return self.get_paginated_response(ActivityHistorySerializer(page, many=True).data)
        return response.Response(ActivityHistorySerializer(entries, many=True).data)

    @decorators.action(detail=False,methods=["get"],url_path="heat-map")
    def heat_map(self,request):
        qs=self.filter_queryset(self.get_queryset()); grouped={(row["likelihood"],row["impact"]):row["count"] for row in qs.values("likelihood","impact").annotate(count=Count("id"))}
        cells=[{"likelihood":l,"impact":i,"score":l*i,"count":grouped.get((l,i),0)} for l in range(1,6) for i in range(1,6)]
        return response.Response({"matrix_size":5,"cells":cells,"total":qs.count(),"legend":[{"level":"LOW","min":1,"max":4},{"level":"MODERATE","min":5,"max":9},{"level":"HIGH","min":10,"max":16},{"level":"CRITICAL","min":17,"max":25}]})
class RiskMitigationViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = RiskMitigationAction.objects.select_related("risk", "responsible_user", "responsible_office").order_by("target_date", "pk")
    serializer_class = RiskMitigationSerializer
    filterset_fields=["risk","status","responsible_office","responsible_user"]; search_fields=["action","remarks"]; ordering_fields=["target_date","created_at"]

    def get_queryset(self):
        mitigations = visible_mitigations(super().get_queryset(), self.request.user)
        if self.request.query_params.get("overdue") == "true":
            mitigations = mitigations.filter(target_date__lt=timezone.localdate()).exclude(
                status__in=RiskMitigationAction.TERMINAL_STATUSES,
            )
        return mitigations

    @extend_schema(request=AssignMitigationSerializer, responses={201: RiskMitigationSerializer})
    @transaction.atomic
    def create(self, request):
        form = AssignMitigationSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        risk = get_object_or_404(visible_risks(Risk.objects.select_for_update(), request.user), pk=data["risk"])
        require_risk_manager(request.user, risk)
        if risk.status == Risk.Status.CLOSED:
            raise ValidationError("A closed risk cannot receive a new mitigation.")
        if data.get("responsible_office", risk.office_id) != risk.office_id:
            raise ValidationError({"responsible_office": "Use the risk's responsible office."})
        assignee = assignable_users(risk).filter(pk=data["responsible_user"]).first()
        if assignee is None:
            raise ValidationError({"responsible_user": "Select an eligible active user in the risk's office."})
        mitigation = RiskMitigationAction.objects.create(
            risk=risk, responsible_user=assignee, responsible_office_id=risk.office_id,
            target_date=data["target_date"], action=data["action"],
        )
        assignee_name = assignee.get_full_name() or assignee.username
        record_activity(
            actor=request.user, instance=mitigation, action="MITIGATION_ASSIGNED",
            description=f"Assigned mitigation: {mitigation.action}",
            changes={"after": {"assignee": assignee_name, "target_date": mitigation.target_date.isoformat()}},
            request=request,
        )
        return response.Response(self.get_serializer(mitigation).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=MitigationProgressSerializer, responses=RiskMitigationSerializer)
    @transaction.atomic
    def partial_update(self, request, pk=None):
        visible = self.get_object()
        mitigation = get_object_or_404(
            visible_mitigations(RiskMitigationAction.objects.select_for_update(), request.user), pk=visible.pk,
        )
        form = MitigationProgressSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        if data["status"] == RiskMitigationAction.Status.CANCELLED:
            require_risk_manager(request.user, mitigation.risk)
        elif not can_update_mitigation(request.user, mitigation):
            raise PermissionDenied("Only the assignee or a GRC administrator can update progress.")
        if mitigation.status in mitigation.TERMINAL_STATUSES:
            raise ValidationError("This mitigation has already been completed or cancelled.")
        before = {"status": mitigation.status, "progress": mitigation.completion_percentage}
        mitigation.status = data["status"]
        mitigation.completion_percentage = data.get("completion_percentage", mitigation.completion_percentage)
        mitigation.remarks = data["remarks"]
        if mitigation.status == RiskMitigationAction.Status.COMPLETED:
            mitigation.completed_at = timezone.now()
        mitigation.save(update_fields=["status", "completion_percentage", "remarks", "completed_at", "updated_at"])
        after = {"status": mitigation.status, "progress": mitigation.completion_percentage}
        if mitigation.status == RiskMitigationAction.Status.COMPLETED:
            action, description = "MITIGATION_COMPLETED", f"Completed mitigation: {mitigation.action}"
        elif mitigation.status == RiskMitigationAction.Status.CANCELLED:
            action, description = "MITIGATION_CANCELLED", f"Cancelled mitigation: {mitigation.action}"
        else:
            action = "MITIGATION_PROGRESS_UPDATED"
            description = f"Mitigation progress recorded at {after['progress']}%: {mitigation.action}"
        record_activity(actor=request.user, instance=mitigation, action=action, description=description,
                        changes={"before": before, "after": after, "remarks": mitigation.remarks}, request=request)
        return response.Response(self.get_serializer(mitigation).data)


class RiskIndicatorViewSet(viewsets.ModelViewSet):
    queryset=RiskIndicator.objects.select_related("risk"); serializer_class=RiskIndicatorSerializer
    filterset_fields=["risk","status"]; search_fields=["name","description"]; ordering_fields=["measurement_date","current_value"]

