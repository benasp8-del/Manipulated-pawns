import { modeLabels } from './game-mode.mjs';
import { readMemory, storageSnapshot } from './coach-memory.mjs';

const $ = name => document.getElementById('learning-' + name);
let reader;
function list(container, entries, empty) {
  container.replaceChildren(...(entries.length ? entries : [empty]).map(entry => {
    const element = document.createElement('li');
    element.textContent = entry;
    return element;
  }));
}
function reports() {
  try {
    const saved = JSON.parse(localStorage.getItem('mp-gmd-reports-v1') || '[]');
    return saved.filter(item => Object.hasOwn(modeLabels, item?.estimated) && Object.hasOwn(modeLabels, item.reported));
  } catch { return []; }
}
function refresh() {
  const memory = readMemory(), storage = Object.values(storageSnapshot()).filter(Number.isFinite);
  const stats = [
    ['CNN-modell', reader?.model || 'CNN V4B (vald)'],
    ['Tillgängliga versioner', 'V4B (standard), V3B (reserv)'],
    ['Korrigeringsreferenser', String(window.CorrectionLearning.count())],
    ['AI-minne', (memory.save ? 'Lokal chatthistorik på' : 'Lokal chatthistorik av') +
      ' · ' + memory.threads.length + ' sparade konversationer'],
    ['Lokalt sparad träningsdata', storage.length ? new Intl.NumberFormat('sv-SE').format(storage.reduce((a,b) => a+b, 0)) +
      ' byte för referenser, rapporter och AI-minne' : 'Lagringen gick inte att läsa'],
  ];
  $('stats').replaceChildren(...stats.flatMap(([label, value]) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    return [dt, dd];
  }));
  const codes = { k:'kung', q:'dam', r:'torn', b:'löpare', n:'springare', p:'bonde' };
  const piece = value => value === 'empty' ? 'tom ruta' : (value[0] === 'w' ? 'vit ' : 'svart ') + codes[value[1]];
  const errors = window.CorrectionLearning.corrections();
  list($('errors'), errors.slice(-30).reverse().map(({ proposed, label }) => piece(proposed) + ' → ' + piece(label)),
    'Inga sparade korrigeringar innehåller både ursprungligt och bekräftat pjäsförslag.');
  list($('reports'), reports().slice(-30).reverse().map(({ estimated, reported }) =>
    modeLabels[estimated] + ' → ' + modeLabels[reported]), 'Inga sparade spellägesrapporter.');
}
document.addEventListener('mp-reader-state', event => { reader = event.detail; });
document.addEventListener('mp-learning-data', refresh);
document.addEventListener('mp-route', event => { if (event.detail === 'learning') refresh(); });
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(window.CorrectionLearning.export(), null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'manipulated-pawns-referenser.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('status').textContent = 'Referensfilen är klar.';
};
$('import').onchange = async () => {
  const [file] = $('import').files;
  if (!file) return;
  try {
    if (file.size > 1_000_000) throw Error('Referensfilen får vara högst 1 MB.');
    const saved = window.CorrectionLearning.import(JSON.parse(await file.text()));
    $('status').textContent = saved ? 'Referenser importerades och sparades lokalt.' : 'Referenser importerades i minnet. Lokal lagring misslyckades.';
    document.dispatchEvent(new Event('mp-learning-data'));
  } catch (error) { $('status').textContent = 'Import misslyckades. ' + error.message; }
  finally { $('import').value = ''; }
};
$('clear').onclick = () => {
  if (!confirm('Radera alla sparade korrigeringsreferenser?')) return;
  const saved = window.CorrectionLearning.clear();
  $('status').textContent = saved ? 'Korrigeringsreferenserna raderades.' : 'Referenserna rensades i minnet. Den lokala lagringen gick inte att ändra.';
  document.dispatchEvent(new Event('mp-learning-data'));
};
