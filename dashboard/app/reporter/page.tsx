import type { Metadata } from 'next';
import { Logo } from '@/components/Logo';
import { ReporterForm } from '@/components/ReporterForm';
import { SiteNav } from '@/components/SiteNav';

export const metadata: Metadata = {
  title: 'Run a reporter: Mona',
  description: 'Apply to run an independent server that measures Stellar anchors and publishes their scores on-chain.',
};

const KIT_URL = 'https://github.com/rbeyzas/Anchor-Status/tree/main/reporter-kit';

const NEEDS = [
  ['A server of your own', 'Ubuntu 24.04 or 26.04, 2 CPUs, 4 GB of memory, 40 GB of disk and port 80 open. You rent it and only you can sign in to it.'],
  ['An hour to set it up', 'One command installs everything. You do not need to be a developer.'],
  ['A look once a day', 'It works by itself. If it stops, you bring it back within a day.'],
  ['No money', 'Scores are published on the Stellar testnet, where the currency has no value. Running a reporter is unpaid.'],
] as const;

const STEPS = [
  ['Apply', 'Send the form. We choose who runs a reporter, because a score is only independent if the people behind it are.'],
  ['Install', 'We send you the steps. Your server creates its own key; the secret half never leaves it, and we never ask for it.'],
  ['Get approved', 'Your server applies on-chain with its public address. Two of our admins sign to add that address to the list the contract keeps.'],
  ['Publish', 'Your scores count from the next round. The contract refuses scores from any address not on the list, and counts one address once.'],
] as const;

function Points({ items, numbered = false }: { items: readonly (readonly [string, string])[]; numbered?: boolean }) {
  return (
    <ol className="mt-6 flex flex-col gap-4">
      {items.map(([title, body], i) => (
        <li key={title} className="flex gap-4">
          {numbered && <span className="as-mono w-6 flex-shrink-0 pt-0.5 text-sm text-as-ink-faint">{String(i + 1).padStart(2, '0')}</span>}
          <span>
            <span className="font-medium text-as-ink">{title}.</span>{' '}
            <span className="text-[15px] leading-relaxed text-as-ink-muted">{body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function ReporterPage() {
  return (
    <div className="as-grid-ground min-h-screen">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <SiteNav />

        <header className="pb-10 pt-8 md:pt-14">
          <h1 className="max-w-3xl font-heading text-5xl font-medium leading-[1.02] tracking-[-0.03em] text-as-ink sm:text-6xl">Run a reporter</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-as-ink-muted">
            A reporter is a server that checks every anchor every 20 minutes and publishes a score for each. Scores from several
            servers are combined on-chain, so no single one decides. Yours could be one of them.
          </p>
        </header>

        <section className="grid gap-10 pb-14 md:grid-cols-2">
          <div>
            <h2 className="font-heading text-3xl font-medium tracking-[-0.025em] text-as-ink">What you need</h2>
            <Points items={NEEDS} />
          </div>
          <div>
            <h2 className="font-heading text-3xl font-medium tracking-[-0.025em] text-as-ink">How it goes</h2>
            <Points items={STEPS} numbered />
            <p className="mt-6 text-sm leading-relaxed text-as-ink-muted">
              Your server’s IP address, its public address and its scores are public. Your name is not. The software and its guide are{' '}
              <a href={KIT_URL} target="_blank" rel="noreferrer" className="font-medium text-as-signal hover:underline">
                open for anyone to read
              </a>
              .
            </p>
          </div>
        </section>

        <section className="as-panel as-panel--lg mb-16 p-5 sm:p-8" aria-labelledby="apply">
          <h2 id="apply" className="mb-6 font-heading text-2xl font-medium tracking-[-0.02em] text-as-ink">
            Apply
          </h2>
          <ReporterForm />
        </section>

        <footer className="border-t border-as-hairline py-8 text-sm text-as-ink-muted">
          <span className="inline-flex items-center gap-2 font-medium text-as-ink">
            <Logo size={18} /> Mona
          </span>
        </footer>
      </div>
    </div>
  );
}
