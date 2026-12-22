// The visitor plays the shop. Each request is built here as a real Stellar
// envelope and handed to the same validator the customer's phone runs.
import '../shared/polyfill';
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { NETWORK_PASSPHRASE, USDC } from '../core/network';
import { Refusal, assertSafe, inspect, type Inspection } from '../core/validator';

export type Verdict = { ok: boolean; code: string | null; message: string; operations: { type: string; summary: string; bad: boolean }[]; xdr: string };

const you = Keypair.random().publicKey();
const shop = Keypair.random().publicKey();
const stranger = Keypair.random().publicKey();
const pay = (source?: string) => Operation.payment({ destination: shop, asset: Asset.native(), amount: '2', source });

type Op = ReturnType<typeof pay>;
interface Recipe { ops?: () => Op[]; window?: number | null; fee?: string }

const recipes: Record<string, Recipe> = {
  honest: {},
  signer: { ops: () => [pay(), Operation.setOptions({ signer: { ed25519PublicKey: shop, weight: 255 } })] },
  merge: { ops: () => [pay(), Operation.accountMerge({ destination: shop })] },
  trust: { ops: () => [pay(), Operation.changeTrust({ asset: USDC, limit: '1000000' })] },
  twice: { ops: () => [pay(), pay()] },
  stranger: { ops: () => [pay(stranger)] },
  hour: { window: 3600 },
  forever: { window: null },
  fee: { fee: '5000000' },
};

export function tryRequest(name: string): Verdict {
  const r = recipes[name] ?? {};
  const now = Math.floor(Date.now() / 1000);
  const window = r.window === undefined ? 300 : r.window;
  const b = new TransactionBuilder(new Account(you, '1000'), { fee: r.fee ?? '100', networkPassphrase: Networks.TESTNET, timebounds: { minTime: 0, maxTime: window === null ? 0 : now + window } });
  for (const op of r.ops?.() ?? [pay()]) b.addOperation(op);
  const xdr = b.build().toXDR();
  const list = (i: Inspection | undefined, bad?: number) => (i?.operations ?? []).map((o) => ({ type: o.type, summary: o.summary, bad: o.index === bad }));
  let seen: Inspection | undefined;
  try {
    seen = inspect(xdr, NETWORK_PASSPHRASE, you);
    assertSafe(seen, you, now);
    return { ok: true, code: null, message: 'One payment, from your account, and it expires within ten minutes.', operations: list(seen), xdr };
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    return { ok: false, code: e.code, message: e.message, operations: list(seen, e.opIndex), xdr };
  }
}
