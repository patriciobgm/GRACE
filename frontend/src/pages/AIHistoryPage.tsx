import { Box, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { toTitleCase } from '../utils/text';

type Analysis = {
  id: string;
  analysis_type: string;
  human_review_status: string;
  requested_at: string;
  provider: string;
  model_name: string;
  input_snapshot: { title?: string };
};

export default function AIHistoryPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page')) || 1;
  const status = params.get('human_review_status') ?? '';
  const setPage = (value: number) => {
    const next = new URLSearchParams(params);
    if (value === 1) next.delete('page');
    else next.set('page', String(value));
    setParams(next);
  };
  const history = useQuery({
    queryKey: ['ai', 'history', page, status],
    queryFn: async () => (await api.get<Page<Analysis>>('/ai/analyses/', { params: { page, human_review_status: status } })).data,
  });
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="AI Review History" subtitle="Open an advisory record to inspect its sources, comparison, and review."/>
    <TextField select size="small" label="Review Status" value={status} sx={{ minWidth: 200, mb: 2 }}
      onChange={event => setParams(event.target.value ? { human_review_status: event.target.value } : {})}>
      <MenuItem value="">All Statuses</MenuItem>
      {['PENDING_REVIEW', 'ACCEPTED', 'REJECTED', 'ACCEPTED_WITH_MODIFICATION'].map(value => <MenuItem key={value} value={value}>{toTitleCase(value)}</MenuItem>)}
    </TextField>
    {history.isPending && <Loading/>}
    {history.isError && <ErrorState message="Unable to load the AI review history." onRetry={() => void history.refetch()}/>}
    {history.data?.results.length === 0 && <EmptyState message={status ? "No analyses match this status." : "No analyses are available."} onClear={status ? () => setParams({}) : undefined}/>}
    <Stack spacing={1.5}>
      {history.data?.results.map(item => <Card key={item.id}><CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="h6">{item.input_snapshot.title || toTitleCase(item.analysis_type)}</Typography>
            <Typography variant="body2" color="text.secondary">
              {toTitleCase(item.provider)} · {item.model_name} · {new Date(item.requested_at).toLocaleString()}
            </Typography>
          </Box>
          <StatusChip value={item.human_review_status}/>
          <Button component={Link} to={`/ai/reviews/${item.id}`} state={{ back: location.pathname + location.search }}>Open Advisory</Button>
        </Stack>
      </CardContent></Card>)}
      {history.data && (history.data.previous || history.data.next) && <Stack direction="row" spacing={1} alignItems="center">
        <Button disabled={!history.data.previous} onClick={() => setPage(page - 1)}>Previous</Button>
        <Typography>Page {page}</Typography>
        <Button disabled={!history.data.next} onClick={() => setPage(page + 1)}>Next</Button>
      </Stack>}
    </Stack>
  </Box>;
}
