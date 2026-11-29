from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import decorators, response, status, viewsets
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.accounts.permissions import CanReviewAI
from apps.compliance.access import visible_obligations
from apps.compliance.models import ComplianceObligation
from apps.risks.access import visible_risks
from apps.risks.models import Risk
from .access import can_access_executive_brief, visible_analyses
from .models import AIAnalysis
from .serializers import AIAnalysisSerializer, GenerateAnalysisSerializer, ReviewAnalysisSerializer
from .services import generate_analysis, review_analysis


class AIAnalysisViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = AIAnalysis.objects.select_related("requested_by", "reviewed_by").order_by("-requested_at", "-pk")
    serializer_class = AIAnalysisSerializer
    filterset_fields = ["analysis_type", "human_review_status", "requested_by", "related_entity_id"]
    ordering_fields = ["requested_at", "reviewed_at"]

    def get_queryset(self):
        return visible_analyses(super().get_queryset(), self.request.user)

    @extend_schema(request=GenerateAnalysisSerializer, responses={201: AIAnalysisSerializer})
    @decorators.action(detail=False, methods=["post"], url_path="generate")
    def generate(self, request):
        serializer = GenerateAnalysisSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        analysis_type = data["analysis_type"]
        entity = None
        if analysis_type == AIAnalysis.Type.RISK:
            entity = get_object_or_404(visible_risks(Risk.objects.all(), request.user), pk=data["entity_id"])
        elif analysis_type == AIAnalysis.Type.COMPLIANCE:
            entity = get_object_or_404(
                visible_obligations(ComplianceObligation.objects.all(), request.user), pk=data["entity_id"],
            )
        elif not can_access_executive_brief(request.user):
            raise PermissionDenied("Your role does not have access to institutional briefs.")
        try:
            result = generate_analysis(user=request.user, analysis_type=analysis_type, entity=entity, request=request)
        except RuntimeError:
            return response.Response({"detail": "The advisory provider is unavailable."},
                                     status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return response.Response(self.get_serializer(result).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=ReviewAnalysisSerializer, responses=AIAnalysisSerializer)
    @decorators.action(detail=True, methods=["post"], permission_classes=[CanReviewAI])
    def review(self, request, pk=None):
        serializer = ReviewAnalysisSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            obj = review_analysis(analysis=self.get_object(), reviewer=request.user,
                                  request=request, **serializer.validated_data)
        except ValueError as exc:
            raise ValidationError(str(exc)) from exc
        return response.Response(self.get_serializer(obj).data)
