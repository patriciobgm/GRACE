from django.utils import timezone
from rest_framework import serializers
from apps.core.models import Attachment
from apps.core.serializers import AttachmentSerializer
from .access import can_review_evidence, can_submit_evidence, visible_obligations
from .models import ComplianceObligation,ComplianceEvidence,ComplianceFinding,CorrectiveAction
class ComplianceObligationSerializer(serializers.ModelSerializer):
    office_name=serializers.CharField(source="responsible_office.name",read_only=True)
    responsible_person_name = serializers.SerializerMethodField()
    can_submit_evidence = serializers.SerializerMethodField()

    def get_responsible_person_name(self, obj):
        return obj.responsible_person.get_full_name() or obj.responsible_person.username

    def get_can_submit_evidence(self, obj):
        return can_submit_evidence(self.context["request"].user, obj)

    class Meta: model=ComplianceObligation; fields="__all__"; read_only_fields=["created_by"]


class ComplianceEvidenceSerializer(serializers.ModelSerializer):
    file = serializers.FileField(write_only=True, required=False)
    attachment = serializers.PrimaryKeyRelatedField(queryset=Attachment.objects.none(), required=False, allow_null=True)
    filename = serializers.CharField(source="attachment.original_filename", read_only=True, default=None)
    submitted_by_name = serializers.SerializerMethodField()
    reviewed_by_name = serializers.SerializerMethodField()
    can_review = serializers.SerializerMethodField()

    class Meta:
        model = ComplianceEvidence
        fields = "__all__"
        read_only_fields = ["submitted_by", "submitted_at", "review_status", "review_remarks", "reviewed_by", "reviewed_at"]

    def get_fields(self):
        fields = super().get_fields()
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            fields["obligation"].queryset = visible_obligations(ComplianceObligation.objects.all(), request.user)
            fields["attachment"].queryset = Attachment.objects.filter(uploaded_by=request.user)
        else:
            fields["obligation"].queryset = ComplianceObligation.objects.none()
        return fields

    def get_submitted_by_name(self, obj):
        return obj.submitted_by.get_full_name() or obj.submitted_by.username

    def get_reviewed_by_name(self, obj):
        if obj.reviewed_by:
            return obj.reviewed_by.get_full_name() or obj.reviewed_by.username
        return None

    def get_can_review(self, obj):
        return obj.review_status == ComplianceEvidence.ReviewStatus.PENDING_REVIEW and can_review_evidence(
            self.context["request"].user, obj
        )

    def validate(self, data):
        if data.get("file") and data.get("attachment"):
            raise serializers.ValidationError("Provide either a file or an existing attachment.")
        return data

    def validate_file(self, file):
        return AttachmentSerializer().validate_file(file)

    def create(self, data):
        file = data.pop("file", None)
        if file:
            data["attachment"] = AttachmentSerializer(context=self.context).create({"file": file})
        return super().create(data)


class EvidenceReviewSerializer(serializers.Serializer):
    review_status = serializers.ChoiceField(choices=[
        ComplianceEvidence.ReviewStatus.ACCEPTED,
        ComplianceEvidence.ReviewStatus.REJECTED,
        ComplianceEvidence.ReviewStatus.NEEDS_REVISION,
    ])
    review_remarks = serializers.CharField(required=False, allow_blank=True)

    def validate(self, data):
        if data["review_status"] != ComplianceEvidence.ReviewStatus.ACCEPTED and not data.get("review_remarks"):
            raise serializers.ValidationError({"review_remarks": "Explain why the evidence was rejected or needs revision."})
        return data


class ComplianceFindingSerializer(serializers.ModelSerializer):
    office_name = serializers.CharField(source="responsible_office.name", read_only=True)
    identified_by_name = serializers.SerializerMethodField()

    def get_identified_by_name(self, obj):
        return obj.identified_by.get_full_name() or obj.identified_by.username


    class Meta: model=ComplianceFinding; fields="__all__"; read_only_fields=["identified_by","closed_by","closed_at"]
    def validate(self,data):
        status=data.get("status",getattr(self.instance,"status",None))
        if status=="CLOSED":
            if not data.get("closure_remarks",getattr(self.instance,"closure_remarks",None)): raise serializers.ValidationError("Closure remarks are required.")
            data.setdefault("closed_by",self.context["request"].user); data.setdefault("closed_at",timezone.now())
        return data
class CorrectiveActionSerializer(serializers.ModelSerializer):
    office_name = serializers.CharField(source="responsible_office.name", read_only=True)
    assigned_to_name = serializers.SerializerMethodField()

    def get_assigned_to_name(self, obj):
        return obj.assigned_to.get_full_name() or obj.assigned_to.username


    class Meta: model=CorrectiveAction; fields="__all__"
    def validate(self,data):
        if data.get("status",getattr(self.instance,"status",None))=="COMPLETED" and not data.get("completed_at",getattr(self.instance,"completed_at",None)): data["completed_at"]=timezone.now()
        return data

