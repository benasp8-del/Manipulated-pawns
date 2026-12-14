(function (global) {
  'use strict';

  const engineUrl = new URL('./vendor/stockfish/stockfish-19-lite-single.js', global.location.href);
  let worker = null, readyPromise = null, activeJob = null, engineName = 'Stockfish.js';

  function parseInfo(line) {
    const depth = line.match(/\bdepth\s+(\d+)/), multipv = line.match(/\bmultipv\s+(\d+)/);
    const score = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/), pv = line.match(/\bpv\s+(.+)$/);
    if (!depth || !score || !pv) return null;
    return { depth: Number(depth[1]), multipv: multipv ? Number(multipv[1]) : 1, scoreType: score[1], score: Number(score[2]), pv: pv[1].trim().split(/\s+/) };
  }
  function onMessage(event) {
    const line = String(event.data || '').trim();
    const name = line.match(/^id name\s+(.+)$/i);
    if (name) engineName = name[1];
    if (line === 'uciok') worker.postMessage('isready');
    if (line === 'readyok' && readyPromise) { const resolve = readyPromise.resolve; readyPromise = null; resolve(engineName); }
    if (activeJob && line.startsWith('info ')) {
      const info = parseInfo(line);
      if (info) activeJob.lines.set(info.multipv, info);
    }
    if (activeJob && line.startsWith('bestmove ')) {
      const job = activeJob; activeJob = null;
      const variations = [...job.lines.values()].sort((a, b) => a.multipv - b.multipv);
      job.finish(null, { engineName, bestmove: line.split(/\s+/)[1], variations, depth: variations.reduce((best, item) => Math.max(best, item.depth), 0) });
    }
  }
  function ensureEngine() {
    if (readyPromise) return readyPromise.promise;
    if (worker) return Promise.resolve(engineName);
    if (typeof global.Worker !== 'function') return Promise.reject(new Error('Web Workers stöds inte i den här webbläsaren.'));
    worker = new Worker(engineUrl, { name: 'Manipulated Pawns — Stockfish' });
    worker.onmessage = onMessage;
    const promise = new Promise((resolve, reject) => {
      const timeout = global.setTimeout(() => failEngine(new Error('Stockfish svarade inte på UCI-starten.')), 45000);
      readyPromise = {
        resolve: value => { global.clearTimeout(timeout); resolve(value); },
        reject: error => { global.clearTimeout(timeout); reject(error); },
      };
    });
    readyPromise.promise = promise;
    worker.onerror = event => failEngine(new Error(event.message || 'Stockfish-workern slutade svara.'));
    worker.postMessage('uci');
    return promise;
  }
  async function analyze(fen, options = {}) {
    let position;
    try { position = global.PositionRules.readAnalysis(fen); }
    catch (error) { throw new Error('Ogiltig FEN skickades inte till Stockfish: ' + error.message); }
    const pieces = position.board().flat().filter(Boolean), kings = { w: 0, b: 0 };
    pieces.filter(piece => piece.type === 'k').forEach(piece => kings[piece.color]++);
    if (pieces.length > 32) throw new Error('Ogiltig position skickades inte till Stockfish: högst 32 pjäser får finnas på brädet.');
    if (kings.w !== 1 || kings.b !== 1) throw new Error('Ogiltig position skickades inte till Stockfish: exakt en kung per färg krävs.');
    const { signal } = options;
    signal?.throwIfAborted();
    await ensureEngine();
    while (activeJob?.cancelled) await activeJob.drained;
    signal?.throwIfAborted();
    if (!worker) throw new Error('Stockfish stannade. Starta analysen igen.');
    if (activeJob) throw new Error('En analys pågår redan.');
    const depth = Math.max(8, Math.min(20, Number(options.depth) || 14));
    const multiPv = Math.max(1, Math.min(4, Number(options.multiPv) || 3));
    return new Promise((resolve, reject) => {
      let drain;
      const job = {
        lines: new Map(),
        drained: new Promise(done => { drain = done; }),
        finish(error, result) {
          signal?.removeEventListener('abort', abort);
          global.clearTimeout(job.stopTimeout);
          drain();
          if (error) reject(error);
          else resolve(result);
        },
      };
      function abort() {
        job.cancelled = true;
        reject(signal.reason);
        worker.postMessage('stop');
        job.stopTimeout = global.setTimeout(() => failEngine(new Error('Stockfish svarade inte på stoppkommandot.')), 5000);
      }
      activeJob = job;
      signal?.addEventListener('abort', abort, { once: true });
      worker.postMessage('setoption name MultiPV value ' + multiPv);
      worker.postMessage('position fen ' + fen);
      worker.postMessage('go depth ' + depth);
    });
  }
  function failEngine(error) {
    const job = activeJob, pending = readyPromise;
    activeJob = null; readyPromise = null;
    if (worker) worker.terminate();
    worker = null;
    job?.finish(error);
    pending?.reject(error);
  }
  function terminate() { failEngine(new Error('Analysen avbröts.')); }
  global.StockfishEngine = { analyze, terminate, get name() { return engineName; } };

  const fenInput = document.getElementById('analysis-fen');
  if (!fenInput) return;
  const boardEl = document.getElementById('analysis-board'), output = document.getElementById('analysis-output'), status = document.getElementById('analysis-status'), version = document.getElementById('engine-version'), runButton = document.getElementById('run-stockfish'), startButton = document.getElementById('load-start-position');
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const pieceAssets = new URL('./ml-prototype/assets/pieces/cburnett/', global.location.href);
  const assetVersion = new URL(import.meta.url).search;
  const assetsStatus = document.getElementById('training-assets-status');
  let flipped = false;
  const PIECES_SV = { p: 'bonde', n: 'springare', b: 'löpare', r: 'torn', q: 'dam', k: 'kung' };
  function node(tag, className, text) { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; }
  function setStatus(text, kind = 'info') { status.textContent = text; status.dataset.kind = kind; }
  function readPosition(fen = fenInput.value.trim()) { return global.PositionRules.readAnalysis(fen); }
  function renderBoard(game) {
    boardEl.replaceChildren();
    assetsStatus.hidden = true;
    const cells = game.board().flatMap((row, r) => row.map((piece, c) =>
      ({ piece, coordinate: 'abcdefgh'[c] + (8-r), light: (r+c)%2 === 0 })));
    if (flipped) cells.reverse();
    for (const [index, { piece, coordinate, light }] of cells.entries()) {
      const square = node('button', 'analysis-square ' + (light ? 'light' : 'dark'));
      square.type = 'button';
      square.dataset.square = coordinate;
      square.setAttribute('aria-label', square.dataset.square + ', ' + (piece ? PIECES_SV[piece.type] + (piece.color === 'w' ? ' vit' : ' svart') : 'tom ruta'));
      if (piece) {
        const image = node('img');
        const url = new URL('Chess_' + piece.type + (piece.color === 'w' ? 'l' : 'd') + 't45.svg', pieceAssets);
        url.search = assetVersion;
        image.alt = '';
        image.draggable = false;
        image.addEventListener('error', () => {
          if (!image.isConnected) return;
          assetsStatus.hidden = false;
          assetsStatus.textContent = 'Kunde inte ladda pjäsbilden för ' + square.getAttribute('aria-label') + ' (' + url.pathname.split('/').pop() + ').';
        }, { once: true });
        image.src = url.href;
        square.append(image);
      }
      if (index % 8 === 0) {
        const rank = node('span', 'analysis-coordinate analysis-rank', coordinate[1]);
        rank.setAttribute('aria-hidden', 'true');
        square.append(rank);
      }
      if (index >= 56) {
        const file = node('span', 'analysis-coordinate analysis-file', coordinate[0]);
        file.setAttribute('aria-hidden', 'true');
        square.append(file);
      }
      boardEl.append(square);
    }
  }
  document.getElementById('flip-analysis-board').addEventListener('click', () => {
    flipped = !flipped;
    if (positionValid) renderBoard(readPosition());
    document.dispatchEvent(new Event('mp-training-board-redrawn'));
  });
  function clearOutput(message = 'Analysresultat visas här.') { output.replaceChildren(node('h3', 'analysis-subtitle', 'Motorresultat'), node('p', 'analysis-placeholder', message)); }
  function scoreForWhite(item, turn) { return item.scoreType === 'cp' ? (turn === 'w' ? item.score : -item.score) : (turn === 'w' ? item.score : -item.score); }
  function formatScore(item, turn) {
    const score = scoreForWhite(item, turn);
    if (item.scoreType === 'mate') {
      const side = score > 0 ? 'vit' : 'svart';
      return score === 0 ? 'Matt i ställningen' : 'Matt om ' + Math.abs(score) + ' drag för ' + side;
    }
    const pawns = score / 100;
    if (Math.abs(pawns) < .05) return '≈ 0.00 · jämnt';
    return (pawns > 0 ? '+' : '−') + Math.abs(pawns).toFixed(2) + ' · för ' + (pawns > 0 ? 'vit' : 'svart');
  }
  function sanLine(fen, uciMoves, maxPlies = 10) {
    const game = new global.Chess(fen), tokens = [], motifs = [];
    const startParts = fen.split(/\s+/), firstMoveNumber = Number(startParts[5]) || 1;
    for (const [ply, uci] of uciMoves.slice(0, maxPlies).entries()) {
      const match = uci.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
      if (!match) break;
      const mover = game.turn(), moveNumber = firstMoveNumber + Math.floor((ply + (startParts[1] === 'b' ? 1 : 0)) / 2);
      let move;
      try { move = game.move({ from: match[1], to: match[2], promotion: match[3] }); } catch (error) { break; }
      if (!move) break;
      tokens.push((mover === 'w' ? moveNumber + '. ' : (ply === 0 ? moveNumber + '... ' : '') ) + move.san);
      if (ply < 6) {
        if (move.captured) motifs.push('I huvudvarianten slår ' + (mover === 'w' ? 'vit' : 'svart') + ' en ' + PIECES_SV[move.captured] + ' på ' + move.to + '.');
        if (move.promotion) motifs.push((mover === 'w' ? 'Vit' : 'Svart') + ' promoverar bonden till ' + PIECES_SV[move.promotion] + '.');
        if (game.isCheckmate()) motifs.push('Huvudvarianten slutar i matt.');
        else if (game.isCheck()) motifs.push((game.turn() === 'w' ? 'Vit' : 'Svart') + ' står i schack efter ' + move.san + '.');
        if (move.flags.includes('k') || move.flags.includes('q')) motifs.push((mover === 'w' ? 'Vit' : 'Svart') + ' rockerar i huvudvarianten.');
      }
    }
    return { text: tokens.join(' '), motifs: [...new Set(motifs)] };
  }
  function appendResult(fen, result) {
    const game = new global.Chess(fen), turn = game.turn(), variations = result.variations;
    const best = variations.find(line => line.multipv === 1) || variations[0];
    if (!best || !result.bestmove || result.bestmove === '(none)' || result.bestmove === '0000') throw new Error('Stockfish returnerade ingen laglig bästa draglinje.');
    const bestMove = sanLine(fen, [result.bestmove]).text;
    if (!bestMove) throw new Error('Stockfish returnerade ett drag som chess.js inte kunde validera.');
    const bestLine = sanLine(fen, best.pv);
    const heading = node('h3', 'analysis-subtitle', 'Motorresultat');
    const card = node('section', 'analysis-result-card');
    card.append(node('h4', 'analysis-depth', result.engineName + ' · djup ' + result.depth));
    card.append(node('div', 'analysis-best', 'Bästa drag: ' + bestMove));
    card.append(node('p', 'analysis-evaluation', 'Utvärdering: ' + formatScore(best, turn)));
    const explanationList = node('ul', 'analysis-explanations');
    explanationList.append(node('li', '', result.engineName + ' rankar ' + bestMove + ' först vid djup ' + result.depth + '.'));
    const second = variations.find(line => line.multipv === 2);
    if (second && best.scoreType === 'cp' && second.scoreType === 'cp') {
      const lossCp = best.score - second.score;
      if (lossCp > 0) explanationList.append(node('li', '', 'Stockfish bedömer alternativ 2 som cirka ' + (lossCp / 100).toFixed(2) + ' bonde sämre än bästa draget.'));
    }
    const tacticalFacts = sanLine(fen, [result.bestmove]).motifs;
    tacticalFacts.forEach(fact => explanationList.append(node('li', '', fact)));
    if (best.scoreType === 'mate') explanationList.append(node('li', '', 'Motorn rapporterar en mattvärdering: ' + formatScore(best, turn) + '.'));
    card.append(explanationList);
    const pvCard = node('section', 'analysis-result-card');
    pvCard.append(node('h4', '', 'Ställningen utvecklas så här enligt huvudvarianten'));
    pvCard.append(node('p', 'analysis-pv', bestLine.text || 'Ingen fortsättning returnerades.'));
    if (bestLine.motifs.length) {
      pvCard.append(node('h4', '', 'Hot och möjligheter i den visade linjen'));
      const facts = node('ul', 'analysis-explanations');
      bestLine.motifs.forEach(fact => facts.append(node('li', '', fact)));
      pvCard.append(facts);
    } else pvCard.append(node('p', 'analysis-empty', 'Ingen schack, inget slag eller någon promotion visas i de första sex halvdragen i just den här huvudvarianten.'));
    const alternatives = node('section', 'analysis-result-card');
    alternatives.append(node('h4', '', 'Alternativa drag från Stockfish'));
    const lines = node('ol', 'analysis-lines');
    for (const line of variations.filter(item => item.multipv > 1)) {
      const moveLine = sanLine(fen, line.pv.slice(0, 1)).text || line.pv[0] || 'Okänt drag';
      const san = moveLine.replace(/^\d+\.\.\.\s+|^\d+\.\s+/, '');
      lines.append(node('li', '', san + ' — ' + formatScore(line, turn)));
    }
    if (lines.children.length) alternatives.append(lines);
    else alternatives.append(node('p', 'analysis-empty', 'Motorn returnerade inga alternativa drag.'));
    output.replaceChildren(heading, card, pvCard, alternatives);
  }
  function previewPosition() {
    try { renderBoard(readPosition()); setStatus('FEN godkänd av chess.js. Redo för lokal Stockfish-analys.'); return true; }
    catch (error) { boardEl.replaceChildren(); setStatus('Ogiltig FEN: ' + error.message, 'error'); return false; }
  }
  let positionRevision = 0, analyzing = false, positionValid = false, request, staleImport = '';
  function updateButtons() {
    runButton.disabled = analyzing || !positionValid || Boolean(staleImport) || Boolean(global.trainingSession?.active);
    for (const button of document.querySelectorAll('[data-session-start]')) button.disabled = analyzing;
  }
  global.refreshTrainingEngineButtons = updateButtons;
  function updatePosition({ source = 'fen', played = false } = {}) {
    staleImport = '';
    request?.abort();
    positionRevision++;
    positionValid = previewPosition();
    version.textContent = global.StockfishEngine.name;
    clearOutput();
    updateButtons();
    document.dispatchEvent(new CustomEvent('mp-training-position', { detail: { source, played } }));
  }
  global.trainingImportWarning = () => staleImport;
  global.invalidateTrainingImport = reason => {
    staleImport = reason;
    positionRevision++;
    request?.abort();
    clearOutput(reason);
    setStatus(reason, 'warning');
    updateButtons();
    document.dispatchEvent(new Event('mp-import-stale'));
  };
  global.loadTrainingFen = (fen, { source = 'import', played = false } = {}) => {
    readPosition(fen);
    fenInput.value = fen;
    updatePosition({ source, played });
    if (source === 'import') setStatus('Granskad träningsställning överförd.', 'success');
  };
  startButton.addEventListener('click', () => { fenInput.value = START_FEN; updatePosition({ source: 'board' }); });
  fenInput.addEventListener('input', () => updatePosition());
  runButton.addEventListener('click', async () => {
    if (analyzing || staleImport || global.trainingSession?.active) return;
    const revision = positionRevision, fen = fenInput.value.trim().replace(/\s+/g, ' ');
    let game;
    try { game = readPosition(fen); }
    catch (error) { setStatus('Ogiltig FEN: ' + error.message, 'error'); return; }
    if (game.isCheckmate()) {
      const matedSide = game.turn() === 'w' ? 'vit' : 'svart';
      version.textContent = 'Avslutad ställning';
      setStatus('Ställningen är matt för ' + matedSide + '.', 'success');
      clearOutput('Ställningen är redan matt. Det finns inget lagligt drag att analysera.');
      return;
    }
    if (game.isStalemate()) {
      version.textContent = 'Avslutad ställning';
      setStatus('Ställningen är patt.', 'success');
      clearOutput('Ställningen är patt. Det finns inget lagligt drag att analysera.');
      return;
    }
    analyzing = true; updateButtons(); version.textContent = 'Stockfish startar…';
    request = new AbortController();
    setStatus('Laddar och startar den lokala WebAssembly-motorn. Första starten hämtar cirka 1,8 MB från projektmappen.');
    clearOutput('Analyserar ställningen…');
    try {
      const result = await global.StockfishEngine.analyze(fen, { depth: 14, multiPv: 3, signal: request.signal });
      if (revision !== positionRevision) return;
      version.textContent = result.engineName; setStatus('Analys klar. UCI-bästa drag: ' + result.bestmove + '. Resultaten kommer från Stockfish.', 'success');
      appendResult(fen, result);
    } catch (error) {
      if (revision !== positionRevision) return;
      version.textContent = 'Motorfel'; setStatus('Kunde inte analysera: ' + error.message, 'error'); clearOutput('Kontrollera att vendor/stockfish-filerna finns och att sidan körs via localhost eller HTTPS.');
    } finally { request = null; analyzing = false; updateButtons(); }
  });
  updatePosition({ source: 'board' });
}(window));
