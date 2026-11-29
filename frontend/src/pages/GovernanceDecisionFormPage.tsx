import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, MenuItem, Stack, TextField } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { PageHeader } from '../components/PageHeader';
import { ErrorState, Loading } from '../components/States';
import type { Decision } from './GovernanceDecisionPage';

type Choice = { id: string; name: string };
const decisionsUrl = '/governance/decisions/';
const fields = [
  { name: 'decision_number', label: 'Decision Number', maxLength: 30 },
  { name: 'subject', label: 'Decision Subject', maxLength: 255 },
  { name: 'source', label: 'Decision Source', maxLength: 100 },
  { name: 'meeting_reference', label: 'Meeting Reference', maxLength: 100 },
] as const;

export default function GovernanceDecisionFormPage() {
  const { id } = useParams();
  const decision = useQuery({
    queryKey: ['governance-decision', id],
    enabled: Boolean(id),
    queryFn: async () => (await api.get<Decision>(`${decisionsUrl}${id}/`)).data,
  });
  if (id && decision.isPending) return <Loading/>;
  if (id && (decision.isError || !decision.data?.can_edit)) return <Box sx={{ p: 3 }}>
    <ErrorState message="This decision cannot be edited."/>
    <Button component={Link} to={`/governance/decisions/${id}`}>Back to Decision</Button>
  </Box>;
  return <DecisionForm key={id ?? 'new'} decision={decision.data}/>;
}

function DecisionForm({ decision }: { decision?: Decision }) {
  const [office, setOffice] = useState(decision?.responsible_office ?? '');
  const [assignee, setAssignee] = useState(decision?.responsible_person ?? '');
  const [objective, setObjective] = useState(decision?.strategic_objective ?? '');
  const navigate = useNavigate();
  const cache = useQueryClient();
  const optionsUrl = `${decisionsUrl}assignment-options/`;
  const offices = useQuery({
    queryKey: ['governance-assignment-offices'],
    queryFn: async () => (await api.get<Choice[]>(optionsUrl)).data,
  });
  const assignees = useQuery({
    queryKey: ['governance-assignment-assignees', office],
    enabled: Boolean(office),
    queryFn: async () => (await api.get<Choice[]>(optionsUrl, { params: { office } })).data,
  });
  const objectives = useQuery({
    queryKey: ['governance-decision-objectives', office],
    enabled: Boolean(office),
    queryFn: async () => (await api.get<Choice[]>(`${decisionsUrl}objective-options/`, { params: { office } })).data,
  });
  const save = useMutation({
    mutationFn: async (payload: Record<string, string | null>) => decision
      ? (await api.patch<Decision>(`${decisionsUrl}${decision.id}/`, payload)).data
      : (await api.post<Decision>(decisionsUrl, payload)).data,
    onSuccess: record => {
      cache.setQueryData(['governance-decision', record.id], record);
      void cache.invalidateQueries({ queryKey: ['governance-decision', record.id] });
      void cache.invalidateQueries({ queryKey: [decisionsUrl] });
      void cache.invalidateQueries({ queryKey: ['dashboard'] });
      void cache.invalidateQueries({ queryKey: ['strategic-objective'] });
      navigate(`/governance/decisions/${record.id}`);
    },
  });
  const back = decision ? `/governance/decisions/${decision.id}` : '/governance/decisions';
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={decision ? 'Edit Decision and Assignment' : 'Record Governance Decision'}
      subtitle="Link the required action to its meeting record, assignee, and deadline."
      action={<Button component={Link} to={back}>Cancel</Button>}/>
    <Card><CardContent>
      <Stack component="form" spacing={2} onSubmit={event => {
        event.preventDefault();
        const data = Object.fromEntries(Array.from(new FormData(event.currentTarget), ([key, value]) => [key, String(value).trim()]));
        save.mutate({ ...data, responsible_office: office, responsible_person: assignee, strategic_objective: objective || null });
      }}>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' } }}>
          {fields.map(({ name, label, maxLength }) => <TextField key={name} name={name} label={label} required
            defaultValue={decision?.[name] ?? ''} slotProps={{ htmlInput: { maxLength } }}/>)}
          <TextField name="decision_date" label="Decision Date" type="date" required defaultValue={decision?.decision_date}
            slotProps={{ inputLabel: { shrink: true } }}/>
          <TextField name="deadline" label="Deadline" type="date" required defaultValue={decision?.deadline}
            slotProps={{ inputLabel: { shrink: true } }}/>
          <TextField select label="Responsible Office" value={offices.isSuccess ? office : ''} required
            onChange={event => { setOffice(event.target.value); setAssignee(''); setObjective(''); }} disabled={!offices.data?.length}>
            {decision && offices.isSuccess && !offices.data.some(option => option.id === decision.responsible_office) &&
              <MenuItem value={decision.responsible_office} disabled>{decision.office_name}</MenuItem>}
            {offices.data?.map(option => <MenuItem key={option.id} value={option.id}>{option.name}</MenuItem>)}
          </TextField>
          <TextField select label="Strategic Objective" disabled={!objectives.isSuccess}
            value={objectives.isSuccess ? objective : ''} onChange={event => setObjective(event.target.value)}>
            <MenuItem value="">None</MenuItem>
            {objectives.data?.map(option => <MenuItem key={option.id} value={option.id}>{option.name}</MenuItem>)}
          </TextField>
          <TextField select label="Assigned Person" value={assignees.isSuccess ? assignee : ''} required
            onChange={event => setAssignee(event.target.value)} disabled={!assignees.data?.length}>
            {decision && office === decision.responsible_office && assignees.isSuccess &&
              !assignees.data.some(option => option.id === decision.responsible_person) &&
              <MenuItem value={decision.responsible_person} disabled>{decision.responsible_person_name}</MenuItem>}
            {assignees.data?.map(option => <MenuItem key={option.id} value={option.id}>{option.name}</MenuItem>)}
          </TextField>
        </Box>
        <TextField name="description" label="Decision Description" required multiline minRows={2} defaultValue={decision?.description}/>
        <TextField name="required_action" label="Required Action" required multiline minRows={2} defaultValue={decision?.required_action}/>
        {(offices.isError || assignees.isError) && <Alert severity="error">Unable to load assignment options.</Alert>}
        {objectives.isError && <Alert severity="error">Unable to load strategic objectives for this office.</Alert>}
        {office && assignees.data?.length === 0 && <Alert severity="info">No eligible active assignees are available in this office.</Alert>}
        {save.isError && <Alert severity="error">Unable to save the decision. Check the decision number, dates, and assignment.</Alert>}
        <Box><Button type="submit" variant="contained" disabled={save.isPending || !assignee || !assignees.data?.some(option => option.id === assignee)}>
          {decision ? 'Save Decision' : 'Record Decision'}
        </Button></Box>
      </Stack>
    </CardContent></Card>
  </Box>;
}
