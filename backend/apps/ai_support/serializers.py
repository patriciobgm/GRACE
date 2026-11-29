from rest_framework import serializers
from apps.accounts.permissions import AI_REVIEW_ROLES
from .models import AIAnalysis
class AIAnalysisSerializer(serializers.ModelSerializer):
    requested_by_name = serializers.SerializerMethodField()
    reviewed_by_name = serializers.SerializerMethodField()
    can_review = serializers.SerializerMethodField()

    def get_requested_by_name(self, obj):
        return obj.requested_by.get_full_name() or obj.requested_by.username

    def get_reviewed_by_name(self, obj):
        user = obj.reviewed_by
        return (user.get_full_name() or user.username) if user else None

    def get_can_review(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and request.user.role in AI_REVIEW_ROLES
                    and obj.human_review_status == AIAnalysis.ReviewStatus.PENDING_REVIEW)

    class Meta: model=AIAnalysis; fields="__all__"; read_only_fields=[f.name for f in AIAnalysis._meta.fields]
class GenerateAnalysisSerializer(serializers.Serializer):
    analysis_type=serializers.ChoiceField(choices=AIAnalysis.Type.choices)
    entity_id=serializers.UUIDField(required=False)
    def validate(self,data):
        if data["analysis_type"]!="EXECUTIVE_BRIEF" and not data.get("entity_id"): raise serializers.ValidationError({"entity_id":"Required for entity analysis."})
        if data["analysis_type"]=="EXECUTIVE_BRIEF" and data.get("entity_id"): raise serializers.ValidationError({"entity_id":"Executive briefs do not have a single source record."})
        return data
class ReviewAnalysisSerializer(serializers.Serializer):
    status=serializers.ChoiceField(choices=["ACCEPTED","ACCEPTED_WITH_MODIFICATION","REJECTED"])
    comments=serializers.CharField()
    final_management_note=serializers.CharField(source="final_note", required=False, allow_blank=True)

