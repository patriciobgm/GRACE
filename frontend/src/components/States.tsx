import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import { InboxOutlined } from '@mui/icons-material';

export const Loading = () => <Stack role="status" aria-label="Loading" spacing={1.25} sx={{ p: 2.5 }}>
  <Skeleton width="35%"/><Skeleton variant="rounded" height={42}/><Skeleton variant="rounded" height={42}/>
</Stack>;

export const ErrorState = ({ message = 'Unable to load this GRACE record.', onRetry }: {
  message?: string; onRetry?: () => void;
}) => <Alert severity="error" action={onRetry && <Button color="inherit" onClick={onRetry}>Retry</Button>}>{message}</Alert>;

export const EmptyState = ({ message, title = 'No Records to Show', onClear }: {
  message: string; title?: string; onClear?: () => void;
}) => <Stack spacing={1} alignItems="center" sx={{ py: 5, px: 2, textAlign: 'center' }}>
  <Box sx={{ bgcolor: 'primary.light', color: 'primary.main', borderRadius: 2, display: 'grid', placeItems: 'center', p: 1.25 }}>
    <InboxOutlined aria-hidden="true"/>
  </Box>
  <Typography fontWeight={700}>{title}</Typography>
  <Typography variant="body2" color="text.secondary">{message}</Typography>
  {onClear && <Button onClick={onClear}>Clear Filters</Button>}
</Stack>;

