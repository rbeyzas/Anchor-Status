'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight } from '@phosphor-icons/react';
import { APPLICATION_FIELDS, TRAP_FIELD } from '@/lib/reporter-application';
import { StatusChip } from './StatusChip';

const inputClass =
  'w-full min-w-0 rounded-as-sm border border-as-border-control bg-as-surface-2 px-3 py-2 text-sm text-as-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-as-pulse';

export function ReporterForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));
    setState('sending');
    setError(null);
    try {
      const res = await fetch('/api/reporter-application', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      if (res.ok) return setState('sent');
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Something went wrong. Try again in a few minutes.');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    }
    setState('idle');
  }

  if (state === 'sent') {
    return (
      <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-as-ink-muted">
        <StatusChip tone="signal" dot>
          Received
        </StatusChip>
        We read every application and write back to the contact you gave, if we would like you to run one.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
      {APPLICATION_FIELDS.map((f) => {
        const long = 'long' in f;
        const hint = 'hint' in f ? f.hint : undefined;
        const props = {
          id: `reporter-${f.name}`,
          name: f.name,
          required: true,
          maxLength: f.max,
          'aria-describedby': hint ? `reporter-${f.name}-hint` : undefined,
          className: inputClass,
        };
        return (
          <div key={f.name} className={`flex flex-col gap-1.5 ${long ? 'sm:col-span-2' : ''}`}>
            <label htmlFor={props.id} className="text-sm font-medium text-as-ink">
              {f.label}
            </label>
            {long ? <textarea rows={4} {...props} /> : <input type="text" {...props} />}
            {hint && (
              <span id={`reporter-${f.name}-hint`} className="text-xs text-as-ink-muted">
                {hint}
              </span>
            )}
          </div>
        );
      })}
      <input type="text" name={TRAP_FIELD} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      <div className="flex flex-col items-start gap-3 sm:col-span-2">
        <p className="text-sm text-as-ink-muted">
          Your answers go only to MonaRank’s admins, over Telegram, and are used only to decide on your application. Never send a
          secret key or a password: we do not need one.
        </p>
        <button
          type="submit"
          disabled={state === 'sending'}
          className="as-btn as-btn--primary disabled:cursor-wait disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-as-pulse"
        >
          {state === 'sending' ? 'Sending…' : 'Send application'}
          {state === 'idle' && <ArrowRight size={16} weight="bold" aria-hidden="true" />}
        </button>
        <div aria-live="polite">
          {error && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-as-ink-muted">
              <StatusChip tone="danger" dot>
                Not sent
              </StatusChip>
              {error}
            </p>
          )}
        </div>
      </div>
    </form>
  );
}
