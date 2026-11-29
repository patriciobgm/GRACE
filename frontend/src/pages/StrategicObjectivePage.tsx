import { useState } from 'react';
import { Box, Button, Card, CardContent, LinearProgress, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';

type Objective = {
  title: string;
  objective_code: string;
  description: string;
  office_name: string;
  start_date: string;
  target_date: string;
  status: string;
  priority: string;
  progress_percentage: number;
};
type KPI = {
  id: string;
  name: string;
  target_value: string;
  unit_of_measure: string;
  reporting_state: { status: string };
  latest_measurement: { value: string; assessment: { status: string } } | null;
};
type Decision = { id: string; subject: string; decision_number: string; effective_status: string };

export default function StrategicObjectivePage({ id }: { id: string }) {
  const [kpiPage, setKpiPage] = useState(1);
  const [decisionPage, setDecisionPage] = useState(1);
  const objective = useQuery({
    queryKey: ['strategic-objective', id],
    queryFn: async () => (await api.get<Objective>(`/governance/objectives/${id}/`)).data,
  });
  const kpis = useQuery({
    queryKey: ['strategic-objective', id, 'kpis', kpiPage],
    enabled: objective.isSuccess,
    queryFn: async () => (await api.get<Page<KPI>>('/governance/kpis/', {
      params: { strategic_objective: id, page: kpiPage },
    })).data,
  });
  const decisions = useQuery({
    queryKey: ['strategic-objective', id, 'decisions', decisionPage],
    enabled: objective.isSuccess,
    queryFn: async () => (await api.get<Page<Decision>>('/governance/decisions/', {
      params: { strategic_objective: id, page: decisionPage },
    })).data,
  });
  if (objective.isPending) return <Loading/>;
  const back = <BackLink fallback="/governance/objectives" label="Back to Objectives"/>;
  if (objective.isError) return <Box sx={{ p: 3 }}><ErrorState message="This objective could not be opened."/>{back}</Box>;
  const record = objective.data;
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={record.title} subtitle={record.objective_code} action={back}/>
    <Stack spacing={2}>
      <Card><CardContent><Stack spacing={1.25}>
        <Stack direction="row" spacing={1}><StatusChip value={record.status}/><StatusChip value={record.priority}/></Stack>
        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{record.description}</Typography>
        <Typography>Responsible Office: {record.office_name}</Typography>
        <Typography>Start Date: {record.start_date} · Target Date: {record.target_date}</Typography>
        <Typography>Recorded Objective Progress: {record.progress_percentage}%</Typography>
        <LinearProgress variant="determinate" value={record.progress_percentage} aria-label="Objective Progress"/>
      </Stack></CardContent></Card>

      <Card><CardContent><Stack spacing={1.5}>
        <Typography variant="h5">Key Performance Indicators</Typography>
        {kpis.isPending && <Loading/>}
        {kpis.isError && <ErrorState message="Unable to load the KPIs."/>}
        {kpis.data?.results.length === 0 && <EmptyState message="No KPIs are configured for this objective."/>}
        {kpis.data?.results.map(item => <Stack key={item.id} direction={{ xs: 'column', sm: 'row' }} spacing={1}
          alignItems={{ sm: 'center' }}>
          <Box sx={{ flex: 1 }}>
            <Button component={Link} to={`/governance/kpis/${item.id}`}>{item.name}</Button>
            <Typography variant="body2">Target: {item.target_value} {item.unit_of_measure}
              {item.latest_measurement ? ` · Latest: ${item.latest_measurement.value} ${item.unit_of_measure}` : ' · No recorded measurement'}
            </Typography>
          </Box>
          {item.latest_measurement && <StatusChip value={item.latest_measurement.assessment.status}/>}
          {item.reporting_state.status === 'MISSING' && <StatusChip value="MEASUREMENT_MISSING"/>}
        </Stack>)}
        {kpis.data && <ObjectivePageControls data={kpis.data} page={kpiPage} setPage={setKpiPage}/>}
      </Stack></CardContent></Card>

      <Card><CardContent><Stack spacing={1.5}>
        <Typography variant="h5">Related Decisions</Typography>
        {decisions.isPending && <Loading/>}
        {decisions.isError && <ErrorState message="Unable to load related decisions."/>}
        {decisions.data?.results.length === 0 && <EmptyState message="No visible decisions are linked to this objective."/>}
        {decisions.data?.results.map(item => <Stack key={item.id} direction={{ xs: 'column', sm: 'row' }}
          spacing={1} alignItems={{ sm: 'center' }}>
          <Box sx={{ flex: 1 }}>
            <Button component={Link} to={`/governance/decisions/${item.id}`}>{item.subject}</Button>
            <Typography variant="body2">{item.decision_number}</Typography>
          </Box>
          <StatusChip value={item.effective_status}/>
        </Stack>)}
        {decisions.data && <ObjectivePageControls data={decisions.data} page={decisionPage} setPage={setDecisionPage}/>}
      </Stack></CardContent></Card>
    </Stack>
  </Box>;
}

export function ObjectivePageControls<T>({ data, page, setPage }: { data: Page<T>; page: number; setPage: (value: number) => void }) {
  if (!data.previous && !data.next) return null;
  return <Stack direction="row" spacing={1} alignItems="center">
    <Button disabled={!data.previous} onClick={() => setPage(page - 1)}>Previous</Button>
    <Typography>Page {page}</Typography>
    <Button disabled={!data.next} onClick={() => setPage(page + 1)}>Next</Button>
  </Stack>;
}
