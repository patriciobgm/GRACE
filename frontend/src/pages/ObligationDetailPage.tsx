import { useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Divider, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { GenerateAdvisoryButton } from './AIDecisionPage';

type Obligation = {
  obligation_code: string;
  title: string;
  description: string;
  source_reference: string;
  requirements: string;
  office_name: string;
  responsible_person_name: string;
  status: string;
  due_date: string;
  can_submit_evidence: boolean;
};
type Evidence = {
  id: string;
  title: string;
  description: string;
  filename: string | null;
  submitted_by_name: string;
  submitted_at: string;
  review_status: string;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_remarks: string;
  can_review: boolean;
};
type Activity = { id: string; description: string; actor_name: string | null; created_at: string };

export default function ObligationDetailPage({ id }: { id: string }) {
  const cache = useQueryClient();
  const location = useLocation();
  const evidenceSection = useRef<HTMLDivElement>(null);
  const back = <BackLink fallback="/compliance/obligations" label="Back to Obligations"/>;
  const from = { back: location.pathname + location.search, backLabel: 'Back to Obligation' };
  const [evidencePage, setEvidencePage] = useState(1);
  const [activityPage, setActivityPage] = useState(1);
  const url = `/compliance/obligations/${id}/`;
  const key = ['compliance-obligation', id];
  const obligation = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Obligation>(url)).data,
  });
  const evidence = useQuery({
    queryKey: [...key, 'evidence', evidencePage],
    enabled: obligation.isSuccess,
    queryFn: async () => (await api.get<Page<Evidence>>('/compliance/evidence/', {
      params: { obligation: id, page: evidencePage, ordering: '-submitted_at' },
    })).data,
  });
  const activity = useQuery({
    queryKey: [...key, 'activity', activityPage],
    enabled: obligation.isSuccess,
    queryFn: async () => (await api.get<Page<Activity>>(`${url}activity/`, {
      params: { page: activityPage },
    })).data,
  });
  const refresh = () => cache.invalidateQueries({ queryKey: key });
  useEffect(() => {
    if (obligation.isSuccess && location.hash === '#evidence') {
      evidenceSection.current?.focus({ preventScroll: true });
      evidenceSection.current?.scrollIntoView();
    }
  }, [location.hash, obligation.isSuccess]);
  if (obligation.isPending) return <Loading/>;
  if (obligation.isError) return <Box sx={{ p: 3 }}>
    <ErrorState message="This obligation could not be opened." onRetry={() => void obligation.refetch()}/>
    {back}
  </Box>;
  const record = obligation.data;

  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={record.title} subtitle={record.obligation_code}
      action={back}/>
    <Stack spacing={2}>
      <Card><CardContent>
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
          <Typography component="h2" variant="h5">Obligation Overview</Typography>
          <StatusChip value={record.status}/>
        </Stack>
        <Typography sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>{record.description}</Typography>
        <Typography>Responsible Office: {record.office_name}</Typography>
        <Typography>Responsible Person: {record.responsible_person_name}</Typography>
        <Typography>Due Date: {record.due_date}</Typography>
        <Typography>Source Reference: {record.source_reference}</Typography>
        <Typography variant="h6" sx={{ mt: 2 }}>Requirements</Typography>
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.requirements}</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} gap={1} alignItems="flex-start" sx={{ mt: 2 }}>
          <Button component={Link} to={{ search: location.search, hash: '#evidence' }} state={location.state}
            variant="contained">View Evidence</Button>
          <Button component={Link} to={`/compliance/findings?obligation=${id}`} state={from}>View Related Findings</Button>
          <GenerateAdvisoryButton request={{ analysis_type: 'COMPLIANCE', entity_id: id }} label="Generate Compliance Advisory"/>
        </Stack>
      </CardContent></Card>

      <Card id="evidence" ref={evidenceSection} tabIndex={-1}><CardContent>
        <Stack spacing={2}>
          <Typography component="h2" variant="h5">Evidence</Typography>
          {record.can_submit_evidence && <EvidenceForm id={id} onSaved={async () => {
            setEvidencePage(1);
            setActivityPage(1);
            await refresh();
          }}/>}
          {evidence.isPending && <Loading/>}
          {evidence.isError && <ErrorState message="Unable to load the evidence submissions." onRetry={() => void evidence.refetch()}/>}
          {evidence.data?.results.length === 0 && <EmptyState message="No evidence has been submitted."/>}
          {evidence.data?.results.map(item =>
            <EvidenceEntry key={item.id} item={item} onReviewed={async () => {
              setActivityPage(1);
              await refresh();
            }}/>,
          )}
          {evidence.data && <PageControls data={evidence.data} page={evidencePage} setPage={setEvidencePage}/>}
        </Stack>
      </CardContent></Card>

      <Card><CardContent>
        <Stack spacing={1}>
          <Typography component="h2" variant="h5">Activity History</Typography>
          {activity.isPending && <Loading/>}
          {activity.isError && <ErrorState message="Unable to load the activity history." onRetry={() => void activity.refetch()}/>}
          {activity.data?.results.length === 0 && <EmptyState message="No activity has been recorded."/>}
          {activity.data?.results.map(entry => <Box key={entry.id}>
            <Typography>{entry.description}</Typography>
            <Typography variant="caption" color="text.secondary">
              {entry.actor_name || 'System'} · {new Date(entry.created_at).toLocaleString()}
            </Typography>
          </Box>)}
          {activity.data && <PageControls data={activity.data} page={activityPage} setPage={setActivityPage}/>}
        </Stack>
      </CardContent></Card>
    </Stack>
  </Box>;
}

function EvidenceForm({ id, onSaved }: { id: string; onSaved: () => Promise<void> }) {
  const submit = useMutation({
    mutationFn: (data: FormData) => api.post('/compliance/evidence/', data),
    onSuccess: onSaved,
  });
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    data.set('obligation', id);
    submit.mutate(data, { onSuccess: () => form.reset() });
  }}>
    <Typography variant="h6">Submit Evidence</Typography>
    <Typography variant="body2" color="text.secondary">
      If a reviewer requests revisions, submit the revised file as a new entry.
    </Typography>
    <TextField name="title" label="Evidence Title" required slotProps={{ htmlInput: { maxLength: 255 } }}/>
    <TextField name="description" label="Description" multiline minRows={2}/>
    <TextField name="file" label="Evidence File" type="file" required helperText="Accepted Formats: PDF, Word, Excel, CSV, PNG, and JPEG."
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { accept: '.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg' } }}/>
    {submit.isError && <Alert severity="error">Unable to submit the evidence. Check your permissions, file type, and file size.</Alert>}
    {submit.isSuccess && <Alert severity="success">Evidence submitted for review.</Alert>}
    <Box><Button type="submit" variant="contained" disabled={submit.isPending}>{submit.isPending ? 'Submitting…' : 'Submit Evidence'}</Button></Box>
  </Stack>;
}

function EvidenceEntry({ item, onReviewed }: { item: Evidence; onReviewed: () => Promise<void> }) {
  const [decision, setDecision] = useState('ACCEPTED');
  const review = useMutation({
    mutationFn: (remarks: string) => api.post(`/compliance/evidence/${item.id}/review/`, {
      review_status: decision, review_remarks: remarks,
    }),
    onSuccess: onReviewed,
  });
  const download = useMutation({
    mutationFn: async () => {
      const { data } = await api.get<Blob>(`/compliance/evidence/${item.id}/download/`, { responseType: 'blob' });
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.filename || 'evidence';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });

  return <Stack spacing={1.25}>
    <Divider/>
    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
      <Typography variant="h6" sx={{ overflowWrap: 'anywhere' }}>{item.title}</Typography>
      <StatusChip value={item.review_status}/>
    </Stack>
    {item.description && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{item.description}</Typography>}
    <Typography variant="body2">Submitted by {item.submitted_by_name} · {new Date(item.submitted_at).toLocaleString()}</Typography>
    {item.filename && <Box><Button onClick={() => download.mutate()} disabled={download.isPending} sx={{ overflowWrap: 'anywhere', textAlign: 'left' }}>
      {download.isPending ? 'Downloading…' : 'Download ' + item.filename}
    </Button></Box>}
    {download.isError && <Alert severity="error">Unable to download the evidence file.</Alert>}
    {item.reviewed_at && <Typography variant="body2">
      Reviewed by {item.reviewed_by_name} · {new Date(item.reviewed_at).toLocaleString()}
    </Typography>}
    {item.review_remarks && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{item.review_remarks}</Typography>}
    {item.can_review && <Stack component="form" spacing={1} onSubmit={event => {
      event.preventDefault();
      const remarks = String(new FormData(event.currentTarget).get('remarks') || '').trim();
      review.mutate(remarks);
    }}>
      <TextField select label="Review Decision" value={decision} onChange={event => setDecision(event.target.value)}>
        <MenuItem value="ACCEPTED">Accept</MenuItem>
        <MenuItem value="NEEDS_REVISION">Request Revision</MenuItem>
        <MenuItem value="REJECTED">Reject</MenuItem>
      </TextField>
      <TextField name="remarks" label="Review Remarks" multiline required={decision !== 'ACCEPTED'}/>
      {review.isError && <Alert severity="error">Unable to save the review. Check that your remarks are complete and the evidence is still pending.</Alert>}
      <Box><Button type="submit" variant="outlined" disabled={review.isPending}>{review.isPending ? 'Saving…' : 'Save Review'}</Button></Box>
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
