import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  Broadcast,
  ChartLineUp,
  Stamp,
  Warning,
} from '@phosphor-icons/react/dist/ssr';
import { Logo } from '@/components/Logo';
import { Radar } from '@/components/Radar';
import { SiteNav } from '@/components/SiteNav';
import { SourceBadge } from '@/components/SourceBadge';
import { Sparkline } from '@/components/Sparkline';
import { StatusChip } from '@/components/StatusChip';
import { ProbeTimeline } from '@/components/home/ProbeTimeline';
import { ProofChain } from '@/components/home/ProofChain';
import { ScoreJourney } from '@/components/home/ScoreJourney';
import { StatStrip } from '@/components/home/StatStrip';
import { Ticker } from '@/components/home/Ticker';
import { formatRelativeTime } from '@/lib/format';
import {
  counters,
  probeExample,
  proofChain,
  scoreJourney,
  tickerItems,
  type Counters,
  type ProbeExample,
  type ProofChain as Chain,
  type ScoreJourney as Journey,
  type TickerItem,
} from '@/lib/home';
import { getDashboardData } from '@/lib/soroban';
import { hasEnoughData, headlineScore } from '@/lib/status-labels';
import type { AnchorViewModel } from '@/lib/types';
import { scoreTier } from '@/lib/types';

// Rendered per request, like /scores: with ISR the first visitor after a
// quiet stretch got numbers hours old.
export const dynamic = 'force-dynamic';

const TIER_TEXT = {
  high: 'text-as-score-high',
  medium: 'text-as-score-medium',
  low: 'text-as-score-low',
} as const;

interface HomeSnapshot {
  top: AnchorViewModel[];
  mainnetCount: number;
  lastPublishedAt: string | null;
  counters?: Counters;
  probe?: ProbeExample;
  journey?: Journey;
  proof?: Chain;
  ticker: TickerItem[];
}

const EMPTY: HomeSnapshot = { top: [], mainnetCount: 0, lastPublishedAt: null, ticker: [] };

async function loadSnapshot(): Promise<HomeSnapshot> {
  try {
    const { anchors, dataSource } = await getDashboardData();
    if (dataSource !== 'live') return EMPTY;
    const mainnet = anchors.filter((a) => a.sourceType === 'RealMainnet');
    // Only scores the dashboard would show: a card with enough confidence.
    const top = [...mainnet]
      .filter(hasEnoughData)
      .sort((a, b) => headlineScore(b) - headlineScore(a))
      .slice(0, 5);
    const c = counters(anchors);
    const journey = scoreJourney(anchors);
    return {
      top,
      mainnetCount: c.anchors,
      lastPublishedAt: c.lastPublishedAt,
      counters: c,
      probe: probeExample(anchors),
      journey,
      proof: proofChain(anchors, journey?.anchorId),
      ticker: tickerItems(anchors),
    };
  } catch {
    return EMPTY;
  }
}

const ORACLE_ID = process.env.NEXT_PUBLIC_PERFORMANCE_ORACLE_CONTRACT_ID;
const ORACLE_URL = ORACLE_ID
  ? `https://stellar.expert/explorer/testnet/contract/${ORACLE_ID}`
  : undefined;

const STEPS = [
  {
    n: '01',
    icon: Broadcast,
    sticker: 'bg-sticker-sky',
    title: 'Probe',
    short: 'Every 20 minutes, the steps a wallet takes. On mainnet, no funds move.',
    body: 'Independent collectors call each anchor the way a wallet would: stellar.toml, transfer server, SEP-10 challenge, SEP-24 deposit. Mainnet is read-only, so no funds move; on testnet the same check runs and then a real deposit and withdrawal follow.',
  },
  {
    n: '02',
    icon: ChartLineUp,
    sticker: 'bg-sticker-purple',
    title: 'Score',
    short: 'Thirty days of checks become four pillars, one confidence, one score.',
    body: 'Thirty days of checks become a score card: availability, speed, integrity and, for anchors that issue their own asset, how well it holds its peg. A separate confidence says how much we measured; hard failures cap the score.',
  },
  {
    n: '03',
    icon: Stamp,
    sticker: 'bg-sticker-teal',
    title: 'Publish',
    short: 'The card goes on-chain with the hash of everything behind it.',
    body: 'The card goes on-chain with the hash of every input behind it, and the inputs are published. Anyone can recompute the score. The contract never touches an anchor’s stake.',
  },
];

const EVIDENCE = [
  {
    type: 'RealMainnet' as const,
    title: 'Does it answer today?',
    body: 'Every live SEP-6/24 anchor on mainnet, discovered automatically and checked read-only.',
  },
  {
    type: 'RealTestnet' as const,
    title: 'Does a deposit finish?',
    body: 'The same read-only check mainnet gets, then a real deposit and withdrawal against every listed testnet anchor, each payment verified on the ledger.',
  },
  {
    // Chain signals are read straight from the ledger, so they carry no
    // source type: nothing is reported, only observed.
    type: null,
    label: 'On-chain',
    title: 'Does the money move?',
    body: 'The supply, mints, burns and market price of the assets an anchor issues, read from the ledger itself.',
  },
];

export default async function LandingPage() {
  const {
    top,
    mainnetCount,
    lastPublishedAt,
    counters: stats,
    probe,
    journey,
    proof,
    ticker,
  } = await loadSnapshot();
  const visuals = [
    probe && <ProbeTimeline example={probe} />,
    journey && <ScoreJourney journey={journey} />,
    proof && <ProofChain chain={proof} oracleUrl={ORACLE_URL} />,
  ];

  return (
    <div className="as-grid-ground">
      {/* Hero: the console's ambience — a radar sweep, not an orbit trail. */}
      <div className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-y-0 left-[46%] right-[-10%] hidden md:block">
          <Radar size={820} />
        </div>
        <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
          <SiteNav />

          {/* Temporary outage notice: remove once server A is back. */}
          <div
            role="status"
            className="mt-6 flex items-start gap-3 rounded-as-md border border-as-amber/40 bg-as-amber-soft px-4 py-3 text-sm text-as-ink"
          >
            <Warning size={18} weight="fill" className="mt-0.5 shrink-0 text-as-amber" aria-hidden />
            <p>
              One of our servers is offline due to a technical issue. Our team is working to restore
              it, and scoring will resume as soon as possible.
            </p>
          </div>

          <header className="grid grid-cols-1 gap-12 pb-20 pt-12 md:grid-cols-[1.25fr_1fr] md:items-center md:pb-28 md:pt-16">
            <div className="min-w-0">
              <h1 className="font-heading text-5xl font-medium leading-[0.96] tracking-[-0.03em] text-as-ink sm:text-6xl lg:text-[72px]">
                Which anchor
                <br />
                will hold?
              </h1>
              <p className="mt-7 max-w-md text-base leading-relaxed text-as-ink-muted sm:text-lg">
                Anyone can claim an anchor is reliable. We measure it, from evidence a wallet can’t
                fake, and publish the score on-chain.
              </p>
              <div className="mt-10 flex flex-wrap items-center gap-3">
                <Link
                  href="/scores"
                  className="as-btn as-btn--primary group focus:outline-none focus-visible:ring-2 focus-visible:ring-as-pulse"
                >
                  See the live scores
                  <ArrowRight
                    size={16}
                    weight="bold"
                    className="transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
                <a
                  href="#method"
                  className="as-btn as-btn--outline focus:outline-none focus-visible:ring-2 focus-visible:ring-as-pulse"
                >
                  How it works
                </a>
              </div>
            </div>

            {/* Real mainnet scores when the chain is reachable, otherwise the mark alone. */}
            <aside className="as-panel as-panel--lg relative p-6" aria-label="Live mainnet scores">
              {top.length > 0 ? (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="as-label">Top mainnet anchors</span>
                    <StatusChip tone="signal" live>
                      Live
                    </StatusChip>
                  </div>
                  <ol className="as-rows">
                    {top.map((a, i) => {
                      const score = Math.round(headlineScore(a));
                      const history = a.scoreHistory.map((p) => p.score);
                      return (
                        <li key={a.anchorId} className="as-row">
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="as-timestamp w-[18px]">
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <span className="as-row__name">{a.name}</span>
                          </span>
                          <span className="flex items-center gap-3">
                            {history.length >= 2 && (
                              <Sparkline
                                history={a.scoreHistory}
                                currentScore={score}
                                anchorId={`home-${a.anchorId}`}
                              />
                            )}
                            <span className={`as-row__num ${TIER_TEXT[scoreTier(score)]}`}>
                              {score}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  <Link
                    href="/scores"
                    className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-as-signal hover:underline"
                  >
                    All anchors <ArrowUpRight size={14} weight="bold" aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <div className="flex min-h-56 flex-col items-center justify-center gap-4 text-center">
                  <Logo size={64} />
                  <p className="max-w-[16rem] text-sm text-as-ink-muted">
                    No mainnet anchor has been measured long enough for a score yet. The checks
                    behind it are live on the dashboard.
                  </p>
                </div>
              )}
            </aside>
          </header>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        {(ticker.length > 0 || stats) && (
          <section aria-label="Live readings" className="flex flex-col gap-4">
            <Ticker items={ticker} />
            {stats && (
              <StatStrip
                anchors={stats.anchors}
                reports={stats.reports}
                cards={stats.cards}
                lastPublished={
                  stats.lastPublishedAt ? formatRelativeTime(stats.lastPublishedAt) : null
                }
              />
            )}
          </section>
        )}

        <section id="method" className="scroll-mt-8 py-20 md:py-28">
          <h2 className="max-w-xl font-heading text-[44px] font-medium leading-[1.02] tracking-[-0.025em] text-as-ink">
            Measured four ways, published once
          </h2>
          <ol className="mt-12 flex flex-col gap-14">
            {STEPS.map((s, i) => (
              <li key={s.n} className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
                <div>
                  <s.icon size={20} className="text-as-ink-faint" aria-hidden="true" />
                  <h3 className="mt-4 font-heading text-[22px] font-medium tracking-[-0.011em] text-as-ink">
                    <span className="as-mono mr-2 text-sm text-as-ink-faint">{s.n}</span>
                    {s.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-as-ink-muted">
                    {visuals[i] ? s.short : s.body}
                  </p>
                </div>
                <div className="min-w-0">{visuals[i]}</div>
              </li>
            ))}
          </ol>
          <Link
            href="/methodology"
            className="mt-8 inline-flex items-center gap-1 text-sm font-medium text-as-signal hover:underline"
          >
            How each check is weighed, and how to verify a score{' '}
            <ArrowRight size={14} weight="bold" aria-hidden="true" />
          </Link>
        </section>

        {/* Evidence */}
        <section id="evidence" className="scroll-mt-8 pb-20 md:pb-28">
          <div className="grid gap-10 md:grid-cols-[1fr_2fr]">
            <div>
              <h2 className="font-heading text-4xl font-medium tracking-[-0.025em] text-as-ink">
                Three kinds of evidence
              </h2>
              <p className="mt-4 max-w-xs text-[15px] leading-relaxed text-as-ink-muted">
                Every score says where it came from.
              </p>
            </div>
            <ul className="as-panel divide-y divide-as-hairline overflow-hidden">
              {EVIDENCE.map((e) => (
                <li
                  key={e.title}
                  className="flex flex-col gap-3 p-6 sm:flex-row sm:items-start sm:gap-8"
                >
                  <div className="sm:w-40 sm:flex-shrink-0">
                    {e.type ? <SourceBadge sourceType={e.type} /> : <StatusChip tone="neutral">{e.label}</StatusChip>}
                  </div>
                  <div>
                    <h3 className="font-heading text-xl font-medium tracking-[-0.01em] text-as-ink">
                      {e.title}
                    </h3>
                    <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-as-ink-muted">
                      {e.body}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="as-panel as-panel--lg as-panel--live mb-16 px-8 py-16 text-center sm:px-14 md:mb-24">
          <h2 className="mx-auto max-w-lg font-heading text-4xl font-medium leading-tight tracking-[-0.025em] text-as-ink">
            Check an anchor before you route money through it
          </h2>
          <Link
            href="/scores"
            className="as-btn as-btn--primary mt-8 focus:outline-none focus-visible:ring-2 focus-visible:ring-as-pulse"
          >
            Open the scores
            <ArrowRight size={16} weight="bold" aria-hidden="true" />
          </Link>
          <p className="mt-6 text-sm text-as-ink-muted">
            Run an anchor?{' '}
            <Link href="/apply" className="font-medium text-as-signal hover:underline">
              Apply to have it measured
            </Link>
            .
          </p>
        </section>

        <footer className="flex flex-col gap-3 py-8 text-sm text-as-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <span className="inline-flex items-center gap-2 font-medium text-as-ink">
            <Logo size={18} /> Mona
          </span>
          <span className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
            <Link href="/structure" className="transition-colors hover:text-as-ink">
              Project structure
            </Link>
            <span>
              Read-only. Nothing here trades or moves real assets. Writes happen on testnet only.
            </span>
          </span>
        </footer>
      </div>
    </div>
  );
}
