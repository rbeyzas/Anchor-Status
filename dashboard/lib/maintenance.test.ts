import { describe, expect, it } from 'vitest';
import { formatWindow, listedMaintenance, maintenanceState, parseUtcInput, windowProblem } from './maintenance';
import type { MaintenanceView } from './types';

const w: MaintenanceView = {
  startsAt: '2027-01-02T12:00:00.000Z',
  endsAt: '2027-01-04T12:00:00.000Z',
  announcedAt: '2026-12-31T09:00:00.000Z',
  noteHash: 'cd'.repeat(32),
  cancelled: false,
};
const at = (iso: string) => new Date(iso);

describe('maintenanceState', () => {
  it('runs from its start up to, not including, its end, as the contract does', () => {
    expect(maintenanceState(w, at('2027-01-02T11:59:59Z'))).toBe('upcoming');
    expect(maintenanceState(w, at('2027-01-02T12:00:00Z'))).toBe('running');
    expect(maintenanceState(w, at('2027-01-04T11:59:59Z'))).toBe('running');
    expect(maintenanceState(w, at('2027-01-04T12:00:00Z'))).toBe('ended');
  });

  it('is cancelled whatever the time', () => {
    for (const t of ['2027-01-01T00:00:00Z', '2027-01-03T00:00:00Z', '2027-02-01T00:00:00Z'])
      expect(maintenanceState({ ...w, cancelled: true }, at(t))).toBe('cancelled');
  });
});

describe('listedMaintenance', () => {
  it('stays on the card until the announced end, cancelled or not', () => {
    const during = at('2027-01-03T12:00:00Z');
    expect(listedMaintenance(w, during)).toBe(w);
    const cancelled = { ...w, cancelled: true };
    expect(listedMaintenance(cancelled, during)).toBe(cancelled);
    expect(listedMaintenance(w, at('2027-01-04T12:00:00Z'))).toBeUndefined();
    expect(listedMaintenance(undefined, during)).toBeUndefined();
  });
});

describe('formatWindow', () => {
  it('is in UTC, with the day once when it is the same', () => {
    expect(formatWindow(w)).toBe('2 Jan 12:00 to 4 Jan 12:00 UTC');
    expect(formatWindow({ startsAt: '2027-01-02T22:30:00.000Z', endsAt: '2027-01-02T23:45:00.000Z' })).toBe('2 Jan 22:30 to 23:45 UTC');
  });
});

describe('the announce form', () => {
  it('reads a datetime-local value as UTC', () => {
    expect(parseUtcInput('2027-01-02T12:00')?.toISOString()).toBe('2027-01-02T12:00:00.000Z');
    expect(parseUtcInput('')).toBeNull();
    expect(parseUtcInput('2027-13-02T12:00')).toBeNull();
  });

  it('refuses what the contract would refuse', () => {
    const now = at('2026-12-31T09:00:00Z');
    const h = (n: number) => new Date(now.getTime() + n * 3_600_000);
    expect(windowProblem(h(1), h(73), now)).toBeNull();
    expect(windowProblem(h(1), h(73.1), now)).toMatch(/72 hours/);
    expect(windowProblem(h(-1), h(1), now)).toMatch(/5 minutes/);
    expect(windowProblem(h(0), h(1), now)).toMatch(/5 minutes/);
    expect(windowProblem(h(2), h(2), now)).toMatch(/end after/);
    expect(windowProblem(h(60 * 24), h(60 * 24 + 1), now)).toBeNull();
    expect(windowProblem(h(60 * 24 + 1), h(60 * 24 + 2), now)).toMatch(/60 days/);
  });
});
