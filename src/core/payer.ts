// The payer's half of the exchange. No network: it reads a scanned QR and
// the phone's clock, and hands back what to show and what to sign.
import { parseSep7, encodeSignature, requestIdFromHash } from './transport';
import { assertSafe, inspect, Refusal, type Inspection } from './validator';

export interface PayerSetup {
  account: string;
  networkPassphrase: string;
}

/** Everything between the camera and the confirmation screen. Throws a Refusal with a named code. */
export function readRequest(scanned: string, setup: PayerSetup, nowSeconds: number): Inspection {
  const { xdr } = parseSep7(scanned, setup.networkPassphrase);
  const ins = inspect(xdr, setup.networkPassphrase, setup.account);
  try {
    assertSafe(ins, setup.account, nowSeconds);
  } catch (e) {
    if (e instanceof Refusal) e.inspection = ins;
    throw e;
  }
  return ins;
}

/** The return QR: the signature over the hash the customer just approved, tagged with its requestId. */
export function signatureQr(ins: Inspection, sign: (hash: Uint8Array) => Uint8Array): string {
  return encodeSignature(sign(ins.hash), requestIdFromHash(ins.hash));
}
