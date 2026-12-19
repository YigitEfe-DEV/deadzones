import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Account, Asset, Horizon, Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { decodeSignature, encodeSep7, encodeSignature, parseSep7, requestIdFromHash } from '../src/core/transport';
import { attachSignature, buildPayment, SessionError } from '../src/core/merchant';
import { toHex } from '../src/core/validator';
import { readRequest, signatureQr } from '../src/core/payer';

const customer = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
const device = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3));
const merchant = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
const NOW = 1_766_100_000;

function request(amount: string, sequence = '1000') {
  // buildPayment only reads the account's id and sequence; a bare Account stands in for Horizon's record.
  const acct = new Account(customer.publicKey(), sequence) as unknown as Horizon.AccountResponse;
  return buildPayment({ customer: acct, merchant: merchant.publicKey(), amount, asset: Asset.native(), networkPassphrase: Networks.TESTNET, nowSeconds: NOW });
}

describe('SEP-7 forward hop', () => {
  it('round-trips an envelope whose base64 contains + and /', () => {
    const xdr = readFileSync(new URL('./fixtures/takeover-omitted-source.xdr', import.meta.url), 'utf8').trim();
    expect(xdr).toMatch(/[+/]/);
    expect(parseSep7(encodeSep7(xdr, Networks.TESTNET), Networks.TESTNET).xdr).toBe(xdr);
  });

  it('keeps a raw + from a producer that did not percent-encode it', () => {
    const xdr = 'AAAA+BBB/CCC=';
    const uri = `web+stellar:tx?xdr=${xdr}&network_passphrase=${encodeURIComponent(Networks.TESTNET)}`;
    expect(parseSep7(uri, Networks.TESTNET).xdr).toBe(xdr);
  });
});

describe('BC-UR return hop', () => {
  it('round-trips a signature and its requestId through the upper-case QR text', () => {
    const sig = new Uint8Array(64).fill(7);
    const rid = new Uint8Array(16).fill(9);
    const text = encodeSignature(sig, rid);
    expect(text.startsWith('UR:STELLAR-SIGNATURE/')).toBe(true);
    const back = decodeSignature(text);
    expect(Array.from(back.signature)).toEqual(Array.from(sig));
    expect(Array.from(back.requestId!)).toEqual(Array.from(rid));
  });

  it('refuses a QR that is not a signature', () => {
    expect(() => decodeSignature('web+stellar:tx?xdr=AAAA')).toThrow(expect.objectContaining({ code: 'NOT_A_SIGNATURE' }));
  });
});

describe('merchant session matching', () => {
  const setup = { account: customer.publicKey(), networkPassphrase: Networks.TESTNET };
  const signers = [customer.publicKey(), device.publicKey()];
  const signFor = (tx: ReturnType<typeof request>) =>
    decodeSignature(signatureQr(readRequest(encodeSep7(tx.toXDR(), Networks.TESTNET), setup, NOW), (h) => device.sign(Buffer.from(h))));

  it('attaches a signature made over this envelope by the device signer', () => {
    const tx = request('5');
    expect(attachSignature(tx, signFor(tx), signers)).toBe(device.publicKey());
    expect(tx.signatures).toHaveLength(1);
  });

  it("refuses session 1's signature offered against session 2's envelope (failure path 10)", () => {
    const one = request('5', '1000');
    const two = request('7', '1001');
    expect(() => attachSignature(two, signFor(one), signers)).toThrow(SessionError);
    expect(() => attachSignature(two, signFor(one), signers)).toThrow(expect.objectContaining({ code: 'SESSION_MISMATCH' }));
  });

  it('refuses a signature with the right requestId from a key that is not a signer', () => {
    const tx = request('5');
    const forged = { signature: new Uint8Array(Keypair.random().sign(tx.hash())), requestId: requestIdFromHash(new Uint8Array(tx.hash())) };
    expect(() => attachSignature(tx, forged, signers)).toThrow(expect.objectContaining({ code: 'BAD_SIGNATURE' }));
  });

  it('a signature does not survive an amount edited after signing (failure path 1, offline half)', () => {
    const tx = request('5');
    const returned = signFor(tx);
    const edited = request('50');
    expect(() => attachSignature(edited, returned, signers)).toThrow(SessionError);
    // and a raw re-attachment to the edited envelope does not verify either
    expect(Keypair.fromPublicKey(device.publicKey()).verify(edited.hash(), Buffer.from(returned.signature))).toBe(false);
  });

  it('the requestId is the first 16 bytes of the transaction hash', () => {
    const tx = request('5');
    const rid = requestIdFromHash(new Uint8Array(tx.hash()));
    expect(toHex(rid)).toBe(toHex(tx.hash()).slice(0, 32));
    expect(toHex(TransactionBuilder.fromXDR(tx.toXDR(), Networks.TESTNET).hash())).toBe(toHex(tx.hash()));
  });
});
