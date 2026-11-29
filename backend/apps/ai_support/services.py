import json

from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db import transaction
from django.utils import timezone

from apps.core.services import record_activity
from .models import AIAnalysis
from .providers import get_provider
from .snapshots import build_snapshot, rule_based_summary


def generate_analysis(*, user, analysis_type, entity=None, request=None):
    facts, sources = build_snapshot(analysis_type, entity, user)
    facts = json.loads(json.dumps(facts, cls=DjangoJSONEncoder))
    baseline = rule_based_summary(analysis_type, facts)
    provider = get_provider()
    output = provider.generate(analysis_type=analysis_type, facts=facts)
    model_name = "mock-advisory-v1" if provider.name == "mock" else settings.AI_MODEL
    with transaction.atomic():
        analysis = AIAnalysis.objects.create(
            analysis_type=analysis_type, related_entity_type=entity.__class__.__name__ if entity else "",
            related_entity_id=str(entity.pk) if entity else "", requested_by=user, input_snapshot=facts,
            provider=provider.name, model_name=model_name, generated_response=output,
            rule_based_baseline=baseline, evidence_references=sources,
        )
        record_activity(actor=user, instance=analysis, action="AI_ANALYSIS_GENERATED",
                        description=f"Generated {analysis.get_analysis_type_display()}", request=request)
    return analysis


@transaction.atomic
def review_analysis(*, analysis, reviewer, status, comments, final_note="", request=None):
    analysis = AIAnalysis.objects.select_for_update().get(pk=analysis.pk)
    decisions = AIAnalysis.ReviewStatus
    if analysis.human_review_status != decisions.PENDING_REVIEW:
        raise ValueError("This analysis has already been reviewed.")
    if status not in {decisions.ACCEPTED, decisions.ACCEPTED_WITH_MODIFICATION, decisions.REJECTED}:
        raise ValueError("Invalid review transition.")
    if not comments.strip():
        raise ValueError("A review reason is required.")
    if status == decisions.ACCEPTED_WITH_MODIFICATION and not final_note.strip():
        raise ValueError("A final management note is required.")
    analysis.human_review_status = status
    analysis.reviewed_by = reviewer
    analysis.reviewed_at = timezone.now()
    analysis.reviewer_comments = comments
    analysis.final_management_note = final_note
    analysis.save(update_fields=[
        "human_review_status", "reviewed_by", "reviewed_at", "reviewer_comments", "final_management_note", "updated_at",
    ])
    record_activity(
        actor=reviewer, instance=analysis, action="AI_ANALYSIS_REVIEWED",
        description=f"AI advisory {analysis.get_human_review_status_display().lower()}.",
        changes={"before": {"status": decisions.PENDING_REVIEW}, "after": {"status": status}}, request=request,
    )
    return analysis
