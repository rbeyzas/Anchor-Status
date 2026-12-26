import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { canonicalJson } from './evidence.js';
import { applicationDocument, ensureKey, envValue, KEY_NAME, withEnvLine } from './reporter.js';

const envFile = (text: string) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reporter-')), '.env');
  fs.writeFileSync(file, text, { mode: 0o600 });
  return file;
};

describe('withEnvLine / envValue', () => {
  it('fills an empty line, replaces a value and adds a missing line', () => {
    expect(withEnvLine('A=1\nKEY=\nB=2\n', 'KEY', 'x')).toBe('A=1\nKEY=x\nB=2\n');
    expect(withEnvLine('KEY=old\n', 'KEY', 'new')).toBe('KEY=new\n');
    expect(withEnvLine('A=1', 'KEY', 'x')).toBe('A=1\nKEY=x\n');
  });

  it('does not touch another name that ends the same, or a comment', () => {
    expect(withEnvLine('MY_KEY=1\n# KEY=2\n', 'KEY', 'x')).toBe('MY_KEY=1\n# KEY=2\nKEY=x\n');
    expect(envValue('MY_KEY=1\n# KEY=2\n', 'KEY')).toBe('');
  });
});

describe('ensureKey', () => {
  it('creates a key once, readable by its owner only, and keeps the other lines', () => {
    const file = envFile(`A=1\n${KEY_NAME}=\nB=2\n`);
    const first = ensureKey(file);
    expect(first.created).toBe(true);
    const text = fs.readFileSync(file, 'utf-8');
    expect(Keypair.fromSecret(envValue(text, KEY_NAME)).publicKey()).toBe(first.address);
    expect(text).toMatch(/^A=1\n/);
    expect(text).toMatch(/\nB=2\n$/);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);

    expect(ensureKey(file)).toEqual({ address: first.address, created: false });
    expect(fs.readFileSync(file, 'utf-8')).toBe(text);
  });

  it('refuses a damaged key instead of replacing it', () => {
    const file = envFile(`${KEY_NAME}=SNOTAKEY\n`);
    expect(() => ensureKey(file)).toThrow();
    expect(fs.readFileSync(file, 'utf-8')).toBe(`${KEY_NAME}=SNOTAKEY\n`);
  });
});

describe('applicationDocument', () => {
  it('describes the setup and nothing about its operator', () => {
    const doc = applicationDocument({ reporter: 'GABC', publicUrl: 'http://203.0.113.7/', commit: 'abc', minConfidence: 60 });
    expect(JSON.parse(canonicalJson(doc))).toEqual({
      schema: 'anchor-status/reporter-application/v1',
      reporter: 'GABC',
      source_type: 'RealMainnet',
      evidence_url: 'http://203.0.113.7/evidence/',
      shadow_cards_url: 'http://203.0.113.7/shadow-cards.jsonl',
      methodology_version: 2,
      min_card_confidence: 60,
      code: { repository: 'https://github.com/rbeyzas/Anchor-Status', commit: 'abc' },
    });
  });
});
