from rest_framework import viewsets
from apps.compliance.access import visible_compliance_history
from apps.governance.access import visible_governance_history
from apps.monitoring.access import visible_alert_history
from apps.risks.access import visible_risk_history
from .models import AuditLog
from .serializers import AuditLogSerializer
class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    queryset=AuditLog.objects.select_related("user"); serializer_class=AuditLogSerializer
    filterset_fields=["action","entity_type","user"]; search_fields=["description","entity_id"]; ordering_fields=["timestamp","action"]

    def get_queryset(self):
        entries = visible_compliance_history(super().get_queryset(), self.request.user)
        entries = visible_alert_history(entries, self.request.user)
        entries = visible_governance_history(entries, self.request.user)
        return visible_risk_history(entries, self.request.user)

