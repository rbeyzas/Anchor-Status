import { describe, expect, it } from 'vitest';
import { assignAliases, operatorKey } from './aliases.js';
import type { MainnetAnchor } from './anchors.js';
import type { StatusFile } from './status.js';

const anchor = (id: string, domain: string, first_seen: string): MainnetAnchor => ({ anchor_id: id, name: id, domain, first_seen });
const ANCLAP = operatorKey('https://api.anclap.com/transfer24', 'GDVHOU4AF2QINLYETV2YFC7YWPRVXN4SKR6SOJZ7LAWODJIZJ7ZPJUER')!;

type Entry = { operator?: string; alias_of?: string; last_probe?: StatusFile['anchors'][string]['last_probe'] };
const tomlDown = { timestamp: '', success: false, failed_stage: 'toml', policy: [] };
const ok = { timestamp: '', success: true, policy: [] };

function status(entries: Record<string, Entry>): StatusFile {
  return {
    generated_at: '',
    anchors: Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, { domain: id, dormant: false, ...e }])),
  };
}

describe('operatorKey', () => {
  it('ignores case and a trailing slash, and needs the same signing key', () => {
    expect(operatorKey('https://API.anclap.com/transfer24/', 'GDVHOU4AF2QINLYETV2YFC7YWPRVXN4SKR6SOJZ7LAWODJIZJ7ZPJUER')).toBe(ANCLAP);
    expect(operatorKey('https://api.anclap.com/transfer24', 'GOTHER')).not.toBe(ANCLAP);
    expect(operatorKey(undefined, 'G')).toBeUndefined();
  });
});

describe('assignAliases', () => {
  const anchors = [
    anchor('api_anclap_com', 'api.anclap.com', '2026-09-18T12:49:53Z'),
    anchor('anclap_com', 'anclap.com', '2026-09-18T19:06:35Z'),
    anchor('moneygram', 'stellar.moneygram.com', '2026-09-17T00:00:00Z'),
  ];
  it('prefers the domain whose toml answers, then the shortest, whatever this host saw first', () => {
    const s = status({ api_anclap_com: { operator: ANCLAP, last_probe: ok }, anclap_com: { operator: ANCLAP, last_probe: tomlDown }, moneygram: { operator: 'mg|G' } });
    assignAliases(s, anchors);
    expect(s.anchors.anclap_com.alias_of).toBe('api_anclap_com');
    expect(s.anchors.api_anclap_com.alias_of).toBeUndefined();
    expect(s.anchors.moneygram.alias_of).toBeUndefined();
    const both = status({ api_anclap_com: { operator: ANCLAP, last_probe: ok }, anclap_com: { operator: ANCLAP, last_probe: ok } });
    assignAliases(both, anchors);
    expect(both.anchors.api_anclap_com.alias_of).toBe('anclap_com');
  });

  it('keeps an existing pairing even when the other side would now win the tie-break', () => {
    const s = status({ anclap_com: { operator: ANCLAP, alias_of: 'api_anclap_com' }, api_anclap_com: { operator: ANCLAP } });
    assignAliases(s, anchors);
    expect(s.anchors.anclap_com.alias_of).toBe('api_anclap_com');
  });

  it('moves off a canonical domain whose toml stopped answering while the other still does', () => {
    const s = status({ api_anclap_com: { operator: ANCLAP, alias_of: 'anclap_com', last_probe: ok }, anclap_com: { operator: ANCLAP, last_probe: tomlDown } });
    assignAliases(s, anchors);
    expect(s.anchors.anclap_com.alias_of).toBe('api_anclap_com');
    expect(s.anchors.api_anclap_com.alias_of).toBeUndefined();
  });

  it('clears the alias when the operators diverge', () => {
    const s = status({ api_anclap_com: { operator: ANCLAP }, anclap_com: { operator: 'somewhere-else|G', alias_of: 'api_anclap_com' } });
    assignAliases(s, anchors);
    expect(s.anchors.anclap_com.alias_of).toBeUndefined();
  });

  it('leaves anchors without a known operator alone', () => {
    const s = status({ api_anclap_com: { operator: ANCLAP }, anclap_com: {} });
    assignAliases(s, anchors);
    expect(s.anchors.anclap_com.alias_of).toBeUndefined();
  });
});
