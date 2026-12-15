(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const fen = $('analysis-fen'), board = $('analysis-board'), moveStatus = $('training-move-status');
  const side = $('session-side'), fallback = $('session-fallback');
  const promotion = $('promotion-controls');
  const starts = document.querySelectorAll('[data-session-start]');
  const modes = document.querySelectorAll('[data-session-mode]');
  const sources = { board: 'Eget träningsbräde', fen: 'Manuellt angiven FEN', import: 'Fryst, granskad import från skärmläsningen',
    notation: 'Granskad FEN-import', pgn: 'Granskad PGN-import' };
  let opening = false;
  let source = 'board';
  let game, gameFen, selected, pendingMove, lastMove, session;
  let readerState;
  const color = value => value === 'w' ? 'Vit' : 'Svart';
  const position = () => window.PositionRules.readAnalysis(fen.value);
  const tileAt = square => board.querySelector('[data-square="' + square + '"]');

  function showMarks() {
    for (const tile of board.children) {
      tile.removeAttribute('aria-pressed');
      delete tile.dataset.target;
      tile.toggleAttribute('data-last-move', Boolean(lastMove &&
        (tile.dataset.square === lastMove.from || tile.dataset.square === lastMove.to)));
    }
    if (!selected || !game) return;
    tileAt(selected)?.setAttribute('aria-pressed', 'true');
    for (const move of game.moves({ square: selected, verbose: true })) {
      tileAt(move.to).dataset.target = game.get(move.to) ? 'capture' : 'empty';
    }
  }

  function clearSelection() {
    selected = pendingMove = null;
    promotion.hidden = true;
    showMarks();
  }
  function play(move) {
    try {
      const made = game.move(move);
      lastMove = made;
      gameFen = game.fen({ forceEnpassantSquare: true });
      window.loadTrainingFen(gameFen, { source: 'board', played: true });
      moveStatus.textContent = made.san + ' spelades. ' + color(game.turn()) + ' vid draget.';
      board.querySelector('[data-square="' + made.to + '"]')?.focus();
    } catch {
      moveStatus.textContent = 'Draget är olagligt. Välj en annan målruta.';
    }
  }
  board.addEventListener('click', event => {
    const tile = event.target.closest('[data-square]');
    if (!tile) return;
    const square = tile.dataset.square;
    try {
      if (!game || gameFen !== fen.value.trim()) { game = position(); gameFen = fen.value.trim(); }
    } catch { clearSelection(); return; }
    if (game.get(square)?.color === game.turn()) {
      const deselect = selected === square;
      clearSelection();
      if (deselect) { moveStatus.textContent = ''; return; }
      selected = square;
      showMarks();
      moveStatus.textContent = square + ' vald. Välj en målruta.';
      return;
    }
    if (!selected) {
      moveStatus.textContent = 'Välj en pjäs för sidan som är vid draget.';
      return;
    }
    const move = { from: selected, to: square };
    if (game.moves({ square: selected, verbose: true }).some(candidate => candidate.to === square && candidate.promotion)) {
      pendingMove = move;
      promotion.hidden = false;
      $('training-promotion').focus();
      return;
    }
    play(move);
  });
  board.addEventListener('keydown', event => {
    if (event.key === 'Escape') { clearSelection(); moveStatus.textContent = ''; }
  });
  document.addEventListener('mp-training-board-redrawn', showMarks);
  $('confirm-promotion').addEventListener('click', () => {
    if (pendingMove) play({ ...pendingMove, promotion: $('training-promotion').value });
  });

  function showWindowStatus(message) {
    for (const status of document.querySelectorAll('[data-window-status]')) {
      status.hidden = !message;
      status.textContent = message;
    }
  }

  function syncSessionControls() {
    side.disabled = opening || Boolean(session);
    for (const mode of modes) mode.disabled = side.disabled;
    for (const start of starts) {
      start.textContent = session ? 'Visa analyssession' : 'Starta analyssession';
    }
    window.refreshTrainingEngineButtons();
    document.dispatchEvent(new Event('mp-session-state'));
  }

  function end() {
    const current = session;
    if (!current) return;
    session = null;
    current.request?.abort();
    clearInterval(current.monitor);
    current.popup?.close();
    fallback.replaceChildren();
    fallback.hidden = true;
    $('reader-session-progress').hidden = true;
    showWindowStatus('Analyssessionen är avslutad.');
    syncSessionControls();
  }

  function update() {
    const current = session;
    if (!current) return;
    const stale = source === 'import' ? window.trainingImportWarning() : '';
    const stateKey = JSON.stringify([current.waiting, current.paused, source, fen.value.trim().replace(/\s+/g, ' '), stale]);
    if (current.stateKey === stateKey) return;
    current.stateKey = stateKey;
    current.request?.abort();
    const request = new AbortController();
    current.request = request;
    const find = field => current.panel.querySelector('[data-session-' + field + ']');
    const showProgress = (text, state) => {
      find('status').textContent = text;
      find('status').dataset.state = state;
      const readerProgress = $('reader-session-progress');
      readerProgress.hidden = false;
      readerProgress.dataset.state = state;
      readerProgress.textContent = text + (current.waiting ? '' : ' ' + find('source').textContent);
    };
    find('result').hidden = true;
    for (const field of ['best', 'score', 'alternatives', 'pv']) find(field).replaceChildren();
    find('meter').value = 0;
    find('fen').textContent = 'Ingen giltig ställning.';
    find('hint').textContent = 'Ledtråden visas när analysen är klar.';
    find('summary').textContent = 'Du spelar ' + color(current.side).toLowerCase() + '.';
    if (current.waiting) {
      find('source').textContent = 'Positionskälla: väntar på granskad import.';
      find('connection').textContent = 'Ingen automatisk anslutning till en extern analysflik.';
      find('fen').textContent = 'Ingen ställning har överförts.';
      showProgress(current.paused ? 'Pausad.' : 'Väntar på en granskad ställning.', 'waiting');
      return;
    }
    find('source').textContent = 'Positionskälla: ' + sources[source] + '.' +
      (source === 'import' ? ' Gäller senaste överföringen.' : '');
    find('connection').textContent = source === 'board' || source === 'fen'
      ? 'Lokal anslutning till träningsbrädet.'
      : 'Manuell överföring. Nästa externa ställning behöver godkännas.';
    let chess;
    try { chess = position(); }
    catch (error) {
      showProgress('Ogiltig ställning. ' + error.message, 'error');
      return;
    }
    const exactFen = chess.fen({ forceEnpassantSquare: true });
    find('fen').textContent = exactFen;
    find('summary').textContent = 'Du spelar ' + color(current.side).toLowerCase() + '. ' + color(chess.turn()) + ' vid draget.';
    if (stale) {
      showProgress('Pausad. ' + stale, 'waiting');
      return;
    }
    if (current.paused || chess.isGameOver()) {
      showProgress(current.paused ? 'Pausad.' : chess.isCheckmate() ? 'Schackmatt.' : chess.isStalemate() ? 'Patt.' : 'Remi enligt ställningen.', 'waiting');
      return;
    }
    const render = result => {
      if (request.signal.aborted) return;
      const moveFor = uci => {
        const copy = new window.Chess(exactFen);
        return copy.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      };
      const best = moveFor(result.bestmove);
      const line = result.variations.find(candidate => candidate.pv[0] === result.bestmove);
      if (!line) throw new Error('Stockfish gav ingen värdering för bästa draget.');
      const score = line.score * (chess.turn() === 'w' ? 1 : -1);
      const value = line.scoreType === 'mate' ? Math.sign(score) * 6 : score / 100;
      find('best').textContent = best.san + ' (' + best.from + ' → ' + best.to + ')';
      find('score').textContent = line.scoreType === 'mate'
        ? 'Matt om ' + Math.abs(score) + ' drag för ' + (score > 0 ? 'vit' : 'svart')
        : (value > 0 ? '+' : '') + value.toFixed(2) + ' ur vits perspektiv';
      find('meter').value = Math.max(-6, Math.min(6, value));
      const alternatives = find('alternatives');
      alternatives.replaceChildren(...result.variations.filter(candidate => candidate.pv[0] !== result.bestmove).slice(0, 3).map(candidate => {
        const item = alternatives.ownerDocument.createElement('li');
        const move = moveFor(candidate.pv[0]);
        item.textContent = move.san + ' (' + move.from + ' → ' + move.to + ')';
        return item;
      }));
      if (!alternatives.children.length) {
        const item = alternatives.ownerDocument.createElement('li');
        item.textContent = 'Inga andra drag returnerades.';
        alternatives.append(item);
      }
      const replay = new window.Chess(exactFen);
      find('pv').textContent = line.pv.slice(0, 10).map((uci, index) => {
        const [,,,,, number] = replay.fen().split(' ');
        const prefix = replay.turn() === 'w' ? number + '. ' : index === 0 ? number + '… ' : '';
        return prefix + replay.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
      }).join(' ');
      find('hint').textContent = 'Titta på pjäsen på ' + best.from + ' och vilka rutor den kan nå.';
      showProgress('Analys klar · djup ' + line.depth, 'ready');
      find('result').hidden = false;
    };
    if (current.cached?.fen === exactFen) {
      render(current.cached.result);
      return;
    }
    showProgress('Analyserar ställningen …', 'running');
    window.StockfishEngine.analyze(exactFen, { depth: 14, multiPv: 4, signal: request.signal }).then(result => {
      render(result);
      if (!request.signal.aborted) current.cached = { fen: exactFen, result };
    }).catch(error => {
      if (!request.signal.aborted) {
        current.stateKey = null;
        showProgress('Analysen misslyckades. ' + error.message, 'error');
      }
    });
  }

  function showReaderState() {
    if (!session) return;
    const { model, reading, mode, verification, review } = readerState || {};
    session.panel.querySelector('[data-session-reader]').textContent = [
      model, reading, mode, verification, review
    ].filter(Boolean).join(' · ');
  }

  async function openPanel(display, player, fromReader, waitForImport) {
    let popup = null, pip = false, reason = '';
    if (display === 'pip') {
      if (!window.isSecureContext) reason = 'Bild-i-bild kräver en säker webbläsarkontext.';
      else if (!window.documentPictureInPicture?.requestWindow) {
        reason = 'Document Picture-in-Picture är inte tillgängligt i den här webbläsarkontexten.';
      } else {
        try {
          popup = await window.documentPictureInPicture.requestWindow({ width: 320, height: 600 });
          pip = true;
        } catch (error) {
          reason = 'Bild-i-bild kunde inte öppnas (' + error.name + '). ' + error.message;
        }
      }
    }
    if (display === 'popup') {
      popup = window.open('', '_blank', 'popup,width=320,height=600,resizable=yes,scrollbars=yes');
    }
    let mount = fallback;
    if (popup) {
      const doc = popup.document;
      doc.documentElement.lang = 'sv';
      doc.title = 'Manipulated Pawns · Analyssession';
      const css = doc.createElement('link'), viewport = doc.createElement('meta');
      viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1';
      css.rel = 'stylesheet'; css.href = document.querySelector('link[rel="stylesheet"]').href;
      doc.head.append(viewport, css);
      doc.body.className = 'session-window';
      mount = doc.body;
    } else {
      $(fromReader ? 'reader-session-slot' : 'training-session-slot').append(fallback);
      fallback.hidden = false;
    }
    mount.replaceChildren($('session-panel-template').content.cloneNode(true));
    const panel = mount.firstElementChild;
    const current = { side: player, panel, popup, paused: false, waiting: fromReader || waitForImport };
    session = current;
    const modeLabel = pip ? 'Bild-i-bild (flytande)' : popup ? 'Vanlig popup (sidofönster)' : 'Integrerad panel';
    if (display === 'popup' && !popup) reason = 'Webbläsaren blockerade popupfönstret.';
    panel.querySelector('[data-session-mode-label]').textContent = 'Fönsterläge: ' + modeLabel + '.';
    showWindowStatus([reason, 'Fönsterläge: ' + modeLabel + '.'].filter(Boolean).join(' '));
    panel.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-session-coach')) { window.openChessCoach(); window.focus(); }
      if (button.hasAttribute('data-session-end')) end();
      if (button.hasAttribute('data-session-pause') && session) {
        session.paused = !session.paused;
        button.textContent = session.paused ? 'Återuppta' : 'Pausa';
        update();
      }
      if (button.dataset.sessionTab) {
        for (const tab of panel.querySelectorAll('[data-session-tab]')) tab.setAttribute('aria-pressed', String(tab === button));
        for (const view of panel.querySelectorAll('[data-session-view]')) view.hidden = view.dataset.sessionView !== button.dataset.sessionTab;
      }
    });
    if (popup) {
      popup.addEventListener('pagehide', () => { if (session === current) end(); }, { once: true });
      current.monitor = setInterval(() => { if (popup.closed && session === current) end(); }, 400);
    }
    showReaderState();
    update();
    if (!popup) panel.querySelector('h2').focus();
  }
  async function startSession(fromReader, focusExisting = true, waitForImport = false) {
    if (opening || [...starts].every(start => start.disabled)) return false;
    if (session?.popup?.closed) end();
    if (session) {
      if (focusExisting && session.popup) session.popup.focus();
      else if (focusExisting) { session.panel.scrollIntoView({ block: 'start' }); session.panel.querySelector('h2').focus(); }
      return true;
    }
    const readerSide = document.querySelector('input[name="player-side"]:checked');
    const player = fromReader ? { white: 'w', black: 'b' }[readerSide?.value] : side.value;
    if (!player) {
      showWindowStatus('Välj vit eller svart innan du startar sessionen.');
      (fromReader ? document.querySelector('input[name="player-side"]') : side).focus();
      return false;
    }
    if (fromReader && !$('fairplay-confirm').checked) {
      showWindowStatus('Bekräfta träningsanvändningen innan du startar sessionen.');
      $('fairplay-confirm').focus();
      return false;
    }
    const display = $(fromReader ? 'reader-session-mode' : 'session-mode').value;
    opening = true;
    side.disabled = true;
    for (const mode of modes) mode.disabled = true;
    try { await openPanel(display, player, fromReader, waitForImport); }
    catch (error) {
      showWindowStatus('Analyssessionen kunde inte öppnas. ' + error.message);
    }
    finally {
      opening = false;
      syncSessionControls();
    }
    return Boolean(session);
  }
  for (const start of starts) start.addEventListener('click', () => startSession(start.id === 'start-reader-session'));
  document.addEventListener('mp-route', event => {
    if (session?.popup || !session) return;
    if (event.detail === 'reader') $('reader-session-slot').append(fallback);
    if (event.detail === 'training') $('training-session-slot').append(fallback);
  });
  document.addEventListener('mp-training-position', event => {
    source = event.detail.source;
    if (session) session.waiting = false;
    if (!event.detail.played) { game = null; lastMove = null; }
    clearSelection();
    moveStatus.textContent = '';
    update();
  });
  document.addEventListener('mp-reader-state', event => {
    readerState = event.detail;
    showReaderState();
  });
  document.addEventListener('mp-import-stale', update);
  window.addEventListener('pagehide', end);
  window.trainingSession = {
    get active() { return Boolean(session); },
    get positionSource() { return sources[source]; },
    pause() {
      if (!session || session.paused) return false;
      session.paused = true;
      session.panel.querySelector('[data-session-pause]').textContent = 'Återuppta';
      update();
      return true;
    },
    startFromReader: () => startSession(true, false),
    startImport: () => startSession(false, false, true)
  };
}());
