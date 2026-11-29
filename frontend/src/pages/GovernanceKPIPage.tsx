import { lazy, Suspense, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Divider, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { PageHeader } from '../components/PageHeader';
import { EmptyState, ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { ObjectivePageControls } from './StrategicObjectivePage';

const KPITrend = lazy(() => import('./KPITrend'));

type Assessment = {
  status: string;
  direction: string;
  target: string;
  warning: string;
  critical: string;
  alert_severity: string | null;
  version: string;
};
type Measurement = {
  id: string;
  period_end: string;
  value: string;
  source_reference: string;
  notes: string;
  assessment: Assessment;
  recorded_by_name: string;
  created_at: string;
};
type KPI = {
  name: string;
  description: string;
  strategic_objective: string;
  objective_title: string;
  unit_of_measure: string;
  reporting_frequency: string;
  target_value: string;
  warning_threshold: string;
  critical_threshold: string;
  latest_measurement: Measurement | null;
  reporting_state: { status: string; expected_period_end: string | null };
  can_record_measurement: boolean;
};
const reportingMessages: Record<string, string> = {
  MISSING: 'The latest expected reporting period has no measurement.',
  REPORTED: 'The latest expected reporting period has been reported.',
  NOT_DUE: 'The first reporting period has yet to close.',
  INACTIVE: 'Reporting is inactive for this objective.',
  UNSUPPORTED_SCHEDULE: 'This KPI needs a Monthly, Quarterly, or Annual reporting schedule.',
};

export default function GovernanceKPIPage() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const period = search.get('period');
  const [page, setPage] = useState(1);
  const cache = useQueryClient();
  const key = ['governance-kpi', id];
  const base = `/governance/kpis/${id}/`;
  const kpi = useQuery({ queryKey: key, queryFn: async () => (await api.get<KPI>(base)).data });
  const history = useQuery({
    queryKey: [...key, 'measurements', page], enabled: kpi.isSuccess,
    queryFn: async () => (await api.get<Page<Measurement>>(`${base}measurements/`, { params: { page } })).data,
  });
  const linkedPeriod = useQuery({
    queryKey: [...key, 'period', period], enabled: kpi.isSuccess && Boolean(period),
    queryFn: async () => (await api.get<Page<Measurement>>(`${base}measurements/`, { params: { period_end: period } })).data.results[0] ?? null,
  });
  if (kpi.isPending) return <Loading/>;
  if (kpi.isError) return <Box sx={{ p: 3 }}>
    <ErrorState message="This KPI could not be opened."/>
    <Button component={Link} to="/governance/objectives">Back to Objectives</Button>
  </Box>;
  const record = kpi.data;
  const latest = record.latest_measurement;
  const nextPeriod = record.reporting_state.expected_period_end;
  const higher = Number(record.target_value) >= Number(record.warning_threshold);
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={record.name} subtitle={record.objective_title} action={
      <Button component={Link} to={`/governance/objectives/${record.strategic_objective}`}>Open Strategic Objective</Button>
    }/>
    <Stack spacing={2}>
      <Card><CardContent><Stack spacing={1.25}>
        {record.description && <Typography>{record.description}</Typography>}
        <Typography variant="h5">Thresholds and Reporting</Typography>
        <Typography>{record.reporting_frequency} · {record.unit_of_measure} · {higher ? 'Higher Is Better' : 'Lower Is Better'}</Typography>
        <Typography>Target: {record.target_value} · Warning: {record.warning_threshold} · Critical: {record.critical_threshold}</Typography>
        <Typography variant="body2">
          Results are on track at {higher ? '≥' : '≤'} target, on watch from warning to target, and at risk when worse than warning.
          The alert is critical at {higher ? '≤' : '≥'} the critical threshold.
        </Typography>
        <Alert severity={record.reporting_state.status === 'MISSING' ? 'warning' : 'info'}>
          {reportingMessages[record.reporting_state.status]}
          {nextPeriod && ` Expected period end: ${nextPeriod}.`}
        </Alert>
        {latest ? <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" spacing={1}>
          <Typography>Latest Measurement: {latest.value} {record.unit_of_measure} · Period Ending {latest.period_end}</Typography>
          <StatusChip value={latest.assessment.status}/>
        </Stack> : <Typography>No source-backed measurement has been recorded.</Typography>}
      </Stack></CardContent></Card>

      {period && <Card><CardContent><Stack spacing={1.25}>
        <Typography variant="h5">Alert Reporting Period</Typography>
        {linkedPeriod.isPending && <Loading/>}
        {linkedPeriod.isError && <ErrorState message="Unable to load the alert’s reporting period."/>}
        {linkedPeriod.isSuccess && (linkedPeriod.data
          ? <MeasurementEntry measurement={linkedPeriod.data} unit={record.unit_of_measure}/>
          : <Typography>No measurement is recorded for the period ending {period}.</Typography>)}
      </Stack></CardContent></Card>}

      {record.can_record_measurement && nextPeriod && <Card><CardContent>
        <MeasureForm base={base} maxDate={nextPeriod} suggestedDate={record.reporting_state.status === 'MISSING' ? nextPeriod : ''}
          onSaved={async () => {
            setPage(1);
            await Promise.all([
              cache.invalidateQueries({ queryKey: key }),
              cache.invalidateQueries({ queryKey: ['strategic-objective', record.strategic_objective] }),
              cache.invalidateQueries({ queryKey: ['dashboard'] }),
            ]);
          }}/>
      </CardContent></Card>}

      <Card><CardContent><Stack spacing={1.5}>
        <Typography component="h2" variant="h5">Measurement History</Typography>
        {history.data && history.data.results.length > 1 && <Suspense fallback={<Loading/>}>
          <KPITrend measurements={history.data.results} target={Number(record.target_value)} unit={record.unit_of_measure}/>
        </Suspense>}
        {history.isPending && <Loading/>}
        {history.isError && <ErrorState message="Unable to load the measurement history."/>}
        {history.data?.results.length === 0 && <EmptyState message="No measurements have been recorded."/>}
        {history.data?.results.map(item => <Stack key={item.id} spacing={1.25}>
          <Divider/><MeasurementEntry measurement={item} unit={record.unit_of_measure}/>
        </Stack>)}
        {history.data && <ObjectivePageControls data={history.data} page={page} setPage={setPage}/>}
      </Stack></CardContent></Card>
    </Stack>
  </Box>;
}

function MeasurementEntry({ measurement, unit }: { measurement: Measurement; unit: string }) {
  const { assessment } = measurement;
  return <Stack spacing={0.5}>
    <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} alignItems="center">
      <Typography variant="h6">{measurement.period_end} · {measurement.value} {unit}</Typography>
      <StatusChip value={assessment.status}/>
      {assessment.alert_severity && <StatusChip value={assessment.alert_severity}/>}
    </Stack>
    <Typography>Source Reference: {measurement.source_reference}</Typography>
    <Typography variant="body2">Target: {assessment.target} · Warning: {assessment.warning} · Critical: {assessment.critical}</Typography>
    {measurement.notes && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{measurement.notes}</Typography>}
    <Typography variant="caption" color="text.secondary">
      {measurement.recorded_by_name} · {new Date(measurement.created_at).toLocaleString()}
    </Typography>
  </Stack>;
}

function MeasureForm({ base, maxDate, suggestedDate, onSaved }: {
  base: string; maxDate: string; suggestedDate: string; onSaved: () => Promise<void>;
}) {
  const save = useMutation({
    mutationFn: (data: Record<string, string>) => api.post(`${base}measurements/`, data),
    onSuccess: onSaved,
  });
  return <Stack component="form" spacing={1.5} onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, String(value).trim()]));
    save.mutate(data, { onSuccess: () => form.reset() });
  }}>
    <Typography variant="h5">Record Measurement</Typography>
    <TextField type="date" name="period_end" label="Reporting Period End" required defaultValue={suggestedDate}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: maxDate } }}
      helperText="Use the final day of a closed reporting period."/>
    <TextField type="number" name="value" label="Measured Value" required slotProps={{ htmlInput: { step: '0.01' } }}/>
    <TextField name="source_reference" label="Source Reference" required slotProps={{ htmlInput: { maxLength: 255 } }}
      helperText="Use a document, report, or register reference that a reviewer can verify."/>
    <TextField name="notes" label="Measurement Notes" multiline minRows={2}/>
    {save.isError && <Alert severity="error">Unable to save this measurement. Check the reporting period, source reference, and whether the period was already recorded.</Alert>}
    {save.isSuccess && <Alert severity="success">Measurement recorded.</Alert>}
    <Box><Button type="submit" variant="contained" disabled={save.isPending}>Save Measurement</Button></Box>
  </Stack>;
}
