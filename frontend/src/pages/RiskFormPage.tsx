import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Grid, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useNavigate } from 'react-router-dom';
import { api, type Page } from '../api/client';
import { BackLink } from '../components/BackLink';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { toTitleCase } from '../utils/text';

type Choice = { id: string; name?: string; full_name?: string };
const fields = [
  ['risk_code', 'Risk Code'], ['title', 'Title'], ['description', 'Description'],
  ['cause', 'Cause'], ['potential_impact', 'Potential Impact'], ['existing_controls', 'Existing Controls'],
] as const;
const pairs = [
  { label: 'Inherent Risk', likelihood: 'likelihood', impact: 'impact' },
  { label: 'Residual Risk', likelihood: 'residual_likelihood', impact: 'residual_impact' },
] as const;

async function loadChoices(endpoint: string, signal: AbortSignal): Promise<Choice[]> {
  const choices: Choice[] = [];
  for (let page = 1; ; page += 1) {
    const { data } = await api.get<Page<Choice> | Choice[]>(endpoint, { params: { page, is_active: true }, signal });
    if (Array.isArray(data)) return data;
    choices.push(...data.results);
    if (!data.next) return choices;
  }
}

function initialForm() {
  const today = new Date();
  const review = new Date(today);
  review.setDate(review.getDate() + 30);
  const dateValue = (date: Date) => [
    date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'),
  ].join('-');
  return {
    risk_code: 'RSK-' + today.getFullYear() + '-', title: '', description: '', category: '', office: '', risk_owner: '',
    date_identified: dateValue(today), cause: '', potential_impact: '', existing_controls: '', likelihood: 3, impact: 3,
    residual_likelihood: 2, residual_impact: 2, status: 'OPEN', review_date: dateValue(review),
  };
}

export default function RiskFormPage() {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [form, setForm] = useState(initialForm);
  const field = (key: keyof typeof form, value: string | number) => setForm(current => ({ ...current, [key]: value }));
  const choices = useQuery({
    queryKey: ['risk-form'],
    queryFn: async ({ signal }) => {
      const [categories, offices, users] = await Promise.all([
        loadChoices('/risk-categories/', signal), loadChoices('/offices/', signal), loadChoices('/users/', signal),
      ]);
      return { categories, offices, users };
    },
  });
  const save = useMutation({
    mutationFn: () => api.post<{ id: string }>('/risks/', form),
    onSuccess: ({ data }) => {
      void cache.invalidateQueries({ queryKey: ['/risks/'] });
      void cache.invalidateQueries({ queryKey: ['dashboard'] });
      void cache.invalidateQueries({ queryKey: ['heat'] });
      navigate('/risks/' + data.id, { replace: true });
    },
  });
  const errors = isAxiosError<Record<string, string[]>>(save.error) && save.error.response?.status === 400
    ? save.error.response.data : undefined;

  return <Box sx={{ p: { xs: 2, md: 3.5 }, maxWidth: 1100, mx: 'auto' }}>
    <PageHeader title="Register Risk" subtitle="Document the risk, assign an owner, and assess likelihood and impact."
      action={<BackLink fallback="/risks" label="Back to Risk Register"/>}/>
    {choices.isPending && <Loading/>}
    {choices.isError && <ErrorState message="The available owners, offices, and categories could not be loaded." onRetry={() => void choices.refetch()}/>}
    {choices.data && <Stack component="form" spacing={2} onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      <Card><CardContent>
        <Typography variant="h5" component="h2" sx={{ mb: 2 }}>Risk Details</Typography>
        <Grid container spacing={2}>
          {fields.map(([key, label]) => {
            const multiline = key !== 'risk_code' && key !== 'title';
            return <Grid key={key} size={{ xs: 12, sm: key === 'risk_code' ? 4 : key === 'title' ? 8 : 6 }}>
              <TextField fullWidth id={key} label={label} multiline={multiline} minRows={multiline ? 2 : undefined}
                required={key !== 'existing_controls'} value={form[key]} onChange={event => field(key, event.target.value)}
                error={Boolean(errors?.[key])} helperText={errors?.[key]?.join(' ')}
                slotProps={{ htmlInput: { maxLength: key === 'risk_code' ? 30 : key === 'title' ? 255 : undefined } }}/>
            </Grid>;
          })}
        </Grid>
      </CardContent></Card>
      <Card><CardContent>
        <Typography variant="h5" component="h2" sx={{ mb: 2 }}>Ownership and Review</Typography>
        <Grid container spacing={2}>
          {([
            ['category', 'Category', choices.data.categories], ['office', 'Office', choices.data.offices],
            ['risk_owner', 'Risk Owner', choices.data.users],
          ] as const).map(([key, label, options]) => <Grid size={{ xs: 12, sm: 4 }} key={key}>
            <TextField select fullWidth required id={key} label={label} value={form[key]} onChange={event => field(key, event.target.value)}
              error={Boolean(errors?.[key])} helperText={errors?.[key]?.join(' ')}>
              {options.map(option => <MenuItem key={option.id} value={option.id}>{option.name ?? option.full_name}</MenuItem>)}
            </TextField>
          </Grid>)}
          {([['date_identified', 'Date Identified'], ['review_date', 'Review Date']] as const).map(([key, label]) => <Grid size={{ xs: 12, sm: 6 }} key={key}>
            <TextField fullWidth required type="date" id={key} label={label} value={form[key]}
              error={Boolean(errors?.[key])} helperText={errors?.[key]?.join(' ')} slotProps={{ inputLabel: { shrink: true } }}
              onChange={event => field(key, event.target.value)}/>
          </Grid>)}
        </Grid>
      </CardContent></Card>
      <Card><CardContent>
        <Typography variant="h5" component="h2" sx={{ mb: 1 }}>Risk Assessment</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Score equals likelihood × impact. GRACE calculates the final score when you save.</Typography>
        <Grid container spacing={2}>
          {pairs.map(pair => {
            const score = form[pair.likelihood] * form[pair.impact];
            const level = score <= 4 ? 'LOW' : score <= 9 ? 'MODERATE' : score <= 16 ? 'HIGH' : 'CRITICAL';
            return <Grid size={{ xs: 12, sm: 6 }} key={pair.label}>
              <Stack spacing={1.5} component="fieldset" sx={{ m: 0, minWidth: 0, p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                <Typography component="legend" variant="subtitle2">{pair.label}</Typography>
                <Stack direction="row" spacing={1.5}>
                  {[pair.likelihood, pair.impact].map(key => <TextField select fullWidth key={key} size="small" id={key}
                    label={toTitleCase(key.replace('residual_', ''))} value={form[key]} onChange={event => field(key, Number(event.target.value))}>
                    {[1, 2, 3, 4, 5].map(value => <MenuItem key={value} value={value}>{value}</MenuItem>)}
                  </TextField>)}
                </Stack>
                <Stack direction="row" gap={1} alignItems="center" aria-live="polite">
                  <Typography variant="body2" fontWeight={700}>Score {score}</Typography><StatusChip value={level}/>
                </Stack>
              </Stack>
            </Grid>;
          })}
        </Grid>
      </CardContent></Card>
      {save.isError && <Alert severity="error">The risk could not be saved. Check the form and try again.</Alert>}
      <Box><Button variant="contained" type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save Risk'}</Button></Box>
    </Stack>}
  </Box>;
}
