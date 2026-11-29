import { useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Divider, LinearProgress, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';

export type Decision = {
  id: string;
  decision_number: string;
  subject: string;
  description: string;
  source: string;
  meeting_reference: string;
  decision_date: string;
  deadline: string;
  responsible_office: string;
  office_name: string;
  responsible_person: string;
  responsible_person_name: string;
  strategic_objective: string | null;
  objective_title: string | null;
  required_action: string;
  status: string;
  effective_status: string;
  progress_percentage: number;
  completion_date: string | null;
  can_submit_work: boolean;
  can_edit: boolean;
};

type Completion = {
  id: string;
  status: string;
  remarks: string;
  filename: string | null;
  created_at: string;
  submitted_by_name: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_remarks: string;
  can_verify: boolean;
};
type Activity = {
  id: string;
  description: string;
  actor_name: string | null;
  created_at: string;
  changes: { remarks?: string; after?: { assignee?: string; office?: string; deadline?: string } };
};

export default function GovernanceDecisionPage({ id }: { id: string }) {
  const cache = useQueryClient();
  const url = `/governance/decisions/${id}/`;
  const key = ['governance-decision', id];
  const [historyPage, setHistoryPage] = useState(1);
  const decision = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Decision>(url)).data,
  });
  const history = useQuery({
    queryKey: [...key, 'activity', historyPage],
    enabled: decision.isSuccess,
    queryFn: async () => (await api.get<Page<Activity>>(`${url}activity/`, { params: { page: historyPage } })).data,
  });
  const refresh = async () => {
    setHistoryPage(1);
    await Promise.all([
      cache.invalidateQueries({ queryKey: key }),
      cache.invalidateQueries({ queryKey: ['/governance/decisions/'] }),
      cache.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };
  const back = <BackLink fallback="/governance/decisions" label="Back to Decision Register"/>;
  if (decision.isPending) return <Loading/>;
  if (decision.isError) return <Box sx={{ p: 3 }}><ErrorState message="This decision could not be opened."/>{back}</Box>;
  const record = decision.data;
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={record.subject} subtitle={record.decision_number} action={back}/>
    <Stack spacing={2}>
      <Card><CardContent><Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
          <Typography variant="h5">Decision Overview</Typography>
          <StatusChip value={record.status}/>
          {record.effective_status !== record.status && <StatusChip value={record.effective_status}/>}
        </Stack>
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.description}</Typography>
        <Typography>Source: {record.source} · Meeting Reference: {record.meeting_reference || 'None recorded'}</Typography>
        <Typography>Decision Date: {record.decision_date} · Deadline: {record.deadline}</Typography>
        <Typography>Responsible Office: {record.office_name} · Assigned To: {record.responsible_person_name}</Typography>
        {record.strategic_objective && <Typography>
          Strategic Objective: <Link to={`/governance/objectives/${record.strategic_objective}`}>{record.objective_title}</Link>
        </Typography>}
        {record.completion_date && <Typography>Completion Date: {record.completion_date}</Typography>}
        <Typography variant="h6">Required Action</Typography>
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.required_action}</Typography>
        <Typography>Progress: {record.progress_percentage}%</Typography>
        <LinearProgress variant="determinate" value={record.progress_percentage} aria-label="Decision Progress"/>
        {record.can_edit && <Box>
          <Button component={Link} to={`/governance/decisions/${id}/edit`}>Edit Decision and Assignment</Button>
        </Box>}
      </Stack></CardContent></Card>

      {record.can_submit_work && <Card><CardContent>
        <ProgressForm url={url} value={record.progress_percentage} onSaved={refresh}/>
      </CardContent></Card>}
      <Completions id={id} url={url} canSubmit={record.can_submit_work} onChanged={refresh}/>

      <Card><CardContent><Stack spacing={1.5}>
        <Typography variant="h5">Decision History</Typography>
        {history.isPending && <Loading/>}
        {history.isError && <ErrorState message="Unable to load the decision history."/>}
        {history.data?.results.length === 0 && <EmptyState message="No activity has been recorded."/>}
        {history.data?.results.map(event => <Box key={event.id}>
          <Typography>{event.description}</Typography>
          {event.changes.after?.assignee && <Typography variant="body2">
            {event.changes.after.assignee} · {event.changes.after.office} · Due {event.changes.after.deadline}
          </Typography>}
          {event.changes.remarks && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{event.changes.remarks}</Typography>}
          <Typography variant="caption" color="text.secondary">{event.actor_name || 'System'} · {new Date(event.created_at).toLocaleString()}</Typography>
        </Box>)}
        {history.data && <PageControls data={history.data} page={historyPage} setPage={setHistoryPage}/>}
      </Stack></CardContent></Card>
    </Stack>
  </Box>;
}

function ProgressForm({ url, value, onSaved }: { url: string; value: number; onSaved: () => Promise<void> }) {
  const recordProgress = useMutation({
    mutationFn: async (data: { progress_percentage: number; remarks: string }) => api.post(`${url}progress/`, data),
    onSuccess: onSaved,
  });
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    recordProgress.mutate({ progress_percentage: Number(data.get('progress')), remarks: String(data.get('remarks')).trim() });
  }}>
    <Typography variant="h5">Record Progress</Typography>
    <TextField name="progress" label="Progress (%)" type="number" required defaultValue={value}
      slotProps={{ htmlInput: { min: 0, max: 99, step: 1 } }}
      helperText="Submit completion for verification when the work is finished."/>
    <TextField name="remarks" label="Progress Remarks" required multiline/>
    {recordProgress.isError && <Alert severity="error">Unable to record progress. Check your remarks and the current decision status.</Alert>}
    {recordProgress.isSuccess && <Alert severity="success">Progress recorded.</Alert>}
    <Box><Button type="submit" variant="outlined" disabled={recordProgress.isPending}>Save Progress</Button></Box>
  </Stack>;
}

function Completions({ id, url, canSubmit, onChanged }: {
  id: string; url: string; canSubmit: boolean; onChanged: () => Promise<void>;
}) {
  const [page, setPage] = useState(1);
  const completions = useQuery({
    queryKey: ['governance-decision', id, 'completions', page],
    queryFn: async () => (await api.get<Page<Completion>>(`${url}completion-submissions/`, { params: { page } })).data,
  });
  return <Card><CardContent><Stack spacing={1.5}>
    <Typography variant="h5">Completion Submissions</Typography>
    {canSubmit && <CompletionForm url={url} onSubmitted={async () => {
      setPage(1);
      await onChanged();
    }}/>}
    {completions.isPending && <Loading/>}
    {completions.isError && <ErrorState message="Unable to load completion submissions."/>}
    {completions.data?.results.length === 0 && <EmptyState message="No completion has been submitted."/>}
    {completions.data?.results.map(entry => <CompletionEntry key={entry.id} entry={entry} url={url} onReviewed={onChanged}/>)}
    {completions.data && <PageControls data={completions.data} page={page} setPage={setPage}/>}
  </Stack></CardContent></Card>;
}

function CompletionForm({ url, onSubmitted }: { url: string; onSubmitted: () => Promise<void> }) {
  const submit = useMutation({
    mutationFn: (data: FormData) => api.post(`${url}completion-submissions/`, data),
    onSuccess: onSubmitted,
  });
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get('file');
    if (file instanceof File && !file.size) form.delete('file');
    submit.mutate(form);
  }}>
    <Typography variant="h6">Submit Completion</Typography>
    <Typography variant="body2">Provide completion remarks, an evidence file, or both.</Typography>
    <TextField name="remarks" label="Completion Remarks" multiline minRows={2}/>
    <TextField name="file" label="Completion Evidence" type="file"
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { accept: '.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg' } }}/>
    {submit.isError && <Alert severity="error">Unable to submit completion. Check that remarks or a supported evidence file are provided.</Alert>}
    <Box><Button type="submit" variant="contained" disabled={submit.isPending}>Submit for Verification</Button></Box>
  </Stack>;
}

function CompletionEntry({ entry, url, onReviewed }: { entry: Completion; url: string; onReviewed: () => Promise<void> }) {
  const [choice, setChoice] = useState('VERIFIED');
  const review = useMutation({
    mutationFn: (remarks: string) => api.post(`${url}verify-completion/`, { submission_id: entry.id, status: choice, remarks }),
    onSuccess: onReviewed,
  });
  const download = useMutation({
    mutationFn: async () => {
      const { data } = await api.get<Blob>(`${url}completion-evidence/${entry.id}/`, { responseType: 'blob' });
      const objectUrl = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = entry.filename || 'completion-evidence';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    },
  });
  const status = entry.status === 'PENDING' ? 'PENDING_VERIFICATION' : entry.status === 'RETURNED' ? 'RETURNED_FOR_REVISION' : entry.status;
  return <Stack spacing={1}>
    <Divider/>
    <Box><StatusChip value={status}/></Box>
    <Typography variant="body2">Submitted by {entry.submitted_by_name} · {new Date(entry.created_at).toLocaleString()}</Typography>
    {entry.remarks && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{entry.remarks}</Typography>}
    {entry.filename && <Box><Button onClick={() => download.mutate()} disabled={download.isPending}>
      Download {entry.filename}
    </Button></Box>}
    {download.isError && <Alert severity="error">Unable to download this file.</Alert>}
    {entry.reviewed_at && <Typography variant="body2">Reviewed by {entry.reviewed_by_name} · {new Date(entry.reviewed_at).toLocaleString()}</Typography>}
    {entry.review_remarks && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{entry.review_remarks}</Typography>}
    {entry.can_verify && <Stack component="form" spacing={1.5} onSubmit={event => {
      event.preventDefault();
      review.mutate(String(new FormData(event.currentTarget).get('remarks')).trim());
    }}>
      <TextField select label="Verification Decision" value={choice} onChange={event => setChoice(event.target.value)}>
        <MenuItem value="VERIFIED">Verify Completion</MenuItem>
        <MenuItem value="RETURNED">Return for Revision</MenuItem>
      </TextField>
      <TextField name="remarks" label="Verification Remarks" multiline required={choice === 'RETURNED'}/>
      {review.isError && <Alert severity="error">Unable to record verification. Check your role and provide a reason when returning a submission.</Alert>}
      <Box><Button type="submit" variant="contained" disabled={review.isPending}>Save Verification</Button></Box>
    </Stack>}
  </Stack>;
}

function PageControls<T>({ data, page, setPage }: { data: Page<T>; page: number; setPage: (value: number) => void }) {
  if (!data.previous && !data.next) return null;
  return <Stack direction="row" spacing={1} alignItems="center">
    <Button disabled={!data.previous} onClick={() => setPage(page - 1)}>Previous</Button>
    <Typography>Page {page}</Typography>
    <Button disabled={!data.next} onClick={() => setPage(page + 1)}>Next</Button>
  </Stack>;
}
