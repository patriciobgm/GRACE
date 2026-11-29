import { Box, Card, CardContent, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { PageHeader } from '../components/PageHeader';
import { Loading, ErrorState } from '../components/States';
import { StatusChip } from '../components/StatusChip';
import { toTitleCase } from '../utils/text';

type Cell = { likelihood: number; impact: number; score: number; count: number };
type Range = { level: string; min: number; max: number };
type HeatMap = { cells: Cell[]; total: number; legend: Range[] };
const shades: Record<string, string> = { LOW: '#def2e0', MODERATE: '#fff4cb', HIGH: '#ffe0c7', CRITICAL: '#fbdcde' };
const scale = [1, 2, 3, 4, 5];

export default function HeatMapPage() {
  const [params] = useSearchParams();
  const active = params.get('active') === 'true';
  const heat = useQuery({
    queryKey: ['heat', active],
    queryFn: async () => (await api.get<HeatMap>('/risks/heat-map/', { params: active ? { active } : {} })).data,
  });
  const data = heat.data;
  return <Box sx={{ p: { xs: 2, md: 3.5 } }}>
    <PageHeader title="Risk Heat Map" subtitle={active
      ? 'Select a cell to view active risks at that likelihood and impact.'
      : 'Select a cell to view risks at that likelihood and impact.'}/>
    {heat.isPending && <Loading/>}
    {heat.isError && <ErrorState message="The heat map could not be loaded." onRetry={() => void heat.refetch()}/>}
    {data && <Card><CardContent>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {data.total} {active ? 'active ' : ''}{data.total === 1 ? 'risk' : 'risks'} in your scope
      </Typography>
      <Box component="table" sx={{ width: '100%', maxWidth: 760, tableLayout: 'fixed', borderSpacing: { xs: '3px', sm: '6px' } }}>
        <Box component="caption" sx={{ fontWeight: 700, mb: 1 }}>Impact</Box>
        <colgroup><col style={{ width: '15%' }}/><col span={5}/></colgroup>
        <thead><tr><th aria-label="Likelihood"/>{scale.map(impact => <th key={impact} scope="col">{impact}</th>)}</tr></thead>
        <tbody>{[...scale].reverse().map(likelihood => <tr key={likelihood}>
          <th scope="row" aria-label={'Likelihood ' + likelihood}>{likelihood}</th>
          {scale.map(impact => {
            const cell = data.cells.find(value => value.likelihood === likelihood && value.impact === impact);
            const level = data.legend.find(range => cell && range.min <= cell.score && range.max >= cell.score)?.level ?? 'LOW';
            const label = 'Likelihood ' + likelihood + ', Impact ' + impact + ', ' + toTitleCase(level) + ', ' + (cell?.count ?? 0) + ' risks';
            return <Box component="td" key={impact} sx={{ bgcolor: shades[level], borderRadius: 1, textAlign: 'center', p: 0 }}>
              {cell?.count ? <Link to={'/risks?likelihood=' + likelihood + '&impact=' + impact + (active ? '&active=true' : '')}
                aria-label={label} style={{ color: 'inherit', display: 'grid', minHeight: 44, placeItems: 'center', fontWeight: 750 }}>{cell.count}</Link>
                : <Box sx={{ py: 1.25 }} aria-label={label}>0</Box>}
            </Box>;
          })}
        </tr>)}</tbody>
      </Box>
      <Typography variant="body2" fontWeight={700} sx={{ mt: 1 }}>Rows Show Likelihood</Typography>
      <Stack direction="row" gap={.75} flexWrap="wrap" sx={{ mt: 2 }}>
        {data.legend.map(range => <Stack direction="row" gap={.5} alignItems="center" key={range.level}>
          <StatusChip value={range.level}/><Typography variant="caption" color="text.secondary">{range.min}–{range.max}</Typography>
        </Stack>)}
      </Stack>
    </CardContent></Card>}
  </Box>;
}
