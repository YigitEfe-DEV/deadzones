import { describe, expect, it } from 'vitest';
import { Keypair, Operation, type Horizon } from '@stellar/stellar-sdk';
import { ceilingProblems, setupOperations, setupProblems, THRESHOLDS } from '../src/core/setup';
import { USDC } from '../src/core/network';

const spending = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 4)).publicKey();
const device = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 5)).publicKey();

function account(over: Partial<Horizon.AccountResponse> = {}): Horizon.AccountResponse {
  return {
    account_id: spending,
    subentry_count: 2,
    num_sponsoring: 0,
    num_sponsored: 0,
    thresholds: { low_threshold: 1, med_threshold: 1, high_threshold: 2 },
    signers: [
      { key: device, weight: 1, type: 'ed25519_public_key' },
      { key: spending, weight: 2, type: 'ed25519_public_key' },
    ],
    balances: [
      { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: USDC.getIssuer(), balance: '0.0000000', limit: '2500.0000000' },
      { asset_type: 'native', balance: '20.0000000', selling_liabilities: '0.0000000' },
    ],
    ...over,
  } as unknown as Horizon.AccountResponse;
}

describe('the setup transaction (threshold-and-ceiling)', () => {
  it('is exactly a changeTrust capped at 2,500 and a setOptions adding the device at weight 1 with master 2, low 1, med 1, high 2', () => {
    const ops = setupOperations(spending, device).map((op) => Operation.fromXDRObject(op));
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ type: 'changeTrust', limit: '2500.0000000', source: spending });
    expect(ops[1]).toMatchObject({
      type: 'setOptions',
      source: spending,
      signer: { ed25519PublicKey: device, weight: 1 },
      masterWeight: THRESHOLDS.masterWeight,
      lowThreshold: 1,
      medThreshold: 1,
      highThreshold: 2,
    });
  });

  it('accepts an account set up that way', () => {
    expect(setupProblems(account(), device)).toEqual([]);
    expect(ceilingProblems(account())).toEqual([]);
  });

  it('flags a device signer that could take over the account', () => {
    const acct = account({ signers: [{ key: device, weight: 2, type: 'ed25519_public_key' }, { key: spending, weight: 2, type: 'ed25519_public_key' }] } as never);
    expect(setupProblems(acct, device).join(' ')).toMatch(/weight 2, expected 1/);
  });

  it('flags thresholds that let the device change signers', () => {
    const acct = account({ thresholds: { low_threshold: 1, med_threshold: 1, high_threshold: 1 } } as never);
    expect(setupProblems(acct, device)).not.toEqual([]);
  });

  it('refuses an account holding more than the XLM ceiling, or another trustline', () => {
    const rich = account({ balances: [{ asset_type: 'native', balance: '10000.0000000', selling_liabilities: '0' }] } as never);
    expect(ceilingProblems(rich).join(' ')).toMatch(/more than 25 XLM/);
    const other = account({
      balances: [
        { asset_type: 'native', balance: '20.0000000', selling_liabilities: '0' },
        { asset_type: 'credit_alphanum4', asset_code: 'EURC', asset_issuer: spending, balance: '1', limit: '10' },
      ],
    } as never);
    expect(ceilingProblems(other).join(' ')).toMatch(/other than USDC/);
  });
});
