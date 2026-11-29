import {Box,Card,CardContent,Tab,Tabs,Typography} from '@mui/material'; import {useState} from 'react'; import {useParams} from 'react-router-dom';
import {toTitleCase} from '../utils/text';
import ObligationDetailPage from './ObligationDetailPage';
import RiskDetailPage from './RiskDetailPage';
import GovernanceDecisionPage from './GovernanceDecisionPage';
import StrategicObjectivePage from './StrategicObjectivePage';

export default function DetailPage({kind}:{kind:'risk'|'obligation'|'objective'|'decision'|'finding'}) {
  const {id} = useParams();
  if (kind === 'obligation' && id) return <ObligationDetailPage key={id} id={id}/>;
  if (kind === 'risk' && id) return <RiskDetailPage key={id} id={id}/>;
  if (kind === 'decision' && id) return <GovernanceDecisionPage key={id} id={id}/>;
  if (kind === 'objective' && id) return <StrategicObjectivePage key={id} id={id}/>;
  if (kind === 'finding') return <PlaceholderDetail id={id}/>;
  return null;
}

function PlaceholderDetail({id}:{id?:string}){const [tab,setTab]=useState(0);const tabs=['Overview','Activity History'];return <Box sx={{p:3}}><Typography variant="h4">{toTitleCase('finding detail')}</Typography><Typography color="text.secondary">Record {id}</Typography><Card sx={{mt:3}}><Tabs value={tab} onChange={(_,v)=>setTab(v)} variant="scrollable">{tabs.map(t=><Tab key={t} label={t}/>)}</Tabs><CardContent><Typography>{tabs[tab]} information is loaded from the corresponding GRACE API record.</Typography></CardContent></Card></Box>}

