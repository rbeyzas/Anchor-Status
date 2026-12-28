// The "Run a reporter" form: what it asks, and what /api/reporter-application
// does with an answer. Nothing is stored: the admins' Telegram is the only
// copy, so the applicant is told it was sent only once Telegram has it.

/** `max` keeps all of them together within Telegram's 4096 characters. */
export const APPLICATION_FIELDS = [
  { name: 'name', label: 'Your name', hint: 'A nickname is fine. It is never published.', max: 100 },
  { name: 'contact', label: 'How we can reach you', hint: 'Email, Telegram or X.', max: 200 },
  { name: 'experience', label: 'What you have done before', hint: 'Projects, servers or validators you have run, with links if you have them.', max: 1200, long: true },
  { name: 'reason', label: 'Why you want to run a reporter', max: 1200, long: true },
  { name: 'server', label: 'Server provider and country', hint: 'Where it would run, for example Hetzner, Germany.', max: 200 },
  { name: 'ties', label: 'Ties to MonaRank or to an anchor', hint: 'Work, investment or friendship. Write “none” if there are none.', max: 400 },
  { name: 'duration', label: 'How long you could keep it running', max: 100 },
] as const satisfies readonly { name: string; label: string; hint?: string; max: number; long?: boolean }[];

/** Hidden from people; a bot that fills in every field gives itself away. */
export const TRAP_FIELD = 'website';

const HOUR_MS = 3_600_000;
export const MAX_PER_CLIENT = 3;
export const MAX_PER_HOUR = 20;
/** Who sent what in the last hour; addresses are kept nowhere else.
 * shortcut: each server instance counts for itself and forgets on restart;
 * move the limit to Vercel's firewall if spam gets past it. */
export const recent: { client: string; at: number }[] = [];

export interface TelegramOptions {
  token: string;
  /** Comma-separated, as on the collectors (scripts/watch-peer.mjs). */
  chatIds: string;
  fetchImpl?: typeof fetch;
}

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

export async function handleReporterApplication(request: Request, opts: TelegramOptions): Promise<Response> {
  const chats = opts.chatIds.split(',').map((s) => s.trim()).filter(Boolean);
  if (!opts.token || chats.length === 0) return json(503, { error: 'Applications are not open yet.' });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') return json(400, { error: 'Expected a JSON body.' });
  if (body[TRAP_FIELD]) return json(200, { ok: true });

  const lines: string[] = [];
  for (const { name, label, max } of APPLICATION_FIELDS) {
    const raw = body[name];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) return json(400, { error: `Fill in “${label}”.` });
    if (value.length > max) return json(400, { error: `“${label}” is longer than ${max} characters.` });
    lines.push(`${label}:\n${value}`);
  }
  const now = Date.now();
  recent.splice(0, recent.length, ...recent.filter((r) => now - r.at < HOUR_MS));
  const client = request.headers.get('x-real-ip') ?? '';
  if (recent.length >= MAX_PER_HOUR || recent.filter((r) => r.client === client).length >= MAX_PER_CLIENT) {
    return json(429, { error: 'Too many applications right now. Try again in an hour.' });
  }
  // Counted before sending, so a burst cannot slip past; given back if it fails.
  const entry = { client, at: now };
  recent.push(entry);

  // Plain text, no parse_mode: nothing an applicant writes becomes markup.
  const text = `📝 New reporter application\n\n${lines.join('\n\n')}`;

  const sent = await Promise.all(
    chats.map(async (chat_id) => {
      try {
        const res = await (opts.fetchImpl ?? fetch)(`https://api.telegram.org/bot${opts.token}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id, text, disable_web_page_preview: true }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) console.error(`[reporter-application] telegram: chat ${chat_id} HTTP ${res.status}`);
        return res.ok;
      } catch (err) {
        // The name only: a fetch error's message may carry the URL, and so the token.
        console.error(`[reporter-application] telegram: chat ${chat_id} ${(err as Error).name}`);
        return false;
      }
    }),
  );
  if (!sent.includes(true)) {
    const i = recent.indexOf(entry);
    if (i >= 0) recent.splice(i, 1);
    return json(502, { error: 'It could not be delivered. Try again in a few minutes.' });
  }
  return json(200, { ok: true });
}
