from django.db import transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import decorators, mixins, permissions, response, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError
from apps.core.models import ActivityHistory, Attachment
from apps.core.serializers import ActivityHistorySerializer
from apps.core.services import record_activity
from apps.core.views import attachment_download
from .access import REVIEW_ROLES, can_review_evidence, can_submit_evidence, visible_obligations
from .models import ComplianceObligation,ComplianceEvidence,ComplianceFinding,CorrectiveAction
from .serializers import ComplianceObligationSerializer,ComplianceEvidenceSerializer,ComplianceFindingSerializer,CorrectiveActionSerializer,EvidenceReviewSerializer


class ComplianceRecordPermission(permissions.IsAuthenticated):
    def has_permission(self, request, view):
        return super().has_permission(request, view) and (
            request.method in permissions.SAFE_METHODS or request.user.role in REVIEW_ROLES
        )


class TrackedViewSet(viewsets.ModelViewSet):
    permission_classes = [ComplianceRecordPermission]

    @transaction.atomic
    def perform_create(self,serializer):
        field_names=[f.name for f in serializer.Meta.model._meta.fields]; kwargs={}
        if "created_by" in field_names: kwargs["created_by"]=self.request.user
        if "identified_by" in field_names: kwargs["identified_by"]=self.request.user
        obj=serializer.save(**kwargs); record_activity(actor=self.request.user,instance=obj,action="CREATE",description=f"Created {obj.__class__.__name__}",request=self.request)
    @transaction.atomic
    def perform_update(self,serializer):
        obj=serializer.save(); record_activity(actor=self.request.user,instance=obj,action="UPDATE",description=f"Updated {obj.__class__.__name__}",request=self.request)

    @transaction.atomic
    def perform_destroy(self, instance):
        record_activity(actor=self.request.user, instance=instance, action="DELETE",
                        description=f"Deleted {instance.__class__.__name__}", request=self.request)
        super().perform_destroy(instance)


class ComplianceObligationViewSet(TrackedViewSet):
    queryset=ComplianceObligation.objects.select_related("responsible_office","responsible_person","created_by"); serializer_class=ComplianceObligationSerializer
    filterset_fields=["source_type","responsible_office","responsible_person","status","risk_level"]; search_fields=["obligation_code","title","description","source_reference","requirements"]; ordering_fields=["due_date","risk_level","created_at"]

    def get_queryset(self):
        obligations = visible_obligations(super().get_queryset(), self.request.user)
        if self.request.query_params.get("overdue") == "true":
            obligations = obligations.filter(
                status__in=ComplianceObligation.MONITORED_STATUSES, due_date__lt=timezone.localdate(),
            )
        return obligations.order_by("due_date", "obligation_code")

    @transaction.atomic
    def perform_destroy(self, instance):
        obligation = get_object_or_404(ComplianceObligation.objects.select_for_update(), pk=instance.pk)
        if obligation.evidence.exists():
            raise ValidationError("An obligation with evidence cannot be deleted. Cancel it to retain its history.")
        super().perform_destroy(obligation)

    @decorators.action(detail=True, methods=["get"])
    def activity(self, request, pk=None):
        obligation = self.get_object()
        evidence_ids = [str(pk) for pk in obligation.evidence.values_list("pk", flat=True)]
        entries = (ActivityHistory.objects.filter(entity_type="ComplianceObligation", entity_id=str(obligation.pk))
                   | ActivityHistory.objects.filter(entity_type="ComplianceEvidence", entity_id__in=evidence_ids))
        entries = entries.select_related("actor").order_by("-created_at", "-pk")
        page = self.paginate_queryset(entries)
        if page is not None:
            return self.get_paginated_response(ActivityHistorySerializer(page, many=True).data)
        return response.Response(ActivityHistorySerializer(entries, many=True).data)


class ComplianceEvidenceViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    queryset=ComplianceEvidence.objects.select_related("obligation","submitted_by","reviewed_by","attachment"); serializer_class=ComplianceEvidenceSerializer
    filterset_fields=["obligation","review_status","submitted_by"]; search_fields=["title","description","review_remarks"]; ordering_fields=["submitted_at","reviewed_at"]

    def get_queryset(self):
        obligations = visible_obligations(ComplianceObligation.objects.all(), self.request.user)
        return super().get_queryset().filter(obligation__in=obligations).order_by("-submitted_at", "-pk")

    @transaction.atomic
    def perform_create(self, serializer):
        obligation = get_object_or_404(
            ComplianceObligation.objects.select_for_update(), pk=serializer.validated_data["obligation"].pk
        )
        if not can_submit_evidence(self.request.user, obligation):
            raise PermissionDenied("You cannot submit evidence for this obligation.")
        attachment = serializer.validated_data.get("attachment")
        if attachment:
            Attachment.objects.select_for_update().get(pk=attachment.pk)
            if ComplianceEvidence.objects.filter(attachment=attachment).exclude(obligation=obligation).exists():
                raise ValidationError({"attachment": "This attachment is linked to another obligation."})
        evidence = serializer.save(obligation=obligation, submitted_by=self.request.user)
        record_activity(actor=self.request.user, instance=evidence, action="EVIDENCE_SUBMITTED",
                        description=f"Submitted evidence: {evidence.title}", request=self.request)

    @decorators.action(detail=True, methods=["post"])
    @transaction.atomic
    def review(self, request, pk=None):
        visible = self.get_object()
        evidence = get_object_or_404(ComplianceEvidence.objects.select_for_update(), pk=visible.pk)
        if not can_review_evidence(request.user, evidence):
            raise PermissionDenied("You cannot review this evidence.")
        if evidence.review_status != ComplianceEvidence.ReviewStatus.PENDING_REVIEW:
            raise ValidationError("This evidence has already been reviewed.")
        review = EvidenceReviewSerializer(data=request.data)
        review.is_valid(raise_exception=True)
        evidence.review_status = review.validated_data["review_status"]
        evidence.review_remarks = review.validated_data.get("review_remarks", "")
        evidence.reviewed_by = request.user
        evidence.reviewed_at = timezone.now()
        evidence.save()
        record_activity(actor=request.user, instance=evidence, action="EVIDENCE_REVIEWED",
                        description=f"Reviewed evidence: {evidence.title} ({evidence.get_review_status_display()})",
                        changes={"before": {"review_status": ComplianceEvidence.ReviewStatus.PENDING_REVIEW},
                                 "after": {"review_status": evidence.review_status}},
                        request=request)
        return response.Response(self.get_serializer(evidence).data)

    @decorators.action(detail=True, methods=["get"])
    def download(self, request, pk=None):
        evidence = self.get_object()
        if not evidence.attachment:
            raise Http404
        return attachment_download(evidence.attachment)


class ComplianceFindingViewSet(TrackedViewSet):
    queryset=ComplianceFinding.objects.select_related("obligation","identified_by","responsible_office"); serializer_class=ComplianceFindingSerializer
    filterset_fields=["obligation","severity","status","responsible_office"]; search_fields=["finding_number","description"]; ordering_fields=["due_date","date_identified","severity"]

    def get_queryset(self):
        obligations = visible_obligations(ComplianceObligation.objects.all(), self.request.user)
        findings = super().get_queryset().filter(obligation__in=obligations)
        if self.request.query_params.get("active") == "true":
            findings = findings.exclude(status=ComplianceFinding.Status.CLOSED)
        return findings.order_by("due_date", "finding_number")


class CorrectiveActionViewSet(TrackedViewSet):
    queryset=CorrectiveAction.objects.select_related("finding","assigned_to","responsible_office"); serializer_class=CorrectiveActionSerializer
    filterset_fields=["finding","assigned_to","responsible_office","status"]; search_fields=["action","remarks"]; ordering_fields=["target_date","progress_percentage"]

    def get_queryset(self):
        obligations = visible_obligations(ComplianceObligation.objects.all(), self.request.user)
        actions = super().get_queryset().filter(finding__obligation__in=obligations)
        if self.request.query_params.get("overdue") == "true":
            actions = actions.filter(target_date__lt=timezone.localdate()).exclude(
                status__in=CorrectiveAction.TERMINAL_STATUSES,
            )
        return actions.order_by("target_date", "pk")

