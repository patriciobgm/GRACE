import { Box, Button, Card, CardContent, Grid, Stack, Typography } from '@mui/material';
import { ArrowForward, AutoAwesomeOutlined } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { PageHeader } from '../components/PageHeader';
import { StatusChip } from '../components/StatusChip';

type Dashboard = {
  governance: { objectives_at_risk: number };
  risk: { active_risks: number; critical_risks: number; overdue_mitigations: number; by_category: { category__name: string; count: number }[] };
  compliance: { overdue_obligations: number; due_within_30_days: number; critical_findings: number; overdue_corrective_actions: number };
  monitoring: { active_alerts: number; open_alerts: number; critical_alerts: number; recent_alerts: {
    id: string; title: string; severity: string; status: string; office__name: string | null; due_date: string | null;
  }[] };
  ai: { pending_human_review: number; can_access_executive_brief: boolean };
};

export default function DashboardPage() {
  const dashboard = useQuery({ queryKey: ['dashboard'], queryFn: async () => (await api.get<Dashboard>('/dashboard/')).data });
  const d = dashboard.data;
  const alertScope = '/monitoring/alerts?active=true';
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="Executive Dashboard" subtitle="Review active alerts, overdue work, and institutional risks."
      action={d?.ai.can_access_executive_brief && <Button component={Link} to="/ai/decision-support" variant="outlined"
        startIcon={<AutoAwesomeOutlined/>}>Generate Executive Brief</Button>}/>
    {dashboard.isPending && <Loading/>}
    {dashboard.isError && <ErrorState message="The dashboard could not be loaded." onRetry={() => void dashboard.refetch()}/>}
    {d && <DashboardContent data={d} alertScope={alertScope}/>}
  </Box>;
}

function DashboardContent({ data: d, alertScope }: { data: Dashboard; alertScope: string }) {
  const highlights = [
    { label: 'Active Monitoring Alerts', count: d.monitoring.active_alerts, link: alertScope, note: d.monitoring.open_alerts + ' open' },
    { label: 'Overdue Obligations', count: d.compliance.overdue_obligations, link: '/compliance/obligations?overdue=true', note: d.compliance.due_within_30_days + ' more due within 30 days' },
    { label: 'Active Institutional Risks', count: d.risk.active_risks, link: '/risks?active=true', note: d.risk.critical_risks + ' critical' },
    { label: 'Objectives at Risk', count: d.governance.objectives_at_risk, link: '/governance/objectives?status=AT_RISK' },
  ];
  const queue = [
    { label: 'Critical Alerts', count: d.monitoring.critical_alerts, link: alertScope + '&severity=CRITICAL' },
    { label: 'Critical Risks', count: d.risk.critical_risks, link: '/risks?active=true&inherent_risk_level=CRITICAL' },
    { label: 'Overdue Mitigations', count: d.risk.overdue_mitigations, link: '/risks/mitigations?overdue=true' },
    { label: 'Critical Findings', count: d.compliance.critical_findings, link: '/compliance/findings?active=true&severity=CRITICAL' },
    { label: 'Overdue Corrective Actions', count: d.compliance.overdue_corrective_actions, link: '/compliance/corrective-actions?overdue=true' },
    { label: 'Pending AI Review', count: d.ai.pending_human_review, link: '/ai/history?human_review_status=PENDING_REVIEW' },
  ];
  const categories = [...d.risk.by_category].sort((a, b) => b.count - a.count);
  const maxCategory = categories[0]?.count ?? 1;
  return <Grid container spacing={2}>
    {highlights.map(item => <Grid key={item.label} size={{ xs: 6, lg: 3 }}>
      <Card sx={{ height: '100%' }}><CardContent>
        <Typography component="h2" variant="body2" fontWeight={700}><Link to={item.link}>{item.label}</Link></Typography>
        <Typography variant="h3" sx={{ my: .5 }}>{item.count.toLocaleString()}</Typography>
        {item.note && <Typography variant="caption" color="text.secondary">{item.note}</Typography>}
      </CardContent></Card>
    </Grid>)}
    <Grid size={{ xs: 12, lg: 8 }}>
      <Card sx={{ height: '100%' }}><CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} alignItems={{ xs: 'flex-start', sm: 'center' }} justifyContent="space-between" sx={{ mb: 1.5 }}>
          <Typography component="h2" variant="h5">Active Monitoring Alerts</Typography>
          <Button component={Link} to={alertScope} endIcon={<ArrowForward/>}>View Active Alerts</Button>
        </Stack>
        {d.monitoring.recent_alerts.length === 0 && <EmptyState message="There are no active monitoring alerts in your scope."/>}
        <Box component="ul" sx={{ p: 0, m: 0, listStyle: 'none' }}>
          {d.monitoring.recent_alerts.map(alert => <Box component="li" key={alert.id} sx={{ borderTop: 1, borderColor: 'divider', py: 1.5 }}>
            <Stack gap={1} direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }}>
              <Box>
                <Typography fontWeight={700}><Link to={'/monitoring/alerts/' + alert.id}
                  state={{ back: '/dashboard', backLabel: 'Back to Dashboard' }}>{alert.title}</Link></Typography>
                <Typography variant="body2" color="text.secondary">
                  {alert.office__name || 'Unassigned Office'}{alert.due_date && ' · Due ' + alert.due_date}
                </Typography>
              </Box>
              <Stack direction="row" gap={.75} flexWrap="wrap"><StatusChip value={alert.severity}/><StatusChip value={alert.status}/></Stack>
            </Stack>
          </Box>)}
        </Box>
      </CardContent></Card>
    </Grid>
    <Grid size={{ xs: 12, lg: 4 }}>
      <Card sx={{ height: '100%' }}><CardContent>
        <Typography component="h2" variant="h5" sx={{ mb: 1.5 }}>Attention Queue</Typography>
        <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {queue.map(item => <Stack component="li" key={item.label} direction="row" gap={1.5} alignItems="center"
            justifyContent="space-between" sx={{ py: 1.25, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2" fontWeight={650}><Link to={item.link}>{item.label}</Link></Typography>
            <Typography fontWeight={750}>{item.count.toLocaleString()}</Typography>
          </Stack>)}
        </Box>
      </CardContent></Card>
    </Grid>
    <Grid size={12}>
      <Card><CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'flex-start', sm: 'center' }} justifyContent="space-between">
          <Typography component="h2" variant="h5">Active Risks by Category</Typography>
          <Button component={Link} to="/risks/heat-map?active=true" endIcon={<ArrowForward/>}>View Risk Heat Map</Button>
        </Stack>
        {categories.length ? <Stack component="ul" spacing={1.5} sx={{ listStyle: 'none', p: 0, mb: 0 }}>
          {categories.map(category => <Box component="li" key={category.category__name}>
            <Stack direction="row" justifyContent="space-between" gap={1}>
              <Typography variant="body2">{category.category__name}</Typography>
              <Typography variant="body2" fontWeight={700}>{category.count}</Typography>
            </Stack>
            <Box aria-hidden="true" sx={{ bgcolor: 'primary.light', borderRadius: 1, mt: .5 }}>
              <Box sx={{ width: (category.count / maxCategory * 100) + '%', height: 6, bgcolor: '#139101', borderRadius: 1 }}/>
            </Box>
          </Box>)}
        </Stack> : <EmptyState message="There are no active risks in your scope."/>}
      </CardContent></Card>
    </Grid>
  </Grid>;
}
