from rest_framework import serializers

from .access import can_acknowledge_alert
from .models import MonitoringAlert


class MonitoringAlertSerializer(serializers.ModelSerializer):
    office_name = serializers.CharField(source="office.name", read_only=True, default=None)
    acknowledged_by_name = serializers.SerializerMethodField()
    can_acknowledge = serializers.SerializerMethodField()

    class Meta:
        model = MonitoringAlert
        fields = "__all__"
        read_only_fields = [field.name for field in MonitoringAlert._meta.fields]

    def get_acknowledged_by_name(self, alert):
        user = alert.acknowledged_by
        return (user.get_full_name() or user.username) if user else None

    def get_can_acknowledge(self, alert):
        return alert.status == MonitoringAlert.Status.OPEN and can_acknowledge_alert(self.context["request"].user)


class AcknowledgeAlertSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=[MonitoringAlert.Status.ACKNOWLEDGED])
