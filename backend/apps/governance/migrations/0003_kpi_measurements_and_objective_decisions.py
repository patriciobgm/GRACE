import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("governance", "0002_decision_completion_workflow"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="governancedecision", name="strategic_objective",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT,
                                    related_name="decisions", to="governance.strategicobjective"),
        ),
        migrations.CreateModel(
            name="GovernanceKPIMeasurement",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("period_end", models.DateField()),
                ("value", models.DecimalField(decimal_places=2, max_digits=14)),
                ("source_reference", models.CharField(max_length=255)),
                ("notes", models.TextField(blank=True)),
                ("assessment", models.JSONField()),
                ("kpi", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                          related_name="measurements", to="governance.governancekpi")),
                ("recorded_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                                  related_name="governance_kpi_measurements", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ["-period_end", "-pk"],
                "constraints": [models.UniqueConstraint(fields=("kpi", "period_end"), name="unique_governance_kpi_period")],
            },
        ),
    ]
