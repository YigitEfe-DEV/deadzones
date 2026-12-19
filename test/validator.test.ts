import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Networks } from '@stellar/stellar-sdk';
import { assertSafe, inspect, Refusal } from '../src/core/validator';
import { readRequest } from '../src/core/payer';
import { encodeSep7 } from '../src/core/transport';

const dir = new URL('./fixtures/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8')) as {
  now: number;
  customer: string;
  fixtures: { name: string; row?: number; expect: string; about: string }[];
};
const xdrOf = (name: string) => readFileSync(new URL(`${name}.xdr`, dir), 'utf8').trim();

function verdict(xdr: string): string {
  try {
    assertSafe(inspect(xdr, Networks.TESTNET, manifest.customer), manifest.customer, manifest.now);
    return 'OK';
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
}

describe('strict validator against the committed fixtures', () => {
  for (const f of manifest.fixtures) {
    it(`${f.name}${f.row ? ` (failure path ${f.row})` : ''}: ${f.expect}`, () => {
      expect(verdict(xdrOf(f.name))).toBe(f.expect);
    });
  }

  it('refuses the takeover envelope, with the source written out and with it left out', () => {
    const explicit = verdict(xdrOf('takeover-explicit-source'));
    const omitted = verdict(xdrOf('takeover-omitted-source'));
    expect(explicit).toBe('OP_NOT_ALLOWED');
    expect(omitted).toBe('OP_NOT_ALLOWED');
    console.log(`TAKEOVER FIXTURE: ${explicit === 'OP_NOT_ALLOWED' && omitted === 'OP_NOT_ALLOWED' ? 'REFUSED' : 'SIGNED'} (expected REFUSED) PASS`);
  });

  it('resolves an omitted operation source to the transaction source before classifying it', () => {
    const ins = inspect(xdrOf('takeover-omitted-source'), Networks.TESTNET, manifest.customer);
    expect(ins.operations[1]).toMatchObject({ type: 'setOptions', sourceWasOmitted: true, boundToSigner: true, source: manifest.customer });
  });

  it('names the hidden operation and its position in the refusal', () => {
    try {
      assertSafe(inspect(xdrOf('takeover-omitted-source'), Networks.TESTNET, manifest.customer), manifest.customer, manifest.now);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(Refusal);
      expect((e as Refusal).opIndex).toBe(1);
      expect((e as Refusal).message).toMatch(/Operation 2 of 2 is setOptions/);
      expect((e as Refusal).message).toMatch(/weight 255/);
    }
  });
});

describe('the network check on the SEP-7 request', () => {
  const setup = { account: manifest.customer, networkPassphrase: Networks.TESTNET };

  it('accepts a testnet request', () => {
    expect(readRequest(encodeSep7(xdrOf('payment'), Networks.TESTNET), setup, manifest.now).operations).toHaveLength(1);
  });

  it('refuses a request for the public network', () => {
    expect(() => readRequest(encodeSep7(xdrOf('payment'), Networks.PUBLIC), setup, manifest.now)).toThrow(
      expect.objectContaining({ code: 'NETWORK_MISMATCH' }),
    );
  });

  it('refuses a request that names no network, since SEP-7 then means the public network', () => {
    const uri = `web+stellar:tx?xdr=${encodeURIComponent(xdrOf('payment'))}`;
    expect(() => readRequest(uri, setup, manifest.now)).toThrow(expect.objectContaining({ code: 'NETWORK_MISMATCH' }));
  });

  it('refuses a QR that is not a payment request', () => {
    expect(() => readRequest('https://example.com', setup, manifest.now)).toThrow(expect.objectContaining({ code: 'NOT_A_TRANSACTION' }));
  });
});
