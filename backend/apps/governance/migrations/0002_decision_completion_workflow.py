import uuid

import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def set_completed_progress(apps, schema_editor):
    decisions = apps.get_model("governance", "GovernanceDecision")
    decisions.objects.using(schema_editor.connection.alias).filter(status="COMPLETED").update(progress_percentage=100)


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0001_initial"),
        ("governance", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="governancedecision", name="progress_percentage",
            field=models.PositiveSmallIntegerField(default=0, validators=[django.core.validators.MaxValueValidator(100)]),
        ),
        migrations.RunPython(set_completed_progress, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="governancedecision", name="status",
            field=models.CharField(choices=[
                ("PENDING", "Pending"), ("IN_PROGRESS", "In Progress"), ("COMPLETED", "Completed"),
                ("OVERDUE", "Overdue"), ("CANCELLED", "Cancelled"), ("PENDING_VERIFICATION", "Pending Verification"),
            ], db_index=True, default="PENDING", max_length=20),
        ),
        migrations.CreateModel(
            name="GovernanceCompletionSubmission",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("remarks", models.TextField(blank=True)),
                ("status", models.CharField(choices=[
                    ("PENDING", "Pending Verification"), ("VERIFIED", "Verified"), ("RETURNED", "Returned for Revision"),
                ], default="PENDING", max_length=20)),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("review_remarks", models.TextField(blank=True)),
                ("attachment", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                                                 to="core.attachment")),
                ("decision", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                                related_name="completion_submissions", to="governance.governancedecision")),
                ("reviewed_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                                                  related_name="governance_completion_reviews", to=settings.AUTH_USER_MODEL)),
                ("submitted_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                                   related_name="governance_completion_submissions", to=settings.AUTH_USER_MODEL)),
            ],
            options={"constraints": [
                models.UniqueConstraint(fields=("decision",), condition=models.Q(status="PENDING"),
                                        name="unique_pending_governance_completion"),
            ]},
        ),
    ]
