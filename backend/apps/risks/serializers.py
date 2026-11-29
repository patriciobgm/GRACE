from django.utils import timezone
from rest_framework import serializers
from .access import can_manage_risk, can_update_mitigation
from .models import RiskCategory,Risk,RiskMitigationAction,RiskIndicator
from .services import assess_risk,calculate_risk_score,determine_risk_level,update_kri_status
class RiskCategorySerializer(serializers.ModelSerializer):
    class Meta: model=RiskCategory; fields="__all__"
class RiskSerializer(serializers.ModelSerializer):
    category_name=serializers.CharField(source="category.name",read_only=True); office_name=serializers.CharField(source="office.name",read_only=True); owner_name=serializers.CharField(source="risk_owner.get_full_name",read_only=True)
    can_manage_mitigations = serializers.SerializerMethodField()

    def get_can_manage_mitigations(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and can_manage_risk(request.user, obj)
                    and obj.status != Risk.Status.CLOSED)

    class Meta: model=Risk; fields="__all__"; read_only_fields=["inherent_risk_score","inherent_risk_level","residual_risk_score","residual_risk_level","created_by"]
    def create(self,data):
        data["inherent_risk_score"]=calculate_risk_score(data["likelihood"],data["impact"])
        data["inherent_risk_level"]=determine_risk_level(data["inherent_risk_score"])
        data["residual_risk_score"]=calculate_risk_score(data["residual_likelihood"],data["residual_impact"])
        data["residual_risk_level"]=determine_risk_level(data["residual_risk_score"])
        return Risk.objects.create(**data)
    def update(self,instance,data):
        for k,v in data.items(): setattr(instance,k,v)
        return assess_risk(instance)
class RiskMitigationSerializer(serializers.ModelSerializer):
    responsible_user_name = serializers.SerializerMethodField()
    risk_code = serializers.CharField(source="risk.risk_code", read_only=True)
    overdue = serializers.SerializerMethodField()
    can_update_progress = serializers.SerializerMethodField()
    can_cancel = serializers.SerializerMethodField()

    class Meta:
        model = RiskMitigationAction
        fields = "__all__"
        read_only_fields = [field.name for field in RiskMitigationAction._meta.fields]

    def get_responsible_user_name(self, obj):
        return obj.responsible_user.get_full_name() or obj.responsible_user.username

    def get_overdue(self, obj):
        return obj.status not in obj.TERMINAL_STATUSES and obj.target_date < timezone.localdate()

    def get_can_update_progress(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and obj.status not in obj.TERMINAL_STATUSES
                    and can_update_mitigation(request.user, obj))

    def get_can_cancel(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and obj.status not in obj.TERMINAL_STATUSES
                    and can_manage_risk(request.user, obj.risk))


class AssignMitigationSerializer(serializers.Serializer):
    risk = serializers.UUIDField()
    responsible_user = serializers.UUIDField()
    responsible_office = serializers.UUIDField(required=False)
    target_date = serializers.DateField()
    action = serializers.CharField()


class MitigationProgressSerializer(serializers.Serializer):
    completion_percentage = serializers.IntegerField(min_value=0, max_value=100, required=False)
    remarks = serializers.CharField()
    status = serializers.ChoiceField(choices=RiskMitigationAction.Status.choices, required=False)

    def validate(self, data):
        unexpected = set(self.initial_data) - set(self.fields)
        if unexpected:
            raise serializers.ValidationError("Only progress, remarks, and cancellation can be updated.")
        if data.get("status") == RiskMitigationAction.Status.CANCELLED:
            if "completion_percentage" in data:
                raise serializers.ValidationError("Cancel the action separately from a progress update.")
            return data
        if "completion_percentage" not in data:
            if data.get("status") == RiskMitigationAction.Status.COMPLETED:
                data["completion_percentage"] = 100
            else:
                raise serializers.ValidationError({"completion_percentage": "Enter progress from 0 to 100."})
        expected = progress_status(data["completion_percentage"])
        if "status" in data and data["status"] != expected:
            raise serializers.ValidationError({"status": "Status must match the recorded progress."})
        data["status"] = expected
        return data


def progress_status(percentage):
    status = RiskMitigationAction.Status
    if percentage == 100:
        return status.COMPLETED
    return status.IN_PROGRESS if percentage else status.NOT_STARTED


class ResidualReassessmentSerializer(serializers.Serializer):
    residual_likelihood = serializers.IntegerField(min_value=1, max_value=5)
    residual_impact = serializers.IntegerField(min_value=1, max_value=5)
    remarks = serializers.CharField()
class RiskIndicatorSerializer(serializers.ModelSerializer):
    class Meta: model=RiskIndicator; fields="__all__"; read_only_fields=["status"]
    def create(self,data): return update_kri_status(RiskIndicator.objects.create(**data))
    def update(self,instance,data):
        for k,v in data.items(): setattr(instance,k,v)
        return update_kri_status(instance)

