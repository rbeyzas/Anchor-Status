'use client';

import { SealCheck, Wrench } from '@phosphor-icons/react';
import { formatWindow, MAINTENANCE_LABEL, maintenanceState } from '@/lib/maintenance';
import type { MaintenanceView } from '@/lib/types';
import { StatusChip } from './StatusChip';

/** On a claimed record: the domain's own SIGNING_KEY named its operator. It
 * says who speaks for the anchor, not how well the anchor works. */
export function VerifiedOperatorChip() {
  return (
    <StatusChip tone="signal">
      <SealCheck size={13} weight="fill" aria-hidden="true" className="-ml-0.5 flex-shrink-0" />
      Verified operator
    </StatusChip>
  );
}

/** The operator's announced window. Never red or amber: it is notice, not a
 * finding of ours, and the score does not know about it. */
export function MaintenanceChip({ maintenance }: { maintenance: MaintenanceView }) {
  const state = maintenanceState(maintenance);
  return (
    <StatusChip tone={state === 'upcoming' || state === 'running' ? 'pulse' : 'neutral'}>
      <Wrench size={13} weight="bold" aria-hidden="true" className="-ml-0.5 flex-shrink-0" />
      {MAINTENANCE_LABEL[state]}: {formatWindow(maintenance)}
    </StatusChip>
  );
}
