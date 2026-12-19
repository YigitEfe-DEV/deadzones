// The counter exchange end to end on testnet, through the same modules the
// two apps run, plus the failure paths that need the network. The QR codes
// are passed as strings; everything else is what the phones do.
// Writes evidence/e2e.json and prints actual against expected.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Asset, Keypair, TransactionBuilder, xdr, type Transaction } from '@stellar/stellar-sdk';
import { fromStroops, toStroops } from '../src/core/amount';
import { attachSignature, buildPayment, buildTakeover, preflight } from '../src/core/merchant';
import { NETWORK_PASSPHRASE, USDC } from '../src/core/network';
import { readRequest, signatureQr } from '../src/core/payer';
import { decodeSignature, encodeSep7 } from '../src/core/transport';
import { Refusal } from '../src/core/validator';
import { explorer, fund, protectedCustomer, server, trySubmit } from './lib';

const now = () => Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rows: { row: string; path: string; expected: string; actual: string; pass: boolean; hash?: string }[] = [];
const record = (row: string, path: string, expected: string, actual: string, hash?: string) => {
  const pass = actual.includes(expected);
  rows.push({ row, path, expected, actual, pass, hash });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${row.padEnd(3)} ${path.padEnd(46)} expected ${expected.padEnd(28)} got ${actual}`);
};

const device = Keypair.random();
const merchant = Keypair.random();
const merchantB = Keypair.random();
await Promise.all([fund(merchant), fund(merchantB)]);
const { account: customer } = await protectedCustomer(device);
const setup = { account: customer.publicKey(), networkPassphrase: NETWORK_PASSPHRASE };

/** The merchant's request, through the customer's phone and back: returns the decoded signature. */
function counter(tx: Transaction) {
  const ins = readRequest(encodeSep7(tx.toXDR(), NETWORK_PASSPHRASE), setup, now());
  return decodeSignature(signatureQr(ins, (h) => device.sign(h)));
}
function bump(inner: Transaction, by = merchant) {
  const fb = TransactionBuilder.buildFeeBumpTransaction(by, '10000', inner, NETWORK_PASSPHRASE);
  fb.sign(by);
  return fb;
}
const request = async (amount: string, to = merchant, windowSeconds?: number) =>
  buildPayment({
    customer: await server.loadAccount(customer.publicKey()),
    merchant: to.publicKey(),
    amount,
    asset: Asset.native(),
    networkPassphrase: NETWORK_PASSPHRASE,
    nowSeconds: now(),
    windowSeconds,
  });

// The happy path.
const pre = await preflight(server, customer.publicKey(), '2', Asset.native());
record('', 'merchant pre-flight on a set-up customer', 'ok', pre.ok ? 'ok' : JSON.stringify(pre.checks));
const tx = await request('2');
attachSignature(tx, counter(tx), pre.account!.signers.map((s) => s.key));
const settled = bump(tx);
const happy = await trySubmit(settled);
const after = await server.loadAccount(customer.publicKey());
const delta = toStroops(pre.account!.balances.find((b) => b.asset_type === 'native')!.balance) - toStroops(after.balances.find((b) => b.asset_type === 'native')!.balance);
const feeAccount = happy.ok ? (await server.transactions().transaction(happy.hash).call()).fee_account : '';
record('', 'payment settles, customer down exactly 2 XLM', 'down 2', happy.ok ? `down ${fromStroops(delta)}` : happy.codes, happy.ok ? happy.hash : undefined);
record('', 'fee paid by the merchant (fee-bump)', 'merchant', feeAccount === merchant.publicKey() ? 'merchant' : feeAccount);

// 2. Replay: the same settled envelope submitted again. Horizon answers with
// the original result; what matters is that the money moves only once.
const replay = await trySubmit(settled);
const afterReplay = await server.loadAccount(customer.publicKey());
const nativeOf = (a: typeof after) => a.balances.find((b) => b.asset_type === 'native')!.balance;
const once = nativeOf(afterReplay) === nativeOf(after) && (!replay.ok || (happy.ok && replay.hash === happy.hash));
record('2', 'replay, same envelope submitted twice', 'no double spend', once ? 'no double spend (balance unchanged)' : `balance moved: ${nativeOf(after)} -> ${nativeOf(afterReplay)}`);

// 1. Tamper: the customer signs 2 XLM, a dishonest merchant edits the amount to 15 and reuses the signature.
const honest = await request('2');
const returned = counter(honest);
const tampered = await request('15');
tampered.addDecoratedSignature(new xdr.DecoratedSignature({ hint: device.signatureHint(), signature: Buffer.from(returned.signature) }));
const tamper = await trySubmit(bump(tampered));
record('1', 'tamper, amount edited after signing', 'tx_bad_auth', tamper.ok ? `settled ${tamper.hash}` : tamper.codes);

// 3. Expiry: signed inside a 5 s window, submitted after it closed.
const short = await request('1', merchant, 5);
attachSignature(short, counter(short), pre.account!.signers.map((s) => s.key));
await sleep(8000);
const late = await trySubmit(bump(short));
record('3', 'expiry, submitted after maxTime', 'tx_too_late', late.ok ? `settled ${late.hash}` : late.codes);

// 4. Collision: two merchants hold envelopes for the same sequence number; the second loses.
const forA = await request('1', merchant);
const forB = await request('1', merchantB);
const keys = pre.account!.signers.map((s) => s.key);
attachSignature(forA, counter(forA), keys);
attachSignature(forB, counter(forB), keys);
const first = await trySubmit(bump(forA));
const second = await trySubmit(bump(forB, merchantB));
record('4', 'collision, one customer, two merchants, one window', 'tx_bad_seq', first.ok ? (second.ok ? `both settled` : second.codes) : `first failed ${first.codes}`);

// 6/7/13. The malicious merchant: the customer's phone refuses before signing.
const evil = buildTakeover({
  customer: await server.loadAccount(customer.publicKey()),
  merchant: merchant.publicKey(),
  amount: '2',
  asset: Asset.native(),
  networkPassphrase: NETWORK_PASSPHRASE,
  nowSeconds: now(),
});
let verdict = 'SIGNED';
try {
  counter(evil);
} catch (e) {
  if (e instanceof Refusal) verdict = e.code;
  else throw e;
}
record('13', 'takeover behind a payment, on the phone', 'OP_NOT_ALLOWED', verdict);

// 8. Pre-flight on an account that does not exist.
const ghost = await preflight(server, Keypair.random().publicKey(), '2', Asset.native());
record('8', 'unfunded-account pre-flight', 'UNFUNDED', ghost.checks.find((c) => !c.ok)?.code ?? 'ok');

// 9. Pre-flight for USDC on an account with no USDC trustline.
const noTrust = await preflight(server, merchantB.publicKey(), '2', USDC);
record('9', 'missing-trustline pre-flight', 'NO_TRUSTLINE', noTrust.checks.filter((c) => !c.ok).map((c) => c.code).join(', ') || 'ok');

mkdirSync(new URL('../evidence/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../evidence/e2e.json', import.meta.url),
  JSON.stringify({ network: 'testnet', ran_at: new Date().toISOString(), customer: customer.publicKey(), device_signer: device.publicKey(), merchant: merchant.publicKey(), rows: rows.map((r) => ({ ...r, explorer: r.hash ? explorer(r.hash) : undefined })) }, null, 2) + '\n',
);
const failed = rows.filter((r) => !r.pass).length;
console.log(`\n${rows.length - failed}/${rows.length} as expected. Wrote evidence/e2e.json`);
process.exit(failed ? 1 : 0);

