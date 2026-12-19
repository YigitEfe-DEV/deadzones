// The takeover proof, in three beats, on testnet:
//   A. On an ordinary single-key account the stapled setOptions works:
//      the merchant ends up a weight-255 signer on the customer's account.
//   B. Deadzone's validator refuses that same envelope before signing.
//   C. Even with the validator bypassed, a device key of weight 1 cannot
//      do it: the network refuses with op_bad_auth, and refuses a merge too.
// Then a plain payment from the same device key settles, fee paid by the
// merchant. Writes evidence/takeover-proof.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Asset, Keypair, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { buildPayment, buildTakeover } from '../src/core/merchant';
import { NETWORK_PASSPHRASE } from '../src/core/network';
import { assertSafe, inspect, Refusal } from '../src/core/validator';
import { explorer, fund, protectedCustomer, server, trySubmit } from './lib';

const now = () => Math.floor(Date.now() / 1000);
const log = (s: string) => console.log(s);
const evidence: Record<string, unknown> = { network: 'testnet', ran_at: new Date().toISOString() };

const merchant = Keypair.random();
await fund(merchant);
evidence.merchant = merchant.publicKey();

// A. the attack on an unprotected account
const victim = Keypair.random();
await fund(victim);
const takeoverA = buildTakeover({
  customer: await server.loadAccount(victim.publicKey()),
  merchant: merchant.publicKey(),
  amount: '25',
  asset: Asset.native(),
  networkPassphrase: NETWORK_PASSPHRASE,
  nowSeconds: now(),
});

// B. the validator, on that exact envelope, before anyone signs it
let refusal: Refusal | null = null;
try {
  assertSafe(inspect(takeoverA.toXDR(), NETWORK_PASSPHRASE, victim.publicKey()), victim.publicKey(), now());
} catch (e) {
  if (e instanceof Refusal) refusal = e;
  else throw e;
}
if (!refusal) throw new Error('validator signed the takeover envelope');

takeoverA.sign(victim);
const a = await trySubmit(takeoverA);
if (!a.ok) throw new Error(`beat A did not land: ${a.codes}`);
const victimAfter = await server.loadAccount(victim.publicKey());
const planted = victimAfter.signers.find((s) => s.key === merchant.publicKey());
evidence.A_unprotected_account = {
  account: victim.publicKey(),
  hash: a.hash,
  explorer: explorer(a.hash),
  merchant_is_now_signer_with_weight: planted?.weight ?? null,
  signed_envelope_xdr: takeoverA.toXDR(),
};
log(`A  unprotected account: takeover succeeded, merchant now a signer at weight ${planted?.weight}  ${explorer(a.hash)}`);

evidence.B_validator = { verdict: 'REFUSED', code: refusal.code, message: refusal.message };
log(`B  validator on the same envelope: REFUSED ${refusal.code}: ${refusal.message}`);

// C. the validator bypassed: the device key signs the takeover anyway
const device = Keypair.random();
const { account: customer } = await protectedCustomer(device);
const takeoverC = buildTakeover({
  customer: await server.loadAccount(customer.publicKey()),
  merchant: merchant.publicKey(),
  amount: '2',
  asset: Asset.native(),
  networkPassphrase: NETWORK_PASSPHRASE,
  nowSeconds: now(),
});
takeoverC.sign(device);
const c = await trySubmit(signedBump(takeoverC));
if (c.ok) throw new Error('beat C: the network accepted the takeover from a weight-1 key');

const merge = new TransactionBuilder(await server.loadAccount(customer.publicKey()), { fee: '100', networkPassphrase: NETWORK_PASSPHRASE })
  .addOperation(Operation.accountMerge({ destination: merchant.publicKey() }))
  .setTimeout(120)
  .build();
merge.sign(device);
const m = await trySubmit(merge);
if (m.ok) throw new Error('beat C: the network accepted a merge from a weight-1 key');

const customerAfter = await server.loadAccount(customer.publicKey());
evidence.C_validator_bypassed = {
  account: customer.publicKey(),
  device_signer: device.publicKey(),
  takeover_result: c.codes,
  merge_result: m.codes,
  signers_after: customerAfter.signers.map((s) => ({ key: s.key, weight: s.weight })),
  merchant_is_signer: customerAfter.signers.some((s) => s.key === merchant.publicKey()),
};
log(`C  validator bypassed, weight-1 device key signs the takeover: ${c.codes}`);
log(`   and an accountMerge: ${m.codes}`);
log(`   merchant is a signer on the protected account: ${customerAfter.signers.some((s) => s.key === merchant.publicKey())}`);

// and the same device key can still pay, fee paid by the merchant
const pay = buildPayment({
  customer: customerAfter,
  merchant: merchant.publicKey(),
  amount: '2',
  asset: Asset.native(),
  networkPassphrase: NETWORK_PASSPHRASE,
  nowSeconds: now(),
});
pay.sign(device);
const p = await trySubmit(signedBump(pay));
if (!p.ok) throw new Error(`payment failed: ${p.codes}`);
evidence.payment_from_device_key = { hash: p.hash, explorer: explorer(p.hash) };
log(`   a plain 2 XLM payment from the same device key: settled  ${explorer(p.hash)}`);

mkdirSync(new URL('../evidence/', import.meta.url), { recursive: true });
writeFileSync(new URL('../evidence/takeover-proof.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
log('wrote evidence/takeover-proof.json');

function signedBump(inner: Transaction) {
  const bump = TransactionBuilder.buildFeeBumpTransaction(merchant, '10000', inner, NETWORK_PASSPHRASE);
  bump.sign(merchant);
  return bump;
}
