import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTRACT_ERRORS, explainFailure } from './contract-errors';

/** `Name = n,` of the contract's Error enum. */
const errorsIn = (contract: string) =>
  Object.fromEntries(
    [...readFileSync(join(__dirname, '../../contracts', contract, 'src/errors.rs'), 'utf8').matchAll(/^\s+(\w+) = (\d+),/gm)].map((m) => [m[2], m[1]]),
  );
const namesOf = (c: 'registry' | 'oracle') => Object.fromEntries(Object.entries(CONTRACT_ERRORS[c]).map(([n, [name]]) => [n, name]));

describe('contract errors', () => {
  it('match the contracts, code by code', () => {
    expect(namesOf('registry')).toEqual(errorsIn('anchor-registry'));
    expect(namesOf('oracle')).toEqual(errorsIn('performance-oracle'));
  });

  it('reads the same code by contract', () => {
    const msg = 'Transaction simulation failed: "HostError: Error(Contract, #24)\n\nEvent log…"';
    expect(explainFailure('registry', msg)).toBe('Nobody has claimed this anchor yet: claim it first. (NotClaimed, #24)');
    expect(explainFailure('oracle', msg)).toContain('DisputeCoolingDown, #24');
  });

  it('keeps an unknown code and any other message as they are', () => {
    expect(explainFailure('registry', 'Error(Contract, #99)')).toBe('Error(Contract, #99)');
    expect(explainFailure('oracle', 'The user rejected this request.\nstack')).toBe('The user rejected this request.');
  });
});
