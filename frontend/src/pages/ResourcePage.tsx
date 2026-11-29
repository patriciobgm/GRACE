import { Box, Button, Card, Chip, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Pagination, Typography } from '@mui/material';
import { Add, Refresh } from '@mui/icons-material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api, getResults, type Page } from '../api/client';
import { useAuth } from '../auth/useAuth';
import { ErrorState, EmptyState, Loading } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { PageHeader } from '../components/PageHeader';
import type { RecordRow } from '../types';
import { toTitleCase } from '../utils/text';
import { RunMonitoring } from './MonitoringAlertPage';

export type Column = { key: string; label: string; status?: boolean };
type Filter = { key: string; label: string; options: string[] };
const levels = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'];
const active = { key: 'active', label: 'Scope', options: ['true'] };
const overdue = { key: 'overdue', label: 'Deadline', options: ['true'] };
const filters: Record<string, Filter[]> = {
  '/risks/': [active, { key: 'inherent_risk_level', label: 'Inherent Risk', options: levels },
    { key: 'status', label: 'Status', options: ['OPEN', 'MONITORING', 'TREATING', 'CLOSED', 'ACCEPTED'] }],
  '/risk-mitigations/': [overdue],
  '/monitoring/alerts/': [active, { key: 'status', label: 'Status', options: ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] },
    { key: 'severity', label: 'Severity', options: ['INFO', 'WARNING', 'HIGH', 'CRITICAL'] }],
  '/compliance/obligations/': [overdue, { key: 'status', label: 'Status', options: ['DRAFT', 'ACTIVE', 'DUE_SOON', 'OVERDUE', 'COMPLETED', 'CANCELLED'] },
    { key: 'risk_level', label: 'Risk Level', options: levels }],
  '/compliance/findings/': [active, { key: 'status', label: 'Status', options: ['OPEN', 'IN_PROGRESS', 'CLOSED', 'ACCEPTED_RISK'] },
    { key: 'severity', label: 'Severity', options: levels }],
  '/compliance/corrective-actions/': [overdue],
  '/governance/objectives/': [{ key: 'status', label: 'Status', options: ['ACTIVE', 'AT_RISK', 'COMPLETED', 'DRAFT', 'CANCELLED'] }],
};
const details: Record<string, { base: string; primary: string }> = {
  '/risks/': { base: '/risks', primary: 'title' },
  '/risk-mitigations/': { base: '/risks/mitigations', primary: 'action' },
  '/monitoring/alerts/': { base: '/monitoring/alerts', primary: 'title' },
  '/governance/objectives/': { base: '/governance/objectives', primary: 'title' },
  '/governance/decisions/': { base: '/governance/decisions', primary: 'subject' },
  '/compliance/obligations/': { base: '/compliance/obligations', primary: 'title' },
  '/compliance/findings/': { base: '/compliance/findings', primary: 'finding_number' },
  '/compliance/corrective-actions/': { base: '/compliance/corrective-actions', primary: 'action' },
};

function format(value: unknown) {
  if (typeof value === 'boolean') return <Chip size="small" label={value ? 'Active' : 'Inactive'} color={value ? 'success' : 'default'} variant="outlined"/>;
  if (value && typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleString();
  return String(value ?? '—');
}

export default function ResourcePage({ title, subtitle, endpoint, columns, emptyMessage }: {
  title: string; subtitle: string; endpoint: string; columns: Column[]; emptyMessage: string;
}) {
  const { user } = useAuth();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const query = useQuery({
    queryKey: [endpoint, params.toString()], placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => (await api.get<Page<RecordRow> | RecordRow[]>(endpoint, { params, signal })).data,
  });
  const rows = query.data ? getResults(query.data) : [];
  const paginated = query.data && !Array.isArray(query.data) ? query.data : undefined;
  const count = paginated?.count ?? rows.length;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const detail = details[endpoint];
  const primary = columns.find(column => column.key === detail?.primary) ?? columns[0];
  const isDecision = endpoint === '/governance/decisions/';
  const canRecordDecision = ['GRC_ADMIN', 'SYSTEM_ADMIN'].includes(user?.role ?? '');
  const createPath = endpoint === '/risks/' ? '/risks/new' : isDecision && canRecordDecision ? '/governance/decisions/new' : null;
  const update = (key: string, value: string, replace = false) => setParams(previous => {
    const next = new URLSearchParams(previous);
    if (key !== 'page') next.delete('page');
    if (value) next.set(key, value);
    else next.delete(key);
    return next;
  }, { replace });

  const cell = (row: RecordRow, column: Column) => {
    const value = row[column.key];
    if (detail && column.key === primary.key) return <Link to={detail.base + '/' + row.id}
      state={{ back: location.pathname + location.search }}>{String(value)}</Link>;
    return column.status && value ? <StatusChip value={String(value)}/> : format(value);
  };
  const filtered = [...params.keys()].some(key => key !== 'page');
  const responseCode = isAxiosError(query.error) ? query.error.response?.status : undefined;

  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title={title} subtitle={subtitle} action={createPath
      ? <Button component={Link} to={createPath} state={{ back: location.pathname + location.search }}
        variant="contained" startIcon={<Add/>}>{isDecision ? 'Record Decision' : 'Register Risk'}</Button>
      : endpoint === '/monitoring/alerts/' ? <RunMonitoring/> : undefined}/>
    <Card aria-busy={query.isFetching}>
      <Stack direction={{ xs: 'column', sm: 'row' }} flexWrap="wrap" gap={1.5} sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
        <TextField size="small" label="Search Records" value={params.get('search') ?? ''}
          onChange={event => update('search', event.target.value, true)} sx={{ flex: { sm: '1 1 220px' }, minWidth: 0 }}/>
        {(filters[endpoint] ?? []).map(filter => <TextField select size="small" key={filter.key} label={filter.label}
          value={params.get(filter.key) ?? ''} onChange={event => update(filter.key, event.target.value)} sx={{ minWidth: 135 }}>
          <MenuItem value="">All</MenuItem>
          {filter.options.map(value => <MenuItem key={value} value={value}>{value === 'true' ? (filter.key === 'overdue' ? 'Overdue Only' : 'Active Only') : toTitleCase(value)}</MenuItem>)}
        </TextField>)}
        <Stack direction="row" alignItems="center" gap={1}>
          {filtered && <Button onClick={() => setParams({})}>Clear Filters</Button>}
          <Button startIcon={<Refresh/>} onClick={() => void query.refetch()} disabled={query.isFetching}>Refresh</Button>
        </Stack>
      </Stack>
      {(params.has('likelihood') || params.has('impact') || params.has('obligation')) && <Stack direction="row" gap={1}
        flexWrap="wrap" sx={{ pt: 1.5, px: 2 }}>
        {params.has('likelihood') && <Chip size="small" label={'Likelihood ' + params.get('likelihood')} onDelete={() => update('likelihood', '')}/>}
        {params.has('impact') && <Chip size="small" label={'Impact ' + params.get('impact')} onDelete={() => update('impact', '')}/>}
        {params.has('obligation') && <Chip size="small" label="Related Obligation Only" onDelete={() => update('obligation', '')}/>}
      </Stack>}
      {query.isPending ? <Loading/> : query.isError ? <Box sx={{ p: 2 }}>
        <ErrorState message={responseCode === 403 ? 'Your role cannot access this register.' : responseCode === 404 && page > 1 ? 'This page is no longer available.' : 'The register could not be loaded.'}
          onRetry={responseCode === 403 ? undefined : responseCode === 404 && page > 1 ? () => update('page', '') : () => void query.refetch()}/>
      </Box> : <>
        <Typography role="status" variant="body2" color="text.secondary" sx={{ px: 2, pt: 1.5, pb: 1 }}>
          {count.toLocaleString()} {count === 1 ? 'record' : 'records'}
        </Typography>
        {rows.length === 0 ? <EmptyState message={filtered ? 'Try a different search or clear the filters.' : emptyMessage}
          onClear={filtered ? () => setParams({}) : undefined}/> : <>
          <TableContainer sx={{ display: { xs: 'none', md: 'block' } }}>
            <Table size="small" aria-label={title}>
              <TableHead><TableRow>{columns.map(column => <TableCell scope="col" key={column.key}>{column.label}</TableCell>)}</TableRow></TableHead>
              <TableBody>{rows.map(row => <TableRow hover key={row.id}>
                {columns.map(column => <TableCell key={column.key} sx={{ overflowWrap: 'anywhere', fontWeight: column === primary ? 700 : undefined }}>
                  {cell(row, column)}
                </TableCell>)}
              </TableRow>)}</TableBody>
            </Table>
          </TableContainer>
          <Box component="ul" sx={{ display: { xs: 'block', md: 'none' }, m: 0, p: 0, listStyle: 'none' }}>
            {rows.map(row => <Box component="li" key={row.id} sx={{ px: 2, py: 1.75, borderTop: 1, borderColor: 'divider', overflowWrap: 'anywhere' }}>
              <Typography component="h2" variant="subtitle1" fontWeight={750}>{cell(row, primary)}</Typography>
              <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'minmax(80px, .65fr) minmax(0, 1fr)', gap: 1, mb: 0 }}>
                {columns.filter(column => column !== primary && row[column.key] != null).map(column => <Box key={column.key} sx={{ display: 'contents' }}>
                  <Typography component="dt" variant="body2" color="text.secondary">{column.label}</Typography>
                  <Typography component="dd" variant="body2" sx={{ m: 0 }}>{cell(row, column)}</Typography>
                </Box>)}
              </Box>
            </Box>)}
          </Box>
        </>}
        {paginated && count > 20 && <Pagination aria-label={title + ' pages'} page={page} count={Math.ceil(count / 20)} size="small"
          onChange={(_, value) => update('page', value > 1 ? String(value) : '')} sx={{ p: 2, borderTop: 1, borderColor: 'divider' }}/>}
      </>}
    </Card>
  </Box>;
}
