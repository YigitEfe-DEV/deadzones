// The two hops between the phones. Forward: a SEP-7 `tx` URI. Return: a
// BC-UR `stellar-signature`. Both travel as QR codes; nothing here touches
// the network.
import { Buffer } from 'buffer';
import { UR, URDecoder, UREncoder } from '@ngraveio/bc-ur';
import { decodeStellarSignatureCbor, encodeStellarSignatureCbor, UR_TYPE } from './stellar-signature';
import { Refusal } from './validator';

const SEP7_TX = 'web+stellar:tx?';

export function encodeSep7(envelopeXdr: string, networkPassphrase: string): string {
  return `${SEP7_TX}xdr=${encodeURIComponent(envelopeXdr)}&network_passphrase=${encodeURIComponent(networkPassphrase)}`;
}

/**
 * Parse a SEP-7 `tx` request and insist it names the network stored at
 * setup. An omitted passphrase means the public network under SEP-7, so it
 * is refused too.
 */
export function parseSep7(uri: string, expectedPassphrase: string): { xdr: string } {
  if (!uri.startsWith(SEP7_TX)) {
    throw new Refusal('NOT_A_TRANSACTION', 'This QR code is not a Stellar payment request.');
  }
  const params = new Map<string, string>();
  // Split by hand: URLSearchParams would turn a '+' in unencoded base64 into a space.
  for (const pair of uri.slice(SEP7_TX.length).split('&')) {
    const eq = pair.indexOf('=');
    if (eq > 0) params.set(pair.slice(0, eq), decodeURIComponent(pair.slice(eq + 1)));
  }
  const xdr = params.get('xdr');
  if (!xdr) throw new Refusal('NOT_A_TRANSACTION', 'The payment request carries no transaction.');
  const passphrase = params.get('network_passphrase');
  if (passphrase !== expectedPassphrase) {
    throw new Refusal(
      'NETWORK_MISMATCH',
      passphrase ? `The request is for another network ("${passphrase}").` : 'The request names no network, which means the public network. This account lives on testnet.',
    );
  }
  return { xdr };
}

/** SEP-7 has no correlation id, so both sides derive BC-UR's requestId from the transaction hash. */
export function requestIdFromHash(hash: Uint8Array): Uint8Array {
  return hash.slice(0, 16);
}

export function encodeSignature(signature: Uint8Array, requestId: Uint8Array): string {
  const ur = new UR(Buffer.from(encodeStellarSignatureCbor(signature, requestId)), UR_TYPE);
  // Upper case lets the QR use alphanumeric mode, which packs denser.
  return UREncoder.encodeSinglePart(ur).toUpperCase();
}

export class TransportError extends Error {
  constructor(readonly code: 'NOT_A_SIGNATURE', message: string) {
    super(message);
    this.name = 'TransportError';
  }
}

export function decodeSignature(text: string): { signature: Uint8Array; requestId: Uint8Array | null } {
  const decoder = new URDecoder();
  try {
    decoder.receivePart(text.trim().toLowerCase());
  } catch {
    throw new TransportError('NOT_A_SIGNATURE', 'This QR code is not a Stellar signature.');
  }
  if (!decoder.isComplete() || !decoder.isSuccess()) {
    throw new TransportError('NOT_A_SIGNATURE', 'This QR code is not a complete Stellar signature.');
  }
  const ur = decoder.resultUR();
  if (ur.type !== UR_TYPE) {
    throw new TransportError('NOT_A_SIGNATURE', `This QR code carries ${ur.type}, not a Stellar signature.`);
  }
  try {
    return decodeStellarSignatureCbor(new Uint8Array(ur.cbor));
  } catch (e) {
    throw new TransportError('NOT_A_SIGNATURE', (e as Error).message);
  }
}
