import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, MenuItem, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { toTitleCase } from '../utils/text';

type Source = { type: string; id: string; title: string; code?: string };
type Analysis = {
  id: string;
  analysis_type: string;
  related_entity_type: string;
  related_entity_id: string;
  input_snapshot: Record<string, unknown>;
  evidence_references: Array<Source | string>;
  generated_response: string;
  rule_based_baseline: { version?: string; summary?: string };
  provider: string;
  model_name: string;
  requested_at: string;
  requested_by_name: string;
  human_review_status: string;
  reviewed_at: string | null;
  reviewed_by_name: string | null;
  reviewer_comments: string;
  final_management_note: string;
  can_review: boolean;
};
type Review = { status: string; comments: string; final_management_note: string };

const sourceRoutes: Record<string, string> = {
  ComplianceObligation: '/compliance/obligations',
  MonitoringAlert: '/monitoring/alerts',
  Risk: '/risks',
};

export default function AIReviewPage() {
  const { id } = useParams();
  const [comparison, setComparison] = useState(0);
  const cache = useQueryClient();
  const key = ['ai', 'review', id];
  const url = `/ai/analyses/${id}/`;
  const query = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Analysis>(url)).data,
  });
  const review = useMutation({
    mutationFn: async (payload: Review) => (await api.post<Analysis>(`${url}review/`, payload)).data,
    onSuccess: async data => {
      cache.setQueryData(key, data);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['ai', 'history'] }),
        cache.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
  });
  if (query.isPending) return <Loading/>;
  const back = <BackLink fallback="/ai/history" label="Back to Review History"/>;
  if (query.isError) return <Box sx={{ p: 3 }}><ErrorState message="This advisory could not be opened." onRetry={() => void query.refetch()}/>{back}</Box>;
  const record = query.data;
  const sources = record.evidence_references.map((source): Source => typeof source === 'string'
    ? { type: record.related_entity_type, id: record.related_entity_id, title: source }
    : source);
  const title = typeof record.input_snapshot.title === 'string' ? record.input_snapshot.title : toTitleCase(record.analysis_type);

  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={title} subtitle={toTitleCase(record.analysis_type)} action={back}/>
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
        <StatusChip value={record.human_review_status}/>
        <Typography variant="body2">
          {toTitleCase(record.provider)} · {record.model_name} · {record.requested_by_name} · {new Date(record.requested_at).toLocaleString()}
        </Typography>
      </Stack>
      <Alert severity={record.provider === 'mock' ? 'info' : 'warning'}>
        {record.provider === 'mock'
          ? 'This is a mock advisory. Use a configured generative provider to evaluate model output.'
          : 'AI advice requires human validation.'}
      </Alert>

      <Card><CardContent><Stack spacing={1}>
        <Typography component="h2" variant="h5">Source Records</Typography>
        {record.analysis_type === 'EXECUTIVE_BRIEF' && sources.length > 0 &&
          <Typography variant="body2">These are examples from the snapshot. The totals can include additional records.</Typography>}
        {sources.length === 0 && <Typography>No source links were recorded for this advisory.</Typography>}
        {sources.map((source, index) => {
          const path = sourceRoutes[source.type];
          const label = source.code ? `${source.code} · ${source.title}` : source.title;
          return path && source.id
            ? <Box key={`${source.type}-${source.id}-${index}`}><Link to={`${path}/${source.id}`}>{label}</Link></Box>
            : <Typography key={`${source.type}-${index}`}>{label}</Typography>;
        })}
        <Box component="details">
          <Box component="summary" sx={{ cursor: 'pointer', fontWeight: 600 }}>View Input Snapshot</Box>
          <SnapshotFields snapshot={record.input_snapshot}/>
        </Box>
      </Stack></CardContent></Card>

      <Card>
        <Tabs value={comparison} onChange={(_, value: number) => setComparison(value)} variant="scrollable" scrollButtons="auto"
          aria-label="Advisory comparison" sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tab label="Original Advisory" id="advisory-tab" aria-controls="advisory-panel"/>
          <Tab label="Rule-Based Summary" id="baseline-tab" aria-controls="baseline-panel"/>
        </Tabs>
        <CardContent role="tabpanel" id="advisory-panel" aria-labelledby="advisory-tab" hidden={comparison !== 0} tabIndex={0}>
          <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{record.generated_response}</Typography>
        </CardContent>
        <CardContent role="tabpanel" id="baseline-panel" aria-labelledby="baseline-tab" hidden={comparison !== 1} tabIndex={0}>
          {record.rule_based_baseline.version &&
            <Typography variant="caption" color="text.secondary">{record.rule_based_baseline.version}</Typography>}
          <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {record.rule_based_baseline.summary || 'A baseline was not recorded for this advisory.'}
          </Typography>
        </CardContent>
      </Card>

      <Card><CardContent><Stack spacing={1.5}>
        <Typography component="h2" variant="h5">Human Review</Typography>
        {record.can_review &&
          <ReviewForm key={id} onReview={data => review.mutate(data)} pending={review.isPending} failed={review.isError}/>}
        {record.reviewed_at && <Typography>
          Reviewed by {record.reviewed_by_name || 'Unknown User'} · {new Date(record.reviewed_at).toLocaleString()}
        </Typography>}
        {record.reviewer_comments && <>
          <Typography variant="h6">Review Reason</Typography>
          <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.reviewer_comments}</Typography>
        </>}
        {record.final_management_note && <>
          <Typography variant="h6">Final Management Note</Typography>
          <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.final_management_note}</Typography>
        </>}
        {!record.can_review && !record.reviewed_at && <Typography>This advisory is awaiting an authorized reviewer.</Typography>}
      </Stack></CardContent></Card>
    </Stack>
  </Box>;
}

function SnapshotFields({ snapshot }: { snapshot: Record<string, unknown> }) {
  return <Box component="dl" sx={{ m: 0, overflowWrap: 'anywhere' }}>
    {Object.entries(snapshot).map(([field, value]) => <Box key={field} sx={{ mt: 1.5 }}>
      <Typography component="dt" variant="body2" fontWeight={750}>{toTitleCase(field)}</Typography>
      <Box component="dd" sx={{ m: 0 }}><SnapshotValue value={value}/></Box>
    </Box>)}
  </Box>;
}

function SnapshotValue({ value }: { value: unknown }) {
  if (Array.isArray(value)) return value.length
    ? <Box component="ul" sx={{ mt: 0, mb: 0, pl: 2.5 }}>
      {value.map((item, index) => <Box component="li" key={index}><SnapshotValue value={item}/></Box>)}
    </Box>
    : <Typography variant="body2" color="text.secondary">None Recorded</Typography>;
  if (value && typeof value === 'object') return <SnapshotFields snapshot={value as Record<string, unknown>}/>;
  return <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
    {typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value ?? '—')}
  </Typography>;
}

function ReviewForm({ onReview, pending, failed }: {
  onReview: (review: Review) => void;
  pending: boolean;
  failed: boolean;
}) {
  const [decision, setDecision] = useState('ACCEPTED');
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onReview({ status: decision, comments: String(data.get('comments') ?? '').trim(),
      final_management_note: String(data.get('final_management_note') ?? '').trim() });
  }}>
    <TextField select label="Review Decision" value={decision} onChange={event => setDecision(event.target.value)}>
      <MenuItem value="ACCEPTED">Accept</MenuItem>
      <MenuItem value="ACCEPTED_WITH_MODIFICATION">Accept with Revisions</MenuItem>
      <MenuItem value="REJECTED">Reject</MenuItem>
    </TextField>
    <TextField name="comments" label="Review Reason" multiline required/>
    {decision !== 'REJECTED' && <TextField name="final_management_note" label="Final Management Note" multiline minRows={2}
      required={decision === 'ACCEPTED_WITH_MODIFICATION'}/>}
    {failed && <Alert severity="error">Unable to save the review. Check your reason and any required management note, or reload the advisory.</Alert>}
    <Box><Button type="submit" variant="contained" disabled={pending}>Save Review</Button></Box>
  </Stack>;
}
