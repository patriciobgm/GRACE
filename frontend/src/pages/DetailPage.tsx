import { lazy } from 'react';
import { useParams } from 'react-router-dom';

const pages = {
  obligation: lazy(() => import('./ObligationDetailPage')),
  risk: lazy(() => import('./RiskDetailPage')),
  decision: lazy(() => import('./GovernanceDecisionPage')),
  objective: lazy(() => import('./StrategicObjectivePage')),
};

export default function DetailPage({ kind }: { kind: keyof typeof pages }) {
  const { id } = useParams();
  const Page = pages[kind];
  return id ? <Page key={id} id={id}/> : null;
}
