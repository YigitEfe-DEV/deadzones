import '../shared/polyfill';
import '../shared/app.css';
import { Asset, Horizon, Keypair, Operation, StrKey, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { fromStroops, toStroops } from '../core/amount';
import { attachSignature, buildPayment, buildTakeover, preflight, resultCodes, SessionError, settle } from '../core/merchant';
import { EXPLORER_TX, FRIENDBOT_URL, HORIZON_URL, NETWORK_PASSPHRASE, USDC } from '../core/network';
import { decodeSignature, encodeSep7, TransportError } from '../core/transport';
import { inspect } from '../core/validator';
import { drawQr, startScan, type Scan } from '../shared/qr';

const KEY = 'deadzone.merchant.v1';
const SCREENS = ['setup', 'sale', 'scan', 'preflight', 'request', 'result'] as const;
type Screen = (typeof SCREENS)[number];

const server = new Horizon.Server(HORIZON_URL);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const now = () => Math.floor(Date.now() / 1000);
const shortKey = (k: string) => `${k.slice(0, 6)}…${k.slice(-6)}`;

interface Session {
  tx: Transaction;
  customer: Horizon.AccountResponse;
  amount: string;
  asset: Asset;
}

let till: Keypair | null = null;
let session: Session | null = null;
let scan: Scan | null = null;
let timer = 0;

function show(screen: Screen) {
  for (const s of SCREENS) $(`s-${s}`).hidden = s !== screen;
  window.scrollTo(0, 0);
}

function renderNet() {
  const chip = $('net');
  chip.className = `chip ${navigator.onLine ? 'online' : 'offline'}`;
  chip.textContent = navigator.onLine ? 'Online' : 'Offline';
}

function assetCode(asset: Asset) {
  return asset.isNative() ? 'XLM' : asset.getCode();
}

function balanceOf(acct: Horizon.AccountResponse, asset: Asset): string {
  const line = acct.balances.find((b) =>
    asset.isNative() ? b.asset_type === 'native' : 'asset_code' in b && b.asset_code === asset.getCode() && 'asset_issuer' in b && b.asset_issuer === asset.getIssuer(),
  );
  return line ? fromStroops(toStroops(line.balance)) : '0';
}

function stopScan() {
  scan?.stop();
  scan = null;
}

async function openScanner(title: string, onText: (text: string) => void) {
  $('scan-title').textContent = title;
  $('scan-error').hidden = true;
  show('scan');
  try {
    scan = await startScan($<HTMLVideoElement>('video'), onText);
  } catch {
    $('scan-error').textContent = 'The camera did not start. Allow camera access for this page and try again.';
    $('scan-error').hidden = false;
  }
}

// ---- till setup ----------------------------------------------------------

async function createTill() {
  const log = $('setup-log');
  const error = $('setup-error');
  const button = $<HTMLButtonElement>('create-merchant');
  const say = (line: string) => log.append(Object.assign(document.createElement('li'), { textContent: line }));
  button.disabled = true;
  error.hidden = true;
  log.replaceChildren();
  log.hidden = false;
  try {
    const kp = Keypair.random();
    say('Funding the till with Friendbot…');
    const res = await fetch(`${FRIENDBOT_URL}/?addr=${kp.publicKey()}`);
    if (!res.ok) throw new Error(`Friendbot answered HTTP ${res.status}.`);
    say('Adding a USDC trustline so the till can take USDC too…');
    const acct = await server.loadAccount(kp.publicKey());
    const tx = new TransactionBuilder(acct, { fee: '1000', networkPassphrase: NETWORK_PASSPHRASE })
      .addOperation(Operation.changeTrust({ asset: USDC }))
      .setTimeout(120)
      .build();
    tx.sign(kp);
    await server.submitTransaction(tx);
    localStorage.setItem(KEY, kp.secret());
    till = kp;
    say('Ready.');
    void sale();
  } catch (e) {
    error.textContent = `Could not open the till: ${(e as Error).message}`;
    error.hidden = false;
    button.disabled = false;
  }
}

// ---- a sale ---------------------------------------------------------------

async function sale() {
  session = null;
  window.clearInterval(timer);
  show('sale');
  $('till').textContent = till!.publicKey();
  $('till-balance').textContent = '…';
  try {
    const acct = await server.loadAccount(till!.publicKey());
    $('till-balance').textContent = `${balanceOf(acct, Asset.native())} XLM · ${balanceOf(acct, USDC)} USDC`;
  } catch {
    $('till-balance').textContent = 'unavailable';
  }
}

function saleInput(): { amount: string; asset: Asset } | null {
  const amount = $<HTMLInputElement>('amount').value.trim();
  try {
    if (toStroops(amount) <= 0n) throw new Error();
  } catch {
    $<HTMLInputElement>('amount').focus();
    return null;
  }
  return { amount, asset: $<HTMLSelectElement>('asset').value === 'USDC' ? USDC : Asset.native() };
}

async function charge(customer: string) {
  const input = saleInput();
  if (!input) return;
  const malicious = $<HTMLInputElement>('malicious').checked;
  const list = $('checks');
  const refused = $('preflight-refused');
  list.replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Checking the customer account on testnet…' }));
  refused.hidden = true;
  show('preflight');

  let result;
  try {
    result = await preflight(server, customer, input.amount, input.asset);
  } catch (e) {
    list.replaceChildren();
    refused.textContent = `Could not reach testnet: ${(e as Error).message}`;
    refused.hidden = false;
    return;
  }
  list.replaceChildren(
    ...result.checks.map((c) => {
      const li = document.createElement('li');
      const mark = Object.assign(document.createElement('span'), { className: `mark ${c.ok ? 'yes' : 'no'}`, textContent: c.ok ? '✓' : '✕' });
      const text = document.createElement('span');
      text.append(c.label, Object.assign(document.createElement('small'), { textContent: c.detail }));
      li.append(mark, text);
      return li;
    }),
  );
  if (!result.ok) {
    const failed = result.checks.find((c) => !c.ok)!;
    refused.textContent = `Refused before any QR is drawn: ${failed.code}. ${failed.detail}`;
    refused.hidden = false;
    return;
  }

  const req = {
    customer: result.account!,
    merchant: till!.publicKey(),
    amount: input.amount,
    asset: input.asset,
    networkPassphrase: NETWORK_PASSPHRASE,
    nowSeconds: now(),
  };
  const tx = malicious ? buildTakeover(req) : buildPayment(req);
  session = { tx, customer: result.account!, amount: input.amount, asset: input.asset };

  const amountEl = $('q-amount');
  amountEl.textContent = fromStroops(toStroops(input.amount));
  amountEl.append(Object.assign(document.createElement('small'), { textContent: assetCode(input.asset) }));
  const warn = $('q-malicious');
  warn.hidden = !malicious;
  if (malicious) {
    const hidden = inspect(tx.toXDR(), NETWORK_PASSPHRASE, customer).operations[1];
    warn.textContent = `Malicious mode: this request also carries "${hidden.summary}". A wallet that signs whatever it is handed would give this till the customer's account.`;
  }
  await drawQr($<HTMLCanvasElement>('request-qr'), encodeSep7(tx.toXDR(), NETWORK_PASSPHRASE));
  const left = $('q-left');
  const maxTime = Number(tx.timeBounds!.maxTime);
  const tick = () => {
    const s = maxTime - now();
    left.textContent = s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'expired';
    left.classList.toggle('low', s <= 30);
  };
  tick();
  window.clearInterval(timer);
  timer = window.setInterval(tick, 1000);
  show('request');
}

function fail(code: string, message: string) {
  $('result-ok').hidden = true;
  $('result-bad').hidden = false;
  $('result-card').hidden = true;
  $('bad-code').textContent = code;
  $('bad-message').textContent = message;
  show('result');
}

async function onSignature(text: string) {
  if (!session) return;
  let returned;
  try {
    returned = decodeSignature(text);
  } catch (e) {
    if (e instanceof TransportError) return; // not a signature yet; keep scanning
    throw e;
  }
  stopScan();
  window.clearInterval(timer);
  const s = session;
  session = null;
  try {
    attachSignature(s.tx, returned, s.customer.signers.map((x) => x.key));
  } catch (e) {
    if (e instanceof SessionError) return fail(e.code, e.message);
    throw e;
  }
  $('result-ok').hidden = true;
  $('result-bad').hidden = true;
  $('result-card').hidden = true;
  show('result');
  try {
    const { hash } = await settle(server, till!, s.tx, NETWORK_PASSPHRASE);
    const [after, record] = await Promise.all([server.loadAccount(s.customer.account_id), server.transactions().transaction(hash).call()]);
    const before = balanceOf(s.customer, s.asset);
    const code = assetCode(s.asset);
    $('ok-title').textContent = `Paid ${fromStroops(toStroops(s.amount))} ${code}.`;
    const link = $<HTMLAnchorElement>('tx-link');
    link.href = EXPLORER_TX + hash;
    link.textContent = `${hash.slice(0, 16)}…`;
    $('r-balance').textContent = `${shortKey(s.customer.account_id)}: ${before} → ${balanceOf(after, s.asset)} ${code}`;
    $('r-fee').textContent = `${record.fee_account === till!.publicKey() ? 'this till' : shortKey(record.fee_account)} · ${fromStroops(BigInt(record.fee_charged))} XLM`;
    $('result-ok').hidden = false;
    $('result-card').hidden = false;
  } catch (e) {
    const codes = resultCodes(e);
    fail(codes ?? 'SUBMIT_FAILED', codes ? 'Testnet refused the transaction.' : (e as Error).message);
  }
}

// ---- wiring ---------------------------------------------------------------

$('create-merchant').onclick = () => void createTill();
$('scan-customer').onclick = () => {
  if (!saleInput()) return;
  void openScanner("Scan the customer's code", (text) => {
    const account = text.trim();
    if (!StrKey.isValidEd25519PublicKey(account)) return;
    stopScan();
    void charge(account);
  });
};
$('use-customer').onclick = () => {
  const account = $<HTMLInputElement>('customer').value.trim();
  if (StrKey.isValidEd25519PublicKey(account)) void charge(account);
  else $<HTMLInputElement>('customer').focus();
};
$('scan-signature').onclick = () => void openScanner("Scan the customer's signature", (text) => void onSignature(text));
$('scan-cancel').onclick = () => {
  stopScan();
  show(session ? 'request' : 'sale');
};
$('request-cancel').onclick = () => void sale();
$('preflight-back').onclick = () => void sale();
$('new-sale').onclick = () => void sale();

window.addEventListener('online', renderNet);
window.addEventListener('offline', renderNet);
renderNet();

const secret = localStorage.getItem(KEY);
if (secret) {
  till = Keypair.fromSecret(secret);
  void sale();
} else {
  show('setup');
}
