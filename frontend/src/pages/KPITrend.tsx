import { Box, Typography } from '@mui/material';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function KPITrend({ measurements, target, unit }: {
  measurements: { period_end: string; value: string }[]; target: number; unit: string;
}) {
  const points = [...measurements].sort((a, b) => a.period_end.localeCompare(b.period_end))
    .map(item => ({ period: item.period_end, value: Number(item.value) }));
  return <Box component="figure" sx={{ m: 0, minWidth: 0 }}>
    <Typography component="figcaption" variant="body2" color="text.secondary" sx={{ mb: 1 }}>
      Measurements on this page in {unit} · Dashed line shows the current target of {target}
    </Typography>
    <Box aria-hidden="true">
      <ResponsiveContainer width="100%" height={220} minWidth={0}>
        <LineChart data={points} margin={{ top: 12, right: 20, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="#DCE5DE" vertical={false}/>
          <XAxis dataKey="period" tickFormatter={(date: string) => date.slice(0, 7)} tick={{ fontSize: 11 }}/>
          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} width={45}/>
          <ReferenceLine y={target} ifOverflow="extendDomain" stroke="#795200" strokeDasharray="5 4"/>
          <Tooltip/>
          <Line type="linear" dataKey="value" name="Measurement" stroke="#0B6400" strokeWidth={2} isAnimationActive={false}/>
        </LineChart>
      </ResponsiveContainer>
    </Box>
  </Box>;
}
