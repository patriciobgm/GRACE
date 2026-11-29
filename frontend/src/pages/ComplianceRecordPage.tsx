import { Box, Button, Card, CardContent, Pagination, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';

type Finding = {
  id: string; obligation: string; finding_number: string; description: string; severity: string; status: string;
  due_date: string; date_identified: string; office_name: string; identified_by_name: string; closure_remarks: string;
};
type CorrectiveAction = {
  id: string; finding: string; action: string; assigned_to_name: string; office_name: string; target_date: string;
  progress_percentage: number; status: string; remarks: string; completed_at: string | null;
};
type Activity = { id: string; description: string; actor_name: string | null; created_at: string };

export default function ComplianceRecordPage({ kind }: { kind: 'finding' | 'corrective-action' }) {
  const { id } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const actionPage = Math.max(1, Number(params.get('actionsPage')) || 1);
  const isFinding = kind === 'finding';
  const endpoint = isFinding ? 'findings' : 'corrective-actions';
  const record = useQuery({
    queryKey: ['compliance', endpoint, id],
    queryFn: async () => (await api.get<Finding | CorrectiveAction>('/compliance/' + endpoint + '/' + id + '/')).data,
  });
  const actions = useQuery({
    queryKey: ['compliance', 'corrective-actions', id, actionPage],
    enabled: record.isSuccess && isFinding,
    queryFn: async () => (await api.get<Page<CorrectiveAction>>('/compliance/corrective-actions/', {
      params: { finding: id, ordering: 'target_date', page: actionPage },
    })).data,
  });
  const history = useQuery({
    queryKey: ['compliance', endpoint, id, 'activity'],
    enabled: record.isSuccess,
    queryFn: async () => (await api.get<Page<Activity>>('/activity/', { params: {
      entity_type: isFinding ? 'ComplianceFinding' : 'CorrectiveAction', entity_id: id,
    } })).data,
  });
  const back = <BackLink fallback={'/compliance/' + endpoint} label={isFinding ? 'Back to Findings' : 'Back to Corrective Actions'}/>;
  const nextBack = { back: location.pathname + location.search, backLabel: isFinding ? 'Back to Finding' : 'Back to Corrective Action' };
  const item = record.data;
  if (record.isPending) return <Loading/>;
  if (!item) {
    const status = isAxiosError(record.error) ? record.error.response?.status : undefined;
    return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
      <PageHeader title={isFinding ? 'Compliance Finding' : 'Corrective Action'} action={back}/>
      <ErrorState message={status === 404 || status === 403 ? 'This record is unavailable to your account.' : 'This record could not be loaded.'}
        onRetry={status === 404 || status === 403 ? undefined : () => void record.refetch()}/>
    </Box>;
  }
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={'finding_number' in item ? item.finding_number : 'Corrective Action'} action={back}/>
    <Stack spacing={2}>
      <Card><CardContent><Stack spacing={1.5}>
        <Stack direction="row" gap={1} flexWrap="wrap"><StatusChip value={item.status}/>{'severity' in item && <StatusChip value={item.severity}/>}</Stack>
        <Typography sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{'description' in item ? item.description : item.action}</Typography>
        <Typography variant="body2">Responsible Office: {item.office_name}</Typography>
        {'finding_number' in item ? <>
          <Typography variant="body2">Identified by {item.identified_by_name} on {item.date_identified} · Due {item.due_date}</Typography>
          {item.closure_remarks && <Typography variant="body2">Closure Remarks: {item.closure_remarks}</Typography>}
          <Box><Button component={Link} variant="outlined" to={'/compliance/obligations/' + item.obligation} state={nextBack}>Open Source Obligation</Button></Box>
        </> : <>
          <Typography variant="body2">Assigned to {item.assigned_to_name} · Due {item.target_date} · {item.progress_percentage}% Complete</Typography>
          {item.remarks && <Typography variant="body2">Remarks: {item.remarks}</Typography>}
          {item.completed_at && <Typography variant="body2">Completed on {new Date(item.completed_at).toLocaleString()}</Typography>}
          <Box><Button component={Link} variant="outlined" to={'/compliance/findings/' + item.finding} state={nextBack}>Open Source Finding</Button></Box>
        </>}
      </Stack></CardContent></Card>
      {isFinding && <Card><CardContent><Stack spacing={1.5}>
        <Typography component="h2" variant="h5">Corrective Actions</Typography>
        {actions.isPending && <Loading/>}
        {actions.isError && <ErrorState onRetry={() => void actions.refetch()}/>}
        {actions.data?.count === 0 && <EmptyState message="No corrective actions have been recorded for this finding."/>}
        {actions.data?.results.map(action => <Stack key={action.id} direction={{ xs: 'column', sm: 'row' }} gap={1}
          justifyContent="space-between" alignItems={{ sm: 'center' }} sx={{ borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
          <Box sx={{ overflowWrap: 'anywhere' }}><Link to={'/compliance/corrective-actions/' + action.id} state={nextBack}>{action.action}</Link>
            <Typography variant="body2" color="text.secondary">{action.assigned_to_name} · Due {action.target_date}</Typography></Box>
          <StatusChip value={action.status}/>
        </Stack>)}
        {actions.data && actions.data.count > 20 && <Pagination aria-label="Corrective action pages" page={actionPage}
          count={Math.ceil(actions.data.count / 20)} onChange={(_, page) => setParams({ actionsPage: String(page) })}/>}
      </Stack></CardContent></Card>}
      <Card><CardContent><Stack spacing={1.5}>
        <Typography component="h2" variant="h5">Recent Activity</Typography>
        {history.isPending && <Loading/>}
        {history.isError && <ErrorState message="Activity could not be loaded." onRetry={() => void history.refetch()}/>}
        {history.data?.count === 0 && <Typography variant="body2" color="text.secondary">No activity recorded.</Typography>}
        {history.data?.results.map(event => <Box key={event.id}>
          <Typography>{event.description}</Typography>
          <Typography variant="caption" color="text.secondary">{event.actor_name || 'System'} · {new Date(event.created_at).toLocaleString()}</Typography>
        </Box>)}
      </Stack></CardContent></Card>
    </Stack>
  </Box>;
}
