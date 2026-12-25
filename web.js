// Web de Trazza (GitHub Pages, sin compilar). Según lo que vaya detrás de la almohadilla:
//   #v=CLAVE   ver un viaje en directo      #g=CODIGO   invitación a un grupo      #borrar   borrar la cuenta
// Lo de detrás de # no se envía a GitHub: solo lo lee esta página.
import { T } from './textos.js';
import { SERVER } from './config.js';

const L = globalThis.L;
const lang = (navigator.languages || [navigator.language]).map((x) => x.slice(0, 2).toLowerCase()).find((x) => T[x]) || 'en';
const S = T[lang];
const t = (k, p = {}) => S[k].replace(/\{(\w)\}/g, (m, x) => p[x] ?? m);
const RELEASES = 'https://github.com/aitor-soler/trazza-releases/releases/latest';
const EVERY = 10_000;

document.documentElement.lang = lang;
const main = document.getElementById('main');
const PRIV = {
  es: ['privacidad.html', 'Privacidad'], ca: ['privacidad.html', 'Privacitat'], eu: ['privacidad.html', 'Pribatutasuna'], gl: ['privacidad.html', 'Privacidade'],
  de: ['privacy.html', 'Datenschutz'], fr: ['privacy.html', 'Confidentialité'], it: ['privacy.html', 'Privacy'], pt: ['privacy.html', 'Privacidade'],
  nl: ['privacy.html', 'Privacy'], pl: ['privacy.html', 'Prywatność'],
}[lang] || ['privacy.html', 'Privacy'];
document.getElementById('foot').append(t('foot'), ' · ', el('a', { href: PRIV[0], textContent: PRIV[1] }));

/** Crea un elemento. Los textos entran siempre como texto, nunca como HTML. */
function el(tag, props = {}, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter((k) => k != null));
  return e;
}
async function rpc(fn, args) {
  const r = await fetch(`${SERVER.url}/rest/v1/rpc/trazza_${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SERVER.key },
    body: JSON.stringify(args),
  });
  const body = r.status === 204 ? null : await r.json().catch(() => null);
  if (!r.ok) throw new Error(body?.message || 'server');
  return body;
}
function message(big, title, text, ...more) {
  main.className = 'narrow';
  main.replaceChildren(el('div', { className: 'big', textContent: big }), el('h1', { textContent: title }), text ? el('p', { textContent: text }) : '', ...more);
}

// ---------- Viaje en directo ----------
let timer = null;
function live(view) {
  let map = null, marker = null, last = null, lastAt = 0, first = true;
  const mapEl = el('div', { id: 'map', className: 'off', textContent: '🚗' });
  const av = el('span', { className: 'av' });
  const name = el('b'), dest = el('small');
  const eta = el('div', { className: 'eta' });
  eta.setAttribute('aria-live', 'polite');
  const sig = el('p', { className: 'sig' });
  const panel = el('section', { className: 'panel' }, el('div', { className: 'who' }, av, el('div', {}, name, dest)), eta, sig);

  const place = (d) => {
    if (d.lat == null) {
      map?.remove();
      map = marker = null;
      mapEl.className = 'off';
      mapEl.textContent = { hidden: '🔒', arrived: '🏁', ended: '🏁' }[d.state] || '🚗';
      return;
    }
    const at = [d.lat, d.lon];
    if (!map) {
      mapEl.className = '';
      mapEl.textContent = '';
      map = L.map(mapEl, { zoomControl: false, fadeAnimation: false, maxZoom: 17 }).setView(at, 14);
      // OpenStreetMap pide que las webs digan quiénes son: solo se envía el dominio, nunca el enlace del viaje.
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        maxZoom: 17, className: 'tiles-dark', referrerPolicy: 'strict-origin-when-cross-origin',
      }).addTo(map);
      map.attributionControl.setPrefix(false);
      marker = L.marker(at, { icon: L.divIcon({ className: 'mk', html: el('span', { textContent: d.avatar }), iconSize: [46, 46], iconAnchor: [23, 23] }) }).addTo(map);
    } else {
      marker.setLatLng(at);
      map.panTo(at);
    }
  };

  const paint = () => {
    const d = last;
    const age = d.age + (Date.now() - lastAt) / 1000;
    av.textContent = d.avatar;
    name.textContent = d.state === 'driving' || d.state === 'hidden' ? `${d.nick} ${t('way')}` : d.nick;
    dest.textContent = d.dest ? t('to', { a: d.dest }) : '';
    document.title = `${d.nick} · Trazza`;
    const main = { waiting: t('waiting'), arrived: t('arrived'), ended: t('ended') }[d.state];
    const left = d.eta == null ? null : Math.max(1, Math.round(d.eta - age / 60));
    eta.textContent = main || (left == null ? '' : t('eta', { n: left }));
    const sub = d.state === 'waiting' ? t('waitingT')
      : d.state === 'hidden' ? t('hidden')
        : left != null && !main ? t('at', { h: new Date(Date.now() + left * 60000).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) }) : '';
    if (sub) eta.append(el('small', { textContent: sub }));
    const over = d.state === 'waiting' || d.state === 'arrived' || d.state === 'ended';
    sig.className = `sig${age > 120 && !over ? ' bad' : ''}`;
    sig.textContent = over ? '' : age < 90 ? t('fresh') : t('old', { n: Math.round(age / 60) });
  };

  const tick = async () => {
    clearTimeout(timer);
    if (document.hidden) return; // en segundo plano no se pregunta; al volver, enseguida
    try {
      const d = await rpc('live_get', { p_view: view });
      if (!d) {
        map?.remove();
        // Si se estaba viendo y desaparece tras llegar, se deja el último mensaje.
        if (last && ['arrived', 'ended'].includes(last.state)) return;
        return message('🔗', t('gone'), t('goneT'));
      }
      last = d;
      lastAt = Date.now();
      if (first) {
        main.className = 'live';
        main.replaceChildren(mapEl, panel);
        first = false;
      }
      paint();
      place(d);
    } catch {
      if (first) message('📡', t('offline'));
      else {
        paint();
        sig.className = 'sig bad';
        sig.textContent = t('offline');
      }
    }
    timer = setTimeout(tick, EVERY);
  };
  document.onvisibilitychange = () => !document.hidden && tick();
  tick();
}

// ---------- Invitación a un grupo ----------
async function invite(code) {
  const get = () => el('a', { className: 'btn', href: RELEASES, textContent: t('get') });
  let g;
  try {
    g = await rpc('group_peek', { p_code: code });
  } catch {
    message('📡', t('offline'));
    timer = setTimeout(() => invite(code), EVERY);
    return;
  }
  if (!g) return message('🔗', t('badInv'), t('badInvT'));
  message('🏁', t('inv', { a: g.name }), t('invT'),
    el('a', { className: 'btn primary', href: `trazza://g/${code}`, textContent: t('open') }), get(),
    el('p', {}, `${t('code')}: `, el('span', { className: 'code', textContent: code })));
}

// ---------- Borrar la cuenta ----------
function remove() {
  const input = el('input', { id: 'key', autocomplete: 'off', spellcheck: false, placeholder: 'ABCD-EFGH-…' });
  const btn = el('button', { className: 'btn danger', textContent: t('del') });
  const msg = el('p', { className: 'msg' });
  msg.setAttribute('role', 'status');
  let sure = false;
  input.oninput = () => {
    sure = false;
    btn.textContent = t('del');
    msg.textContent = '';
  };
  btn.onclick = async () => {
    const key = input.value.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
    if (key.length !== 26) return (msg.textContent = t('delBad'));
    if (!sure) {
      sure = true;
      btn.textContent = t('sure');
      return;
    }
    btn.disabled = true;
    try {
      await rpc('delete_account', { p_key: key });
      message('✅', t('delOk'));
    } catch (e) {
      msg.textContent = e.message === 'no_account' ? t('delBad') : t('offline');
      btn.disabled = false;
    }
  };
  message('🗑️', t('del'), t('delT'), el('label', { htmlFor: 'key', textContent: t('key') }), input, btn, msg, el('p', { textContent: t('keyT') }));
}

function route() {
  clearTimeout(timer);
  document.onvisibilitychange = null;
  const h = location.hash.slice(1);
  const [k, v = ''] = h.split('=');
  if (k === 'v' && /^[0-9A-Z]{26}$/.test(v)) live(v);
  else if (k === 'g' && /^[0-9A-Za-z]{10}$/.test(v)) invite(v.toUpperCase());
  else if (k === 'borrar') remove();
  else if (k === 'v') message('🔗', t('gone'), t('goneT'));
  else if (k === 'g') message('🔗', t('badInv'), t('badInvT'));
  else message('🚗', 'Trazza', t('home'), el('a', { className: 'btn primary', href: RELEASES, textContent: t('get') }), el('a', { className: 'btn', href: '#borrar', textContent: t('del') }));
}
addEventListener('hashchange', route);
route();
