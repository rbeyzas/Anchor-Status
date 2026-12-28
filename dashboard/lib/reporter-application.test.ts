import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APPLICATION_FIELDS, handleReporterApplication, MAX_PER_CLIENT, MAX_PER_HOUR, recent, TRAP_FIELD } from './reporter-application';

const answers = Object.fromEntries(APPLICATION_FIELDS.map((f) => [f.name, `my ${f.name}`]));
const post = (body: unknown, ip = '192.0.2.1') =>
  new Request('http://localhost/api/reporter-application', { method: 'POST', headers: { 'x-real-ip': ip }, body: JSON.stringify(body) });
const telegram = (...statuses: number[]) => {
  let i = 0;
  return vi.fn(async (_url: unknown, _init?: RequestInit) => new Response('{}', { status: statuses[i++] ?? 200 }));
};
const send = (body: unknown, fetchImpl = telegram(), over = {}) =>
  handleReporterApplication(post(body), { token: 'T', chatIds: '1, 2', fetchImpl: fetchImpl as unknown as typeof fetch, ...over });

const from = async (ip: string, fetchImpl = telegram()) =>
  (await handleReporterApplication(post(answers, ip), { token: 'T', chatIds: '1', fetchImpl: fetchImpl as unknown as typeof fetch })).status;

describe('reporter applications', () => {
  beforeEach(() => {
    recent.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('limits one sender, even in a burst, and lets it back after an hour', async () => {
    vi.useFakeTimers();
    const burst = await Promise.all(Array.from({ length: MAX_PER_CLIENT + 2 }, () => from('192.0.2.1')));
    expect(burst.filter((s) => s === 200)).toHaveLength(MAX_PER_CLIENT);
    expect(burst.filter((s) => s === 429)).toHaveLength(2);
    expect(await from('192.0.2.2')).toBe(200);
    vi.advanceTimersByTime(3_600_000);
    expect(await from('192.0.2.1')).toBe(200);
  });

  it('limits everyone together', async () => {
    for (let i = 0; i < MAX_PER_HOUR; i++) expect(await from(`192.0.2.${i}`)).toBe(200);
    expect(await from('198.51.100.1')).toBe(429);
  });

  it('does not count an application that was not delivered', async () => {
    for (let i = 0; i <= MAX_PER_CLIENT; i++) expect(await from('192.0.2.1', telegram(500))).toBe(502);
    expect(await from('192.0.2.1')).toBe(200);
  });

  it('sends every answer to every admin', async () => {
    const tg = telegram();
    expect((await send(answers, tg)).status).toBe(200);
    const sent = tg.mock.calls.map((c) => JSON.parse(String(c[1]?.body)));
    expect(sent.map((s) => s.chat_id)).toEqual(['1', '2']);
    for (const value of Object.values(answers)) expect(sent[0].text).toContain(value);
  });

  it('is received when one admin gets it, and not when none does', async () => {
    expect((await send(answers, telegram(403, 200))).status).toBe(200);
    expect((await send(answers, telegram(500, 500))).status).toBe(502);
    const down = vi.fn(async () => Promise.reject(new Error('offline')));
    expect((await send(answers, down as never)).status).toBe(502);
  });

  it('refuses a missing, blank or oversized answer without sending', async () => {
    const tg = telegram();
    for (const bad of [null, {}, { ...answers, contact: '  ' }, { ...answers, contact: 7 }, { ...answers, name: 'x'.repeat(101) }]) {
      expect((await send(bad, tg)).status).toBe(400);
    }
    expect(tg).not.toHaveBeenCalled();
  });

  it('drops what fills in the hidden field', async () => {
    const tg = telegram();
    expect((await send({ ...answers, [TRAP_FIELD]: 'http://spam' }, tg)).status).toBe(200);
    expect(tg).not.toHaveBeenCalled();
  });

  it('fits the longest application into one Telegram message', async () => {
    const tg = telegram();
    await send(Object.fromEntries(APPLICATION_FIELDS.map((f) => [f.name, 'x'.repeat(f.max)])), tg);
    expect(JSON.parse(String(tg.mock.calls[0][1]?.body)).text.length).toBeLessThanOrEqual(4096);
  });

  it('says it is closed until the bot is configured', async () => {
    expect((await send(answers, telegram(), { token: '' })).status).toBe(503);
    expect((await send(answers, telegram(), { chatIds: '' })).status).toBe(503);
  });
});
