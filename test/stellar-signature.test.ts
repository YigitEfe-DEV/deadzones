// The vendored encoder must stay byte-identical on the wire to the published
// @keystonehq/bc-ur-registry-stellar package it replaces.
import { describe, expect, it } from 'vitest';
import { StellarSignature } from '@keystonehq/bc-ur-registry-stellar';
import { decodeStellarSignatureCbor, encodeStellarSignatureCbor } from '../src/core/stellar-signature';

const sig = Uint8Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 0xff);
const rid = Uint8Array.from({ length: 16 }, (_, i) => (i * 91 + 3) & 0xff);

describe('stellar-signature CBOR', () => {
  it('matches the published package byte for byte, with a requestId', () => {
    const theirs = new StellarSignature(Buffer.from(sig), Buffer.from(rid)).toCBOR();
    expect(Buffer.from(encodeStellarSignatureCbor(sig, rid)).toString('hex')).toBe(Buffer.from(theirs).toString('hex'));
  });

  it('matches the published package byte for byte, without a requestId', () => {
    const theirs = new StellarSignature(Buffer.from(sig)).toCBOR();
    expect(Buffer.from(encodeStellarSignatureCbor(sig)).toString('hex')).toBe(Buffer.from(theirs).toString('hex'));
  });

  it('decodes what the published package encodes', () => {
    const back = decodeStellarSignatureCbor(new Uint8Array(new StellarSignature(Buffer.from(sig), Buffer.from(rid)).toCBOR()));
    expect(Array.from(back.signature)).toEqual(Array.from(sig));
    expect(Array.from(back.requestId!)).toEqual(Array.from(rid));
  });

  it('refuses CBOR that is not a stellar-signature', () => {
    expect(() => decodeStellarSignatureCbor(Uint8Array.of(0x01))).toThrow(/expected a map/);
    expect(() => decodeStellarSignatureCbor(Uint8Array.of(0xa1, 0x01, 0x41, 0x00))).toThrow(/no signature/);
  });
});
