import type { MaintenanceView } from './types';

// The limits AnchorRegistry enforces (contracts/anchor-registry/src/lib.rs).
export const MAX_MAINTENANCE_HOURS = 72;
export const MAX_NOTICE_DAYS = 60;
/** The contract refuses a start before the ledger's time, and a signature
 * takes a moment to arrive. */
const MIN_LEAD_MS = 5 * 60_000;

export type MaintenanceState = 'upcoming' | 'running' | 'ended' | 'cancelled';

/** Where the window stands. `now` is compared as the contract does:
 * running from startsAt, over at endsAt. */
export function maintenanceState(m: MaintenanceView, now: Date = new Date()): MaintenanceState {
  if (m.cancelled) return 'cancelled';
  if (now.getTime() < Date.parse(m.startsAt)) return 'upcoming';
  return now.getTime() < Date.parse(m.endsAt) ? 'running' : 'ended';
}

/** The window as the list shows it: until the end that was announced, a
 * cancelled one included, so whoever planned around it sees it is off. The
 * detail view keeps the latest window for good. */
export function listedMaintenance(m: MaintenanceView | undefined, now: Date = new Date()): MaintenanceView | undefined {
  return m && now.getTime() < Date.parse(m.endsAt) ? m : undefined;
}

export const MAINTENANCE_LABEL: Record<MaintenanceState, string> = {
  upcoming: 'Maintenance planned',
  running: 'In maintenance',
  ended: 'Maintenance ended',
  cancelled: 'Maintenance cancelled',
};

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const day = (iso: string) => DAY.format(new Date(iso));
const time = (iso: string) => new Date(iso).toISOString().slice(11, 16);

/** "2 Jan 12:00 to 4 Jan 12:00 UTC"; the day once when both are on it. */
export function formatWindow(m: Pick<MaintenanceView, 'startsAt' | 'endsAt'>): string {
  const sameDay = m.startsAt.slice(0, 10) === m.endsAt.slice(0, 10);
  return `${day(m.startsAt)} ${time(m.startsAt)} to ${sameDay ? '' : `${day(m.endsAt)} `}${time(m.endsAt)} UTC`;
}

/** A datetime-local value read as UTC, whatever the visitor's time zone;
 * null when it is not a full date and time. */
export function parseUtcInput(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const at = new Date(`${value}:00Z`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** Why the contract would refuse this window, or null. */
export function windowProblem(start: Date, end: Date, now: Date = new Date()): string | null {
  if (start.getTime() < now.getTime() + MIN_LEAD_MS) return 'It must start at least 5 minutes from now, so your signature arrives before it.';
  if (start.getTime() > now.getTime() + MAX_NOTICE_DAYS * 86_400_000) return `It can start at most ${MAX_NOTICE_DAYS} days from now.`;
  if (end.getTime() <= start.getTime()) return 'It must end after it starts.';
  if (end.getTime() - start.getTime() > MAX_MAINTENANCE_HOURS * 3_600_000) return `It can last at most ${MAX_MAINTENANCE_HOURS} hours.`;
  return null;
}
