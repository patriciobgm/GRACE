from django.core.management.base import BaseCommand
from apps.monitoring.services import reconcile_alerts
class Command(BaseCommand):
    help = "Evaluate deterministic GRACE monitoring rules"
    def handle(self, *args, **options):
        result = reconcile_alerts()
        self.stdout.write(self.style.SUCCESS(f"Created {result.created} new alert(s). Resolved {result.resolved} alert(s)."))

