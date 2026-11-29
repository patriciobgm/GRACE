import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { PageHeader } from '../components/PageHeader';

type AnalysisRequest =
  | { analysis_type: 'EXECUTIVE_BRIEF' }
  | { analysis_type: 'COMPLIANCE' | 'RISK'; entity_id: string };

export function GenerateAdvisoryButton({ request, label }: { request: AnalysisRequest; label: string }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const generate = useMutation({
    mutationFn: async () => (await api.post<{ id: string }>('/ai/analyses/generate/', request)).data,
    onSuccess: ({ id }) => {
      void cache.invalidateQueries({ queryKey: ['ai'] });
      void cache.invalidateQueries({ queryKey: ['dashboard'] });
      navigate(`/ai/reviews/${id}`);
    },
  });
  return <Stack spacing={1} alignItems="flex-start">
    <Button variant="contained" onClick={() => generate.mutate()} disabled={generate.isPending}>
      {generate.isPending ? 'Generating Advice…' : label}
    </Button>
    {generate.isError && <Alert severity="error">Unable to generate advice. Check your access and the configured provider.</Alert>}
  </Stack>;
}

export default function AIDecisionPage() {
  const { user } = useAuth();
  const canGenerate = ['GRC_ADMIN', 'EXECUTIVE', 'COMPLIANCE_OFFICER', 'AUDITOR'].includes(user?.role ?? '');
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="AI Decision Support" subtitle="Review the source records and rule-based summary before acting on AI advice."
      action={<Button component={Link} to="/ai/history">Open Review History</Button>}/>
    <Card><CardContent>
      <Stack spacing={1.5} alignItems="flex-start">
        {canGenerate && <>
          <Typography variant="h5">Executive GRC Brief</Typography>
          <GenerateAdvisoryButton request={{ analysis_type: 'EXECUTIVE_BRIEF' }} label="Generate Executive Brief"/>
        </>}
        <Typography>For advice on a single record, open an obligation or a risk you can access.</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <Button component={Link} to="/compliance/obligations">Open Obligations</Button>
          <Button component={Link} to="/risks">Open Risk Register</Button>
        </Stack>
      </Stack>
    </CardContent></Card>
  </Box>;
}
