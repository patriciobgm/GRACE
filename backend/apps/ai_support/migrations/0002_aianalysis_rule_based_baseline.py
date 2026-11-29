from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("ai_support", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="aianalysis",
            name="rule_based_baseline",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
