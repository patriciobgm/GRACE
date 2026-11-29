from django.http import FileResponse, Http404
from rest_framework import decorators, mixins, viewsets
from apps.accounts.permissions import IsSystemAdministrator
from apps.compliance.access import visible_compliance_history
from apps.governance.access import visible_governance_history
from apps.monitoring.access import visible_alert_history
from apps.risks.access import visible_risk_history
from .models import ActivityHistory, Attachment, SystemSetting
from .serializers import ActivityHistorySerializer, AttachmentSerializer, SystemSettingSerializer
class AttachmentViewSet(mixins.CreateModelMixin,mixins.RetrieveModelMixin,viewsets.GenericViewSet):
    queryset=Attachment.objects.all(); serializer_class=AttachmentSerializer
    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return super().get_queryset().none()
        return super().get_queryset().filter(uploaded_by=self.request.user)

    @decorators.action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        return attachment_download(self.get_object())


def attachment_download(attachment):
    try:
        file = attachment.file.open("rb")
    except FileNotFoundError as exc:
        raise Http404 from exc
    return FileResponse(file, as_attachment=True, filename=attachment.original_filename,
                        content_type="application/octet-stream")


class ActivityHistoryViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class=ActivityHistorySerializer; filterset_fields=["entity_type","entity_id","action"]
    def get_queryset(self):
        entries = visible_compliance_history(ActivityHistory.objects.select_related("actor"), self.request.user)
        entries = visible_alert_history(entries, self.request.user)
        entries = visible_governance_history(entries, self.request.user)
        return visible_risk_history(entries, self.request.user)
class SystemSettingViewSet(viewsets.ModelViewSet):
    queryset=SystemSetting.objects.all(); serializer_class=SystemSettingSerializer; permission_classes=[IsSystemAdministrator]

