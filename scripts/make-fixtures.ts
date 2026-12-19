// Writes the committed XDR fixtures the validator tests run against. Fixed
// seeds, a fixed sequence number and fixed time bounds, so the files are
// byte-identical on every run and the tests need no network.
import { writeFileSync, mkdirSync } from 'node:fs';
import { Account, Asset, Keypair, Operation, TransactionBuilder, Networks } from '@stellar/stellar-sdk';
import { USDC } from '../src/core/network';

const DIR = new URL('../test/fixtures/', import.meta.url);
mkdirSync(DIR, { recursive: true });

export const customer = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
export const merchant = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
const NOW = 1_766_100_000; // the clock the tests pretend it is
const pay = () => Operation.payment({ destination: merchant.publicKey(), asset: Asset.native(), amount: '5' });

function build(opts: { source?: string; fee?: string; maxTime?: number }, ops: ReturnType<typeof pay>[]) {
  const b = new TransactionBuilder(new Account(opts.source ?? customer.publicKey(), '1000'), {
    fee: opts.fee ?? '100',
    networkPassphrase: Networks.TESTNET,
    timebounds: { minTime: 0, maxTime: opts.maxTime ?? NOW + 300 },
  });
  for (const op of ops) b.addOperation(op);
  return b.build().toXDR();
}

const fixtures: { name: string; row?: number; expect: string; xdr: string; about: string }[] = [
  { name: 'payment', expect: 'OK', about: 'One 5 XLM payment, 300 s window.', xdr: build({}, [pay()]) },
  {
    name: 'takeover-explicit-source',
    row: 7,
    expect: 'OP_NOT_ALLOWED',
    about: 'Payment plus a setOptions sourced at the customer that adds the merchant as a weight-255 signer.',
    xdr: build({}, [pay(), Operation.setOptions({ source: customer.publicKey(), signer: { ed25519PublicKey: merchant.publicKey(), weight: 255 } })]),
  },
  {
    name: 'takeover-omitted-source',
    row: 13,
    expect: 'OP_NOT_ALLOWED',
    about: 'The same takeover with the setOptions source left out, so it inherits the transaction source.',
    xdr: build({}, [pay(), Operation.setOptions({ signer: { ed25519PublicKey: merchant.publicKey(), weight: 255 } })]),
  },
  {
    name: 'changetrust-behind-payment',
    row: 6,
    expect: 'OP_NOT_ALLOWED',
    about: 'A changeTrust carried behind the payment. Medium threshold, so only the allowlist refuses it.',
    xdr: build({}, [pay(), Operation.changeTrust({ asset: USDC, limit: '1000000' })]),
  },
  {
    name: 'setflags-auth-immutable',
    row: 11,
    expect: 'OP_NOT_ALLOWED',
    about: 'setOptions with setFlags = 4 (AUTH_IMMUTABLE), which would block merging the account forever.',
    xdr: build({}, [pay(), Operation.setOptions({ setFlags: 4 })]),
  },
  {
    name: 'bump-sequence-max',
    row: 12,
    expect: 'OP_NOT_ALLOWED',
    about: 'bumpSequence to INT64_MAX, which would leave the account unable to source transactions.',
    xdr: build({}, [pay(), Operation.bumpSequence({ bumpTo: '9223372036854775807' })]),
  },
  {
    name: 'account-merge',
    expect: 'OP_NOT_ALLOWED',
    about: 'An accountMerge into the merchant.',
    xdr: build({}, [Operation.accountMerge({ destination: merchant.publicKey() })]),
  },
  { name: 'two-payments', expect: 'TOO_MANY_OPERATIONS', about: 'Two payments in one envelope.', xdr: build({}, [pay(), pay()]) },
  { name: 'no-expiry', expect: 'NO_EXPIRY', about: 'A payment with no maxTime.', xdr: build({ maxTime: 0 }, [pay()]) },
  { name: 'window-too-long', expect: 'WINDOW_TOO_LONG', about: 'A payment valid for an hour.', xdr: build({ maxTime: NOW + 3600 }, [pay()]) },
  { name: 'expired', row: 3, expect: 'EXPIRED', about: 'A payment whose maxTime is in the past.', xdr: build({ maxTime: NOW - 1 }, [pay()]) },
  {
    name: 'foreign-source',
    expect: 'TX_SOURCE_MISMATCH',
    about: 'A payment that spends from the merchant account, not the customer one.',
    xdr: build({ source: merchant.publicKey() }, [pay()]),
  },
  { name: 'fee-too-high', expect: 'FEE_TOO_HIGH', about: 'A payment bidding a 0.01 XLM fee the customer would pay if submitted directly.', xdr: build({ fee: '100000' }, [pay()]) },
];

for (const f of fixtures) writeFileSync(new URL(`${f.name}.xdr`, DIR), f.xdr + '\n');
writeFileSync(
  new URL('manifest.json', DIR),
  JSON.stringify(
    { now: NOW, customer: customer.publicKey(), merchant: merchant.publicKey(), fixtures: fixtures.map(({ xdr: _x, ...rest }) => rest) },
    null,
    2,
  ) + '\n',
);
console.log(`wrote ${fixtures.length} fixtures to test/fixtures/`);
