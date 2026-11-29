import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Divider, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { GenerateAdvisoryButton } from './AIDecisionPage';
import type { Mitigation } from './RiskMitigationPage';
import { toTitleCase } from '../utils/text';

type Risk = {
  risk_code: string;
  title: string;
  description: string;
  existing_controls: string;
  office_name: string;
  status: string;
  review_date: string;
  inherent_risk_score: number;
  inherent_risk_level: string;
  residual_risk_score: number;
  residual_risk_level: string;
  residual_likelihood: number;
  residual_impact: number;
  can_manage_mitigations: boolean;
};
type Assignee = { id: string; name: string };
type Activity = {
  id: string;
  entity_id: string;
  entity_type: string;
  description: string;
  actor_name: string | null;
  created_at: string;
  changes: { remarks?: string; after?: { assignee?: string; target_date?: string } };
};
type Assignment = { responsible_user: string; target_date: string; action: string };
type Reassessment = { residual_likelihood: number; residual_impact: number; remarks: string };

export default function RiskDetailPage({ id }: { id: string }) {
  const risk = useQuery({
    queryKey: ['risk', id],
    queryFn: async () => (await api.get<Risk>(`/risks/${id}/`)).data,
  });
  if (risk.isPending) return <Loading/>;
  const back = <BackLink fallback="/risks" label="Back to Risk Register"/>;
  if (risk.isError) return <Box sx={{ p: 3 }}><ErrorState message="This risk could not be opened."/>{back}</Box>;
  const record = risk.data;
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={record.title} subtitle={record.risk_code} action={back}/>
    <Stack spacing={2}>
      <Card><CardContent><Stack spacing={1.5} alignItems="flex-start">
        <StatusChip value={record.status}/>
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.description}</Typography>
        <Typography>Responsible Office: {record.office_name}</Typography>
        <Typography>Review Date: {record.review_date}</Typography>
        <Typography>Inherent Risk Score: {record.inherent_risk_score} · {toTitleCase(record.inherent_risk_level)}</Typography>
        <Typography>Residual Risk Score: {record.residual_risk_score} · {toTitleCase(record.residual_risk_level)}</Typography>
        <Typography>Existing Controls: {record.existing_controls || 'None recorded'}</Typography>
        <GenerateAdvisoryButton request={{ analysis_type: 'RISK', entity_id: id }} label="Generate Risk Advisory"/>
      </Stack></CardContent></Card>
      <Mitigations riskId={id} canManage={record.can_manage_mitigations}/>
      {record.can_manage_mitigations && <ReassessmentForm riskId={id} risk={record}/>}
      <RiskHistory riskId={id}/>
    </Stack>
  </Box>;
}

function Mitigations({ riskId, canManage }: { riskId: string; canManage: boolean }) {
  const [page, setPage] = useState(1);
  const result = useQuery({
    queryKey: ['risk', riskId, 'mitigations', page],
    queryFn: async () => (await api.get<Page<Mitigation>>('/risk-mitigations/', { params: { risk: riskId, page } })).data,
  });
  return <Card><CardContent><Stack spacing={1.5}>
    <Typography variant="h5">Mitigation Actions</Typography>
    {canManage && <AssignmentForm riskId={riskId} onAssigned={() => setPage(1)}/>}
    {result.isPending && <Loading/>}
    {result.isError && <ErrorState message="Unable to load the mitigation actions."/>}
    {result.data?.results.length === 0 && <EmptyState message="No mitigation actions have been assigned."/>}
    {result.data?.results.map(item => <Box key={item.id}>
      <Divider sx={{ mb: 1 }}/>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Box sx={{ flex: 1 }}>
          <Button component={Link} to={`/risks/mitigations/${item.id}`} sx={{ textAlign: 'left' }}>{item.action}</Button>
          <Typography variant="body2">{item.responsible_user_name} · Due {item.target_date} · {item.completion_percentage}%</Typography>
        </Box>
        <StatusChip value={item.status}/>
        {item.overdue && item.status !== 'OVERDUE' && <StatusChip value="OVERDUE"/>}
      </Stack>
    </Box>)}
    {result.data && <PageControls data={result.data} page={page} setPage={setPage}/>}
  </Stack></CardContent></Card>;
}

function AssignmentForm({ riskId, onAssigned }: { riskId: string; onAssigned: () => void }) {
  const [assignee, setAssignee] = useState('');
  const cache = useQueryClient();
  const users = useQuery({
    queryKey: ['risk', riskId, 'assignees'],
    queryFn: async () => (await api.get<Assignee[]>(`/risks/${riskId}/mitigation-assignees/`)).data,
  });
  const assign = useMutation({
    mutationFn: async (data: Assignment) => api.post('/risk-mitigations/', { risk: riskId, ...data }),
    onSuccess: async () => {
      setAssignee('');
      onAssigned();
      await cache.invalidateQueries({ queryKey: ['risk', riskId] });
    },
  });
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    assign.mutate({
      responsible_user: assignee, target_date: String(data.get('target_date') ?? ''),
      action: String(data.get('action') ?? '').trim(),
    }, { onSuccess: () => form.reset() });
  }}>
    <Typography variant="h6">Assign Mitigation</Typography>
    <TextField name="action" label="Mitigation Action" multiline required/>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
      <TextField select label="Assignee" required value={assignee} onChange={event => setAssignee(event.target.value)}
        disabled={!users.data?.length} sx={{ flex: 1 }}>
        {users.data?.map(user => <MenuItem key={user.id} value={user.id}>{user.name}</MenuItem>)}
      </TextField>
      <TextField name="target_date" label="Due Date" required type="date" slotProps={{ inputLabel: { shrink: true } }}/>
    </Stack>
    {users.isError && <Alert severity="error">Unable to load eligible assignees.</Alert>}
    {users.data?.length === 0 && <Alert severity="info">There are no eligible active assignees in this office.</Alert>}
    {assign.isError && <Alert severity="error">Unable to assign this mitigation. Check the assignee and required fields.</Alert>}
    {assign.isSuccess && <Alert severity="success">Mitigation assigned.</Alert>}
    <Box><Button type="submit" variant="contained" disabled={!assignee || assign.isPending}>Assign Mitigation</Button></Box>
  </Stack>;
}

function ReassessmentForm({ riskId, risk }: { riskId: string; risk: Risk }) {
  const [likelihood, setLikelihood] = useState(risk.residual_likelihood);
  const [impact, setImpact] = useState(risk.residual_impact);
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: async (data: Reassessment) => (await api.post<Risk>(`/risks/${riskId}/reassess-residual/`, data)).data,
    onSuccess: async data => {
      cache.setQueryData(['risk', riskId], data);
      await cache.invalidateQueries({ queryKey: ['risk', riskId, 'history'] });
    },
  });
  return <Card><CardContent><Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    save.mutate({
      residual_likelihood: likelihood, residual_impact: impact, remarks: String(data.get('remarks') ?? '').trim(),
    }, { onSuccess: () => form.reset() });
  }}>
    <Typography variant="h5">Residual Risk Reassessment</Typography>
    <Typography variant="body2">Review mitigation outcomes and existing controls before recording new ratings.</Typography>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
      <TextField select label="Residual Likelihood" value={likelihood} onChange={event => setLikelihood(Number(event.target.value))} sx={{ flex: 1 }}>
        {[1, 2, 3, 4, 5].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}
      </TextField>
      <TextField select label="Residual Impact" value={impact} onChange={event => setImpact(Number(event.target.value))} sx={{ flex: 1 }}>
        {[1, 2, 3, 4, 5].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}
      </TextField>
    </Stack>
    <TextField name="remarks" label="Reassessment Reason" multiline required/>
    {save.isError && <Alert severity="error">Unable to save the reassessment. Check your reason and access.</Alert>}
    {save.isSuccess && <Alert severity="success">Reassessment recorded.</Alert>}
    <Box><Button type="submit" variant="outlined" disabled={save.isPending}>Save Reassessment</Button></Box>
  </Stack></CardContent></Card>;
}

function RiskHistory({ riskId }: { riskId: string }) {
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: ['risk', riskId, 'history', page],
    queryFn: async () => (await api.get<Page<Activity>>(`/risks/${riskId}/activity/`, { params: { page } })).data,
  });
  return <Card><CardContent><Stack spacing={1.5}>
    <Typography variant="h5">Risk and Mitigation History</Typography>
    {history.isPending && <Loading/>}
    {history.isError && <ErrorState message="Unable to load the risk history."/>}
    {history.data?.results.length === 0 && <EmptyState message="No activity has been recorded."/>}
    {history.data?.results.map(event => <Box key={event.id}>
      <Typography>{event.description}</Typography>
      {event.changes.after?.assignee && <Typography variant="body2">
        Assigned to {event.changes.after.assignee} · Due {event.changes.after.target_date}
      </Typography>}
      {event.changes.remarks && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{event.changes.remarks}</Typography>}
      <Typography variant="caption" color="text.secondary">{event.actor_name || 'System'} · {new Date(event.created_at).toLocaleString()}</Typography>
      {event.entity_type === 'RiskMitigationAction' &&
        <Button size="small" component={Link} to={`/risks/mitigations/${event.entity_id}`}>Open Action</Button>}
    </Box>)}
    {history.data && <PageControls data={history.data} page={page} setPage={setPage}/>}
  </Stack></CardContent></Card>;
}

function PageControls<T>({ data, page, setPage }: { data: Page<T>; page: number; setPage: (value: number) => void }) {
  if (!data.previous && !data.next) return null;
  return <Stack direction="row" spacing={1} alignItems="center">
    <Button disabled={!data.previous} onClick={() => setPage(page - 1)}>Previous</Button>
    <Typography>Page {page}</Typography>
    <Button disabled={!data.next} onClick={() => setPage(page + 1)}>Next</Button>
  </Stack>;
}
