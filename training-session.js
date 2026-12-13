(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const fen = $('analysis-fen'), board = $('analysis-board'), moveStatus = $('training-move-status');
  const side = $('session-side'), start = $('start-training-session'), fallback = $('session-fallback');
  const promotion = $('promotion-controls');
  const mode = $('session-mode'), windowStatus = $('session-window-status');
  let opening = false;
  let game, gameFen, selected, pendingMove, lastMove, session;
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
      gameFen = game.fen();
      window.loadTrainingFen(gameFen, { played: true });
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

  function end() {
    const current = session;
    if (!current) return;
    session = null;
    current.request?.abort();
    clearInterval(current.monitor);
    current.popup?.close();
    fallback.replaceChildren();
    fallback.hidden = true;
    side.disabled = false;
    mode.disabled = false;
    start.textContent = 'Starta analyssession';
    windowStatus.textContent = 'Analyssessionen är avslutad.';
    window.refreshTrainingEngineButtons();
  }

  function update() {
    const current = session;
    if (!current) return;
    current.request?.abort();
    const request = new AbortController();
    current.request = request;
    const find = field => current.panel.querySelector('[data-session-' + field + ']');
    find('result').hidden = true;
    find('fen').textContent = 'Ingen giltig ställning.';
    find('hint').textContent = 'Ledtråden visas när analysen är klar.';
    let chess;
    try { chess = position(); }
    catch (error) {
      find('summary').textContent = 'Du spelar ' + color(current.side).toLowerCase() + '.';
      find('status').textContent = 'Ogiltig ställning. ' + error.message;
      return;
    }
    const exactFen = chess.fen({ forceEnpassantSquare: true });
    find('fen').textContent = exactFen;
    find('summary').textContent = 'Du spelar ' + color(current.side).toLowerCase() + '. ' + color(chess.turn()) + ' vid draget.';
    if (current.paused || chess.isGameOver()) {
      find('status').textContent = current.paused ? 'Pausad.' : chess.isCheckmate() ? 'Schackmatt.' : chess.isStalemate() ? 'Patt.' : 'Remi enligt ställningen.';
      return;
    }
    find('status').textContent = 'Analyserar aktuell ställning …';
    window.StockfishEngine.analyze(exactFen, { depth: 14, multiPv: 4, signal: request.signal }).then(result => {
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
      find('hint').textContent = 'Titta på pjäsen på ' + best.from + ' och vilka rutor den kan nå.';
      find('status').textContent = 'Analys klar · djup ' + line.depth;
      find('result').hidden = false;
    }).catch(error => {
      if (!request.signal.aborted) find('status').textContent = 'Analysen misslyckades. ' + error.message;
    });
  }

  async function openPanel() {
    let popup = null, pip = false, reason = '';
    const display = mode.value;
    if (display === 'auto') {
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
    if (display !== 'inline' && !popup) {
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
      fallback.hidden = false;
    }
    mount.replaceChildren($('session-panel-template').content.cloneNode(true));
    const panel = mount.firstElementChild;
    const current = { side: side.value, panel, popup, paused: false };
    session = current;
    windowStatus.hidden = false;
    windowStatus.textContent = [reason, pip ? 'Analyssessionen visas i bild-i-bild.' : popup
      ? 'Analyssessionen visas i en vanlig popup.' : display === 'inline'
        ? 'Analyssessionen visas under träningsbrädet.' : 'Popupen blockerades. Analyssessionen visas under träningsbrädet.']
      .filter(Boolean).join(' ');
    side.disabled = true;
    mode.disabled = true;
    start.textContent = popup ? 'Visa analyssession' : 'Visa analyspanel';
    panel.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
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
    window.refreshTrainingEngineButtons();
    update();
    if (!popup) panel.querySelector('h2').focus();
  }
  start.addEventListener('click', async () => {
    if (opening) return;
    if (session?.popup?.closed) end();
    if (session) {
      if (session.popup) session.popup.focus();
      else { session.panel.scrollIntoView({ block: 'start' }); session.panel.querySelector('h2').focus(); }
      return;
    }
    if (!side.value) {
      moveStatus.textContent = 'Välj vit eller svart innan du startar sessionen.';
      side.focus();
      return;
    }
    opening = true;
    side.disabled = mode.disabled = true;
    try { await openPanel(); }
    catch (error) {
      windowStatus.hidden = false;
      windowStatus.textContent = 'Analyssessionen kunde inte öppnas. ' + error.message;
    }
    finally {
      opening = false;
      if (!session) side.disabled = mode.disabled = false;
    }
  });
  document.addEventListener('mp-training-position', event => {
    if (!event.detail.played) { game = null; lastMove = null; }
    clearSelection();
    moveStatus.textContent = '';
    update();
  });
  window.addEventListener('pagehide', end);
  window.trainingSession = { get active() { return Boolean(session); } };
}());
