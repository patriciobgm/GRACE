from datetime import timedelta
from django.db.models import Count
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from apps.ai_support.models import AIAnalysis
from apps.ai_support.access import can_access_executive_brief, visible_analyses
from apps.compliance.models import ComplianceObligation,ComplianceFinding,CorrectiveAction
from apps.governance.models import StrategicObjective,GovernanceKPI,GovernanceDecision
from apps.governance.access import visible_decisions, visible_objectives
from apps.governance.services import measured_active_kpis
from apps.monitoring.models import MonitoringAlert
from apps.monitoring.access import visible_alerts
from apps.monitoring.rules import MONITORED_OBLIGATION_STATUSES
from apps.risks.models import Risk,RiskMitigationAction

class DashboardView(APIView):
    @extend_schema(responses=serializers.DictField())
    def get(self,request):
        today=timezone.localdate(); active_risks=Risk.objects.exclude(status="CLOSED")
        monitored_obligations = ComplianceObligation.objects.filter(status__in=MONITORED_OBLIGATION_STATUSES)
        active_alerts = visible_alerts(MonitoringAlert.objects.all(), request.user).filter(
            status__in=MonitoringAlert.ACTIVE_STATUSES,
        )
        analyses = visible_analyses(AIAnalysis.objects.all(), request.user).order_by("-requested_at", "-pk")
        decisions = visible_decisions(GovernanceDecision.objects.all(), request.user)
        objectives = visible_objectives(StrategicObjective.objects.all(), request.user)
        kpis = measured_active_kpis(GovernanceKPI.objects.filter(strategic_objective__in=objectives))
        heat={(x["likelihood"],x["impact"]):x["count"] for x in active_risks.values("likelihood","impact").annotate(count=Count("id"))}
        data={
          "governance":{"active_objectives":objectives.filter(status="ACTIVE").count(),"objectives_at_risk":objectives.filter(status="AT_RISK").count(),"overdue_decisions":decisions.filter(deadline__lt=today).exclude(status__in=GovernanceDecision.TERMINAL_STATUSES).count(),"kpi_status":list(kpis.values("status").annotate(count=Count("id")))},
          "risk":{"active_risks":active_risks.count(),"critical_risks":active_risks.filter(inherent_risk_level="CRITICAL").count(),"high_risks":active_risks.filter(inherent_risk_level="HIGH").count(),"overdue_mitigations":RiskMitigationAction.objects.filter(target_date__lt=today).exclude(status__in=["COMPLETED","CANCELLED"]).count(),"heat_map":[{"likelihood":l,"impact":i,"count":heat.get((l,i),0)} for l in range(1,6) for i in range(1,6)],"by_category":list(active_risks.values("category__name").annotate(count=Count("id"))),"by_office":list(active_risks.values("office__name").annotate(count=Count("id")))},
          "compliance":{"active_obligations":ComplianceObligation.objects.filter(status="ACTIVE").count(),"due_within_30_days":monitored_obligations.filter(due_date__range=(today,today+timedelta(days=30))).count(),"overdue_obligations":monitored_obligations.filter(due_date__lt=today).count(),"open_findings":ComplianceFinding.objects.exclude(status="CLOSED").count(),"critical_findings":ComplianceFinding.objects.exclude(status="CLOSED").filter(severity="CRITICAL").count(),"overdue_corrective_actions":CorrectiveAction.objects.filter(target_date__lt=today).exclude(status__in=["COMPLETED","CANCELLED"]).count()},
          "monitoring":{"open_alerts":active_alerts.filter(status=MonitoringAlert.Status.OPEN).count(),"active_alerts":active_alerts.count(),"critical_alerts":active_alerts.filter(severity=MonitoringAlert.Severity.CRITICAL).count(),"recent_alerts":list(active_alerts.order_by("-generated_at","-pk").values("id","severity","title","generated_at")[:5])},
          "ai":{"recent_analyses":list(analyses.values("id","analysis_type","human_review_status","requested_at")[:5]),"pending_human_review":analyses.filter(human_review_status="PENDING_REVIEW").count(),"can_access_executive_brief":can_access_executive_brief(request.user)}}
        return Response(data)

