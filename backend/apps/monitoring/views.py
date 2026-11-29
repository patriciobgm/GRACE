from django.db import transaction
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import decorators, response, serializers, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.permissions import IsGRCAdministrator
from apps.core.models import ActivityHistory
from apps.core.serializers import ActivityHistorySerializer
from apps.core.services import record_activity
from .access import can_acknowledge_alert, visible_alerts
from .models import MonitoringAlert
from .serializers import AcknowledgeAlertSerializer, MonitoringAlertSerializer
from .services import acknowledge_alert, reconcile_alerts


class MonitoringAlertViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = MonitoringAlert.objects.select_related("office", "acknowledged_by").order_by("-generated_at", "-pk")
    serializer_class = MonitoringAlertSerializer
    filterset_fields = ["status", "severity", "alert_type", "office", "related_entity_id"]
    search_fields = ["title", "description"]
    ordering_fields = ["generated_at", "severity", "due_date"]

    def get_queryset(self):
        alerts = visible_alerts(super().get_queryset(), self.request.user)
        if self.request.query_params.get("active") == "true":
            alerts = alerts.filter(status__in=MonitoringAlert.ACTIVE_STATUSES)
        return alerts

    @extend_schema(request=AcknowledgeAlertSerializer, responses=MonitoringAlertSerializer)
    @transaction.atomic
    def partial_update(self, request, pk=None):
        visible = self.get_object()
        if not can_acknowledge_alert(request.user):
            raise PermissionDenied("You cannot acknowledge this alert.")
        data = AcknowledgeAlertSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        alert = get_object_or_404(
            visible_alerts(MonitoringAlert.objects.select_for_update(), request.user), pk=visible.pk,
        )
        if alert.status == MonitoringAlert.Status.RESOLVED:
            raise ValidationError("This alert has already been resolved.")
        if alert.status == MonitoringAlert.Status.OPEN:
            acknowledge_alert(alert, actor=request.user, request=request)
        return response.Response(self.get_serializer(alert).data)

    @extend_schema(responses=ActivityHistorySerializer(many=True))
    @decorators.action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        alert = self.get_object()
        events = ActivityHistory.objects.filter(entity_type="MonitoringAlert", entity_id=str(alert.pk))
        events = events.select_related("actor").order_by("created_at", "pk")
        return response.Response(ActivityHistorySerializer(events, many=True).data)


class RunMonitoringViewSet(viewsets.ViewSet):
    permission_classes = [IsGRCAdministrator]
    serializer_class = serializers.Serializer

    def create(self, request):
        result = reconcile_alerts(actor=request.user, request=request)
        record_activity(
            actor=request.user, instance=request.user, action="MONITORING_RUN",
            description=f"Monitoring created {result.created} and resolved {result.resolved} alert(s).", request=request,
        )
        return response.Response({
            "created_alerts": result.created, "resolved_alerts": result.resolved,
            "message": "Deterministic monitoring completed.",
        })
