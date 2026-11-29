import { Box, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export function PageHeader({ title, subtitle, eyebrow, action }: {
  title: string; subtitle?: string; eyebrow?: string; action?: ReactNode;
}) {
  return <Stack component="header" direction={{ xs: 'column', sm: 'row' }}
    alignItems={{ sm: 'center' }} justifyContent="space-between" gap={2.5} sx={{ mb: 3 }}>
    <Box sx={{ minWidth: 0 }}>
      {eyebrow && <Typography variant="overline" color="primary.main" fontWeight={750}>{eyebrow}</Typography>}
      <Typography component="h1" variant="h4" sx={{ overflowWrap: 'anywhere' }}>{title}</Typography>
      {subtitle && <Typography color="text.secondary" sx={{ mt: 0.75, maxWidth: 720 }}>{subtitle}</Typography>}
    </Box>
    {action && <Box className="no-print" sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'auto' } }}>{action}</Box>}
  </Stack>;
}
