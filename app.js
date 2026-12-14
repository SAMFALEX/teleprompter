/* Teleprompter — app.js
   Todo se guarda en este dispositivo (localStorage, clave propia 'teleprompter.v1').
   Nunca tocar claves ni cachés de otras herramientas: comparten el origen samfalex.github.io. */
'use strict';

const APP_VERSION = '0.6.0';
const STORE_KEY = 'teleprompter.v1';
const CACHE_PREFIX = 'teleprompter-';

// Ajustes de lectura. "speed" es un nivel 1–20; la velocidad real depende del tamaño de letra.
const DEFAULTS = {
  speed: 6, fontSize: 40, lineHeight: 1.45, margin: 24, guidePos: 35,
  align: 'left', countdown: 3, wpm: 140,
  mirror: 'none', topMode: false, stopAtPause: true, facing: 'user', camDim: 45,
  mode: 'fijo', // 'fijo' = velocidad constante · 'voz' = el texto sigue lo que dices
};
const PER_SCRIPT = ['speed', 'fontSize', 'lineHeight', 'margin', 'guidePos'];

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ======================= Datos ======================= */
let state = load();

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      return {
        version: 1,
        settings: { ...DEFAULTS, ...(s.settings || {}) },
        scripts: Array.isArray(s.scripts) ? s.scripts.map(normScript) : [],
        lastBackup: s.lastBackup || null,
        backupSnooze: s.backupSnooze || 0,
      };
    }
  } catch (err) { console.warn('No se pudieron leer los datos', err); }
  return { version: 1, settings: { ...DEFAULTS }, scripts: [sampleScript()], lastBackup: null, backupSnooze: 0 };
}

function normScript(s) {
  const now = Date.now();
  return {
    id: s.id || uid(), title: s.title || '', body: s.body || '', tags: normTags(s.tags), pinned: !!s.pinned,
    settings: s.settings || null, createdAt: s.createdAt || now, updatedAt: s.updatedAt || now, reads: s.reads || [],
  };
}

// Etiquetas: sin espacios de más, sin repetir (sin importar mayúsculas)
function normTags(tags) {
  const out = [];
  for (const t of Array.isArray(tags) ? tags : []) {
    const v = String(t).trim().replace(/\s+/g, ' ').slice(0, 30);
    if (v && !out.some(o => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
}
function allTags() {
  const count = new Map();
  for (const s of state.scripts) for (const t of s.tags) count.set(t, (count.get(t) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([t]) => t);
}

let saveFailed = false;
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); saveFailed = false; }
  catch (err) {
    console.error(err);
    if (!saveFailed) toast('No se pudo guardar: el almacenamiento está lleno');
    saveFailed = true;
  }
}

function sampleScript() {
  const now = Date.now();
  return normScript({
    id: uid(), createdAt: now, updatedAt: now,
    title: 'Guion de ejemplo',
    body: [
      '# Inicio',
      'Hola. Este es un guion de ejemplo para que pruebes el teleprompter. [RESPIRA]',
      'Toca la pantalla para pausar y vuelve a tocar para seguir. Desliza el dedo hacia arriba o hacia abajo para adelantar o regresar.',
      'Con los botones de abajo cambias la velocidad y el tamaño de la letra. Lo que ajustes aquí se guarda **solo para este guion**. [PAUSA 2]',
      '# Cámara',
      'Toca el ícono de la cámara, arriba, para verte mientras lees y grabar un video. El texto no sale en el video.',
      'Mantén la mirada en la franja turquesa: es la línea guía, a la altura de tus ojos.',
      'Cuando termines, borra este guion o edítalo para escribir el tuyo. **¡Éxito con tu grabación!**',
    ].join('\n\n'),
  });
}

const getScript = id => state.scripts.find(s => s.id === id);
const effective = s => ({ ...state.settings, ...(s?.settings || {}) });

// Las marcas y los títulos de sección no se leen en voz alta: no cuentan como palabras.
function stripMarks(text) {
  return text
    .replace(/\[(?:PAUSA|PAUSE|RESPIRA|RESPIRAR)[^\]]*\]/gi, ' ')
    .replace(/^\s*#{1,3}\s+.*$/gm, ' ')
    .replace(/\*\*/g, '');
}
function countWords(text) {
  const m = stripMarks(text).trim().match(/\S+/g);
  return m ? m.length : 0;
}
function fmtDuration(sec) {
  sec = Math.round(sec);
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}
function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
function estimate(text) {
  const w = countWords(text);
  return { words: w, seconds: (w / state.settings.wpm) * 60 };
}
function fmtAgo(ts) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return 'ahora';
  if (d < 3600) return `hace ${Math.floor(d / 60)} min`;
  if (d < 86400) return `hace ${Math.floor(d / 3600)} h`;
  if (d < 86400 * 7) return `hace ${Math.floor(d / 86400)} d`;
  return new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'short' });
}

// Limpia texto pegado: saltos de línea uniformes, sin espacios raros, máximo una línea en blanco seguida.
function cleanText(t) {
  return t
    .replace(/\r\n?/g, '\n')
    .replace(/[   ]/g, ' ')
    .replace(/[​-‍﻿]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Limpieza extra para texto traído de páginas web: enlaces, notas [1] y menús (rachas de líneas muy cortas).
function cleanImported(raw) {
  let links = 0, menu = 0;
  let t = cleanText(raw)
    .replace(/\[([^\]\n]+)\]\((?:https?:|mailto:)[^)\s]+\)/g, (m, a) => { links++; return a; })
    .replace(/(?:https?:\/\/|www\.)[^\s)]+/g, () => { links++; return ''; })
    .replace(/\[\d{1,3}\]/g, '');
  const isShort = l => {
    const s = l.trim();
    return !!s && s.split(/\s+/).length <= 3 && !/[.!?…:;,"»)]$/.test(s);
  };
  const lines = t.split('\n'), keep = [];
  for (let i = 0; i < lines.length;) {
    if (isShort(lines[i])) {
      let j = i;
      while (j < lines.length && isShort(lines[j])) j++;
      if (j - i >= 3) { menu += j - i; i = j; continue; }
    }
    keep.push(lines[i]); i++;
  }
  t = cleanText(keep.join('\n').replace(/[ \t]+([.,;:!?])/g, '$1'));
  return { text: t, links, menu };
}

// Si el texto empieza con una línea corta sin punto final (título de página), se usa como título.
function splitTitle(text) {
  const m = text.match(/^([^\n]{1,90})\n\n([\s\S]+)$/);
  if (m && !/[.!?…:;,]$/.test(m[1].trim())) return { title: m[1].trim(), body: m[2] };
  const first = text.split('\n')[0].trim();
  return { title: first.length > 60 ? first.slice(0, 60).replace(/\s+\S*$/, '') + '…' : first, body: text };
}

/* ======================= Aviso flotante ======================= */
const toastEl = $('#toast');
let toastTimer;
function toast(msg, action) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = esc(msg) + (action ? ` <button type="button" class="toast-act">${esc(action.label)}</button>` : '');
  toastEl.style.pointerEvents = action ? 'auto' : 'none';
  if (action) $('.toast-act', toastEl).onclick = () => { action.run(); hideToast(); };
  toastEl.classList.add('show');
  toastTimer = setTimeout(hideToast, action ? 5000 : 2200);
}
function hideToast() { toastEl.classList.remove('show'); toastEl.style.pointerEvents = 'none'; }

/* ======================= Navegación (por #ruta) ======================= */
// #/  biblioteca · #/guion/ID  editor · #/leer/ID  lectura · #/ajustes
let internalNav = false;
function go(hash) { internalNav = true; location.hash = hash; }
function goBack(fallback) {
  if (internalNav && history.length > 1) history.back();
  else location.replace(fallback);
}

let currentEditId = null;
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, id] = h.split('/');

  if (name !== 'leer' && reader.open) closeReader(false);
  if (name !== 'guion' && currentEditId) leaveEditor();

  if (name === 'leer' && getScript(id)) { openReader(id); return; }
  if (name === 'guion' && getScript(id)) { show('editor'); openEditor(id); return; }
  if (name === 'ajustes') { show('settings'); renderSettings(); return; }
  show('library'); renderLibrary();
  if (name === 'importar') {
    // Llegó desde el marcador o el atajo: se limpia la dirección y se abre la hoja para pegar
    history.replaceState(null, '', location.pathname + location.search + '#/');
    openImport();
  }
}

function show(view) {
  for (const v of ['library', 'editor', 'settings']) $(`#view-${v}`).hidden = v !== view;
  $('#tabbar').hidden = view === 'editor';
  $$('#tabbar .tab').forEach(t => {
    if (t.dataset.tab === view) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

/* ======================= Biblioteca ======================= */
const searchEl = $('#search');
searchEl.addEventListener('input', () => renderLibrary());
$('#libFilters').addEventListener('click', e => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  libFilter = b.dataset.filter;
  renderLibrary();
});

function highlight(text, q) {
  if (!q) return esc(text);
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
}

function excerpt(body, q) {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (!q) return flat.slice(0, 160);
  const i = flat.toLowerCase().indexOf(q.toLowerCase());
  if (i < 40) return flat.slice(0, 160);
  return '…' + flat.slice(i - 30, i + 130);
}

let libFilter = 'all'; // 'all' · 'pinned' · 'tag:<nombre>'

function renderFilters() {
  const tags = allTags();
  const hasPinned = state.scripts.some(s => s.pinned);
  if (libFilter === 'pinned' && !hasPinned) libFilter = 'all';
  if (libFilter.startsWith('tag:') && !tags.includes(libFilter.slice(4))) libFilter = 'all';
  const box = $('#libFilters');
  box.hidden = !tags.length && !hasPinned;
  const pill = (val, label) => `<button type="button" class="pill" data-filter="${esc(val)}" aria-pressed="${libFilter === val}">${label}</button>`;
  box.innerHTML = pill('all', 'Todos') + (hasPinned ? pill('pinned', 'Fijados') : '') +
    tags.map(t => pill('tag:' + t, '#' + esc(t))).join('');
}

function renderBackupBanner() {
  const box = $('#libBanner');
  const real = state.scripts.filter(s => countWords(s.body) > 0).length;
  const last = state.lastBackup || 0;
  const due = real >= 3 && Date.now() - last > 30 * 864e5 && Date.now() > state.backupSnooze;
  box.innerHTML = due ? `<div class="banner"><div>Tus guiones viven solo en este dispositivo. ${last ? 'Tu último respaldo tiene más de un mes.' : 'Aún no has hecho un respaldo.'}
    <div class="banner-actions"><button type="button" data-action="export">Hacer respaldo ahora →</button><button type="button" class="muted-btn" data-action="snooze-backup">Ahora no</button></div></div></div>` : '';
}

function renderLibrary() {
  renderFilters();
  renderBackupBanner();
  const q = searchEl.value.trim();
  const ql = q.toLowerCase();
  const list = state.scripts
    .filter(s => libFilter === 'all' || (libFilter === 'pinned' ? s.pinned : s.tags.includes(libFilter.slice(4))))
    .filter(s => !ql || s.title.toLowerCase().includes(ql) || s.body.toLowerCase().includes(ql) ||
      s.tags.some(t => t.toLowerCase().includes(ql.replace(/^#/, ''))))
    .sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));

  const total = state.scripts.length;
  const filtered = q || libFilter !== 'all';
  $('#libCount').textContent = filtered ? `${list.length} de ${total} guiones` : `${total} ${total === 1 ? 'guion' : 'guiones'}`;

  const box = $('#libList');
  if (!total) {
    box.innerHTML = `<div class="card empty"><strong>Aún no tienes guiones</strong>Toca <b>+</b> para escribir o pegar tu primer guion.</div>`;
    return;
  }
  if (!list.length) {
    box.innerHTML = q
      ? `<div class="card empty"><strong>Sin resultados</strong>Ningún guion contiene “${esc(q)}”.</div>`
      : `<div class="card empty"><strong>Nada por aquí</strong>No hay guiones con este filtro.</div>`;
    return;
  }
  box.innerHTML = list.map(s => {
    const { words, seconds } = estimate(s.body);
    const title = s.title.trim() || 'Sin título';
    const ex = excerpt(s.body, q);
    const reads = s.reads.length ? ` · leído ${s.reads.length}×` : '';
    return `<article class="card script">
      <button type="button" class="open" data-open="${s.id}">
        <div class="t">${s.pinned ? '<span class="pin" aria-label="Fijado"></span>' : ''}${highlight(title, q)}</div>
        ${ex ? `<div class="ex">${highlight(ex, q)}</div>` : ''}
        ${s.tags.length ? `<div class="tag-row">${s.tags.map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</div>` : ''}
        <div class="meta"><b>${words} pal.</b> · ~${fmtDuration(seconds)} · ${fmtAgo(s.updatedAt)}${reads}</div>
      </button>
      <button type="button" class="play-btn" data-read="${s.id}" aria-label="Leer ${esc(title)}" ${words ? '' : 'disabled style="opacity:.35"'}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>
      </button>
    </article>`;
  }).join('');
}

function newScript(body = '') {
  const now = Date.now();
  const s = normScript({ id: uid(), title: '', body, createdAt: now, updatedAt: now });
  state.scripts.push(s);
  save();
  return s;
}

/* ======================= Editor ======================= */
const edTitle = $('#edTitle');
const edBody = $('#edBody');
let saveTimer;

function openEditor(id) {
  currentEditId = id;
  const s = getScript(id);
  edTitle.value = s.title;
  edBody.value = s.body;
  $('#tagInput').value = '';
  renderTags(s);
  renderHistory(s);
  updateEditorMeta(s);
  autoGrow();
  if (!s.title && !s.body) setTimeout(() => edTitle.focus(), 50);
}

function updateEditorMeta(s) {
  const { words, seconds } = estimate(s.body);
  $('#edStats').textContent = `${words} palabras · ~${fmtDuration(seconds)} a ${state.settings.wpm} ppm`;
  $('.read-go span').innerHTML = words ? `Leer guion <small>~${fmtClock(seconds)}</small>` : 'Leer guion';
  $('.read-go').disabled = !words;
  const pin = $('#pinBtn');
  pin.setAttribute('aria-pressed', s.pinned);
  pin.setAttribute('aria-label', s.pinned ? 'Quitar de arriba' : 'Fijar arriba');
  const own = $('#ownSettings');
  own.hidden = !s.settings;
  if (s.settings) {
    const e = effective(s);
    $('#ownText').textContent = `Velocidad ${e.speed} · letra ${e.fontSize} · interlineado ${(+e.lineHeight).toFixed(2)} · márgenes ${e.margin}`;
  }
}

/* --- Etiquetas del guion --- */
const tagInput = $('#tagInput');
function renderTags(s) {
  $('#tagChips').innerHTML = s.tags.map(t =>
    `<span class="tag-chip">#${esc(t)}<button type="button" data-untag="${esc(t)}" aria-label="Quitar etiqueta ${esc(t)}">×</button></span>`).join('');
  $('#tagList').innerHTML = allTags().filter(t => !s.tags.includes(t)).map(t => `<option value="${esc(t)}">`).join('');
}
function addTag(raw) {
  const s = getScript(currentEditId);
  const v = raw.replace(/^#/, '').trim();
  if (!s || !v) return;
  // Si ya existe con otras mayúsculas, se usa la forma existente
  const existing = allTags().find(t => t.toLowerCase() === v.toLowerCase());
  s.tags = normTags([...s.tags, existing || v]);
  s.updatedAt = Date.now();
  save();
  renderTags(s);
}
tagInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    addTag(tagInput.value); tagInput.value = '';
  } else if (e.key === 'Backspace' && !tagInput.value) {
    const s = getScript(currentEditId);
    if (s?.tags.length) { s.tags.pop(); save(); renderTags(s); }
  }
});
// Elegir una sugerencia de la lista también agrega la etiqueta
tagInput.addEventListener('input', e => {
  if (e.inputType === 'insertReplacementText' || allTags().includes(tagInput.value)) {
    addTag(tagInput.value); tagInput.value = '';
  }
});
tagInput.addEventListener('blur', () => { if (tagInput.value.trim()) { addTag(tagInput.value); tagInput.value = ''; } });
$('#tagChips').addEventListener('click', e => {
  const b = e.target.closest('[data-untag]');
  const s = getScript(currentEditId);
  if (!b || !s) return;
  s.tags = s.tags.filter(t => t !== b.dataset.untag);
  save();
  renderTags(s);
});

/* --- Historial: cuántas veces y cuánto duró de verdad --- */
function fmtDate(ts) {
  return new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'short' }) + ' · ' +
    new Date(ts).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
}
function renderHistory(s) {
  const card = $('#histCard');
  card.hidden = !s.reads.length;
  if (!s.reads.length) return;
  const words = countWords(s.body);
  const est = (words / state.settings.wpm) * 60;
  const full = s.reads.filter(r => r.done);
  const avg = full.length ? full.reduce((a, r) => a + r.seconds, 0) / full.length : 0;
  const pace = avg ? Math.round(words / (avg / 60)) : 0;
  const rows = s.reads.slice(-6).reverse().map(r => `<div class="h-row">
      <span>${fmtDate(r.date)}</span>
      <span class="mono">${fmtClock(r.seconds)}${r.done ? '' : ' <small>parcial</small>'}</span>
    </div>`).join('');
  $('#histBody').innerHTML = `
    <div class="h-stats">
      <div><b>${s.reads.length}</b><span>${s.reads.length === 1 ? 'lectura' : 'lecturas'}</span></div>
      <div><b>${avg ? fmtClock(avg) : '—'}</b><span>duración real</span></div>
      <div><b>~${fmtClock(est)}</b><span>estimada</span></div>
    </div>
    ${pace ? `<p class="h-pace">Tu ritmo con este guion: <b>${pace} palabras por minuto</b>${Math.abs(pace - state.settings.wpm) >= 10 ? ` · en Ajustes estimas con ${state.settings.wpm}` : ''}.</p>` : ''}
    ${rows}
    <button type="button" class="link" data-action="clear-history">Borrar historial</button>`;
}

function autoGrow() {
  edBody.style.height = 'auto';
  edBody.style.height = Math.max(edBody.scrollHeight + 2, window.innerHeight * .46) + 'px';
}

function commitEditor() {
  const s = getScript(currentEditId);
  if (!s) return;
  if (s.title !== edTitle.value || s.body !== edBody.value) {
    s.title = edTitle.value;
    s.body = edBody.value;
    s.updatedAt = Date.now();
    save();
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(commitEditor, 400);
  const s = getScript(currentEditId);
  if (s) updateEditorMeta({ ...s, body: edBody.value });
}

edTitle.addEventListener('input', scheduleSave);
edBody.addEventListener('input', () => { autoGrow(); scheduleSave(); });
edTitle.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); edBody.focus(); } });
edBody.addEventListener('paste', e => {
  // Pegado normal: se limpia el texto (espacios, líneas en blanco de más)
  const t = e.clipboardData?.getData('text/plain');
  if (t == null) return;
  e.preventDefault();
  insertAtCursor(cleanText(t));
});

function insertAtCursor(text) {
  const { selectionStart: a, selectionEnd: b, value } = edBody;
  edBody.value = value.slice(0, a) + text + value.slice(b);
  edBody.selectionStart = edBody.selectionEnd = a + text.length;
  autoGrow();
  scheduleSave();
}

// Barra de marcas: no le quita el foco al texto (así no se pierde la selección ni se cierra el teclado)
const mdBar = $('.md-bar');
mdBar.addEventListener('pointerdown', e => { if (e.target.closest('[data-md]')) e.preventDefault(); });
mdBar.addEventListener('click', e => {
  const b = e.target.closest('[data-md]');
  if (!b) return;
  const { selectionStart: a, selectionEnd: z, value } = edBody;
  const before = value.slice(0, a), sel = value.slice(a, z);
  const pad = s => (before && !/\s$/.test(before) ? ' ' : '') + s + ' ';
  edBody.focus();
  edBody.setSelectionRange(a, z);
  switch (b.dataset.md) {
    case 'pause': insertAtCursor(pad('[PAUSA]')); break;
    case 'breath': insertAtCursor(pad('[RESPIRA]')); break;
    case 'em':
      if (sel.trim()) {
        const [, lead, word, trail] = sel.match(/^(\s*)([\s\S]*?)(\s*)$/); // los espacios quedan fuera de los asteriscos
        insertAtCursor(`${lead}**${word}**${trail}`);
      }
      else { insertAtCursor('****'); edBody.selectionStart = edBody.selectionEnd = a + 2; }
      break;
    case 'sec': {
      const lead = !before ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      insertAtCursor(`${lead}# ${sel || 'Sección'}\n`);
      if (!sel) { const end = edBody.selectionEnd - 1; edBody.setSelectionRange(end - 'Sección'.length, end); }
      break;
    }
  }
});

// Al salir del editor: guardar y quitar el guion si quedó vacío
function leaveEditor() {
  clearTimeout(saveTimer);
  commitEditor();
  const s = getScript(currentEditId);
  if (s && !s.title.trim() && !s.body.trim()) {
    state.scripts = state.scripts.filter(x => x.id !== s.id);
    save();
  }
  currentEditId = null;
}
window.addEventListener('pagehide', () => { if (currentEditId) commitEditor(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && currentEditId) commitEditor(); });

async function pasteFromClipboard() {
  try {
    const t = cleanText(await navigator.clipboard.readText());
    if (!t) { toast('El portapapeles está vacío'); return; }
    if (edBody.value.trim()) {
      edBody.focus();
      edBody.selectionStart = edBody.selectionEnd = edBody.value.length;
      insertAtCursor((edBody.value.endsWith('\n\n') ? '' : edBody.value.endsWith('\n') ? '\n' : '\n\n') + t);
      toast('Texto agregado al final');
    } else {
      edBody.value = t;
      autoGrow();
      scheduleSave();
      if (!edTitle.value.trim()) {
        edTitle.value = t.split('\n')[0].slice(0, 60).replace(/[.,;:]+$/, '');
        scheduleSave();
      }
      toast('Texto pegado');
    }
  } catch {
    edBody.focus();
    toast('Mantén presionado el texto y elige “Pegar”');
  }
}

/* ======================= Importar (portapapeles) ======================= */
// El marcador de Safari y el atajo de iOS copian el texto; aquí se pega con un toque.
const imp = { sheet: $('#importSheet'), title: $('#impTitle'), body: $('#impBody'), info: $('#impInfo'), raw: '' };

function openImport() {
  imp.title.value = ''; imp.body.value = ''; imp.raw = '';
  setImportInfo('');
  if (!imp.sheet.open) imp.sheet.showModal();
}
function closeImport() { if (imp.sheet.open) imp.sheet.close(); }

function setImportInfo(html, cls = '') {
  imp.info.className = 'field-help ' + cls;
  imp.info.innerHTML = html;
}

function setImportText(raw) {
  imp.raw = raw;
  const c = cleanImported(raw);
  const { title, body } = splitTitle(c.text);
  if (!imp.title.value.trim()) imp.title.value = title;
  imp.body.value = body;
  const words = countWords(body);
  const parts = [];
  if (c.links) parts.push(`${c.links} ${c.links === 1 ? 'enlace' : 'enlaces'}`);
  if (c.menu) parts.push(`${c.menu} ${c.menu === 1 ? 'línea' : 'líneas'} de menú`);
  setImportInfo(
    `${words} palabras · ~${fmtDuration((words / state.settings.wpm) * 60)}` +
    (parts.length ? ` · se quitaron ${parts.join(' y ')}. <button type="button" class="link" data-imp="raw">Ver sin limpiar</button>` : ''),
    'imp-ok');
}

async function importPaste() {
  try {
    const raw = await navigator.clipboard.readText();
    if (!raw.trim()) { setImportInfo('El portapapeles está vacío. Copia primero el texto con el marcador o el atajo.', 'imp-err'); return; }
    setImportText(raw);
  } catch {
    imp.body.focus();
    setImportInfo('Mantén presionado dentro del cuadro de texto y elige <b>Pegar</b>.', 'imp-err');
  }
}

imp.body.addEventListener('paste', e => {
  const raw = e.clipboardData?.getData('text/plain');
  if (raw == null || imp.body.value.trim()) return; // si ya hay texto, pegado normal
  e.preventDefault();
  setImportText(raw);
});
imp.body.addEventListener('input', () => {
  const w = countWords(imp.body.value);
  if (!imp.raw) setImportInfo(w ? `${w} palabras` : '');
});

function createFromImport(thenRead) {
  const body = cleanText(imp.body.value);
  if (!body) { setImportInfo('No hay texto para crear el guion.', 'imp-err'); imp.body.focus(); return; }
  const s = newScript(body);
  s.title = imp.title.value.trim() || splitTitle(body).title;
  save();
  closeImport();
  go(thenRead ? `#/leer/${s.id}` : `#/guion/${s.id}`);
  if (!thenRead) toast('Guion creado');
}

imp.sheet.addEventListener('click', e => {
  if (e.target === imp.sheet) { closeImport(); return; } // toque fuera de la hoja
  const b = e.target.closest('[data-imp]');
  if (!b) return;
  switch (b.dataset.imp) {
    case 'cancel': closeImport(); break;
    case 'paste': importPaste(); break;
    case 'create': createFromImport(false); break;
    case 'create-read': createFromImport(true); break;
    case 'raw': imp.body.value = cleanText(imp.raw); imp.raw = ''; setImportInfo('Texto original, sin limpiar.'); break;
  }
});

/* ======================= Respaldo e importación de archivos ======================= */
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// En el iPhone abre el menú Compartir (Guardar en Archivos / iCloud Drive); en la PC descarga el archivo.
async function shareOrDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare) {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

async function exportBackup() {
  if (currentEditId) commitEditor();
  const data = JSON.stringify({
    app: 'teleprompter', version: 1, exportedAt: new Date().toISOString(),
    settings: state.settings, scripts: state.scripts,
  }, null, 2);
  if (await shareOrDownload(`respaldo-teleprompter-${todayISO()}.json`, data, 'application/json')) {
    state.lastBackup = Date.now();
    save();
    renderBackupBanner();
    if (!$('#view-settings').hidden) renderSettings();
    toast('Respaldo listo');
  }
}

// Combina: agrega los guiones que no están y actualiza los que cambiaron después. No borra nada.
function mergeBackup(obj) {
  if (!obj || !Array.isArray(obj.scripts)) throw new Error('formato');
  let added = 0, updated = 0;
  for (const raw of obj.scripts) {
    const inc = normScript(raw);
    const cur = getScript(inc.id);
    if (!cur) { state.scripts.push(inc); added++; continue; }
    if (inc.updatedAt > cur.updatedAt) {
      const reads = [...cur.reads];
      for (const r of inc.reads) if (!reads.some(x => x.date === r.date)) reads.push(r);
      Object.assign(cur, inc, { reads: reads.sort((a, b) => a.date - b.date) });
      updated++;
    }
  }
  save();
  return { added, updated };
}

$('#fileBackup').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    if (obj.app && obj.app !== 'teleprompter') throw new Error('otra app');
    const n = obj.scripts?.length ?? 0;
    if (!confirm(`Este respaldo tiene ${n} ${n === 1 ? 'guion' : 'guiones'}. Se agregarán los que no tienes y se actualizarán los que cambiaron. ¿Continuar?`)) return;
    const { added, updated } = mergeBackup(obj);
    toast(added || updated ? `${added} agregados · ${updated} actualizados` : 'Ya tenías todo lo del respaldo');
    renderSettings();
  } catch (err) {
    console.warn(err);
    alert('Ese archivo no parece un respaldo del Teleprompter.');
  }
});

// .txt / .md: cada archivo es un guion. En Markdown se quitan enlaces, imágenes, código y viñetas;
// los títulos ## pasan a ser secciones y **negritas** quedan como énfasis.
function markdownToScript(md) {
  return md
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*(?:---|\*\*\*|___)\s*$/gm, '')
    .replace(/^#{4,6}\s+/gm, '### ')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')
    .replace(/__([^_\n]+)__/g, '**$1**');
}

$('#fileText').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  let made = 0, last = null;
  for (const f of files) {
    let text = cleanText((await f.text()).replace(/^\ufeff/, ''));
    if (!text) continue;
    let title = f.name.replace(/\.(txt|md|markdown)$/i, '');
    if (/\.(md|markdown)$/i.test(f.name)) {
      const h1 = text.match(/^#\s+(.+)\n+/);
      if (h1) { title = h1[1].trim(); text = text.slice(h1[0].length); }
      text = cleanText(markdownToScript(text));
    }
    last = newScript(text);
    last.title = title;
    made++;
  }
  save();
  if (!made) { toast('No encontré texto en esos archivos'); return; }
  toast(made === 1 ? 'Guion importado' : `${made} guiones importados`);
  go(made === 1 ? `#/guion/${last.id}` : '#/');
});

/* ======================= Ajustes ======================= */
const fmtSet = {
  speed: v => v, fontSize: v => `${v} px`, lineHeight: v => (+v).toFixed(2), margin: v => `${v} px`,
  guidePos: v => `${v} %`, wpm: v => `${v} ppm`,
};

function renderSettings() {
  const st = state.settings;
  $$('#view-settings [data-set]').forEach(inp => {
    const k = inp.dataset.set;
    if (inp.type === 'radio') inp.checked = String(st[k]) === inp.value;
    else inp.value = st[k];
  });
  $$('#view-settings output[data-for]').forEach(o => { o.textContent = fmtSet[o.dataset.for](st[o.dataset.for]); });
  $('#wakeInfo').innerHTML = 'wakeLock' in navigator
    ? 'Mientras lees, la app le pide al iPhone que <b>no apague la pantalla</b>. Si aun así se apaga, ve a <b>Ajustes del iPhone → Pantalla y brillo → Bloqueo automático</b> y elige un tiempo más largo mientras grabas.'
    : 'Este navegador no permite mantener la pantalla encendida desde la app. Antes de leer, ve a <b>Ajustes del iPhone → Pantalla y brillo → Bloqueo automático → Nunca</b>.';
  $('#version').textContent = `Teleprompter v${APP_VERSION} · tus guiones se quedan en este dispositivo`;
  $('#voiceInfo').textContent = SR
    ? 'El texto avanza cuando reconoce lo que lees. Si improvisas, espera a que vuelvas al guion.'
    : 'Este navegador no tiene reconocimiento de voz: en el iPhone activa el dictado (Ajustes → General → Teclado).';
  $('#lastBackup').textContent = state.lastBackup
    ? new Date(state.lastBackup).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
    : 'Nunca';
}

$('#view-settings').addEventListener('input', e => {
  const inp = e.target.closest('[data-set]');
  if (!inp) return;
  const k = inp.dataset.set;
  const v = (k === 'align' || k === 'mode') ? inp.value : Number(inp.value);
  state.settings[k] = v;
  const o = $(`#view-settings output[data-for="${k}"]`);
  if (o) o.textContent = fmtSet[k](v);
  save();
});

/* ======================= Pantalla de lectura ======================= */
const R = {
  el: $('#reader'), vp: $('#rViewport'), text: $('#rText'), count: $('#rCount'), end: $('#rEnd'),
  panel: $('#rPanel'), progress: $('#rProgress'), remain: $('#rRemain'), hint: $('#rHint'), hold: $('#rHold'),
  cam: $('#rCam'), video: $('#rVideo'), videoPrev: $('#rVideoPrev'), recBadge: $('#rRecBadge'),
};
const reader = {
  open: false, id: null, cfg: null,
  pos: 0, max: 0, guideY: 0, lineH: 0, stops: [],
  playing: false, counting: false, started: false, holdUntil: 0,
  readSeconds: 0, lastT: 0, raf: 0, uiTimer: 0, countTimer: 0,
  vel: 0, // inercia tras deslizar (px/s)
};

function pxPerSec() { return reader.cfg.speed * reader.cfg.fontSize * 0.12; }
const flipV = () => /v/.test(state.settings.mirror); // con espejo vertical el dedo se mueve al revés
const guidePct = () => (state.settings.topMode ? 13 : reader.cfg.guidePos);

/* --- Marcas: # Sección, **énfasis**, [PAUSA], [PAUSA 3], [RESPIRA] --- */
const SEC_RE = /^\s*#{1,3}\s+(.+)$/;
const MARK_RE = /\*\*(.+?)\*\*|\[(?:PAUSA|PAUSE)(?:\s+(\d{1,2}))?\]|\[(?:RESPIRA|RESPIRAR)\]/gi;

// Palabras comparables: minúsculas, sin acentos ni signos, números escritos como cifras
const NUM_WORDS = {
  cero: '0', uno: '1', una: '1', un: '1', dos: '2', tres: '3', cuatro: '4', cinco: '5', seis: '6', siete: '7', ocho: '8',
  nueve: '9', diez: '10', once: '11', doce: '12', trece: '13', catorce: '14', quince: '15', veinte: '20', treinta: '30',
  cuarenta: '40', cincuenta: '50', cien: '100', mil: '1000',
};
function normWord(w) {
  const n = w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');
  return NUM_WORDS[n] || n;
}
const normWords = text => text.split(/[\s\-–—/]+/).map(normWord).filter(Boolean);

function wrapWords(text) {
  return text.split(/(\s+)/).map(ch => {
    if (!ch || /^\s+$/.test(ch)) return ch;
    const n = normWord(ch);
    if (!n) return esc(ch);
    reader.words.push(n);
    return `<span class="w" data-i="${reader.words.length - 1}">${esc(ch)}</span>`;
  }).join('');
}
function lineHTML(line) {
  const sec = line.match(SEC_RE);
  if (sec) return `<span class="mk-sec">${esc(sec[1].trim())}</span>`; // las secciones no se leen
  let out = '', last = 0;
  for (const m of line.matchAll(MARK_RE)) {
    out += wrapWords(line.slice(last, m.index));
    if (m[1] != null) out += `<strong class="mk-em">${wrapWords(m[1])}</strong>`;
    else if (/^\[PAUS/i.test(m[0])) out += `<span class="mk mk-pause" data-sec="${m[2] || 0}">${m[2] ? `Pausa ${m[2]} s` : 'Pausa'}</span>`;
    else out += '<span class="mk mk-breath">Respira</span>';
    last = m.index + m[0].length;
  }
  return out + wrapWords(line.slice(last));
}
function paragraphsHTML(body) {
  reader.words = [];
  return body.trim().split(/\n\s*\n/).map(p => {
    const lines = p.trim().split('\n');
    let html = '';
    lines.forEach((l, i) => {
      html += lineHTML(l);
      if (i < lines.length - 1 && !SEC_RE.test(l)) html += '<br>'; // la sección ya ocupa su propia línea
    });
    return `<p>${html}</p>`;
  }).join('');
}

function openReader(id) {
  const s = getScript(id);
  if (currentEditId) { clearTimeout(saveTimer); commitEditor(); }
  Object.assign(reader, {
    open: true, id, cfg: effective(s), pos: 0, playing: false, counting: false, started: false,
    readSeconds: 0, vel: 0, holdUntil: 0, lastStop: -1, fromStart: false,
  });
  $('#rTitle').textContent = s.title.trim() || 'Sin título';
  R.text.innerHTML = paragraphsHTML(s.body);
  R.end.hidden = true;
  R.video.hidden = true;
  R.hold.hidden = true;
  closePanel();
  R.el.hidden = false;
  document.body.classList.add('reading');
  applyReaderStyle();
  voice.cursor = 0;
  setPlaying(false);
  updateVoiceUI();
  showUI(true);
  requestWakeLock();
  cancelAnimationFrame(reader.raf);
  reader.lastT = performance.now();
  reader.raf = requestAnimationFrame(tick);
}

function closeReader(navigate = true) {
  if (!reader.open) return;
  if (cam.blob && navigate && !confirm('Tienes un video sin guardar. ¿Salir y descartarlo?')) return;
  recordRead();
  reader.open = false;
  setPlaying(false);
  stopCountdown();
  stopListening();
  stopCamera();
  discardVideo();
  cancelAnimationFrame(reader.raf);
  releaseWakeLock();
  R.el.hidden = true;
  document.body.classList.remove('reading');
  if (navigate) goBack('#/');
}

function recordRead(done = false) {
  if (reader.readSeconds < 5) return;
  const s = getScript(reader.id);
  if (!s) return;
  s.reads.push({ date: Date.now(), seconds: Math.round(reader.readSeconds), done });
  save();
  reader.readSeconds = 0;
}

function applyReaderStyle() {
  const c = reader.cfg, st = state.settings;
  const ratio = reader.max ? reader.pos / reader.max : 0;
  R.el.style.setProperty('--fs', c.fontSize + 'px');
  R.el.style.setProperty('--lh', c.lineHeight);
  R.el.style.setProperty('--mx', c.margin + 'px');
  R.el.style.setProperty('--guide', guidePct() + '%');
  R.el.style.setProperty('--cam-dim', st.camDim / 100);
  R.text.classList.toggle('center', c.align === 'center');
  for (const m of ['h', 'v', 'hv']) R.el.classList.toggle(`mirror-${m}`, st.mirror === m);
  R.el.classList.toggle('top-mode', !!st.topMode);
  $('#rGuideRow').hidden = !!st.topMode;
  $('#rSpeed').textContent = c.speed;
  $('#rFont').textContent = c.fontSize;
  $$('#rPanel [data-rset]').forEach(i => { i.value = c[i.dataset.rset]; });
  $$('#rPanel output[data-rfor]').forEach(o => { o.textContent = fmtSet[o.dataset.rfor](c[o.dataset.rfor]); });
  $$('#rPanel [data-rgen]').forEach(i => {
    const k = i.dataset.rgen;
    if (i.type === 'radio') i.checked = String(st[k]) === i.value;
    else if (i.type === 'checkbox') i.checked = !!st[k];
    else i.value = st[k];
  });
  $$('#rPanel output[data-gfor]').forEach(o => { o.textContent = `${st[o.dataset.gfor]} %`; });
  measure();
  reader.pos = ratio * reader.max;
  render();
}

function measure() {
  const h = R.vp.clientHeight;
  reader.lineH = reader.cfg.fontSize * reader.cfg.lineHeight;
  reader.guideY = h * guidePct() / 100;
  const lastP = R.text.lastElementChild;
  const textH = lastP ? lastP.offsetTop + lastP.offsetHeight : 0;
  reader.max = Math.max(0, textH - reader.lineH);
  // Posición en la que cada [PAUSA] queda sobre la línea guía
  // Altura de cada palabra (para llevar a la línea guía la palabra que estás diciendo)
  reader.wordY = $$('.w', R.text).map(el => el.offsetTop + el.offsetHeight / 2);
  reader.stops = $$('.mk-pause', R.text).map(el => ({
    at: clamp(el.offsetTop + el.offsetHeight / 2 - reader.lineH / 2, 0, reader.max),
    secs: Number(el.dataset.sec) || 0,
  }));
}

function render() {
  const y = reader.guideY - reader.lineH / 2 - reader.pos;
  R.text.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
  const p = reader.max ? reader.pos / reader.max : 0;
  R.progress.style.width = (p * 100).toFixed(2) + '%';
  const left = (reader.max - reader.pos) / pxPerSec();
  R.remain.textContent = `${fmtClock(left)} restante`;
}

function tick(t) {
  if (!reader.open) return;
  // Tiempo real entre cuadros (tope de 0,5 s: si el teléfono se traba, el ritmo se mantiene sin saltos grandes)
  const dt = Math.min(0.5, Math.max(0, (t - reader.lastT) / 1000));
  reader.lastT = t;
  let moved = false;
  if (reader.playing) {
    reader.readSeconds += dt;
    if (voiceMode()) {
      // Sigue mi voz: se acerca suavemente a la palabra que acabas de decir; si no te escucha, se queda quieto
      const target = voiceTarget();
      const d = target - reader.pos;
      if (Math.abs(d) > 0.5) { reader.pos += d * Math.min(1, dt * 3.5); moved = true; }
      if (Date.now() - voice.heardAt > 4000 && voice.heardAt) setVoiceBadge('wait');
    } else if (reader.holdUntil) {
      // [PAUSA n]: esperar n segundos y seguir sola
      const left = Math.ceil((reader.holdUntil - t) / 1000);
      if (left > 0) R.hold.textContent = `Pausa ${left}`;
      else { reader.holdUntil = 0; R.hold.hidden = true; }
    } else {
      const next = reader.pos + pxPerSec() * dt;
      // La última pausa en la que se detuvo no vuelve a frenar, salvo que se regrese antes de ella
      const last = reader.stops[reader.lastStop];
      if (last && reader.pos < last.at - 1) reader.lastStop = -1;
      const idx = !state.settings.stopAtPause ? -1 :
        reader.stops.findIndex((s, i) => i !== reader.lastStop && s.at >= reader.pos && s.at <= next);
      const stop = reader.stops[idx];
      if (stop) {
        reader.lastStop = idx;
        reader.pos = stop.at;
        R.hold.hidden = false;
        if (stop.secs) { reader.holdUntil = t + stop.secs * 1000; R.hold.textContent = `Pausa ${stop.secs}`; }
        else { setPlaying(false); R.hold.hidden = false; R.hold.textContent = 'Pausa · toca para seguir'; }
      } else reader.pos = next;
      moved = true;
    }
  }
  if (Math.abs(reader.vel) > 5 && !drag.active) {
    reader.pos += reader.vel * dt;
    reader.vel *= Math.pow(0.04, dt); // frenado suave
    moved = true;
  } else if (!drag.active) reader.vel = 0;
  if (moved) {
    if (reader.pos >= reader.max) { reader.pos = reader.max; reader.vel = 0; if (reader.playing && !voiceMode()) finish(); }
    if (reader.pos < 0) { reader.pos = 0; reader.vel = 0; }
    render();
  }
  reader.raf = requestAnimationFrame(tick);
}

function setPlaying(on) {
  if (on && !reader.playing && reader.pos <= 1) { reader.fromStart = true; reader.readSeconds = 0; }
  reader.playing = on;
  if (voiceMode()) { if (on) startListening(); else stopListening(); }
  R.el.classList.toggle('playing', on);
  $('#rPlay').setAttribute('aria-label', on ? 'Pausar' : 'Reproducir');
  if (on) {
    R.end.hidden = true;
    if (!reader.holdUntil) R.hold.hidden = true;
    scheduleHideUI();
  } else {
    reader.holdUntil = 0;
    showUI(true);
  }
}

function closePanel() {
  R.panel.hidden = true;
  $('[data-r="panel"]').setAttribute('aria-expanded', 'false');
}

function play() {
  if (reader.counting) return;
  if (reader.pos >= reader.max) reader.pos = 0;
  R.end.hidden = true;
  closePanel();
  reader.vel = 0;
  const secs = Number(state.settings.countdown) || 0;
  if (!reader.started && secs > 0) startCountdown(secs);
  else { reader.started = true; setPlaying(true); }
}

function togglePlay() {
  if (reader.counting) { stopCountdown(); showUI(true); return; }
  if (reader.playing) setPlaying(false); else play();
}

function startCountdown(n, onDone) {
  reader.counting = true;
  showUI(false);
  R.el.classList.add('ui-hidden');
  const stepFn = () => {
    if (!reader.counting) return;
    if (n === 0) {
      stopCountdown();
      if (onDone) onDone(); else { reader.started = true; setPlaying(true); }
      return;
    }
    R.count.textContent = n;
    R.count.classList.remove('on'); void R.count.offsetWidth; R.count.classList.add('on');
    n -= 1;
    reader.countTimer = setTimeout(stepFn, 1000);
  };
  stepFn();
}
function stopCountdown() {
  const was = reader.counting;
  reader.counting = false;
  clearTimeout(reader.countTimer);
  R.count.classList.remove('on');
  R.count.textContent = '';
  if (was) showUI(true);
}

function finish() {
  setPlaying(false);
  R.hold.hidden = true;
  const secs = reader.readSeconds;
  recordRead(reader.fromStart); // completa solo si empezó desde el principio
  reader.readSeconds = 0;
  reader.fromStart = false;
  reader.started = false;
  if (isRecording()) return; // grabando: sigue la cámara para que te despidas; se detiene con el botón
  $('#rEndTime').textContent = secs >= 1 ? `Leíste durante ${fmtClock(secs)}` : '';
  R.end.hidden = false;
}

function restart() {
  stopCountdown();
  setPlaying(false);
  recordRead(); // lo leído hasta aquí queda como lectura parcial
  reader.pos = 0; reader.vel = 0; reader.started = false; reader.fromStart = false; reader.readSeconds = 0;
  voice.cursor = 0; markVoiceWord(-1);
  R.end.hidden = true;
  R.hold.hidden = true;
  render();
}

// Cambios hechos durante la lectura: se guardan como ajustes propios del guion
function changeCfg(k, v) {
  reader.cfg[k] = v;
  const s = getScript(reader.id);
  if (s) {
    s.settings = s.settings || {};
    for (const key of PER_SCRIPT) s.settings[key] = reader.cfg[key];
    save();
  }
  applyReaderStyle();
  if (reader.playing) scheduleHideUI();
}

// Ajustes generales cambiados desde la lectura (espejo, texto arriba, pausas, cámara)
function changeGeneral(k, v) {
  state.settings[k] = v;
  save();
  applyReaderStyle();
  if (k === 'facing' && cam.stream) startCamera();
}

function showHint(html) {
  R.hint.innerHTML = html + '<button type="button">Entendido</button>';
  R.hint.hidden = false;
  $('button', R.hint).onclick = () => { R.hint.hidden = true; };
}

/* --- Controles visibles / ocultos --- */
function showUI(stay) {
  R.el.classList.remove('ui-hidden');
  clearTimeout(reader.uiTimer);
  if (!stay && reader.playing) scheduleHideUI();
}
function scheduleHideUI() {
  clearTimeout(reader.uiTimer);
  reader.uiTimer = setTimeout(() => {
    if (reader.playing && R.panel.hidden) R.el.classList.add('ui-hidden');
  }, 2200);
}

/* --- Toques y deslizamientos sobre el texto --- */
const drag = { active: false, id: null, y0: 0, pos0: 0, moved: false, samples: [] };

R.el.addEventListener('pointerdown', e => {
  if (e.target.closest('.r-ui, .r-end, .r-video, .r-hint, button')) return;
  drag.active = true; drag.id = e.pointerId; drag.y0 = e.clientY; drag.pos0 = reader.pos;
  drag.moved = false; drag.samples = [{ y: e.clientY, t: e.timeStamp }];
  reader.vel = 0;
  R.el.setPointerCapture(e.pointerId);
});
R.el.addEventListener('pointermove', e => {
  if (!drag.active || e.pointerId !== drag.id) return;
  const dy = (e.clientY - drag.y0) * (flipV() ? -1 : 1);
  if (!drag.moved && Math.abs(dy) > 8) {
    drag.moved = true;
    if (reader.counting) stopCountdown();
  }
  if (drag.moved) {
    reader.pos = clamp(drag.pos0 - dy, 0, reader.max);
    drag.samples.push({ y: e.clientY, t: e.timeStamp });
    if (drag.samples.length > 6) drag.samples.shift();
    render();
  }
});
function endDrag(e) {
  if (!drag.active || e.pointerId !== drag.id) return;
  drag.active = false;
  if (!drag.moved) {
    // Toque: con controles ocultos pausa (y los muestra); si no, pausa o sigue
    if (R.el.classList.contains('ui-hidden') && reader.playing) { setPlaying(false); return; }
    togglePlay();
    return;
  }
  const a = drag.samples[0], b = drag.samples[drag.samples.length - 1];
  const dt = (b.t - a.t) / 1000;
  if (dt > 0 && dt < 0.25 && !voiceMode()) reader.vel = clamp(-(b.y - a.y) / dt * (flipV() ? -1 : 1), -4000, 4000);
  if (reader.pos < reader.max) R.end.hidden = true;
  if (voiceMode()) syncVoiceCursor();
}
R.el.addEventListener('pointerup', endDrag);
R.el.addEventListener('pointercancel', endDrag);
R.el.addEventListener('wheel', e => {
  if (e.target.closest('.r-panel, .r-video')) return;
  e.preventDefault();
  reader.pos = clamp(reader.pos + e.deltaY * (flipV() ? -1 : 1), 0, reader.max);
  render();
}, { passive: false });

R.el.addEventListener('click', e => {
  const b = e.target.closest('[data-r]');
  if (!b) return;
  b.blur(); // así el teclado (espacio) no vuelve a activar el botón
  const c = reader.cfg;
  switch (b.dataset.r) {
    case 'close': closeReader(); break;
    case 'toggle': togglePlay(); break;
    case 'restart': restart(); break;
    case 'slower': changeCfg('speed', clamp(c.speed - 1, 1, 20)); break;
    case 'faster': changeCfg('speed', clamp(c.speed + 1, 1, 20)); break;
    case 'smaller': changeCfg('fontSize', clamp(c.fontSize - 4, 22, 96)); break;
    case 'bigger': changeCfg('fontSize', clamp(c.fontSize + 4, 22, 96)); break;
    case 'panel':
      R.panel.hidden = !R.panel.hidden;
      b.setAttribute('aria-expanded', String(!R.panel.hidden));
      if (!R.panel.hidden) { setPlaying(false); stopCountdown(); }
      break;
    case 'camera': if (cam.stream) stopCamera(); else startCamera(); break;
    case 'rec': toggleRecord(); break;
    case 'voice': toggleVoiceMode(); break;
    case 'save-video': saveVideo(); break;
    case 'discard': discardVideo(); break;
  }
});
R.panel.addEventListener('input', e => {
  const i = e.target.closest('[data-rset]');
  if (i) { changeCfg(i.dataset.rset, Number(i.value)); return; }
  const g = e.target.closest('[data-rgen]');
  if (!g) return;
  const k = g.dataset.rgen;
  const v = g.type === 'checkbox' ? g.checked : (k === 'camDim' ? Number(g.value) : g.value);
  changeGeneral(k, v);
});

// Teclado, pedal o control Bluetooth: espacio / Enter / Av Pág = pausa · ↑↓ = velocidad ·
// ← → / Re Pág = retroceder o adelantar · Inicio = volver al principio · R = grabar · Esc = salir
document.addEventListener('keydown', e => {
  if (!reader.open || e.target.matches('input, textarea')) return;
  const c = reader.cfg;
  const jump = n => { reader.pos = clamp(reader.pos + reader.lineH * n, 0, reader.max); render(); };
  switch (e.key) {
    case ' ': case 'Enter': case 'PageDown': case 'MediaPlayPause': e.preventDefault(); togglePlay(); break;
    case 'ArrowUp': e.preventDefault(); changeCfg('speed', clamp(c.speed + 1, 1, 20)); showUI(); break;
    case 'ArrowDown': e.preventDefault(); changeCfg('speed', clamp(c.speed - 1, 1, 20)); showUI(); break;
    case 'ArrowLeft': case 'PageUp': e.preventDefault(); jump(-3); break;
    case 'ArrowRight': e.preventDefault(); jump(3); break;
    case 'Home': e.preventDefault(); restart(); break;
    case 'r': case 'R': if (cam.stream) { e.preventDefault(); toggleRecord(); } break;
    case 'Escape': closeReader(); break;
  }
});

let resizeRaf;
window.addEventListener('resize', () => {
  if (!reader.open) return;
  cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(applyReaderStyle);
});

/* --- Cámara y grabación: el texto se ve solo en pantalla, el video lleva solo cámara y micrófono --- */
const cam = { stream: null, rec: null, chunks: [], blob: null, url: null, mime: '', startT: 0, timer: 0, dur: 0 };
const isRecording = () => cam.rec?.state === 'recording';

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
    showHint('Aquí no se puede usar la cámara. Hace falta abrir el teleprompter desde su dirección <b>https</b>.');
    return false;
  }
  stopCamera(); // por si se cambia de cámara frontal a trasera
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.settings.facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch (err) {
    console.warn('Cámara', err);
    const msg = {
      NotAllowedError: 'No diste permiso para la cámara o el micrófono. En el iPhone: <b>Ajustes → Safari → Cámara / Micrófono → Preguntar</b>, y vuelve a intentar.',
      NotFoundError: 'No se encontró una cámara en este dispositivo.',
      NotReadableError: 'Otra app está usando la cámara. Ciérrala y vuelve a intentar.',
    }[err.name] || 'No se pudo abrir la cámara.';
    showHint(msg);
    return false;
  }
  R.cam.srcObject = cam.stream;
  R.cam.hidden = false;
  R.cam.classList.toggle('selfie', state.settings.facing === 'user');
  R.cam.play().catch(() => {});
  R.el.classList.add('cam');
  $('#rRec').hidden = false;
  $('#rCamOpts').hidden = false;
  $('#rCamBtn').setAttribute('aria-pressed', 'true');
  return true;
}

function stopCamera() {
  if (isRecording()) stopRecording();
  cam.stream?.getTracks().forEach(t => t.stop());
  cam.stream = null;
  R.cam.srcObject = null;
  R.cam.hidden = true;
  R.el.classList.remove('cam');
  $('#rRec').hidden = true;
  $('#rCamOpts').hidden = true;
  $('#rCamBtn').setAttribute('aria-pressed', 'false');
}

function pickMime() {
  const opts = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return opts.find(m => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}

function toggleRecord() {
  if (isRecording()) { stopRecording(); return; }
  if (reader.counting) { stopCountdown(); return; }
  if (!cam.stream) return;
  if (!window.MediaRecorder) { showHint('Este navegador no permite grabar video desde la app. Prueba abriendo el teleprompter en Safari.'); return; }
  if (cam.blob && !confirm('Ya tienes un video sin guardar. ¿Descartarlo y grabar otro?')) return;
  discardVideo();
  if (reader.pos >= reader.max) reader.pos = 0;
  R.end.hidden = true;
  closePanel();
  const begin = () => { if (startRecorder()) { reader.started = true; setPlaying(true); } };
  const secs = Number(state.settings.countdown) || 0;
  if (secs > 0) startCountdown(secs, begin); else begin();
}

function startRecorder() {
  cam.mime = pickMime();
  try {
    cam.rec = cam.mime ? new MediaRecorder(cam.stream, { mimeType: cam.mime }) : new MediaRecorder(cam.stream);
  } catch (err) {
    console.warn('MediaRecorder', err);
    showHint('No se pudo empezar a grabar en este dispositivo.');
    return false;
  }
  cam.chunks = [];
  cam.rec.ondataavailable = e => { if (e.data?.size) cam.chunks.push(e.data); };
  cam.rec.onstop = () => {
    const type = cam.rec.mimeType || cam.mime || 'video/mp4';
    cam.blob = new Blob(cam.chunks, { type });
    cam.chunks = [];
    showVideo();
  };
  cam.rec.start(1000);
  cam.startT = Date.now();
  R.el.classList.add('recording');
  $('#rRec').setAttribute('aria-label', 'Detener grabación');
  R.recBadge.hidden = false;
  $('#rRecTime').textContent = '0:00';
  clearInterval(cam.timer);
  cam.timer = setInterval(() => { $('#rRecTime').textContent = fmtClock((Date.now() - cam.startT) / 1000); }, 500);
  return true;
}

function stopRecording() {
  if (!isRecording()) return;
  cam.dur = (Date.now() - cam.startT) / 1000;
  cam.rec.stop();
  setPlaying(false);
  R.el.classList.remove('recording');
  $('#rRec').setAttribute('aria-label', 'Grabar');
  clearInterval(cam.timer);
  R.recBadge.hidden = true;
}

function showVideo() {
  if (!reader.open || !cam.blob) return;
  cam.url = URL.createObjectURL(cam.blob);
  R.videoPrev.src = cam.url;
  $('#rVideoMeta').textContent = `${fmtClock(cam.dur)} · ${(cam.blob.size / 1048576).toFixed(1)} MB`;
  R.end.hidden = true;
  R.video.hidden = false;
}

async function saveVideo() {
  if (!cam.blob) return;
  const ext = cam.blob.type.includes('mp4') ? 'mp4' : 'webm';
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const file = new File([cam.blob], `teleprompter_${stamp}.${ext}`, { type: cam.blob.type });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      $('#rVideoMeta').textContent += ' · listo';
      return;
    }
  } catch (err) {
    if (err.name === 'AbortError') return; // el usuario cerró el menú de compartir
    console.warn('Compartir', err);
  }
  const a = Object.assign(document.createElement('a'), { href: cam.url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
}

function discardVideo() {
  if (cam.url) URL.revokeObjectURL(cam.url);
  cam.url = null; cam.blob = null;
  R.videoPrev.removeAttribute('src'); R.videoPrev.load();
  R.video.hidden = true;
}

/* --- Sigue mi voz: reconocimiento de voz del sistema (dictado) --- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const VOICE_LANGS = ['es-VE', 'es-US', 'es-MX', 'es-ES'];
const voice = { rec: null, on: false, cursor: 0, heardAt: 0, lang: 0, restartTimer: 0, curEl: null, fails: 0 };
const voiceMode = () => state.settings.mode === 'voz';

function toggleVoiceMode() {
  if (!voiceMode() && !SR) {
    showHint('Este navegador no tiene reconocimiento de voz. En el iPhone activa el dictado: <b>Ajustes → General → Teclado → Activar dictado</b>.');
    return;
  }
  const wasPlaying = reader.playing;
  if (wasPlaying) setPlaying(false);
  state.settings.mode = voiceMode() ? 'fijo' : 'voz';
  save();
  updateVoiceUI();
  if (voiceMode()) syncVoiceCursor(); else markVoiceWord(-1);
}

function updateVoiceUI() {
  const on = voiceMode();
  R.el.classList.toggle('voice', on);
  $('#rVoiceBtn').setAttribute('aria-pressed', String(on));
  if (!on) setVoiceBadge('off');
  else setVoiceBadge(reader.playing ? 'listen' : 'ready');
}

function setVoiceBadge(st, heard) {
  const b = $('#rVoice');
  b.hidden = st === 'off';
  b.dataset.st = st;
  const txt = {
    ready: 'Sigue mi voz · toca ▶ y empieza a leer',
    listen: 'Escuchando…',
    wait: 'Esperando que vuelvas al texto…',
  }[st];
  $('#rVoiceText').textContent = heard ? `“…${heard}”` : txt || '';
}

function startListening() {
  if (!SR) return;
  voice.on = true;
  voice.heardAt = 0;
  syncVoiceCursor();
  setVoiceBadge('listen');
  newRecognizer();
}
function newRecognizer() {
  clearTimeout(voice.restartTimer);
  const r = new SR();
  r.lang = VOICE_LANGS[voice.lang];
  r.continuous = true;
  r.interimResults = true;
  r.maxAlternatives = 1;
  r.onresult = e => {
    voice.fails = 0;
    let txt = '';
    for (let i = Math.max(0, e.results.length - 3); i < e.results.length; i++) txt += ' ' + e.results[i][0].transcript;
    onVoiceText(txt);
  };
  r.onerror = e => {
    if (e.error === 'language-not-supported' && voice.lang < VOICE_LANGS.length - 1) { voice.lang++; return; }
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      voice.on = false;
      setPlaying(false);
      showHint('No hay permiso para el micrófono o el dictado está apagado. En el iPhone: <b>Ajustes → General → Teclado → Activar dictado</b> y permite el micrófono a Safari.');
    }
    // 'no-speech', 'aborted', 'network': se reintenta solo al terminar
  };
  r.onend = () => {
    // El iPhone corta el reconocimiento tras un silencio: si seguimos leyendo, se vuelve a abrir
    if (!voice.on) return;
    if (++voice.fails > 8) { setPlaying(false); showHint('El reconocimiento de voz se detuvo. Toca ▶ para volver a intentarlo.'); return; }
    voice.restartTimer = setTimeout(() => { if (voice.on) newRecognizer(); }, 250);
  };
  voice.rec = r;
  try { r.start(); } catch (err) { console.warn('Voz', err); }
}
function stopListening() {
  voice.on = false;
  clearTimeout(voice.restartTimer);
  try { voice.rec?.abort(); } catch {}
  voice.rec = null;
  if (voiceMode()) setVoiceBadge('ready');
}

// ¿Se parecen dos palabras? Tolera errores pequeños del dictado ("grabacion" / "grabación", "pa" / "para"…)
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function sameWord(a, b) {
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  return lev(a, b) <= (Math.max(a.length, b.length) >= 8 ? 2 : 1);
}

// Busca dónde del guion termina lo último que dijiste. Mira un poco atrás y bastante adelante del punto actual.
function matchVoice(heard, wide = false) {
  const W = reader.words, c = voice.cursor, k = heard.length;
  let best = -1, bestScore = 0;
  const lo = wide ? 0 : Math.max(0, c - 8), hi = wide ? W.length - 1 : Math.min(W.length - 1, c + 30);
  for (let j = lo; j <= hi; j++) {
    let score = 0, si = j;
    for (let h = k - 1; h >= 0 && si >= 0 && si > j - k - 3; h--) {
      if (sameWord(heard[h], W[si])) { score += W[si].length >= 4 ? 1.2 : 0.8; si--; }
      else if (si > 0 && sameWord(heard[h], W[si - 1])) { score += 0.8; si -= 2; } // te saltaste una palabra
      else if (h === k - 1) break; // la última palabra oída tiene que estar en j o justo antes
    }
    const dist = j - c;
    if (!wide) score -= dist < -1 ? 0.6 + Math.abs(dist) * 0.05 : Math.max(0, dist - 6) * 0.03;
    if (score > bestScore) { bestScore = score; best = j; }
  }
  if (wide) return bestScore >= 4.4 ? best : -1;
  return bestScore >= (k >= 3 ? 1.9 : 1.1) ? best : -1;
}

function onVoiceText(txt) {
  const heard = normWords(txt).slice(-6);
  if (!heard.length || !reader.words.length) return;
  let j = matchVoice(heard);
  // Si saltaste lejos (otra parte del guion), solo se te busca en todo el texto con una frase larga y clara
  if (j < 0 && heard.length >= 5) j = matchVoice(heard, true);
  const shown = txt.trim().split(/\s+/).slice(-4).join(' ');
  if (j < 0) { setVoiceBadge('listen', shown); return; } // improvisando: no se mueve
  voice.cursor = j + 1;
  voice.heardAt = Date.now();
  markVoiceWord(j);
  setVoiceBadge('listen', shown);
  if (j >= reader.words.length - 1) setTimeout(() => { if (reader.playing && voiceMode()) finish(); }, 1200);
}

function markVoiceWord(i) {
  voice.curEl?.classList.remove('cur');
  voice.curEl = i >= 0 ? R.text.querySelector(`.w[data-i="${i}"]`) : null;
  voice.curEl?.classList.add('cur');
}

// Posición para que la palabra actual quede sobre la línea guía
function voiceTarget() {
  const i = Math.max(0, voice.cursor - 1);
  const y = reader.wordY?.[i];
  if (y == null) return reader.pos;
  return clamp(y - reader.lineH / 2, 0, reader.max);
}

// Tras deslizar a mano: seguir escuchando desde la palabra que quedó en la línea guía
function syncVoiceCursor() {
  const y = reader.pos + reader.lineH / 2;
  const ys = reader.wordY || [];
  let i = ys.findIndex(v => v >= y - reader.lineH * 0.4);
  if (i < 0) i = ys.length;
  voice.cursor = i;
  markVoiceWord(i - 1);
}

/* --- Mantener la pantalla encendida --- */
let wakeLock = null;
let wakeHintShown = false;
async function requestWakeLock() {
  if (!reader.open) return;
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
      return;
    }
  } catch (err) { console.warn('Wake Lock no disponible', err); }
  // Plan B: avisar una vez cómo evitar que se apague la pantalla
  if (!wakeHintShown) {
    wakeHintShown = true;
    showHint('Este iPhone no deja a la app mantener la pantalla encendida. Para evitar que se apague: <b>Ajustes → Pantalla y brillo → Bloqueo automático → Nunca</b>.');
  }
}
function releaseWakeLock() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  R.hint.hidden = true;
}
document.addEventListener('visibilitychange', () => {
  if (!reader.open) return;
  if (document.hidden) {
    if (isRecording()) stopRecording(); // al salir de la app se guarda lo grabado hasta ese momento
    if (reader.playing) setPlaying(false);
    stopCountdown();
  } else if (!wakeLock) requestWakeLock();
});

/* ======================= Acciones generales ======================= */
document.addEventListener('click', e => {
  const open = e.target.closest('[data-open]');
  if (open) { go(`#/guion/${open.dataset.open}`); return; }
  const read = e.target.closest('[data-read]');
  if (read) { go(`#/leer/${read.dataset.read}`); return; }
  const a = e.target.closest('[data-action]');
  if (!a) return;
  const s = getScript(currentEditId);
  switch (a.dataset.action) {
    case 'new': { const n = newScript(); go(`#/guion/${n.id}`); break; }
    case 'import': openImport(); break;
    case 'back': goBack('#/'); break;
    case 'paste': pasteFromClipboard(); break;
    case 'read-current': if (s) { commitEditor(); go(`#/leer/${s.id}`); } break;
    case 'pin': if (s) { s.pinned = !s.pinned; save(); updateEditorMeta(s); toast(s.pinned ? 'Fijado arriba' : 'Ya no está fijado'); } break;
    case 'duplicate': if (s) {
      commitEditor();
      const now = Date.now();
      const copy = normScript({ ...structuredClone(s), id: uid(), title: (s.title.trim() || 'Sin título') + ' (copia)', pinned: false, reads: [], createdAt: now, updatedAt: now });
      state.scripts.push(copy); save();
      location.replace(`#/guion/${copy.id}`);
      toast('Guion duplicado');
    } break;
    case 'delete': if (s) {
      commitEditor();
      const backup = structuredClone(s);
      state.scripts = state.scripts.filter(x => x.id !== s.id); save();
      currentEditId = null;
      goBack('#/');
      toast('Guion borrado', { label: 'Deshacer', run: () => { state.scripts.push(backup); save(); renderLibrary(); } });
    } break;
    case 'export': exportBackup(); break;
    case 'restore': $('#fileBackup').click(); break;
    case 'import-files': $('#fileText').click(); break;
    case 'snooze-backup': state.backupSnooze = Date.now() + 7 * 864e5; save(); renderBackupBanner(); break;
    case 'clear-history': if (s && confirm('¿Borrar el historial de lecturas de este guion?')) { s.reads = []; save(); renderHistory(s); } break;
    case 'reset-own': if (s) { s.settings = null; save(); updateEditorMeta(s); toast('Usa los ajustes generales'); } break;
    case 'reset-settings':
      if (confirm('¿Volver los ajustes de lectura a sus valores iniciales?')) { state.settings = { ...DEFAULTS }; save(); renderSettings(); toast('Ajustes restablecidos'); }
      break;
  }
});

window.addEventListener('hashchange', route);
save();
route();

/* ======================= Sin internet (service worker) ======================= */
// En la vista previa local no se usa caché, para ver cada cambio al recargar.
// Solo se quitan el service worker y las cachés de ESTA herramienta.
const isLocalPreview = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const swUrl = new URL('sw.js', location.href).href;
  if (isLocalPreview) {
    navigator.serviceWorker.getRegistrations()
      .then(regs => regs.filter(r => [r.active, r.installing, r.waiting].some(w => w?.scriptURL === swUrl)).forEach(r => r.unregister()));
    if (window.caches) caches.keys().then(keys => keys.filter(k => k.startsWith(CACHE_PREFIX)).forEach(k => caches.delete(k)));
  } else {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW no registrado', err));
  }
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
