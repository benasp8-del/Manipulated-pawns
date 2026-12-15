const { modeLabels, createModeReader, trackMode } = await import('./game-mode.mjs' + new URL(import.meta.url).search);
const { prepareNextPosition } = await import('./reader-position.mjs' + new URL(import.meta.url).search);

(function (global) {
  'use strict';
  const start = document.getElementById('share-screen');
  if (!start) return;
  const $ = id => document.getElementById(id);
  const key = 'mp-piece-templates-v3';
  const stop = $('stop-screen'), ack = $('fairplay-confirm'), status = $('reader-status'), summary = $('scan-summary'), confidence = $('scan-confidence'), list = $('piece-readout'), preview = $('reader-preview'), video = $('shared-screen'), canvas = $('screen-canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true }), small = document.createElement('canvas'), sctx = small.getContext('2d', { willReadFrequently: true }), calibrate = $('calibrate-start'), clearCalibration = $('clear-calibration'), calibrationLabel = $('calibration-state'), reread = $('redo-scan'), rulesStatus = $('rule-status');
  let stream = null, timer = 0, lastImage = null, lastBoard = null, templates = loadTemplates(), corrections = new Map(), latestSquares = [];
  const squareControls = new Map();
  const editor = $('square-editor'), details = $('square-details'), picker = $('square-piece');
  const confirmBoard = $('confirm-board');
  const symbols = { wk:'♔', wq:'♕', wr:'♖', wb:'♗', wn:'♘', wp:'♙', bk:'♚', bq:'♛', br:'♜', bb:'♝', bn:'♞', bp:'♟' };
  let selectedSquare = '', frozen = false;

  const experimental = $('experimental-reader'), direction = $('training-orientation'), file = $('training-image');
  const cnnVersion = $('reader-cnn-version');
  const method = $('reader-method');
  const transfer = $('analysis-transfer'), transferStatus = $('transfer-status');
  const transferStart = $('transfer-start-position'), send = $('send-to-session'), importStatus = $('reader-import-status');
  const nextStatus = $('reader-next-status'), nextDetails = $('reader-next-details'), nextFen = $('reader-next-fen'), nextSend = $('reader-next-send');
  const [startPlacement, startTurn, , startEnPassant, startHalfmove, startFullmove] = new global.Chess().fen().split(' ');
  let approvedPlacement = '';
  let localImage = null, busy = false, revision = 0, queued = false, reviewBlocked = false;
  let positionKey = '', pendingPositionKey = '', pendingPositionFrames = 0;
  let lastCnnFrame = null;
  let correctionFrame;
  let followedFrame = null, frozenFrame = null, actualModel = '', following = false, frozenFromImage = false;
  let anchorFen = '', notationAnchor = '', nextProposal = null, previousProposal = null;
  let estimate = { mode: 'unknown', reason: 'Väntar på en träningsbild.' }, reported = '', recognizing = false;
  let observations, reportId = '', successfulOcr, reportSaveFailed = false;
  const reportKey = 'mp-gmd-reports-v1';
  let previousState = '';
  const report = $('mode-report'), reportStatus = $('mode-report-status'), reportButton = $('report-mode');
  for (const [value, label] of Object.entries(modeLabels)) $('reported-mode').add(new Option(label, value));
  const modeReader = createModeReader(result => {
    recognizing = Boolean(result.scanning);
    if (!recognizing) {
      estimate = result;
      observations = trackMode(observations, result);
      if (result.mode !== 'unknown') successfulOcr = { mode: result.mode, time: new Date() };
    }
    if (humanSignal()) blockHumanSource();
    publishState();
  });

  function humanSignal() { return estimate.mode === 'human' || observations?.confirmed === 'human' || reported === 'human'; }
  function blockHumanSource() {
    invalidateImport('Spelläget kan indikera ett pågående parti mot en människa.');
    clearNext('Överföring stoppad. Källan kan visa ett pågående parti mot en människa.');
    lastCnnFrame = null;
  }
  function publishState() {
    const reading = frozen ? 'Fryst för granskning' : stream ? 'Skärmdelning pågår' :
      localImage ? 'Lokal träningsbild' : 'Ingen läskälla aktiv';
    const mode = (observations?.pending ? 'Osäker. Senaste avläsningen föreslog ' + modeLabels[estimate.mode].toLowerCase() : modeLabels[estimate.mode]) + '. ' + estimate.reason +
      (recognizing ? ' Läser text lokalt …' : '');
    const history = observations?.confirmed && observations.confirmed !== estimate.mode
      ? 'Tidigare observation: ' + modeLabels[observations.confirmed] + '. Aktuellt läge är osäkert.'
      : '';
    if ($('reader-mode-estimate').textContent !== mode) $('reader-mode-estimate').textContent = mode;
    $('reader-mode-history').textContent = successfulOcr ? modeLabels[successfulOcr.mode] + ' · ' +
      successfulOcr.time.toLocaleTimeString('sv-SE') + (estimate.mode === 'unknown' ? ' · tidigare observation' : '') +
      (observations?.pending ? ' · föregående stabila observation: ' + modeLabels[observations.confirmed] : '') :
      'Ingen observation ännu.';
    $('reader-mode-reported').textContent = reported ? modeLabels[reported] : 'Ingen rapport.';
    $('reader-mode-saved').textContent = reportSaveFailed ? 'Webbläsaren kunde inte uppdatera den lokala lagringen.' :
      reportId ? 'Rapport sparad i den här webbläsaren.' :
      reported ? 'Rapporten gäller bara under sessionen.' : 'Ingen rapport sparad för källan.';
    const detail = {
      model: actualModel || (experimental.checked ? 'CNN ' + cnnVersion.value + ' (vald)' : 'Mallar (valda)'),
      reading, mode: [mode, history, reported && 'Din rapport: ' + modeLabels[reported] + '.'].filter(Boolean).join(' '),
      verification: 'Extern källa ej verifierad.',
      review: nextProposal ? 'Ny FEN förberedd. Väntar på ditt godkännande.' :
        frozen ? 'Pjäsplaceringen är granskad. FEN behöver bekräftas.' :
        stream || localImage ? 'Nästa avläsning kräver manuell granskning.' : '',
    };
    const key = JSON.stringify(detail);
    if (key !== previousState) {
      previousState = key;
      document.dispatchEvent(new CustomEvent('mp-reader-state', { detail }));
    }
  }
  function resetMode() {
    reported = '';
    reportId = '';
    successfulOcr = undefined;
    reportSaveFailed = false;
    observations = undefined;
    report.reset();
    $('reset-mode-report').hidden = true;
    report.hidden = reportStatus.hidden = true;
    reportButton.setAttribute('aria-expanded', 'false');
    modeReader.reset();
  }
  function invalidateImport(reason) {
    if (!following) return;
    following = false;
    followedFrame = null;
    global.invalidateTrainingImport(reason);
  }
  function checkFollowedFrame(squares, orientation) {
    if (!following || !followedFrame) return;
    if (squares.length !== 64 || orientation !== followedFrame.orientation) {
      invalidateImport('Brädet eller dess riktning kunde inte längre bekräftas.');
      return;
    }
    if (squares.some(cell => {
      const before = followedFrame.cells.get(cell.square);
      return !before || before.occupied !== cell.occupied ||
        before.piece && cell.piece && pieceKey(before.piece) !== pieceKey(cell.piece) && !sameSquare(before, cell);
    })) invalidateImport('Det delade brädet har ändrats. Granska och överför den nya ställningen.');
  }
  reportButton.addEventListener('click', () => {
    report.hidden = !report.hidden;
    reportButton.setAttribute('aria-expanded', String(!report.hidden));
    if (!report.hidden) $('reported-mode').focus();
  });
  report.addEventListener('submit', event => {
    event.preventDefault();
    reported = $('reported-mode').value;
    if (!Object.hasOwn(modeLabels, reported)) return;
    let message = 'Sparad för läskällan under sessionen.';
    const cleared = removeSavedReport();
    reportSaveFailed = !cleared;
    if ($('save-mode-report').checked) {
      try {
        const id = global.crypto.randomUUID();
        const entries = JSON.parse(global.localStorage.getItem(reportKey) || '[]');
        entries.push({ id, estimated: estimate.mode, reported });
        global.localStorage.setItem(reportKey, JSON.stringify(entries.slice(-100)));
        reportId = id;
        message = 'Rapporten sparades i den här webbläsaren.';
      } catch {
        reportSaveFailed = true;
        message = 'Rapporten gäller under sessionen. Webbläsaren kunde inte spara den.';
      }
    }
    reportStatus.textContent = 'Din rapport: ' + modeLabels[reported] + '. ' + message + ' Extern källa ej verifierad.';
    reportStatus.hidden = false;
    $('reset-mode-report').hidden = false;
    if (humanSignal()) blockHumanSource();
    publishState();
    document.dispatchEvent(new Event('mp-learning-data'));
  });
  function removeSavedReport() {
    if (!reportId) return true;
    try {
      const entries = JSON.parse(global.localStorage.getItem(reportKey) || '[]');
      global.localStorage.setItem(reportKey, JSON.stringify(entries.filter(entry => entry.id !== reportId)));
      reportId = '';
      return true;
    } catch { return false; }
  }
  $('reset-mode-report').addEventListener('click', () => {
    const removed = removeSavedReport();
    reportSaveFailed = !removed;
    reported = '';
    report.reset();
    $('reset-mode-report').hidden = removed;
    reportStatus.textContent = removed ? 'Din rapport har återställts. Extern källa ej verifierad.' :
      'Rapporten återställdes för läskällan. Webbläsaren kunde inte radera den sparade rapporten.';
    lastCnnFrame = null;
    publishState();
    document.dispatchEvent(new Event('mp-learning-data'));
  });
  const codes = { wk: ['white', 'king'], wq: ['white', 'queen'], wr: ['white', 'rook'], wb: ['white', 'bishop'], wn: ['white', 'knight'], wp: ['white', 'pawn'], bk: ['black', 'king'], bq: ['black', 'queen'], br: ['black', 'rook'], bb: ['black', 'bishop'], bn: ['black', 'knight'], bp: ['black', 'pawn'] };
  const typeCodes = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' };
  function loadTemplates() {
    let saved = null;
    try { saved = JSON.parse(global.localStorage.getItem(key) || global.localStorage.getItem('mp-piece-templates-v2') || 'null'); } catch (e) {}
    const bundled = global.MPReferenceTemplates;
    if (!bundled && !saved) return null;
    const combined = JSON.parse(JSON.stringify(bundled || {}));
    for (const [piece, examples] of Object.entries(saved || {})) if (Array.isArray(examples)) combined[piece] = [...(combined[piece] || []), ...examples];
    return combined;
  }
  function side() { const selected = document.querySelector('input[name="player-side"]:checked'); return selected ? selected.value : ''; }
  function controls() { start.disabled = !side() || !ack.checked || Boolean(stream); stop.disabled = !stream; file.disabled = Boolean(stream); calibrate.disabled = frozen || experimental.checked || !stream || !lastImage || !lastBoard; clearCalibration.disabled = !templates; reread.disabled = !stream && !localImage; calibrationLabel.textContent = templates ? 'Lokalt mallbibliotek · ' + Object.values(templates).reduce((n, a) => n + a.length, 0) + ' pjäsreferenser' : 'Ingen pjässtil kalibrerad'; }
  function say(message, kind) { status.textContent = message; status.dataset.kind = kind || 'info'; }
  function waitingMethod() {
    actualModel = '';
    method.textContent = 'Vald metod: ' + (experimental.checked ? 'CNN ' + cnnVersion.value : 'Mallbaserad avläsning') + '. Väntar på avläsning.';
  }
  function correctionPiece(value) { const tuple = codes[value]; return tuple ? { color: tuple[0], type: tuple[1] } : null; }
  const options = [['auto', 'Automatisk'], ['empty', 'Tom'], ...Object.entries(codes)
    .map(([code, [color, type]]) => [code, optionsLabel({ color, type })])];
  for (const [value, label] of options) picker.add(new Option(label, value));

  function pieceKey(piece) {
    return piece ? piece.color[0] + typeCodes[piece.type] : 'auto';
  }
  function sameSquare(before, after) {
    if (!before?.sample?.mask || !after?.sample?.mask || before.occupied !== after.occupied) return false;
    if (!before.occupied) return true;
    const a = before.sample, b = after.sample;
    if (a.mask.length !== b.mask.length || Math.abs(a.foregroundTone - b.foregroundTone) > .18) return false;
    let shared = 0, union = 0;
    for (let i = 0; i < a.mask.length; i++) {
      shared += a.mask[i] & b.mask[i];
      union += a.mask[i] | b.mask[i];
    }
    return union > 0 && shared / union >= .78;
  }
  function reconcileCorrections(squares, orientation) {
    if (squares.length !== 64 || !orientation) {
      corrections.clear();
      correctionFrame = undefined;
      return;
    }
    const cells = new Map(squares.map(cell => [cell.square, cell]));
    // A legal move changes at most four squares. A widespread visual change
    // may be a new board, theme or a jump to a different position.
    if (correctionFrame && (orientation !== correctionFrame.orientation ||
      [...cells].filter(([square, cell]) => !sameSquare(correctionFrame.cells.get(square), cell)).length >= 12)) {
      corrections.clear();
    }
    for (const [square, correction] of corrections) {
      if (!sameSquare(correction.observed, cells.get(square))) corrections.delete(square);
    }
    correctionFrame = { cells, orientation };
  }
  function effectiveCells(squares) {
    return squares.map(cell => {
      if (!corrections.has(cell.square)) return cell;
      const piece = correctionPiece(corrections.get(cell.square).value);
      return { ...cell, piece, occupied: Boolean(piece), uncertain: false };
    });
  }
  function showNext(message, proposal = null) {
    nextProposal = proposal;
    if (nextStatus.textContent !== message) nextStatus.textContent = message;
    nextDetails.hidden = nextSend.hidden = !proposal;
    const fen = proposal?.fen || '';
    if (nextFen.textContent !== fen) nextFen.textContent = fen;
  }
  function clearNext(message = 'Godkänn först en ställning med fullständig FEN.') {
    previousProposal = null;
    showNext(message);
  }
  function clearAnchor() {
    anchorFen = notationAnchor = '';
    clearNext();
  }
  function updateNext(cells, placement = global.PositionRules.placementOf(cells.map(cell =>
    ({ ...cell, uncertain: cell.occupied && !cell.piece })))) {
    if (!stream?.active || stream.getVideoTracks()[0]?.muted || frozen || !ack.checked || humanSignal()) {
      clearNext(humanSignal() ? 'Överföring stoppad. Källan kan visa ett pågående parti mot en människa.' :
        'Starta skärmdelning och godkänn en ställning med fullständig FEN.');
      return;
    }
    if (reviewBlocked || pendingPositionKey || !placement.valid || !lastBoard?.orientation) {
      clearNext('Väntar på en läsbar ställning. Kontrollera brädets riktning och rutorna med frågetecken.');
      return;
    }
    if (notationAnchor && placement.placement === notationAnchor.split(' ')[0]) {
      anchorFen = notationAnchor;
      notationAnchor = '';
      // The exact approved notation matches the displayed placement.
      followedFrame = correctionFrame;
      following = Boolean(followedFrame);
    }
    if (!anchorFen) {
      clearNext(notationAnchor ? 'Visa samma ställning som i den godkända FEN- eller PGN-importen för att använda dess historik.' :
        'Godkänn först en ställning med fullständig FEN.');
      return;
    }
    const previous = previousProposal;
    const candidate = previous?.placement === placement.placement ? previous :
      { placement: placement.placement, ...prepareNextPosition(global.PositionRules.readAnalysis, anchorFen, placement.placement) };
    previousProposal = candidate;
    if (candidate.state === 'same') {
      showNext('Brädet matchar senast godkända ställning. Väntar på nästa drag.');
      return;
    }
    if (candidate.state !== 'ready') {
      showNext('Den avlästa ställningen motsvarar inget entydigt nästa drag. Korrigera rutorna eller godkänn en ny fullständig FEN.');
      return;
    }
    invalidateImport('En ny ställning har avlästs. Granska den innan analysen fortsätter.');
    if (previous !== candidate) {
      showNext('Kontrollerar att nästa ställning ligger kvar …');
      lastCnnFrame = null;
      return;
    }
    showNext('Möjligt drag ' + candidate.move + ' (' + candidate.from + ' → ' + candidate.to +
      '). FEN-uppgifterna följer från senast godkända ställning. Granska brädet innan du skickar.', candidate);
  }
  function updateEditor() {
    if (!selectedSquare) return;
    const cell = latestSquares.find(item => item.square === selectedSquare);
    picker.disabled = !cell || frozen;
    if (!cell) { details.textContent = selectedSquare + ' · Ingen aktuell avläsning.'; return; }
    const label = piece => piece ? optionsLabel(piece) : 'saknas';
    const score = value => Number.isFinite(value) ? value.toFixed(2) : '–';
    const manual = corrections.get(selectedSquare)?.value;
    const learned = $('learn-corrections').checked && global.CorrectionLearning.suggest(cell);
    const labelOf = value => value === 'empty' ? 'Tom' : label(correctionPiece(value));
    details.textContent = selectedSquare + ' · Rått förslag: ' + (cell.occupied ? label(cell.piece) : 'Tom') +
      (manual ? ' · Din korrigering: ' + labelOf(manual) : '') +
      (learned && !manual ? ' · Lokalt förslag: ' + labelOf(learned.label) + ' (' + learned.support + ' granskade ställningar)' : '') +
      ' · Bildpoäng M ' + score(cell.matchScore) + ' · Marginal G ' + score(cell.marginScore) +
      ' · Upptagenhet ' + score(cell.sample?.occupancy) +
      (cell.cnnScore == null ? '' : ' · CNN ' + score(cell.cnnScore) + ' · Mall: ' + label(cell.templatePiece)) +
      (cell.cnnMissing ? ' · CNN saknar giltigt resultat.' : '') +
      '. Poängen är inte sannolikheter.';
    if (document.activeElement !== picker) picker.value = manual || 'auto';
  }
  function drawBoard(squares) {
    const flipped = (lastBoard?.orientation || direction.value) === 'black-bottom';
    const ordered = [...squares].sort((a, b) => {
      const row = Number(b.square[1]) - Number(a.square[1]);
      return (flipped ? -1 : 1) * (row || a.square.localeCompare(b.square));
    });
    for (const [index, cell] of ordered.entries()) {
      let button = squareControls.get(cell.square);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'review-square';
        button.append(document.createElement('span'));
        button.addEventListener('click', () => {
          selectedSquare = cell.square;
          editor.hidden = false;
          picker.value = corrections.get(selectedSquare)?.value || 'auto';
          updateEditor();
        });
        squareControls.set(cell.square, button);
      }
      if (list.children[index] !== button) list.insertBefore(button, list.children[index] || null);
      const corrected = corrections.has(cell.square);
      const value = corrected ? corrections.get(cell.square).value : cell.occupied ? pieceKey(cell.piece) : 'empty';
      const weak = !corrected && (!cell.piece && cell.occupied ||
        (cell.cnnScore == null ? cell.uncertain : !cell.agreement || cell.cnnScore < .90));
      button.firstElementChild.textContent = symbols[value] || (value === 'auto' ? '?' : '');
      button.dataset.pieceColor = codes[value]?.[0] || '';
      button.dataset.file = index >= 56 ? cell.square[0] : '';
      button.dataset.rank = index % 8 === 0 ? cell.square[1] : '';
      button.dataset.color = (cell.square.charCodeAt(0) + Number(cell.square[1])) % 2 ? 'light' : 'dark';
      button.toggleAttribute('data-uncertain', weak);
      button.toggleAttribute('data-missing', !corrected && cell.occupied && !cell.piece);
      button.toggleAttribute('data-corrected', corrected);
      button.toggleAttribute('data-unconfirmed', !frozen && !corrected && cell.occupied);
      button.setAttribute('aria-label', cell.square + ', ' + (options.find(([key]) => key === value)?.[1] || value) +
        (weak ? ', osäker' : '') + (corrected ? ', korrigerad' : ''));
    }
    list.hidden = false;
    updateEditor();
  }
  function renderSquares(squares) {
    drawBoard(squares);
    const effective = effectiveCells(squares);
    const checked = reviewBlocked ? { valid: false, message: 'Avläsningen kan inte godkännas innan varningen har åtgärdats.' } :
      experimental.checked && effective.some(cell => cell.uncertain)
        ? { valid: false, message: 'Granska pjäsförslagen innan positionen godkänns.' } :
        global.PositionRules.validateVision(effective);
    rulesStatus.textContent = checked.message;
    rulesStatus.dataset.kind = checked.valid ? 'success' : 'warning';
    const missing = effective.filter(cell => cell.occupied && !cell.piece).length;
    const placement = global.PositionRules.placementOf(effective.map(cell => ({
      ...cell, uncertain: cell.occupied && !cell.piece
    })));
    summary.textContent = effective.filter(cell => cell.occupied).length + ' upptäckta/valda pjäser.' +
      (missing ? ' ' + missing + ' upptagna rutor saknar förslag och behöver korrigeras manuellt.' : '') +
      (!reviewBlocked && placement.placement === startPlacement ? ' Pjäsplaceringen matchar startställningen.' : '');
    const reliable = experimental.checked || (lastBoard?.score >= 34 && lastBoard.orientationConfidence >= .5);
    confirmBoard.disabled = !reliable || reviewBlocked || Boolean(pendingPositionKey);
    if (reliable) updateNext(effective, placement);
    else clearNext('Väntar på ett tydligt bräde och en bekräftad riktning.');
    return checked;
  }
  function freezeReview(placement, watchSource = true) {
    invalidateImport('En ny granskning pågår. Överför den granskade ställningen för att fortsätta.');
    frozenFrame = watchSource && stream && correctionFrame ? correctionFrame : null;
    frozenFromImage = Boolean(watchSource && localImage);
    frozen = true;
    clearNext('Ställningen är fryst för manuell FEN-granskning.');
    revision++;
    queued = false;
    global.clearTimeout(timer);
    timer = 0;
    approvedPlacement = placement;
    transfer.hidden = false;
    confirmBoard.disabled = true;
    controls();
    transferStatus.textContent = 'Ställningen är fryst. Ange FEN-uppgifter och överför den.';
    transferStatus.dataset.kind = 'success';
    if (placement === startPlacement) {
      const fields = transfer.elements;
      fields.turn.value = startTurn;
      fields.enPassant.value = startEnPassant;
      fields.halfmove.value = startHalfmove;
      fields.fullmove.value = startFullmove;
      for (const right of fields.castling) right.checked = true;
      transferStatus.textContent = 'Startställningen identifierad. FEN-uppgifterna för första draget är ifyllda och kan ändras.';
    }
    drawBoard(latestSquares);
    publishState();
    $('transfer-heading').focus();
  }
  confirmBoard.addEventListener('click', () => {
    if (confirmBoard.disabled || frozen) return;
    const reviewed = effectiveCells(latestSquares).map(cell => ({
      ...cell, uncertain: cell.occupied && !cell.piece
    }));
    if (reviewed.some(cell => cell.uncertain)) {
      rulesStatus.textContent = 'Korrigera upptagna rutor med frågetecken innan du bekräftar.';
      rulesStatus.dataset.kind = 'error';
      return;
    }
    const result = global.PositionRules.placementOf(reviewed);
    if (!result.valid) {
      rulesStatus.textContent = result.message;
      rulesStatus.dataset.kind = 'error';
      return;
    }
    const legalSide = ['w', 'b'].some(side => {
      try { global.PositionRules.readAnalysis(result.placement + ' ' + side + ' - - 0 1'); return true; }
      catch { return false; }
    });
    if (!legalSide) {
      rulesStatus.textContent = 'Ställningen är ogiltig. Kontrollera pjäserna innan du bekräftar igen.';
      rulesStatus.dataset.kind = 'error';
      return;
    }
    freezeReview(result.placement);
    rulesStatus.textContent = 'Pjäsplaceringen är bekräftad. Slutlig regelkontroll görs vid överföring.';
    rulesStatus.dataset.kind = 'success';
  });
  function optionsLabel(piece) {
    const types = { king: 'kung', queen: 'dam', rook: 'torn', bishop: 'löpare', knight: 'springare', pawn: 'bonde' };
    return (piece.color === 'white' ? 'Vit ' : 'Svart ') + types[piece.type];
  }
  function signature(squares, orientation) {
    return orientation + '|' + squares.map(cell => {
      if (!cell.occupied) return '0';
      // Occupancy catches ordinary moves/captures; a confident identity change also catches promotion.
      return cell.piece && (!cell.uncertain || (experimental.checked && cell.agreement && cell.cnnScore >= .9))
        ? (cell.piece.color[0] + typeCodes[cell.piece.type]) : '1';
    }).join('');
  }
  function observePosition(squares, orientation) {
    const next = signature(squares, orientation);
    if (!positionKey) { positionKey = next; return false; }
    if (next === positionKey) { pendingPositionKey = ''; pendingPositionFrames = 0; return false; }
    if (pendingPositionKey === next) pendingPositionFrames++;
    else { pendingPositionKey = next; pendingPositionFrames = 1; }
    if (pendingPositionFrames < 2) return false;
    // Keep the candidate pending until chess.js and visual evidence accept it.
    return true;
  }
  function identicalFrame(before, after) {
    if (!before || before.width !== after.width || before.height !== after.height) return false;
    const previous = new Uint32Array(before.data.buffer, before.data.byteOffset, before.data.byteLength / 4);
    const current = new Uint32Array(after.data.buffer, after.data.byteOffset, after.data.byteLength / 4);
    return current.every((pixel, index) => pixel === previous[index]);
  }
  async function experimentalScan() {
    if (frozen) return;
    if (busy) { queued = true; return; }
    if (!localImage && (!stream || video.readyState < 2)) {
      if (stream) timer = global.setTimeout(scan, 850);
      return;
    }
    busy = true;
    const current = revision, started = performance.now();
    try {
      const source = localImage || video;
      const w = localImage?.width || video.videoWidth, h = localImage?.height || video.videoHeight;
      const ratio = Math.min(1, 960 / Math.max(w, h));
      small.width = Math.max(1, Math.round(w * ratio)); small.height = Math.max(1, Math.round(h * ratio));
      sctx.drawImage(source, 0, 0, small.width, small.height);
      const image = sctx.getImageData(0, 0, small.width, small.height);
      if (stream && !pendingPositionKey && identicalFrame(lastCnnFrame, image)) {
        void modeReader.scan(source, lastBoard, image);
        return;
      }
      const coarse = global.BoardVision.detectBoard(image);
      void modeReader.scan(source, coarse, image);
      const reader = await import('./experimental-reader.mjs' + new URL(import.meta.url).search);
      const variant = cnnVersion.value;
      const result = coarse ? await reader.analyze(image, coarse, templates, direction.value, undefined, variant) :
        { squares: [], blocked: true, warning: 'Inget bräde hittades. Dela en större träningsvy.' };
      if (current !== revision || !experimental.checked) return;
      lastImage = image;
      lastCnnFrame = result.method === 'cnn' ? image : null;
      lastBoard = result.orientation?.value ? { ...coarse, orientation: result.orientation.value } : coarse;
      latestSquares = result.squares;
      reviewBlocked = result.blocked;
      checkFollowedFrame(result.blocked ? [] : latestSquares, result.orientation?.value);
      reconcileCorrections(result.blocked ? [] : latestSquares, result.orientation?.value);
      canvas.width = image.width; canvas.height = image.height;
      ctx.putImageData(image, 0, 0);
      preview.hidden = false;
      if (result.geometry?.certain) {
        const { x, y } = result.geometry;
        ctx.strokeStyle = '#b5ed70'; ctx.lineWidth = 2;
        ctx.strokeRect(x.lines[0], y.lines[0], x.lines[8]-x.lines[0], y.lines[8]-y.lines[0]);
      }
      if (latestSquares.length) {
        if (!result.blocked) {
          if (observePosition(latestSquares, lastBoard.orientation)) {
            positionKey = signature(latestSquares, lastBoard.orientation);
            pendingPositionKey = ''; pendingPositionFrames = 0;
          } else if (pendingPositionKey) {
            reviewBlocked = true;
          }
        }
        renderSquares(latestSquares);
      } else {
        clearNext('Inget läsbart bräde i den delade bilden.');
        approvedPlacement = ''; transfer.hidden = true; confirmBoard.disabled = true; list.hidden = true; updateEditor();
        squareControls.clear(); list.replaceChildren();
        updateEditor();
        summary.textContent = result.warning;
        rulesStatus.textContent = 'Ingen position kan godkännas.';
      }
      method.textContent = result.method === 'cnn' ? 'Använd metod: CNN ' + variant + '.' :
        result.method === 'templates' ? 'Använd metod: mallar (reserv). ' + result.warning :
          'CNN kunde inte köras. ' + result.warning;
      actualModel = result.method === 'cnn' ? 'CNN ' + variant : result.method === 'templates' ? 'Mallar (reserv)' : 'CNN ej tillgänglig';
      publishState();
      confidence.textContent = Math.round(performance.now()-started) + ' ms';
      say(result.warning, 'warning');
    } catch (error) {
      if (current === revision) {
        clearNext('Avläsningen misslyckades.');
        invalidateImport('Den delade ställningen gick inte längre att läsa.');
        reconcileCorrections([]);
        approvedPlacement = ''; transfer.hidden = true; confirmBoard.disabled = true; list.hidden = true; updateEditor();
        latestSquares = []; reviewBlocked = true; squareControls.clear(); list.replaceChildren();
        updateEditor();
        method.textContent = 'CNN kunde inte köras. ' + error.message;
        actualModel = 'CNN ej tillgänglig';
        publishState();
        rulesStatus.textContent = 'Ingen position kan godkännas.';
        say('Experimentell avläsning misslyckades: ' + error.message, 'error');
      }
    } finally {
      busy = false;
      if (queued) { queued = false; if (experimental.checked) scan(); }
      else if (current === revision && stream) timer = global.setTimeout(scan, 1000);
    }
  }
  function scan() {
    if (frozen) return;
    if (experimental.checked) { void experimentalScan(); return; }
    if (!stream || video.readyState < 2) { timer = global.setTimeout(scan, 850); return; }
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) { timer = global.setTimeout(scan, 850); return; }
    canvas.width = w; canvas.height = h; ctx.drawImage(video, 0, 0, w, h);
    const ratio = Math.min(1, 480 / w); small.width = Math.max(1, Math.round(w * ratio)); small.height = Math.max(1, Math.round(h * ratio)); sctx.drawImage(video, 0, 0, small.width, small.height);
    const image = sctx.getImageData(0, 0, small.width, small.height), board = global.BoardVision.detectBoard(image);
    void modeReader.scan(video, board, image);
    lastImage = image; lastBoard = board; controls();
    if (!board) reconcileCorrections([]);
    method.textContent = board ? 'Använd metod: mallbaserad avläsning.' : 'Mallbaserad avläsning väntar på ett tydligt bräde.';
    actualModel = board ? 'Mallar' : '';
    publishState();
    if (!board) {
      checkFollowedFrame([]);
      clearNext('Inget läsbart bräde i den delade bilden.');
    }
    if (!board) { latestSquares = []; confirmBoard.disabled = true; list.hidden = true; updateEditor(); confidence.textContent = 'Osäker'; summary.textContent = 'Inget tydligt 8×8-bräde hittades. Dela en större vy med så lite annat rutmönster som möjligt.'; rulesStatus.textContent = 'Regelkontroll väntar på en identifierad position.'; say('Skärmen delas. Letar efter ett tydligt schackbräde …', 'warning'); }
    else {
      const squares = global.BoardVision.analyzeSquares(image, board, templates);
      checkFollowedFrame(board.score >= 34 && board.orientationConfidence >= .5 ? squares : [], board.orientation);
      reconcileCorrections(board.score >= 34 && board.orientationConfidence >= .5 ? squares : [], board.orientation);
      const changedPosition = observePosition(squares, board.orientation); latestSquares = squares;
      ctx.strokeStyle = board.score >= 34 ? '#b5ed70' : '#ffc86b'; ctx.lineWidth = Math.max(3, w / 360); ctx.strokeRect(board.x / ratio, board.y / ratio, board.size / ratio, board.size / ratio);
      confidence.textContent = 'Bräde ' + board.confidence + '/99';
      const checked = renderSquares(squares);
      if (changedPosition && checked.valid && checked.advanced) {
        positionKey = signature(squares, board.orientation); pendingPositionKey = ''; pendingPositionFrames = 0;
        renderSquares(squares);
      }
      const orientationUncertain = Number.isFinite(board.orientationConfidence) && board.orientationConfidence < .5;
      const uncertain = board.score < 34 || orientationUncertain || squares.some(cell => cell.uncertain);
      const orientationMessage = orientationUncertain ? 'Brädets riktning är osäker. ' : board.orientation === 'white-bottom' ? 'Vit längst ned. ' : 'Svart längst ned. ';
      say((uncertain ? 'Osäker avläsning. ' : 'Bräde hittat. ') + orientationMessage + (templates ? 'Pjäsmallar kalibrerade.' : 'Kalibrera från en startställning.'), uncertain ? 'warning' : 'success');
    }
    timer = global.setTimeout(scan, 1000);
  }
  function calibrateStart() {
    if (!lastImage || !lastBoard) { say('Dela en skärm och vänta tills ett bräde hittats.', 'warning'); return; }
    if (Number.isFinite(lastBoard.orientationConfidence) && lastBoard.orientationConfidence < .5) { say('Brädets riktning är osäker. Kalibreringen avbröts för att inte lära in fel pjäsfärger.', 'warning'); return; }
    const observed = global.BoardVision.analyzeSquares(lastImage, lastBoard, templates), occupied = new Set(observed.filter(cell => cell.occupied).map(cell => cell.square));
    const expected = new Set();
    for (const row of [0, 1, 6, 7]) for (let col = 0; col < 8; col++) {
      const rank = lastBoard.orientation === 'black-bottom' ? row + 1 : 8 - row;
      expected.add(String.fromCharCode(97 + (lastBoard.orientation === 'black-bottom' ? 7 - col : col)) + rank);
    }
    if (occupied.size !== 32 || [...expected].some(square => !occupied.has(square)) || [...occupied].some(square => !expected.has(square))) { say('Startställningen kunde inte verifieras som 32 upptagna och 32 tomma rutor. Kalibreringen avbröts.', 'warning'); return; }
    const result = global.BoardVision.addPositionReferences(lastImage, lastBoard, new global.Chess().fen(), templates || {});
    if (result.error) { say(result.error, 'warning'); return; }
    try { global.localStorage.setItem(key, JSON.stringify(result.templates)); templates = result.templates; reconcileCorrections([]); positionKey = ''; pendingPositionKey = ''; pendingPositionFrames = 0; global.PositionRules.resetStart(); controls(); say('Kalibrering klar: 32 nya individuella referenser lades till i biblioteket lokalt.', 'success'); }
    catch (error) { say('Webbläsaren kunde inte spara kalibreringen lokalt.', 'error'); }
  }
  function clearTemplates() { try { global.localStorage.removeItem(key); global.localStorage.removeItem('mp-piece-templates-v1'); global.localStorage.removeItem('mp-piece-templates-v2'); } catch (e) {} templates = global.MPReferenceTemplates || null; reconcileCorrections([]); controls(); say(templates ? 'Egna kalibreringar rensade. Standardreferenserna finns kvar lokalt.' : 'Pjäskalibreringen är rensad.', 'info'); }
  function rereadNow() {
    if (frozen) { resetReview({ keepCorrections: true }); controls(); }
    lastCnnFrame = null;
    if (stream || localImage) { if (timer) global.clearTimeout(timer); timer = 0; scan(); }
  }
  async function startShare() {
    if (!side() || !ack.checked) { say('Välj färg och bekräfta användningen innan du delar skärmen.', 'warning'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { say('Skärmdelning kräver en modern webbläsare via localhost eller HTTPS.', 'error'); return; }
    try {
      say('Välj ett webbläsarfönster, en flik eller en skärm i delningsdialogen …');
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 6, max: 10 } }, audio: false });
      invalidateImport('En ny läskälla har valts. Granska den nya ställningen.');
      clearAnchor();
      localImage?.close(); localImage = null; file.value = '';
      resetMode();
      resetReview();
      video.srcObject = stream;
      preview.hidden = false;
      await video.play();
      const track = stream.getVideoTracks()[0];
      track.addEventListener('ended', stopShare, { once: true });
      track.addEventListener('mute', () => {
        invalidateImport('Den delade bilden är inte längre tillgänglig.');
        clearNext('Den delade bilden är inte tillgänglig.');
        lastCnnFrame = null;
        publishState();
      });
      track.addEventListener('capturehandlechange', () => {
        invalidateImport('Den delade fliken har bytts. Godkänn en ny fullständig ställning.');
        clearAnchor();
        resetMode();
        resetReview();
        rereadNow();
      });
      controls(); publishState();
      say('Skärmen delas lokalt. Ingen bild skickas till en extern tjänst.', 'success');
      scan();
    }
    catch (error) { if (stream) stream.getTracks().forEach(track => track.stop()); stream = null; controls(); say(error.name === 'NotAllowedError' ? 'Skärmdelningen avbröts eller nekades.' : 'Kunde inte starta skärmdelning: ' + (error.message || error.name), 'warning'); }
  }
  function resetReview({ keepCorrections = false } = {}) {
    clearNext();
    waitingMethod();
    approvedPlacement = ''; transfer.hidden = true; confirmBoard.disabled = true; list.hidden = true; updateEditor(); transfer.reset(); transferStatus.textContent = '';
    frozenFrame = null;
    frozenFromImage = false;
    frozen = false; selectedSquare = ''; editor.hidden = true;
    revision++; queued = false; reviewBlocked = false; latestSquares = [];
    lastCnnFrame = null;
    if (!keepCorrections) reconcileCorrections([]);
    positionKey = ''; pendingPositionKey = ''; pendingPositionFrames = 0;
    squareControls.clear(); list.replaceChildren();
    rulesStatus.textContent = 'Regelkontroll väntar på en identifierad position.';
    publishState();
  }
  function stopShare() { invalidateImport('Skärmdelningen har stoppats. Överför en ny granskad ställning för att fortsätta.'); clearAnchor(); if (timer) global.clearTimeout(timer); timer = 0; if (stream) stream.getTracks().forEach(track => track.stop()); stream = null; localImage?.close(); localImage = null; direction.value = ''; file.value = ''; lastImage = null; lastBoard = null; resetMode(); resetReview(); document.querySelectorAll('input[name="player-side"]').forEach(input => { input.checked = false; }); ack.checked = false; video.srcObject = null; preview.hidden = true; controls(); if (status.dataset.kind !== 'error') say('Skärmdelningen är stoppad. Välj färg igen för en ny analys.'); }
  picker.addEventListener('change', () => {
    const observed = latestSquares.find(cell => cell.square === selectedSquare);
    if (frozen || !observed) return;
    if (picker.value === 'auto') corrections.delete(selectedSquare);
    else corrections.set(selectedSquare, { value: picker.value, observed });
    renderSquares(latestSquares);
  });
  $('close-square-editor').addEventListener('click', () => {
    squareControls.get(selectedSquare)?.focus();
    selectedSquare = '';
    editor.hidden = true;
  });
  $('coach-square-context').addEventListener('click', () => {
    const cell = latestSquares.find(item => item.square === selectedSquare);
    if (!cell) return;
    const label = piece => piece ? optionsLabel(piece) : null;
    const manual = corrections.get(cell.square)?.value;
    const score = value => Number.isFinite(value) ? Number(value.toFixed(3)) : null;
    const detail = { square: cell.square, model: actualModel, proposed: label(cell.piece),
      alternativeTemplate: label(cell.templatePiece) || cell.candidates?.[1]?.label || null,
      cnnAlternative: label(cell.cnnAlternative), cnnAlternativeScore: score(cell.cnnAlternativeScore),
      cnnScore: score(cell.cnnScore), imageMatch: score(cell.matchScore), margin: score(cell.marginScore),
      occupancyScore: score(cell.sample?.occupancy), uncertain: cell.uncertain,
      manual: manual === 'empty' ? 'Tom' : label(correctionPiece(manual)), rules: rulesStatus.textContent };
    global.openChessCoach();
    document.dispatchEvent(new CustomEvent('mp-coach-square', { detail }));
  });
  transferStart.addEventListener('click', () => {
    if (!global.confirm('Ersätta den avlästa ställningen och eventuella korrigeringar med vanlig startställning?')) return;
    corrections.clear();
    latestSquares = new global.Chess().board().flatMap((row, rank) =>
      row.map((piece, file) => ({
        square: 'abcdefgh'[file] + (8 - rank), occupied: Boolean(piece),
        piece: piece ? correctionPiece(piece.color + piece.type) : null, uncertain: false
      })));
    freezeReview(startPlacement, false);
    summary.textContent = 'Manuellt vald startställning ersätter den avlästa ställningen.';
    rulesStatus.textContent = 'Startställningen är vald.';
    rulesStatus.dataset.kind = 'success';
  });
  let sending = false;
  function updateLearningStatus() {
    $('learn-status').textContent = global.CorrectionLearning.count() + ' lokalt sparade exempel.';
    updateEditor();
    document.dispatchEvent(new Event('mp-learning-data'));
  }
  $('learn-corrections').addEventListener('change', updateLearningStatus);
  $('forget-corrections').addEventListener('click', () => {
    const cleared = global.CorrectionLearning.clear();
    updateLearningStatus();
    if (!cleared) $('learn-status').textContent = 'Minnet rensades för sessionen. Webbläsaren nekade åtkomst till sparade data.';
  });
  updateLearningStatus();
  function rememberTransfer(fen, frame, fromImage) {
    if (frame) { anchorFen = fen; notationAnchor = ''; }
    else clearAnchor();
    followedFrame = frame;
    following = Boolean(frame) || fromImage;
    previousProposal = null;
  }
  function learn(placement) {
    if (!$('learn-corrections').checked) return;
    global.CorrectionLearning.learn(corrections.values(), placement);
    updateLearningStatus();
  }
  nextSend.addEventListener('click', async () => {
    const proposal = nextProposal;
    if (sending || !proposal || !stream?.active || stream.getVideoTracks()[0]?.muted || !ack.checked || humanSignal()) return;
    sending = true;
    try {
      const active = global.trainingSession.active || await global.trainingSession.startFromReader();
      if (!active) throw Error('Välj träningsfärg och starta analysfönstret igen.');
      if (proposal !== nextProposal || !stream?.active || stream.getVideoTracks()[0]?.muted || !ack.checked || humanSignal()) return;
      global.loadTrainingFen(proposal.fen);
      rememberTransfer(proposal.fen, correctionFrame, false);
      learn(proposal.placement);
      showNext('Godkänd ställning skickad. Väntar på nästa drag.');
      publishState();
    } catch (error) {
      showNext('Ställningen kunde inte överföras. ' + error.message, proposal === nextProposal ? proposal : null);
    } finally { sending = false; }
  });
  transfer.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    try {
      if (!approvedPlacement) throw new Error('Brädet måste vara granskat och godkänt.');
      if (!ack.checked) throw new Error('Bekräfta träningsanvändningen ovan.');
      if (humanSignal()) throw new Error('Läskällan kan visa ett pågående parti mot en människa. Stäng delningen innan du tränar.');
      const options = new FormData(transfer);
      const castling = options.getAll('castling').join('') || '-';
      const fen = [approvedPlacement, options.get('turn'), castling, options.get('enPassant').trim(),
        options.get('halfmove'), options.get('fullmove')].join(' ');
      global.PositionRules.readAnalysis(fen);
      if (event.submitter?.id !== 'open-in-training') {
        const confirmedRevision = revision;
        sending = true;
        const active = global.trainingSession.active || await global.trainingSession.startFromReader();
        if (confirmedRevision !== revision || !ack.checked || humanSignal()) return;
        if (!active) throw new Error($('reader-session-status').textContent || 'Vänta tills den pågående analysen är klar och försök igen.');
        global.loadTrainingFen(fen);
        rememberTransfer(fen, frozenFrame, frozenFromImage);
        learn(approvedPlacement);
        rereadNow();
        importStatus.hidden = false;
        importStatus.textContent = stream
          ? 'Granskad ställning skickad. Skärmdelningen fortsätter och nästa ställning kan granskas.'
          : 'Granskad ställning skickad till analyssessionen.';
      } else {
        rememberTransfer(fen, frozenFrame, frozenFromImage);
        learn(approvedPlacement);
        global.openTrainingPosition(fen);
        if (stream) rereadNow();
      }
    } catch (error) {
      transferStatus.dataset.kind = 'error';
      transferStatus.textContent = 'Ställningen kunde inte överföras. ' + error.message;
    } finally {
      sending = false;
    }
  });
  document.addEventListener('mp-training-position', event => {
    if (event.detail.source === 'import') return;
    following = false; followedFrame = null;
    clearAnchor();
    if (stream && ['pgn', 'notation'].includes(event.detail.source)) {
      notationAnchor = $('analysis-fen').value;
      lastCnnFrame = null;
      updateNext(effectiveCells(latestSquares));
    }
  });
  ack.addEventListener('change', () => {
    if (!ack.checked) {
      invalidateImport('Bekräftelsen för träningsanvändning har tagits bort.');
      clearAnchor();
    }
  });
  $('reader-notation-link').addEventListener('click', () => { $('notation-panel').open = true; });
  document.addEventListener('mp-session-state', () => {
    send.textContent = global.trainingSession.active ? 'Skicka till analyssession' : 'Analysera granskad ställning';
    importStatus.hidden = true;
  });
  start.addEventListener('click', startShare); stop.addEventListener('click', stopShare); ack.addEventListener('change', controls); calibrate.addEventListener('click', calibrateStart); clearCalibration.addEventListener('click', clearTemplates); reread.addEventListener('click', rereadNow);
  document.querySelectorAll('input[name="player-side"]').forEach(input => input.addEventListener('change', controls));
  experimental.addEventListener('change', () => {
    $('experimental-controls').hidden = !experimental.checked;
    resetReview(); controls();
    if (!experimental.checked) { localImage?.close(); localImage = null; file.value = ''; if (!stream) { preview.hidden = true; resetMode(); } }
    if (stream) rereadNow();
  });
  direction.addEventListener('change', () => {
    invalidateImport('Brädets riktning har ändrats. Granska ställningen igen.');
    resetReview();
    if (stream) rereadNow(); else if (localImage) scan();
  });
  cnnVersion.addEventListener('change', () => {
    resetReview({ keepCorrections: true });
    if (experimental.checked && (stream || localImage)) rereadNow();
  });
  file.addEventListener('change', async () => {
    if (!file.files[0] || stream) return;
    resetReview();
    const current = revision;
    try {
      const image = await createImageBitmap(file.files[0]);
      if (current !== revision) { image.close(); return; }
      invalidateImport('En ny träningsbild har valts. Granska den nya ställningen.');
      localImage?.close(); localImage = image; resetMode(); controls(); scan();
    } catch (error) { say('Bildfilen kunde inte läsas: ' + error.message, 'error'); }
  });
  global.stopScreenReader = stopShare; controls(); publishState();
}(window));
