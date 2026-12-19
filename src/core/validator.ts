// The payer's strict validator. Zero I/O: it reads an envelope and a clock,
// and nothing else. The counter surface calls only this before it signs.
import { FeeBumpTransaction, MuxedAccount, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { fromStroops, toStroops } from './amount';

export const MAX_WINDOW_SECONDS = 600;
// The merchant pays the fee through a fee-bump. If it submits the inner
// envelope directly instead, this caps what the customer can be charged.
export const MAX_INNER_FEE_STROOPS = 1000;

export type RefusalCode =
  | 'NOT_A_TRANSACTION'
  | 'NETWORK_MISMATCH'
  | 'FEE_BUMP_NOT_ALLOWED'
  | 'TX_SOURCE_MISMATCH'
  | 'OP_NOT_ALLOWED'
  | 'OP_FOREIGN_SOURCE'
  | 'TOO_MANY_OPERATIONS'
  | 'NO_EXPIRY'
  | 'WINDOW_TOO_LONG'
  | 'EXPIRED'
  | 'NOT_YET_VALID'
  | 'FEE_TOO_HIGH'
  | 'EXTRA_SIGNERS';

export class Refusal extends Error {
  /** The decoded request, when it was readable, so the refusal screen can show what it asked for. */
  inspection?: Inspection;

  constructor(
    readonly code: RefusalCode,
    message: string,
    readonly opIndex?: number,
  ) {
    super(message);
    this.name = 'Refusal';
  }
}

export interface InspectedOp {
  index: number;
  type: string;
  /** The account the operation acts on, with an omitted source resolved to the transaction source. */
  source: string;
  sourceWasOmitted: boolean;
  /** True when the operation spends or changes the signer's own account. */
  boundToSigner: boolean;
  summary: string;
  payment?: { destination: string; asset: string; amount: string };
}

export interface Inspection {
  hashHex: string;
  hash: Uint8Array;
  source: string;
  sequence: string;
  feeStroops: number;
  minTime: number;
  maxTime: number;
  memo: string | null;
  extraSigners: number;
  operations: InspectedOp[];
  tx: Transaction;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function baseAccount(address: string): string {
  return address.startsWith('M') ? MuxedAccount.fromAddress(address, '0').baseAccount().accountId() : address;
}

function assetLabel(asset: { isNative(): boolean; getCode(): string; getIssuer(): string | undefined }): string {
  return asset.isNative() ? 'XLM' : `${asset.getCode()}:${asset.getIssuer()}`;
}

function short(address: string): string {
  return address.length > 12 ? `${address.slice(0, 5)}…${address.slice(-5)}` : address;
}

function summarize(op: Transaction['operations'][number]): Pick<InspectedOp, 'summary' | 'payment'> {
  switch (op.type) {
    case 'payment': {
      const asset = assetLabel(op.asset);
      return {
        summary: `Pay ${fromStroops(toStroops(op.amount))} ${op.asset.isNative() ? 'XLM' : op.asset.getCode()} to ${short(op.destination)}`,
        payment: { destination: op.destination, asset, amount: op.amount },
      };
    }
    case 'setOptions': {
      const parts: string[] = [];
      if (op.signer && 'ed25519PublicKey' in op.signer) parts.push(`add signer ${short(String(op.signer.ed25519PublicKey))} at weight ${op.signer.weight}`);
      else if (op.signer) parts.push(`change a signer to weight ${op.signer.weight}`);
      if (op.masterWeight !== undefined) parts.push(`set master weight ${op.masterWeight}`);
      if (op.lowThreshold !== undefined || op.medThreshold !== undefined || op.highThreshold !== undefined) parts.push('change thresholds');
      if (op.setFlags !== undefined) parts.push(`set flags ${op.setFlags}`);
      if (op.clearFlags !== undefined) parts.push(`clear flags ${op.clearFlags}`);
      if (op.homeDomain !== undefined) parts.push('set home domain');
      return { summary: `Change account settings: ${parts.join(', ') || 'no visible change'}` };
    }
    case 'changeTrust':
      return { summary: `Change a trustline (limit ${op.limit})` };
    case 'bumpSequence':
      return { summary: `Bump the sequence number to ${op.bumpTo}` };
    case 'accountMerge':
      return { summary: `Merge the whole account into ${short(op.destination)}` };
    default:
      return { summary: `Operation ${op.type}` };
  }
}

/** Decode an envelope and list everything a signature over it would authorise. */
export function inspect(envelopeXdr: string, networkPassphrase: string, signerAccount: string): Inspection {
  let parsed: Transaction | FeeBumpTransaction;
  try {
    parsed = TransactionBuilder.fromXDR(envelopeXdr, networkPassphrase);
  } catch {
    throw new Refusal('NOT_A_TRANSACTION', 'The request does not contain a readable Stellar transaction.');
  }
  if (parsed instanceof FeeBumpTransaction) {
    throw new Refusal('FEE_BUMP_NOT_ALLOWED', 'The request is a fee-bump envelope. Only a plain payment can be signed here.');
  }
  const tx = parsed;
  const source = baseAccount(tx.source);
  const operations = tx.operations.map((op, index): InspectedOp => {
    const opSource = op.source ? baseAccount(op.source) : source;
    return {
      index,
      type: op.type,
      source: opSource,
      sourceWasOmitted: !op.source,
      boundToSigner: opSource === signerAccount,
      ...summarize(op),
    };
  });
  const hash = new Uint8Array(tx.hash());
  return {
    hashHex: toHex(hash),
    hash,
    source,
    sequence: tx.sequence,
    feeStroops: Number(tx.fee),
    minTime: Number(tx.timeBounds?.minTime ?? 0),
    maxTime: Number(tx.timeBounds?.maxTime ?? 0),
    memo: tx.memo.type === 'none' ? null : String(tx.memo.value),
    extraSigners: tx.extraSigners?.length ?? 0,
    operations,
    tx,
  };
}

/**
 * Policy A, version 1: one payment, sourced at the signer's own account,
 * inside a validity window of at most ten minutes. Everything else is
 * refused with a named reason before any signature exists.
 */
export function assertSafe(ins: Inspection, signerAccount: string, nowSeconds: number): void {
  if (ins.source !== signerAccount) {
    throw new Refusal('TX_SOURCE_MISMATCH', `The request spends from ${ins.source}, not from this account.`);
  }
  for (const op of ins.operations) {
    if (op.type !== 'payment') {
      const where = op.sourceWasOmitted ? ' (its source was left out, so it acts on this account)' : '';
      throw new Refusal('OP_NOT_ALLOWED', `Operation ${op.index + 1} of ${ins.operations.length} is ${op.type}${where}: ${op.summary}. Only a payment can be signed here.`, op.index);
    }
    if (!op.boundToSigner) {
      throw new Refusal('OP_FOREIGN_SOURCE', `Operation ${op.index + 1} spends from another account.`, op.index);
    }
  }
  if (ins.operations.length !== 1) {
    throw new Refusal('TOO_MANY_OPERATIONS', `The request carries ${ins.operations.length} operations. Exactly one payment is allowed.`);
  }
  if (ins.extraSigners > 0) {
    throw new Refusal('EXTRA_SIGNERS', 'The request requires extra signers, which this counter does not support.');
  }
  if (ins.feeStroops > MAX_INNER_FEE_STROOPS) {
    throw new Refusal('FEE_TOO_HIGH', `The request bids a fee of ${ins.feeStroops} stroops. At most ${MAX_INNER_FEE_STROOPS} is allowed; the merchant pays the real fee.`);
  }
  if (!ins.maxTime) {
    throw new Refusal('NO_EXPIRY', 'The request never expires. A signature here must stop being valid within ten minutes.');
  }
  if (ins.maxTime <= nowSeconds) {
    throw new Refusal('EXPIRED', 'The request has already expired.');
  }
  if (ins.maxTime - nowSeconds > MAX_WINDOW_SECONDS) {
    throw new Refusal('WINDOW_TOO_LONG', `The request stays valid for ${ins.maxTime - nowSeconds} s. At most ${MAX_WINDOW_SECONDS} s is allowed.`);
  }
  if (ins.minTime > nowSeconds) {
    throw new Refusal('NOT_YET_VALID', 'The request is not valid yet. Check that this phone shows the right time.');
  }
}
