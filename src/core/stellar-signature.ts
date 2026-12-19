// BC-UR `stellar-signature` (registry tag 8202), encoded byte-identically to
// @keystonehq/bc-ur-registry-stellar's StellarSignature:
//   { 1: tag 37 (UUID) <16-byte requestId>, 2: <signature bytes> }
// Written here because importing that package drags bs58check and Node
// stream polyfills into the browser bundle. test/stellar-signature.test.ts
// checks every byte against the published package.

export const UR_TYPE = 'stellar-signature';

function head(major: number, length: number): number[] {
  if (length < 24) return [(major << 5) | length];
  if (length < 0x100) return [(major << 5) | 24, length];
  if (length < 0x10000) return [(major << 5) | 25, length >> 8, length & 0xff];
  throw new Error('CBOR item too long');
}

const bytes = (b: Uint8Array) => [...head(2, b.length), ...b];

export function encodeStellarSignatureCbor(signature: Uint8Array, requestId?: Uint8Array): Uint8Array {
  const out: number[] = [...head(5, requestId ? 2 : 1)];
  if (requestId) out.push(0x01, 0xd8, 37, ...bytes(requestId));
  out.push(0x02, ...bytes(signature));
  return new Uint8Array(out);
}

export function decodeStellarSignatureCbor(cbor: Uint8Array): { signature: Uint8Array; requestId: Uint8Array | null } {
  let i = 0;
  const fail = (why: string): never => {
    throw new Error(`Not a stellar-signature: ${why}`);
  };
  const uint = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) return cbor[i++];
    if (info === 25) return (cbor[i++] << 8) | cbor[i++];
    return fail('unsupported length');
  };
  const item = () => {
    if (i >= cbor.length) fail('truncated');
    const b = cbor[i++];
    return { major: b >> 5, value: uint(b & 0x1f) };
  };
  const byteString = (): Uint8Array => {
    let it = item();
    if (it.major === 6) it = item(); // skip a tag such as 37 (UUID)
    if (it.major !== 2) fail('expected a byte string');
    const out = cbor.slice(i, i + it.value);
    if (out.length !== it.value) fail('truncated');
    i += it.value;
    return out;
  };
  const map = item();
  if (map.major !== 5) fail('expected a map');
  let signature: Uint8Array | null = null;
  let requestId: Uint8Array | null = null;
  for (let n = 0; n < map.value; n++) {
    const key = item();
    if (key.major !== 0) fail('expected an integer key');
    const value = byteString();
    if (key.value === 1) requestId = value;
    else if (key.value === 2) signature = value;
  }
  if (!signature) return fail('no signature');
  return { signature, requestId };
}
