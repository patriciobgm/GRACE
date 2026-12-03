import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';

export function LpcLogo({ size, sx = [] }: { size: number; sx?: SxProps<Theme> }) {
  return <Box
    component="img"
    src={import.meta.env.BASE_URL + 'lpc-logo.png'}
    alt=""
    width={size}
    height={size}
    sx={[
      { display: 'block', flexShrink: 0, objectFit: 'contain' },
      ...(Array.isArray(sx) ? sx : [sx]),
    ]}
  />;
}
