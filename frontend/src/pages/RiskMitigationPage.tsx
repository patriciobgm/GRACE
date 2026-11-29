import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, LinearProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';

export type Mitigation = {
  id: string;
  risk: string;
  risk_code: string;
  action: string;
  responsible_user_name: string;
  target_date: string;
  status: string;
  completion_percentage: number;
  remarks: string;
  completed_at: string | null;
  overdue: boolean;
  can_update_progress: boolean;
  can_cancel: boolean;
};

type Progress = { completion_percentage: number; remarks: string } | { status: 'CANCELLED'; remarks: string };

export default function RiskMitigationPage() {
  const { id } = useParams();
  const cache = useQueryClient();
  const key = ['risk-mitigation', id];
  const path = `/risk-mitigations/${id}/`;
  const action = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Mitigation>(path)).data,
  });
  const update = useMutation({
    mutationFn: async (form: Progress) => (await api.patch<Mitigation>(path, form)).data,
    onSuccess: async data => {
      cache.setQueryData(key, data);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['risk', data.risk] }),
        cache.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
  });
  if (action.isPending) return <Loading/>;
  if (action.isError) return <Box sx={{ p: 3 }}>
    <ErrorState message="This mitigation action could not be opened." onRetry={() => void action.refetch()}/>
    <BackLink fallback="/risks/mitigations" label="Back to Mitigation Actions"/>
  </Box>;
  const record = action.data;
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="Mitigation Action" subtitle={record.risk_code}
      action={<BackLink fallback="/risks/mitigations" label="Back to Mitigation Actions"/>}/>
    <Card><CardContent><Stack spacing={1.5}>
      <Typography variant="h5" sx={{ whiteSpace: 'pre-wrap' }}>{record.action}</Typography>
      <Stack direction="row" spacing={1}>
        <StatusChip value={record.status}/>
        {record.overdue && record.status !== 'OVERDUE' && <StatusChip value="OVERDUE"/>}
      </Stack>
      <Typography>Assigned to {record.responsible_user_name} · Due {record.target_date}</Typography>
      <Typography>Progress: {record.completion_percentage}%</Typography>
      <LinearProgress variant="determinate" value={record.completion_percentage} aria-label="Mitigation Progress"/>
      {record.remarks && <Typography sx={{ whiteSpace: 'pre-wrap' }}>Latest Remarks: {record.remarks}</Typography>}
      {record.completed_at && <Typography>Completed {new Date(record.completed_at).toLocaleString()}</Typography>}
      <Box><Button component={Link} to={`/risks/${record.risk}`}>Open Risk and History</Button></Box>
      {(record.can_update_progress || record.can_cancel) && <MitigationProgressForm
        key={record.id} record={record} onSave={data => update.mutate(data)} pending={update.isPending}
        error={update.isError}/>}
      {update.isSuccess && <Alert severity="success">Mitigation updated.</Alert>}
    </Stack></CardContent></Card>
  </Box>;
}

function MitigationProgressForm({ record, onSave, pending, error }: {
  record: Mitigation;
  onSave: (form: Progress) => void;
  pending: boolean;
  error: boolean;
}) {
  const [mode, setMode] = useState(record.can_update_progress ? 'PROGRESS' : 'CANCELLED');
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const remarks = String(form.get('remarks') ?? '').trim();
    onSave(mode === 'CANCELLED' ? { status: 'CANCELLED', remarks }
      : { completion_percentage: Number(form.get('progress')), remarks });
  }}>
    <Typography variant="h6">Update Mitigation</Typography>
    {record.can_update_progress && record.can_cancel && <TextField select label="Update Type" value={mode}
      onChange={event => setMode(event.target.value)}>
      <MenuItem value="PROGRESS">Record Progress</MenuItem>
      <MenuItem value="CANCELLED">Cancel Mitigation</MenuItem>
    </TextField>}
    {mode !== 'CANCELLED' && <TextField name="progress" label="Progress (%)" type="number" required
      defaultValue={record.completion_percentage} slotProps={{ htmlInput: { min: 0, max: 100, step: 1 } }}
      helperText="Recording 100% marks the action complete."/>}
    <TextField name="remarks" label={mode === 'CANCELLED' ? 'Cancellation Reason' : 'Progress Remarks'} required multiline/>
    {error && <Alert severity="error">Unable to save this update. Check your remarks and the current action status.</Alert>}
    <Box><Button type="submit" variant="contained" disabled={pending}>
      {mode === 'CANCELLED' ? 'Confirm Cancellation' : 'Save Progress'}
    </Button></Box>
  </Stack>;
}
