import { useState } from 'react';
import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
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
  const [page, setPage] = useState(1);
  const history = useQuery({
    queryKey: ['ai', 'history', page],
    queryFn: async () => (await api.get<Page<Analysis>>('/ai/analyses/', { params: { page } })).data,
  });
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="AI Review History" subtitle="Open an advisory record to inspect its sources, comparison, and review."/>
    {history.isPending && <Loading/>}
    {history.isError && <ErrorState message="Unable to load the AI review history."/>}
    {history.data?.results.length === 0 && <EmptyState message="No analyses are available."/>}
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
          <Button component={Link} to={`/ai/reviews/${item.id}`}>Open Advisory</Button>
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
