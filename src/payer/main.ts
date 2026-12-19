import '../shared/polyfill';
import '../shared/app.css';
import { NETWORK_PASSPHRASE } from '../core/network';
import type { PayerSetup } from '../core/payer';
import { drawQr } from '../shared/qr';
import { startCounter } from './counter/counter';
import { createDeviceSigner, devicePublicKey, forgetDeviceSigner } from './counter/keystore';
import { checkAccount, quickSetup } from './setup';

const SETUP_KEY = 'deadzone.payer.v1';
const SCREENS = ['setup', 'home', 'scan', 'confirm', 'refused', 'signed'] as const;
type Screen = (typeof SCREENS)[number];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function show(screen: Screen) {
  for (const s of SCREENS) $(`s-${s}`).hidden = s !== screen;
  window.scrollTo(0, 0);
}

function renderNet() {
  const chip = $('net');
  const online = navigator.onLine;
  chip.className = `chip ${online ? 'online' : 'offline'}`;
  chip.innerHTML = online
    ? 'Online'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>Offline';
}

function loadSetup(): PayerSetup | null {
  const raw = localStorage.getItem(SETUP_KEY);
  return raw ? (JSON.parse(raw) as PayerSetup) : null;
}

async function home(setup: PayerSetup) {
  $('address').textContent = setup.account;
  await drawQr($<HTMLCanvasElement>('address-qr'), setup.account);
  show('home');
}

function ready(account: string) {
  const setup: PayerSetup = { account, networkPassphrase: NETWORK_PASSPHRASE };
  localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  begin(setup);
}

function begin(setup: PayerSetup) {
  const openCamera = startCounter(setup, { show: (s) => (s === 'home' ? void home(setup) : show(s)) });
  $('scan').onclick = () => void openCamera();
  void home(setup);
}

async function setupScreen() {
  const device = devicePublicKey() ?? createDeviceSigner();
  $('device-key').textContent = device;
  await drawQr($<HTMLCanvasElement>('device-qr'), device);
  const log = $('setup-log');
  const error = $('setup-error');
  const quick = $<HTMLButtonElement>('quick-setup');
  quick.onclick = async () => {
    quick.disabled = true;
    error.hidden = true;
    log.replaceChildren();
    log.hidden = false;
    try {
      ready(await quickSetup(device, (line) => log.append(Object.assign(document.createElement('li'), { textContent: line }))));
    } catch (e) {
      error.textContent = `Setup failed: ${(e as Error).message} Check the connection and try again.`;
      error.hidden = false;
      quick.disabled = false;
    }
  };
  $('own-check').onclick = async () => {
    const account = $<HTMLInputElement>('own-address').value.trim();
    error.hidden = true;
    try {
      const problems = await checkAccount(account, device);
      if (problems.length) throw new Error(problems.join(' '));
      ready(account);
    } catch (e) {
      error.textContent = (e as Error).message;
      error.hidden = false;
    }
  };
  show('setup');
}

$('reset').onclick = () => ($('reset-confirm').hidden = false);
$('reset-no').onclick = () => ($('reset-confirm').hidden = true);
$('reset-yes').onclick = () => {
  forgetDeviceSigner();
  localStorage.removeItem(SETUP_KEY);
  location.reload();
};

window.addEventListener('online', renderNet);
window.addEventListener('offline', renderNet);
renderNet();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register('../sw.js', { scope: '../' });
}

const saved = devicePublicKey() ? loadSetup() : null;
if (saved) begin(saved);
else void setupScreen();
