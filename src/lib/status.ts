import type { LeaseStats } from './lease';

// Status colours are reserved for state and always ship with an icon + label.
export const STATUS = {
  good: '#0aac23',
  warning: '#fbb315',
  critical: '#dc3c3d',
} as const;

export type Tone = keyof typeof STATUS;

export function toneFor(s: LeaseStats): Tone {
  if (s.status === 'over' || s.projectedOverMiles > s.totalAllowance * 0.02) return 'critical';
  if (s.variance > 0 || s.projectedOverMiles > 0) return 'warning';
  return 'good';
}

export function headline(s: LeaseStats): { label: string; tone: Tone } {
  if (!s.hasReadings) return { label: 'Log your first odometer reading', tone: 'good' };
  if (s.overNowMiles > 0) return { label: 'Over your total allowance', tone: 'critical' };
  if (s.status === 'over') return { label: 'Ahead of your allowance', tone: 'critical' };
  if (s.status === 'under') return { label: 'Under your allowance', tone: 'good' };
  return { label: 'Right on pace', tone: s.variance > 0 ? 'warning' : 'good' };
}
