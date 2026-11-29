import { Chip } from '@mui/material';
import { toTitleCase } from '../utils/text';

const tones = {
  calm: ['#EAEEF0', '#394B56'],
  info: ['#EAF3FA', '#255881'],
  green: ['#E8F5EA', '#176039'],
  amber: ['#FFF3CD', '#6C4B00'],
  red: ['#FBEDEB', '#8B2824'],
  critical: ['#962A26', '#FFFFFF'],
};
const colors: Record<string, keyof typeof tones> = {
  LOW: 'green', ON_TRACK: 'green', COMPLETED: 'green', ACCEPTED: 'green', VERIFIED: 'green',
  RESOLVED: 'green', ACCEPTED_WITH_MODIFICATION: 'green', NORMAL: 'green',
  WATCH: 'amber', WARNING: 'amber', MODERATE: 'amber', PENDING: 'amber', PENDING_REVIEW: 'amber',
  PENDING_VERIFICATION: 'amber', MEASUREMENT_MISSING: 'amber', NEEDS_REVISION: 'amber', RETURNED_FOR_REVISION: 'amber',
  HIGH: 'red', AT_RISK: 'red', OVERDUE: 'red', REJECTED: 'red', CRITICAL: 'critical',
  OPEN: 'info', ACTIVE: 'info', IN_PROGRESS: 'info', ACKNOWLEDGED: 'info',
};
export function StatusChip({ value }: { value: string }) {
  const [backgroundColor, color] = tones[colors[value] ?? 'calm'];
  return <Chip size="small" label={toTitleCase(value)} sx={{ backgroundColor, color, fontWeight: 700, borderRadius: 1.5 }} />;
}
