(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const fen = $('analysis-fen'), board = $('analysis-board'), moveStatus = $('training-move-status');
  const side = $('session-side'), start = $('start-training-session'), fallback = $('session-fallback');
  const promotion = $('promotion-controls');
  const inline = $('session-inline');
  const normalPopup = $('session-popup');
  let opening = false;
  let game, gameFen, selected, pendingMove, session;
  const color = value => value === 'w' ? 'Vit' : 'Svart';
  const position = () => window.PositionRules.readAnalysis(fen.value);

  function clearSelection() {
    board.querySelector('[aria-pressed]')?.removeAttribute('aria-pressed');
    selected = pendingMove = null;
    promotion.hidden = true;
  }
  function play(move) {
    try {
      const made = game.move(move);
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
      clearSelection();
      selected = square;
      tile.setAttribute('aria-pressed', 'true');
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
    inline.disabled = false;
    normalPopup.disabled = false;
    start.textContent = 'Starta analyssession';
    moveStatus.textContent = 'Analyssessionen är avslutad.';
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
    find('hint').textContent = 'Ledtråden visas när analysen är klar.';
    let chess;
    try { chess = position(); }
    catch (error) {
      find('summary').textContent = 'Du spelar ' + color(current.side).toLowerCase() + '.';
      find('status').textContent = 'Ogiltig ställning. ' + error.message;
      return;
    }
    const exactFen = chess.fen({ forceEnpassantSquare: true });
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
    let popup = null, pip = false, pipFailed = false;
    if (!inline.checked && !normalPopup.checked && window.documentPictureInPicture?.requestWindow) {
      try {
        popup = await window.documentPictureInPicture.requestWindow({ width: 320, height: 600 });
        pip = true;
      } catch {
        pipFailed = true;
      }
    }
    if (!inline.checked && !popup) {
      popup = window.open('', '_blank', 'popup,width=320,height=600,resizable=yes,scrollbars=yes');
    }
    let mount = fallback;
    if (popup) {
      const doc = popup.document;
      doc.documentElement.lang = 'sv';
      doc.title = 'Manipulated Pawns · Analyssession';
      const css = doc.createElement('link'), viewport = doc.createElement('meta');
      viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1';
      css.rel = 'stylesheet'; css.href = new URL('./styles.css', window.location.href).href;
      doc.head.append(viewport, css);
      doc.body.className = 'session-window';
      mount = doc.body;
    } else {
      fallback.hidden = false;
      moveStatus.textContent = inline.checked ? 'Analyssessionen visas under träningsbrädet.' : pipFailed ?
        'Bild-i-bild och popup kunde inte öppnas. Analyssessionen visas under träningsbrädet.' :
        'Popupen blockerades. Analyssessionen visas under träningsbrädet.';
    }
    mount.replaceChildren($('session-panel-template').content.cloneNode(true));
    const panel = mount.firstElementChild;
    const current = { side: side.value, panel, popup, paused: false };
    session = current;
    if (popup) moveStatus.textContent = pip ? 'Analyssessionen visas i bild-i-bild.' : 'Analyssessionen visas i en vanlig popup.';
    side.disabled = true;
    inline.disabled = true;
    normalPopup.disabled = true;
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
    side.disabled = inline.disabled = normalPopup.disabled = true;
    try { await openPanel(); }
    finally {
      opening = false;
      if (!session) side.disabled = inline.disabled = normalPopup.disabled = false;
    }
  });
  document.addEventListener('mp-training-position', () => {
    if (fen.value.trim() !== gameFen) game = null;
    clearSelection();
    moveStatus.textContent = '';
    update();
  });
  window.addEventListener('pagehide', end);
  window.trainingSession = { get active() { return Boolean(session); } };
}());
