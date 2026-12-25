'use client';

import { useState } from 'react';
import { StatusChip } from '@/components/StatusChip';
import {
  formatWindow,
  listedMaintenance,
  MAINTENANCE_LABEL,
  maintenanceState,
  parseUtcInput,
  windowProblem,
} from '@/lib/maintenance';
import { evidenceHash, invoke } from '@/lib/wallet';
import { MAINTENANCE_GUIDE, RETIRE_GUIDE } from './guides';
import type { PanelAnchor } from './Panel';
import { FIELD_BOX, FormField, Guide, hexToBytes, INPUT, Notice, When } from './parts';

type Run = (label: string, fn: () => Promise<string>) => Promise<void>;
type Props = { address: string; anchor: PanelAnchor; registryId: string; busy: boolean; run: Run };

const TEXTAREA = `${FIELD_BOX} h-24 py-2 leading-relaxed`;

/** Announce a maintenance window, or cancel the one that has not ended. */
export function MaintenanceActions({ address, anchor, registryId, busy, run }: Props) {
  const id = anchor.anchorId;
  const [startIn, setStartIn] = useState('');
  const [endIn, setEndIn] = useState('');
  const [note, setNote] = useState('');
  const latest = anchor.maintenance;
  // One window at a time: a new one waits until this one ends or is cancelled.
  const open = latest && !latest.cancelled ? listedMaintenance(latest) : undefined;
  const start = parseUtcInput(startIn);
  const end = parseUtcInput(endIn);
  const problem = start && end ? windowProblem(start, end) : null;
  const ready = start && end && !problem && note.trim();

  return (
    <div className="flex flex-col gap-4 rounded-as-md border border-as-hairline px-4 py-4">
      <h3 className="font-heading text-base font-semibold text-as-ink">Planned maintenance</h3>
      <Guide {...MAINTENANCE_GUIDE} />
      {latest && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-as-ink">
          <StatusChip tone={open ? 'pulse' : 'neutral'} dot>
            {MAINTENANCE_LABEL[maintenanceState(latest)]}
          </StatusChip>
          {formatWindow(latest)}
          <span className="text-xs text-as-ink-faint">
            announced <When iso={latest.announcedAt} />
          </span>
        </div>
      )}
      {open ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => run('cancel maintenance', () => invoke(address, registryId, 'cancel_maintenance', { anchor_id: id }))}
          className="as-btn as-btn--outline as-btn--sm self-start disabled:opacity-50"
        >
          {maintenanceState(open) === 'running' ? 'End it now' : 'Cancel this window'}
        </button>
      ) : anchor.deactivated ? null : (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!start || !end || !ready) return;
            run('announce maintenance', async () =>
              invoke(address, registryId, 'announce_maintenance', {
                anchor_id: id,
                starts_at: BigInt(start.getTime() / 1000),
                ends_at: BigInt(end.getTime() / 1000),
                note_hash: hexToBytes(await evidenceHash(note)),
              }),
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Starts (UTC)" htmlFor={`${id}-mstart`}>
              <input id={`${id}-mstart`} type="datetime-local" className={INPUT} value={startIn} onChange={(e) => setStartIn(e.target.value)} />
            </FormField>
            <FormField label="Ends (UTC)" htmlFor={`${id}-mend`}>
              <input id={`${id}-mend`} type="datetime-local" className={INPUT} value={endIn} onChange={(e) => setEndIn(e.target.value)} />
            </FormField>
          </div>
          {start && end && (
            <p className={`text-xs ${problem ? 'text-as-amber' : 'text-as-ink-muted'}`} aria-live="polite">
              {problem ?? `On your card: ${formatWindow({ startsAt: start.toISOString(), endsAt: end.toISOString() })}`}
            </p>
          )}
          <FormField
            label="Note"
            htmlFor={`${id}-mnote`}
            hint="What you will be working on. Only its SHA-256 goes on-chain and we do not keep the text: publish the same text yourself, for example on your status page."
          >
            <textarea id={`${id}-mnote`} className={TEXTAREA} maxLength={2000} placeholder="Database upgrade. Deposits and withdrawals will be paused." value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          <button type="submit" disabled={busy || !ready} className="as-btn as-btn--primary as-btn--sm self-start disabled:opacity-50">
            Announce maintenance
          </button>
        </form>
      )}
    </div>
  );
}

/** Take the anchor off the list for good. */
export function RetireAction({ address, anchor, registryId, busy, run }: Props) {
  const id = anchor.anchorId;
  const [statement, setStatement] = useState('');
  const [typed, setTyped] = useState('');
  if (anchor.deactivated) return null;
  return (
    <div className="flex flex-col gap-4 rounded-as-md border border-as-hairline px-4 py-4">
      <h3 className="font-heading text-base font-semibold text-as-ink">Retire this anchor</h3>
      <Guide {...RETIRE_GUIDE} />
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run('retire', async () => invoke(address, registryId, 'retire_anchor', { anchor_id: id, reason_hash: hexToBytes(await evidenceHash(statement)) }));
        }}
      >
        <FormField
          label="Statement"
          htmlFor={`${id}-rstatement`}
          hint="Why it closes and what its users should do. Only its SHA-256 goes on-chain and we do not keep the text: publish the same text yourself."
        >
          <textarea id={`${id}-rstatement`} className={TEXTAREA} maxLength={2000} value={statement} onChange={(e) => setStatement(e.target.value)} />
        </FormField>
        <FormField label={`Type ${id} to confirm`} htmlFor={`${id}-rconfirm`}>
          <input id={`${id}-rconfirm`} className={INPUT} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </FormField>
        <Notice tone="amber">You cannot undo this. Only the contracts&apos; admins can put the anchor back.</Notice>
        <button type="submit" disabled={busy || !statement.trim() || typed.trim() !== id} className="as-btn as-btn--outline as-btn--sm self-start disabled:opacity-50">
          Retire {anchor.name}
        </button>
      </form>
    </div>
  );
}
