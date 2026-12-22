import '@fontsource-variable/archivo/standard.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './site.css';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

// ---------- film
const film = $<HTMLVideoElement>('#film video');
const play = $<HTMLButtonElement>('#play');
function roll() {
  film.controls = true;
  film.preload = 'auto';
  play.hidden = true;
  void film.play();
  film.focus({ preventScroll: true });
}
play.addEventListener('click', roll);
film.addEventListener('ended', () => { film.controls = false; film.load(); play.hidden = false; });
for (const a of document.querySelectorAll('[data-film]')) a.addEventListener('click', (e) => { e.preventDefault(); $('#film .screen').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); roll(); });

// ---------- the clip of the three doors plays only while it is on screen
const doors = $<HTMLVideoElement>('#doors');
new IntersectionObserver(([e]) => {
  if (e!.isIntersecting && !matchMedia('(prefers-reduced-motion: reduce)').matches) void doors.play().catch(() => {});
  else doors.pause();
}, { threshold: 0.35 }).observe(doors);

// ---------- one payment, five steps, tied to the scroll
const how = $('#how');
const steps = [...document.querySelectorAll<HTMLElement>('#how li')];
const howProgress = () => {
  const r = how.getBoundingClientRect();
  return Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)));
};
let step = -1;
function markStep() {
  const s = Math.min(4, Math.floor(howProgress() * 5));
  if (s === step) return;
  step = s;
  steps.forEach((el, i) => { el.classList.toggle('on', i === s); if (i === s) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current'); });
}
addEventListener('scroll', markStep, { passive: true });
markStep();
steps.forEach((el, i) => el.querySelector('button')!.addEventListener('click', () => {
  const top = how.getBoundingClientRect().top + scrollY;
  scrollTo({ top: top + (how.offsetHeight - innerHeight) * ((i + 0.55) / 5), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}));

// ---------- turn the payment around: drag it, or use the slider
const turn = $<HTMLInputElement>('#turn');
const reveal = $('#hidden');
const view = $('#hidden-view');
const said = $('#hidden-said');
const angle = () => (Number(turn.value) / 100) * 0.98;
function onTurn() {
  const seen = Math.abs(Number(turn.value)) > 42;
  if (reveal.classList.contains('seen') === seen) return;
  reveal.classList.toggle('seen', seen);
  said.textContent = seen ? 'What you sign: the payment, and a second operation that makes the shop a signer on your account.' : 'What you see: a payment of 2 XLM to the shop.';
}
turn.addEventListener('input', onTurn);
let grab: { x: number; from: number } | null = null;
view.addEventListener('pointerdown', (e) => { if (e.target === turn) return; grab = { x: e.clientX, from: Number(turn.value) }; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove', (e) => { if (!grab) return; turn.value = String(grab.from - ((e.clientX - grab.x) / Math.min(700, innerWidth)) * 160); onTurn(); });
for (const k of ['pointerup', 'pointercancel'] as const) view.addEventListener(k, () => { grab = null; });

// ---------- the validator, loaded when the section gets close
const lab = $('#lab');
const out = $('#verdict');
const near = (el: Element, margin: string, fn: () => void) => {
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: margin });
  io.observe(el);
};
near(lab, '900px', async () => {
  const { tryRequest } = await import('./lab');
  const el = (tag: string, cls: string, text: string) => { const n = document.createElement(tag); if (cls) n.className = cls; n.textContent = text; return n; };
  const run = () => {
    const name = lab.querySelector<HTMLInputElement>('input:checked')!.value;
    const v = tryRequest(name);
    out.className = v.ok ? 'ok' : 'bad';
    const ops = document.createElement('ul');
    for (const o of v.operations) ops.append(el('li', o.bad ? 'bad' : '', o.summary));
    out.replaceChildren(
      el('h3', '', v.ok ? 'Ready to sign.' : 'Refused. Nothing was signed.'),
      ...(v.code ? [el('code', '', v.code)] : []),
      el('p', '', v.message),
      el('h4', '', 'What the request asked this phone to sign'),
      ops,
    );
    $('#xdr').textContent = v.xdr;
  };
  lab.addEventListener('change', run);
  run();
  lab.classList.add('ready');
});

// ---------- 3D, after the page is readable
async function begin() {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) return;
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  const [{ createStage, loadScreens }, scenes] = await Promise.all([import('./stage'), import('./scenes'), document.fonts.load('860 40px "Archivo Variable"')]);
  await loadScreens(['c_hook4', 'c_conf0', 'c_sig']);
  const stage = createStage();
  stage.add(scenes.signalField($('#hero-view'), stage.renderer));
  stage.start();
  near(how, '1600px', async () => {
    await loadScreens(['c_home', 'c_scan', 's_scan', 's_chk3', 's_req', 's_scan2', 's_ok']);
    stage.add(scenes.exchange($('#how-view'), stage.renderer, howProgress));
    stage.add(scenes.hidden(view, stage.renderer, angle));
    void stage.warm();
  });
}
void begin().catch((e: unknown) => console.warn('3D is off:', e));
