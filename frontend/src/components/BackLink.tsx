import { ArrowBack } from '@mui/icons-material';
import { Button } from '@mui/material';
import { Link, useLocation } from 'react-router-dom';

export function BackLink({ fallback, label }: { fallback: string; label: string }) {
  const state = useLocation().state as { back?: string; backLabel?: string } | null;
  const from = state?.back;
  const safe = from && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\') ? from : undefined;
  return <Button component={Link} to={safe ?? fallback} startIcon={<ArrowBack/>}>
    {(safe && state?.backLabel) || label}
  </Button>;
}
