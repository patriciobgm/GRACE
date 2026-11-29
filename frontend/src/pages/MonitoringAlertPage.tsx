import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';

type MonitoringAlert = {
  title: string;
  description: string;
  status: string;
  severity: string;
  office_name: string | null;
  due_date: string | null;
  generated_at: string;
  acknowledged_by_name: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  related_entity_type: string;
  related_entity_id: string;
  can_acknowledge: boolean;
};
type Activity = { id: string; action: string; description: string; actor_name: string | null; created_at: string };
type MonitoringResult = { created_alerts: number; resolved_alerts: number };

export function RunMonitoring() {
  const { user } = useAuth();
  const cache = useQueryClient();
  const run = useMutation({
    mutationFn: async () => (await api.post<MonitoringResult>('/monitoring/run/')).data,
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['/monitoring/alerts/'] }),
        cache.invalidateQueries({ queryKey: ['monitoring-alert'] }),
        cache.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
  });
  if (user?.role !== 'GRC_ADMIN') return null;
  return <Stack spacing={1} alignItems={{ sm: 'flex-end' }}>
    <Button variant="outlined" disabled={run.isPending} onClick={() => run.mutate()}>
      {run.isPending ? 'Running Monitoring…' : 'Run Monitoring'}
    </Button>
    {run.data && <Typography role="status" variant="body2">
      New: {run.data.created_alerts} · Resolved: {run.data.resolved_alerts}
    </Typography>}
    {run.isError && <Alert severity="error">Monitoring could not be completed.</Alert>}
  </Stack>;
}

export default function MonitoringAlertPage() {
  const { id } = useParams();
  const location = useLocation();
  const returnToAlert = { back: location.pathname + location.search, backLabel: 'Back to Alert' };
  const url = `/monitoring/alerts/${id}/`;
  const key = ['monitoring-alert', id];
  const cache = useQueryClient();
  const alert = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<MonitoringAlert>(url)).data,
  });
  const history = useQuery({
    queryKey: [...key, 'activity'],
    enabled: alert.isSuccess,
    queryFn: async () => (await api.get<Activity[]>(`${url}activity/`)).data,
  });
  const acknowledge = useMutation({
    mutationFn: async () => (await api.patch<MonitoringAlert>(url, { status: 'ACKNOWLEDGED' })).data,
    onSuccess: data => cache.setQueryData(key, data),
    onSettled: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: key }),
        cache.invalidateQueries({ queryKey: ['/monitoring/alerts/'] }),
        cache.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
  });
  if (alert.isPending) return <Loading/>;
  const back = <BackLink fallback="/monitoring/alerts" label="Back to Alerts"/>;
  if (alert.isError) return <Box sx={{ p: 3 }}><ErrorState message="This alert could not be opened." onRetry={() => void alert.refetch()}/>{back}</Box>;

  const record = alert.data;
  const events = history.data ?? [];
  const hasEvent = (action: string) => events.some(event => event.action === action);
  const displayTime = (value: string) => new Date(value).toLocaleString();
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={record.title} subtitle={record.description} action={back}/>
    <Stack spacing={2}>
      <Card><CardContent><Stack spacing={1.5}>
        <Typography component="h2" variant="h5">Alert Details</Typography>
        <Stack direction="row" spacing={1}>
          <StatusChip value={record.severity}/>
          <StatusChip value={record.status}/>
        </Stack>
        <Typography variant="body2">Responsible Office: {record.office_name || 'Unassigned'}</Typography>
        {record.due_date && <Typography variant="body2">Due Date: {record.due_date}</Typography>}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          {record.related_entity_type === 'ComplianceObligation' && <Button component={Link} variant="outlined" state={returnToAlert}
            to={`/compliance/obligations/${record.related_entity_id}`}>Open Source Obligation</Button>}
          {record.related_entity_type === 'RiskMitigationAction' && <Button component={Link} variant="outlined" state={returnToAlert}
            to={`/risks/mitigations/${record.related_entity_id}`}>Open Mitigation Action</Button>}
          {record.related_entity_type === 'GovernanceDecision' && <Button component={Link} variant="outlined" state={returnToAlert}
            to={`/governance/decisions/${record.related_entity_id}`}>Open Governance Decision</Button>}
          {record.related_entity_type === 'GovernanceKPI' && <Button component={Link} variant="outlined" state={returnToAlert}
            to={`/governance/kpis/${record.related_entity_id}${record.due_date ? `?period=${record.due_date}` : ''}`}>Open KPI and Reporting Period</Button>}
          {record.related_entity_type === 'CorrectiveAction' && <Button component={Link} variant="outlined" state={returnToAlert}
            to={`/compliance/corrective-actions/${record.related_entity_id}`}>Open Corrective Action</Button>}
          {record.related_entity_type === 'Risk' && <Button component={Link} variant="outlined" state={returnToAlert}
            to={`/risks/${record.related_entity_id}`}>Open Source Risk</Button>}
          {record.can_acknowledge && <Button variant="contained" disabled={acknowledge.isPending}
            onClick={() => acknowledge.mutate()}>Acknowledge Alert</Button>}
        </Stack>
        {acknowledge.isError && <Alert severity="error">The alert could not be acknowledged. Review its current status.</Alert>}
      </Stack></CardContent></Card>
      <Card><CardContent><Stack spacing={1.5}>
        <Typography component="h2" variant="h5">Alert History</Typography>
        {history.isPending && <Loading/>}
        {history.isError && <ErrorState message="Alert history could not be loaded." onRetry={() => void history.refetch()}/>}
        {history.isSuccess && <>
          {!hasEvent('ALERT_RAISED') && <Typography>Raised · {displayTime(record.generated_at)}</Typography>}
          {record.acknowledged_at && !hasEvent('ALERT_ACKNOWLEDGED') && <Typography>
            Acknowledged by {record.acknowledged_by_name || 'Unknown User'} · {displayTime(record.acknowledged_at)}
          </Typography>}
          {events.map(event => <Box key={event.id}>
            <Typography>{event.description}</Typography>
            <Typography variant="caption" color="text.secondary">
              {event.actor_name || 'System'} · {displayTime(event.created_at)}
            </Typography>
          </Box>)}
          {record.resolved_at && !hasEvent('ALERT_RESOLVED') && <Typography>
            Resolved · {displayTime(record.resolved_at)}
          </Typography>}
        </>}
      </Stack></CardContent></Card>
    </Stack>
  </Box>;
}
