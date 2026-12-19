// The counter surface: camera, confirmation, signature. It never opens a
// socket; the no-network-in-signer test scans this folder.
import { fromStroops, toStroops } from '../../core/amount';
import { readRequest, signatureQr, type PayerSetup } from '../../core/payer';
import { Refusal, type Inspection } from '../../core/validator';
import { drawQr, startScan, type Scan } from '../../shared/qr';
import { sign } from './keystore';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const now = () => Math.floor(Date.now() / 1000);
const shortKey = (k: string) => `${k.slice(0, 6)}…${k.slice(-6)}`;

export interface CounterHooks {
  show(screen: 'home' | 'scan' | 'confirm' | 'refused' | 'signed'): void;
}

export function startCounter(setup: PayerSetup, hooks: CounterHooks): () => Promise<void> {
  let scan: Scan | null = null;
  let timer = 0;
  let pending: Inspection | null = null;

  const stopScan = () => {
    scan?.stop();
    scan = null;
  };
  const stopTimer = () => window.clearInterval(timer);

  function refuse(e: Refusal) {
    $('r-code').textContent = e.code;
    $('r-message').textContent = e.message;
    const ops = e.inspection?.operations ?? [];
    $('r-ops-wrap').hidden = ops.length === 0;
    const list = $('r-ops');
    list.replaceChildren();
    for (const op of ops) {
      const li = document.createElement('li');
      if (op.index === e.opIndex) li.className = 'flagged';
      const type = document.createElement('span');
      type.className = 'op-type';
      type.textContent = `${op.index + 1}. ${op.type}${op.index === e.opIndex ? ' · refused' : ''}`;
      const what = document.createElement('span');
      what.textContent = op.summary;
      li.append(type, what);
      list.append(li);
    }
    hooks.show('refused');
  }

  function confirm(ins: Inspection) {
    pending = ins;
    const pay = ins.operations[0].payment!;
    const amount = $('c-amount');
    amount.textContent = fromStroops(toStroops(pay.amount));
    const unit = document.createElement('small');
    unit.textContent = pay.asset.split(':')[0];
    amount.append(unit);
    $('c-to').textContent = shortKey(pay.destination);
    $('c-from').textContent = `${shortKey(ins.source)} (yours)`;
    $('c-ops').textContent = `${ins.operations.length} operation: ${ins.operations[0].summary}`;
    const left = $('c-left');
    const approve = $<HTMLButtonElement>('approve');
    const tick = () => {
      const s = ins.maxTime - now();
      left.textContent = s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'expired';
      left.classList.toggle('low', s <= 30);
      approve.disabled = s <= 0;
    };
    tick();
    stopTimer();
    timer = window.setInterval(tick, 1000);
    hooks.show('confirm');
  }

  function onScanned(text: string) {
    try {
      const ins = readRequest(text, setup, now());
      stopScan();
      confirm(ins);
    } catch (e) {
      if (e instanceof Refusal) {
        stopScan();
        refuse(e);
      }
      // anything else is a misread frame; keep scanning
    }
  }

  async function approve() {
    if (!pending || pending.maxTime <= now()) return;
    const ins = pending;
    pending = null;
    stopTimer();
    await drawQr($<HTMLCanvasElement>('sig-qr'), signatureQr(ins, sign));
    $('s-until').textContent = new Date(ins.maxTime * 1000).toLocaleTimeString();
    hooks.show('signed');
  }

  $('approve').addEventListener('click', () => void approve());
  $('decline').addEventListener('click', () => {
    pending = null;
    stopTimer();
    hooks.show('home');
  });
  $('refused-back').addEventListener('click', () => hooks.show('home'));
  $('done').addEventListener('click', () => hooks.show('home'));
  $('scan-cancel').addEventListener('click', () => {
    stopScan();
    hooks.show('home');
  });

  // Opens the camera; returned so the home screen's button can call it.
  return async () => {
    $('scan-error').hidden = true;
    hooks.show('scan');
    try {
      scan = await startScan($<HTMLVideoElement>('video'), onScanned);
    } catch {
      $('scan-error').textContent = 'The camera did not start. Allow camera access for this page and try again.';
      $('scan-error').hidden = false;
    }
  };
}
