// The merchant's half. The merchant is online: it checks what the offline
// customer cannot, builds the request, verifies the returned signature
// against the open envelope, pays the fee and submits.
import {
  Asset,
  Keypair,
  NotFoundError,
  Operation,
  TransactionBuilder,
  type Horizon,
  type Transaction,
} from '@stellar/stellar-sdk';
import { Buffer } from 'buffer';
import { fromStroops, toStroops } from './amount';
import { DEFAULT_WINDOW_SECONDS } from './network';
import { requestIdFromHash } from './transport';
import { toHex } from './validator';

export type PreflightCode = 'UNFUNDED' | 'NO_TRUSTLINE' | 'INSUFFICIENT_BALANCE' | 'NO_DEVICE_SIGNER';

export interface PreflightCheck {
  label: string;
  ok: boolean;
  code?: PreflightCode;
  detail: string;
}

export interface Preflight {
  ok: boolean;
  checks: PreflightCheck[];
  account?: Horizon.AccountResponse;
  available?: string;
}

const BASE_RESERVE = 5_000_000n; // 0.5 XLM in stroops

export function spendableNative(acct: Horizon.AccountResponse): bigint {
  const native = acct.balances.find((b) => b.asset_type === 'native');
  if (!native) return 0n;
  const entries = 2n + BigInt(acct.subentry_count) + BigInt(acct.num_sponsoring ?? 0) - BigInt(acct.num_sponsored ?? 0);
  return toStroops(native.balance) - entries * BASE_RESERVE - toStroops(native.selling_liabilities ?? '0');
}

function creditBalance(acct: Horizon.AccountResponse, asset: Asset) {
  return acct.balances.find(
    (b) => 'asset_code' in b && b.asset_code === asset.getCode() && 'asset_issuer' in b && b.asset_issuer === asset.getIssuer(),
  ) as { balance: string; limit: string; selling_liabilities?: string } | undefined;
}

/** The checks the customer cannot run offline, made before any QR is drawn. */
export async function preflight(server: Horizon.Server, customer: string, amount: string, asset: Asset): Promise<Preflight> {
  const checks: PreflightCheck[] = [];
  let acct: Horizon.AccountResponse;
  try {
    acct = await server.loadAccount(customer);
  } catch (e) {
    if (e instanceof NotFoundError) {
      checks.push({ label: 'Account exists', ok: false, code: 'UNFUNDED', detail: 'This account does not exist on testnet yet.' });
      return { ok: false, checks };
    }
    throw e;
  }
  checks.push({ label: 'Account exists', ok: true, detail: 'Found on testnet.' });

  const device = acct.signers.find((s) => s.key !== customer && s.weight === 1);
  checks.push(
    device
      ? { label: 'Limited signer installed', ok: true, detail: 'A weight-1 device signer can pay but cannot take over the account.' }
      : { label: 'Limited signer installed', ok: false, code: 'NO_DEVICE_SIGNER', detail: 'No weight-1 device signer. The customer has not run the one-time setup.' },
  );

  const want = toStroops(amount);
  let available: bigint;
  if (asset.isNative()) {
    available = spendableNative(acct);
  } else {
    const line = creditBalance(acct, asset);
    if (!line) {
      checks.push({ label: `${asset.getCode()} trustline`, ok: false, code: 'NO_TRUSTLINE', detail: `The account cannot hold ${asset.getCode()}.` });
      return { ok: false, checks, account: acct };
    }
    checks.push({ label: `${asset.getCode()} trustline`, ok: true, detail: `Limit ${line.limit}.` });
    available = toStroops(line.balance) - toStroops(line.selling_liabilities ?? '0');
  }
  const code = asset.isNative() ? 'XLM' : asset.getCode();
  checks.push(
    available >= want
      ? { label: 'Balance covers the payment', ok: true, detail: `${fromStroops(available)} ${code} spendable.` }
      : { label: 'Balance covers the payment', ok: false, code: 'INSUFFICIENT_BALANCE', detail: `Only ${fromStroops(available)} ${code} spendable, ${amount} needed.` },
  );
  return { ok: checks.every((c) => c.ok), checks, account: acct, available: fromStroops(available) };
}

export interface PaymentRequest {
  customer: Horizon.AccountResponse;
  merchant: string;
  amount: string;
  asset: Asset;
  networkPassphrase: string;
  nowSeconds: number;
  windowSeconds?: number;
  memo?: string;
}

function builder(req: PaymentRequest): TransactionBuilder {
  return new TransactionBuilder(req.customer, {
    fee: '100',
    networkPassphrase: req.networkPassphrase,
    // minTime 0 so a phone clock a few seconds behind does not refuse a fresh request.
    timebounds: { minTime: 0, maxTime: req.nowSeconds + (req.windowSeconds ?? DEFAULT_WINDOW_SECONDS) },
  });
}

export function buildPayment(req: PaymentRequest): Transaction {
  return builder(req)
    .addOperation(Operation.payment({ destination: req.merchant, asset: req.asset, amount: req.amount }))
    .build();
}

/**
 * The attack Deadzone exists to refuse: a payment with a setOptions stapled
 * behind it that would list the merchant as a weight-255 signer. Its source
 * is left out, so it silently inherits the customer's account.
 */
export function buildTakeover(req: PaymentRequest): Transaction {
  return builder(req)
    .addOperation(Operation.payment({ destination: req.merchant, asset: req.asset, amount: req.amount }))
    .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: req.merchant, weight: 255 } }))
    .build();
}

export class SessionError extends Error {
  constructor(readonly code: 'SESSION_MISMATCH' | 'BAD_SIGNATURE', message: string) {
    super(message);
    this.name = 'SessionError';
  }
}

/**
 * Attach the returned signature to the open envelope, but only if it was
 * made over this envelope's hash by one of the customer's signers.
 */
export function attachSignature(
  tx: Transaction,
  returned: { signature: Uint8Array; requestId: Uint8Array | null },
  signerKeys: string[],
): string {
  const hash = tx.hash();
  const expected = requestIdFromHash(new Uint8Array(hash));
  if (!returned.requestId || Buffer.from(returned.requestId).compare(Buffer.from(expected)) !== 0) {
    throw new SessionError('SESSION_MISMATCH', 'This signature belongs to a different payment request.');
  }
  const sig = Buffer.from(returned.signature);
  for (const key of signerKeys) {
    if (!key.startsWith('G')) continue;
    const kp = Keypair.fromPublicKey(key);
    if (kp.verify(hash, sig)) {
      tx.addSignature(key, sig.toString('base64'));
      return key;
    }
  }
  throw new SessionError('BAD_SIGNATURE', "The signature does not verify against this request and any of the customer's signers.");
}

export interface Settlement {
  hash: string;
  innerHash: string;
}

/** Wrap in a fee-bump the merchant pays (CAP-15), sign it, and submit. The customer pays nothing. */
export async function settle(server: Horizon.Server, merchant: Keypair, inner: Transaction, networkPassphrase: string): Promise<Settlement> {
  const bump = TransactionBuilder.buildFeeBumpTransaction(merchant, '10000', inner, networkPassphrase);
  bump.sign(merchant);
  await server.submitTransaction(bump);
  return { hash: toHex(bump.hash()), innerHash: toHex(inner.hash()) };
}

type ResultCodes = { transaction?: string; inner_transaction?: string; operations?: string[] };

/**
 * Horizon's result codes from a failed submission, flattened to one line
 * such as "tx_fee_bump_inner_failed / tx_bad_auth". A fee-bump reports the
 * inner envelope's own failure under inner_transaction.
 */
export function resultCodes(err: unknown): string | null {
  const e = err as { response?: { data?: { extras?: { result_codes?: ResultCodes } } } };
  const c = e?.response?.data?.extras?.result_codes;
  return c ? [c.transaction, c.inner_transaction, ...(c.operations ?? [])].filter(Boolean).join(' / ') : null;
}
