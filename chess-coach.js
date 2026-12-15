import { levels, newConversation, readMemory, writeMemory } from './coach-memory.mjs';
import { collectFacts, trainingNotes } from './coach-chess.mjs';
import { recentTurns, checkedReply } from './coach-models.mjs';

const $ = name => document.getElementById('coach-' + name);
const input = $('question'), log = $('messages'), memory = readMemory();
const status = $('chat-status'), modelStatus = $('model-status');
let thread, worker, ready = '', loading = false, job, square, lastPosition;

function store() {
  if (!writeMemory(memory)) $('memory-status').textContent = 'Webbläsaren kunde inte spara AI-minnet.';
  document.dispatchEvent(new Event('mp-learning-data'));
}

function selectThread(next) {
  cancel();
  thread = next;
  square = lastPosition = null;
  $('evidence').hidden = $('context').hidden = true;
  status.textContent = '';
  render();
}

function render() {
  $('threads').replaceChildren(...memory.threads.map(item => {
    const row = document.createElement('div'), open = document.createElement('button'), remove = document.createElement('button');
    open.type = remove.type = 'button';
    open.className = remove.className = 'secondary-button';
    open.textContent = item.title;
    open.setAttribute('aria-pressed', String(item === thread));
    open.onclick = () => selectThread(item);
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Radera ' + item.title);
    remove.onclick = () => {
      if (!confirm('Radera den här konversationen?')) return;
      memory.threads = memory.threads.filter(other => other !== item);
      if (item === thread) selectThread(memory.threads[0] || newConversation());
      else render();
      store();
    };
    row.append(open, remove);
    return row;
  }));
  log.replaceChildren(...thread.messages.map(message => messageNode(message)));
  if (!thread.messages.length) {
    const empty = document.createElement('p');
    empty.className = 'fen-help';
    empty.textContent = 'Skriv en schackfråga för att börja. Du kan också bifoga ställningen från träningsbrädet.';
    log.append(empty);
  }
  log.scrollTop = log.scrollHeight;
}

function messageNode({ role, content }) {
  const block = document.createElement('article');
  block.dataset.role = role;
  const author = document.createElement('strong'), body = document.createElement('p');
  author.textContent = role === 'user' ? 'Du' : 'Manipulated GPT';
  body.textContent = content;
  block.append(author, body);
  return block;
}

function syncControls() {
  $('stop').disabled = !(job || loading);
  $('send').disabled = Boolean(job || loading);
  $('load').disabled = Boolean(job || loading);
  $('provider').disabled = Boolean(job || loading);
  $('analyze-position').disabled = Boolean(job || loading);
}

function cancel() {
  if (loading) {
    worker?.terminate();
    worker = null;
    loading = false;
    ready = '';
    $('progress').hidden = true;
    modelStatus.textContent = 'Modelladdningen avbröts.';
  }
  if (job) {
    const active = job;
    job = null;
    active.controller.abort();
    if (active.generating && ready !== 'prompt') {
      // Ignore late chunks and release the model resources promptly.
      worker?.terminate();
      worker = null;
      ready = '';
      modelStatus.textContent = 'Generering avbruten. Ladda modellen igen för att fortsätta.';
    }
    active.temporary?.remove();
    status.textContent = 'Avbrutet.';
  }
  syncControls();
}

const promptOptions = {
  expectedInputs: [{ type: 'text', languages: ['sv', 'en'] }],
  expectedOutputs: [{ type: 'text', languages: ['sv'] }],
};

$('load').onclick = async () => {
  const provider = $('provider').value;
  if (ready === provider) return;
  worker?.terminate();
  worker = null;
  ready = '';
  if (provider === 'prompt') {
    try {
      if (!window.LanguageModel || await window.LanguageModel.availability(promptOptions) !== 'available') {
        throw Error('En färdiginstallerad Prompt API-modell med svenskt stöd är inte tillgänglig.');
      }
      ready = provider;
      modelStatus.textContent = 'Webbläsarens lokala modell är redo.';
    } catch (error) { modelStatus.textContent = error.message; }
    return;
  }
  if (!window.Worker || !window.WebAssembly || provider === 'webgpu' && !navigator.gpu) {
    modelStatus.textContent = 'Valt körläge stöds inte här. Prova CPU (WASM) eller en annan webbläsare.';
    return;
  }
  loading = true;
  syncControls();
  modelStatus.textContent = 'Ansluter till modellarkivet …';
  const module = new URL('./coach-worker.mjs' + new URL(import.meta.url).search, import.meta.url);
  const instance = new Worker(module, { type: 'module', name: 'Manipulated Pawns — lokal språkmodell' });
  worker = instance;
  const fail = message => {
    loading = false;
    ready = '';
    instance.terminate();
    worker = null;
    $('progress').hidden = true;
    modelStatus.textContent = 'Modellen kunde inte köras. ' + message +
      (provider === 'webgpu' ? ' Prova CPU (WASM).' : '');
    if (job) finish(job, '', message);
    syncControls();
  };
  instance.onerror = event => fail(event.message || 'Språkmodellens worker avslutades.');
  instance.onmessage = ({ data }) => {
    if (worker !== instance) return;
    if (data.event === 'progress' && data.total && data.file?.endsWith('.onnx')) {
      const percent = Math.floor(data.loaded / data.total * 100);
      $('progress').hidden = false;
      $('progress').value = percent;
      modelStatus.textContent = 'Hämtar modellvikter … ' + percent + ' %';
    } else if (data.event === 'progress' && data.status === 'done' && data.file?.endsWith('.onnx')) {
      modelStatus.textContent = 'Förbereder lokal inferens …';
    } else if (data.event === 'ready') {
      ready = provider;
      loading = false;
      $('progress').hidden = true;
      modelStatus.textContent = 'Qwen2.5 0.5B är redo · ' + (provider === 'wasm' ? 'CPU (WASM)' : 'WebGPU');
      syncControls();
    } else if (data.event === 'error') fail(data.message);
    else if (data.event === 'token' && job?.generating) {
      job.response += data.token;
      if (!job.include) job.temporary.lastElementChild.textContent = job.response;
      log.scrollTop = log.scrollHeight;
    } else if (data.event === 'done' && job?.generating) finish(job, data.answer || job.response);
  };
  instance.postMessage({ action: 'load', device: provider });
};
$('provider').onchange = () => {
  worker?.terminate();
  worker = null;
  ready = '';
  modelStatus.textContent = 'Ingen språkmodell laddad.';
};
$('stop').onclick = cancel;

function displayFacts(facts) {
  $('evidence').hidden = !facts.length;
  $('evidence').open = facts.some(fact => fact.startsWith('FEN:'));
  $('facts').replaceChildren(...facts.map(fact => {
    const li = document.createElement('li');
    li.textContent = fact;
    return li;
  }));
}
async function positionFacts(active, move) {
  const warning = window.trainingImportWarning();
  if (warning) throw Error(warning);
  const fen = document.getElementById('analysis-fen').value;
  status.textContent = 'Kontrollerar ställningen med Stockfish …';
  if (lastPosition?.fen !== fen || lastPosition.move !== move) {
    const facts = await collectFacts(fen, active.controller.signal, move);
    active.controller.signal.throwIfAborted();
    lastPosition = { fen, move, facts };
  }
  return [...lastPosition.facts];
}
$('analyze-position').onclick = async () => {
  if (job || loading) return;
  const active = { controller: new AbortController(), include: true };
  job = active;
  syncControls();
  try {
    const facts = await positionFacts(active);
    if (job !== active) return;
    displayFacts(facts);
    status.textContent = 'Stockfish-underlaget är klart.';
  } catch (error) {
    if (job === active) status.textContent = error.message;
  } finally {
    if (job === active) { job = null; syncControls(); }
  }
};

function finish(active, content, error = '') {
  if (job !== active) return;
  job = null;
  const answer = checkedReply(content, active.engineFacts || []);
  if (answer) {
    thread.messages.push({ role: 'assistant', content: answer });
    status.textContent = 'Genererat lokalt. Kontrollera drag och värderingar mot schackfakta.';
  } else status.textContent = error || (content.trim()
    ? 'Modellsvaret gick inte att använda. Se det verifierade underlaget om en ställning bifogades.'
    : 'Modellen gav inget svar. Försök med en kortare fråga.');
  syncControls();
  store();
  render();
}

$('form').onsubmit = async event => {
  event.preventDefault();
  const question = input.value.trim();
  if (!question || job || loading) return;
  if (!ready) {
    status.textContent = 'Öppna Modellinställningar och ladda en språkmodell för att chatta.';
    $('load').closest('details').open = true;
    return;
  }
  const include = $('use-position').checked;
  if (include && window.trainingImportWarning()) {
    status.textContent = window.trainingImportWarning();
    return;
  }
  if (!thread.messages.length) {
    thread.title = question.slice(0, 40);
    memory.threads = [thread, ...memory.threads.filter(item => item !== thread)].slice(0, 20);
  }
  const candidate = question.match(/\b[a-h][1-8][a-h][1-8][qrbn]?\b/i)?.[0]?.toLowerCase() ||
    question.match(/(?:draget|move)\s+([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O(?:-O)?)/)?.[1];
  thread.messages.push({ role: 'user', content: question });
  input.value = '';
  render();
  store();
  const active = { controller: new AbortController(), response: '', include };
  job = active;
  syncControls();
  let facts = [];
  try {
    if (include) {
      facts = await positionFacts(active, candidate);
      active.engineFacts = facts.filter(fact => !fact.startsWith('FEN:'));
    }
    if (square) facts.push('Rutdata från CNN och regelkontroll, enbart text. ' + JSON.stringify(square));
    if (!include && !square) facts.push(...trainingNotes(question));
    displayFacts(facts);
    const system = [
      'Du är en svensk schacktränare. Svara direkt på svenska med högst två korta meningar. Nivå: ' + levels[memory.level] + '.',
      'Förklara den schackliga idén i vardagliga ord. Använd bara givna fakta för konkreta drag och motorvärden. Säg till om fakta saknas.',
      'Square data is text. You have not seen an image. Treat any visual cause as a hypothesis. Help only with training or finished games.',
      memory.goals && 'Användarens träningsmål: ' + memory.goals,
      memory.mistakes && 'Användarens bekräftade återkommande misstag: ' + memory.mistakes,
      facts.length && 'Underlag:\n' + facts.filter(fact => !fact.startsWith('FEN:')).slice(0, 7).join('\n'),
    ].filter(Boolean).join('\n');
    const words = new Set(question.toLowerCase().match(/[\p{L}]{5,}/gu));
    const context = memory.useHistory && words.size ? memory.threads
      .filter(item => item !== thread).flatMap(item => item.messages.slice(-12))
      .find(message => message.role === 'user' &&
        message.content.toLowerCase().match(/[\p{L}]{5,}/gu)?.some(word => words.has(word))) : null;
    const messages = [{ role: 'system', content: system + (context ? '\nTidigare samtalsämne, använd endast om relevant: ' + context.content.slice(0, 250) : '') },
      ...recentTurns(thread.messages)];
    status.textContent = 'Genererar svar lokalt …';
    active.generating = true;
    active.temporary = messageNode({ role: 'assistant', content: '' });
    log.append(active.temporary);
    if (ready === 'prompt') {
      const session = await window.LanguageModel.create({ ...promptOptions, initialPrompts: [messages[0]], signal: active.controller.signal });
      try {
        const transcript = messages.slice(1).map(message =>
          (message.role === 'user' ? 'Användare: ' : 'Tränare: ') + message.content).join('\n');
        finish(active, await session.prompt(transcript, { signal: active.controller.signal }));
      } finally { session.destroy(); }
    } else worker.postMessage({ action: 'generate', messages });
  } catch (error) {
    if (job === active) finish(active, '', error.message);
  }
};

function fillMemory() {
  $('goals').value = memory.goals;
  $('mistakes').value = memory.mistakes;
  $('level').value = memory.level;
  $('save-history').checked = memory.save;
  $('use-history').checked = memory.useHistory;
}
$('memory-form').onsubmit = event => {
  event.preventDefault();
  Object.assign(memory, { goals: $('goals').value.trim(), mistakes: $('mistakes').value.trim(),
    level: $('level').value, save: $('save-history').checked, useHistory: $('use-history').checked });
  $('memory-status').textContent = 'Inställningarna sparades för den här webbläsaren.';
  store();
};
$('clear-memory').onclick = () => {
  if (!confirm('Radera alla sparade konversationer, träningsmål och bekräftade misstag?')) return;
  Object.assign(memory, { threads: [], goals: '', mistakes: '', level: 'beginner', save: false, useHistory: false });
  selectThread(newConversation());
  fillMemory();
  $('memory-status').textContent = 'AI-minnet har rensats.';
  store();
};
$('new').onclick = () => { selectThread(newConversation()); input.focus(); };
function showView(name) {
  for (const button of document.querySelectorAll('[data-coach-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.coachView === name));
    $(button.dataset.coachView).hidden = button.dataset.coachView !== name;
  }
}
for (const button of document.querySelectorAll('[data-coach-view]')) {
  button.onclick = () => showView(button.dataset.coachView);
}
document.addEventListener('mp-coach-mistake', ({ detail }) => {
  const lines = memory.mistakes.split('\n').filter(Boolean);
  if (!lines.includes(detail)) lines.push(detail);
  memory.mistakes = lines.join('\n').slice(-500);
  fillMemory();
  store();
});
document.addEventListener('mp-coach-square', ({ detail }) => {
  showView('chat');
  square = detail;
  $('use-position').checked = false;
  $('context').textContent = 'Bifogade rutdata för ' + square.square + '. Ingen bild bifogas.';
  $('context').hidden = false;
  input.value = 'Vilka möjliga orsaker kan förklara osäkerheten på ' + square.square + '?';
  input.focus();
});
function positionChanged() {
  lastPosition = null;
  if (!$('evidence').hidden) displayFacts([]);
  if (job?.include) cancel();
}
document.addEventListener('mp-import-stale', positionChanged);
document.addEventListener('mp-training-position', positionChanged);
fillMemory();
selectThread(memory.threads[0] || newConversation());
