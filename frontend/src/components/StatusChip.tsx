import {Chip} from '@mui/material';
import {toTitleCase} from '../utils/text';
const colors:Record<string,'default'|'success'|'warning'|'error'|'info'>={LOW:'success',ON_TRACK:'success',COMPLETED:'success',ACCEPTED:'success',NORMAL:'success',MODERATE:'warning',WATCH:'warning',WARNING:'warning',PENDING:'warning',PENDING_REVIEW:'warning',HIGH:'error',CRITICAL:'error',AT_RISK:'error',OVERDUE:'error',REJECTED:'error',OPEN:'info',ACTIVE:'info',IN_PROGRESS:'info'};
export function StatusChip({value}:{value:string}){const color=colors[value]||'default';return <Chip size="small" variant="outlined" color={color} sx={color==='warning'?{bgcolor:'warning.main',color:'warning.contrastText',borderColor:'#D5D500'}:undefined} label={toTitleCase(value)}/>}

