(function (global) {
  'use strict';
  const start = document.getElementById('share-screen');
  if (!start) return;
  const $ = id => document.getElementById(id);
  const key = 'mp-piece-templates-v3';
  const stop = $('stop-screen'), ack = $('fairplay-confirm'), status = $('reader-status'), summary = $('scan-summary'), confidence = $('scan-confidence'), list = $('piece-readout'), preview = $('reader-preview'), video = $('shared-screen'), canvas = $('screen-canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true }), small = document.createElement('canvas'), sctx = small.getContext('2d', { willReadFrequently: true }), calibrate = $('calibrate-start'), clearCalibration = $('clear-calibration'), calibrationLabel = $('calibration-state'), reread = $('redo-scan'), rulesStatus = $('rule-status');
  let stream = null, timer = 0, lastImage = null, lastBoard = null, templates = loadTemplates(), corrections = new Map(), latestSquares = [];
  const squareControls = new Map();
  const experimental = $('experimental-reader'), direction = $('training-orientation'), file = $('training-image');
  const transfer = $('analysis-transfer'), transferStatus = $('transfer-status');
  const transferStart = $('transfer-start-position'), transferSubmit = transfer.querySelector('[type="submit"]');
  const [startPlacement, startTurn, , startEnPassant, startHalfmove, startFullmove] = new global.Chess().fen().split(' ');
  let approvedPlacement = '';
  let localImage = null, busy = false, revision = 0, queued = false, reviewBlocked = false;
  let positionKey = '', pendingPositionKey = '', pendingPositionFrames = 0, correctionPositionKey = '';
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
  function controls() { start.disabled = !side() || !ack.checked || Boolean(stream); stop.disabled = !stream; file.disabled = Boolean(stream); calibrate.disabled = experimental.checked || !stream || !lastImage || !lastBoard; clearCalibration.disabled = !templates; reread.disabled = !stream; calibrationLabel.textContent = templates ? 'Lokalt mallbibliotek · ' + Object.values(templates).reduce((n, a) => n + a.length, 0) + ' pjäsreferenser' : 'Ingen pjässtil kalibrerad'; }
  function say(message, kind) { status.textContent = message; status.dataset.kind = kind || 'info'; }
  function correctionPiece(value) { const tuple = codes[value]; return tuple ? { color: tuple[0], type: tuple[1] } : null; }
  function ensureSquareRows(squares) {
    if (squareControls.size) return;
    const fragment = document.createDocumentFragment();
    const options = [['auto', 'Automatisk'], ['empty', 'Tom'], ['wk', 'Vit kung'], ['wq', 'Vit dam'], ['wr', 'Vitt torn'], ['wb', 'Vit löpare'], ['wn', 'Vit springare'], ['wp', 'Vit bonde'], ['bk', 'Svart kung'], ['bq', 'Svart dam'], ['br', 'Svart torn'], ['bb', 'Svart löpare'], ['bn', 'Svart springare'], ['bp', 'Svart bonde']];
    for (const cell of squares) {
      const li = document.createElement('li'), title = document.createElement('strong'), certainty = document.createElement('small'), select = document.createElement('select');
      title.textContent = cell.square; certainty.className = 'square-confidence';
      for (const [value, label] of options) { const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option); }
      select.dataset.square = cell.square;
      const confirm = document.createElement('button');
      confirm.type = 'button'; confirm.textContent = 'Bekräfta';
      confirm.className = 'secondary-button'; confirm.hidden = true;
      confirm.setAttribute('aria-label', 'Bekräfta förslaget på ' + cell.square);
      confirm.addEventListener('click', () => recordCorrection(select));
      li.append(title, certainty, select, confirm); fragment.append(li);
      squareControls.set(cell.square, { li, certainty, select, confirm });
    }
    list.replaceChildren(fragment);
  }
  function renderSquares(squares) {
    ensureSquareRows(squares);
    let occupied = 0, unsure = 0;
    for (const cell of squares) {
      const manual = corrections.has(cell.square), pieceKey = cell.piece ? (cell.piece.color === 'white' ? 'w' : 'b') + typeCodes[cell.piece.type] : 'auto';
      const value = manual ? corrections.get(cell.square) : cell.occupied ? pieceKey : 'empty';
      if (value !== 'empty') occupied++;
      const weak = !manual && cell.uncertain;
      if (weak) unsure++;
      const { li, certainty, select, confirm } = squareControls.get(cell.square);
      const match = Math.round((cell.matchScore || 0) * 100), margin = Math.round((cell.marginScore || 0) * 100);
      certainty.textContent = manual ? 'MAN' : cell.occupied ? 'M' + match + '/G' + margin : 'T' + match;
      certainty.setAttribute('aria-label', manual ? 'Manuellt korrigerad ruta' : cell.occupied ? 'Matchpoäng ' + match + ' procent; klassmarginal ' + margin + ' procent. Detta är inte en sannolikhet.' : 'Tomrutematch ' + match + ' procent');
      if (!manual && cell.cnnScore != null) {
        const label = piece => piece ? optionsLabel(piece) : 'osäker';
        const evidence = cell.agreement ? 'eniga' : cell.templatePiece ? 'oeniga' : 'mallen osäker';
        certainty.textContent = 'CNN ' + cell.cnnScore.toFixed(2) + ' · ' + evidence;
        certainty.title = 'CNN: ' + label(cell.piece) + '. Mall: ' + label(cell.templatePiece) + '. Bildpoäng, inte en sannolikhet.';
        certainty.setAttribute('aria-label', certainty.title);
      }
      select.dataset.square = cell.square; select.setAttribute('aria-label', cell.square + (weak ? ', avläsningen är osäker' : ''));
      if (document.activeElement !== select) select.value = value;
      confirm.hidden = !cell.occupied || manual || !cell.piece || reviewBlocked;
      if (weak) li.dataset.uncertain = 'true'; else delete li.dataset.uncertain;
      li.toggleAttribute('data-corrected', manual);
    }
    summary.textContent = occupied + ' upptäckta/valda pjäser · ' + unsure + ' osäkra pjäser. Välj en ruta för att korrigera den manuellt.';
    const effective = squares.map(cell => {
      if (!corrections.has(cell.square)) return cell;
      const value = corrections.get(cell.square);
      return { ...cell, piece: correctionPiece(value), occupied: value !== 'empty' && value !== 'auto', uncertain: value === 'auto' };
    });
    const missing = effective.some(cell => cell.uncertain);
    const checked = reviewBlocked ? { valid: false, message: 'Avläsningen kan inte godkännas innan varningen har åtgärdats.' } :
      experimental.checked && missing ? { valid: false, message: 'Bekräfta eller rätta osäkra rutor innan positionen godkänns.' } :
        global.PositionRules.validateVision(effective);
    rulesStatus.textContent = checked.message;
    rulesStatus.dataset.kind = missing || !checked.valid ? 'warning' : 'success';
    const reliable = experimental.checked || (lastBoard?.score >= 34 && lastBoard.orientationConfidence >= .5);
    const manuallyReviewed = squares.every(cell => !cell.occupied || corrections.has(cell.square));
    const stable = !pendingPositionKey || (!experimental.checked && pendingPositionFrames >= 2 &&
      correctionPositionKey === signature(squares, lastBoard.orientation));
    const placement = reliable && !reviewBlocked && !missing && stable && manuallyReviewed
      ? global.PositionRules.placementOf(effective) : null;
    approvedPlacement = placement?.valid ? placement.placement : '';
    transfer.hidden = false;
    transferSubmit.disabled = !approvedPlacement;
    transferStart.disabled = approvedPlacement !== startPlacement;
    if (!approvedPlacement) transferStatus.textContent = 'Bekräfta eller rätta alla upptagna och osäkra rutor innan du överför ställningen.';
    return checked;
  }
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
  async function experimentalScan() {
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
      const image = sctx.getImageData(0, 0, small.width, small.height), coarse = global.BoardVision.detectBoard(image);
      const reader = await import('./experimental-reader.mjs');
      const result = coarse ? await reader.analyze(image, coarse, templates, direction.value) :
        { squares: [], blocked: true, warning: 'Inget bräde hittades. Dela en större träningsvy.' };
      if (current !== revision || !experimental.checked) return;
      lastImage = image;
      lastBoard = result.orientation?.value ? { ...coarse, orientation: result.orientation.value } : coarse;
      latestSquares = result.squares;
      reviewBlocked = result.blocked;
      canvas.width = image.width; canvas.height = image.height;
      ctx.putImageData(image, 0, 0);
      preview.hidden = false;
      if (result.geometry?.certain) {
        const { x, y } = result.geometry;
        ctx.strokeStyle = '#b5ed70'; ctx.lineWidth = 2;
        ctx.strokeRect(x.lines[0], y.lines[0], x.lines[8]-x.lines[0], y.lines[8]-y.lines[0]);
      }
      if (latestSquares.length) {
        // Drop stale confirmations after two matching frames of a changed board.
        if (!result.blocked) {
          if (observePosition(latestSquares, lastBoard.orientation)) {
            corrections.clear(); correctionPositionKey = '';
            positionKey = signature(latestSquares, lastBoard.orientation);
            pendingPositionKey = ''; pendingPositionFrames = 0;
          } else if (pendingPositionKey) {
            reviewBlocked = true;
          }
        }
        renderSquares(latestSquares);
      } else {
        approvedPlacement = ''; transfer.hidden = true;
        squareControls.clear(); list.replaceChildren();
        summary.textContent = result.warning;
        rulesStatus.textContent = 'Ingen position kan godkännas.';
      }
      confidence.textContent = 'Experiment · ' + Math.round(performance.now()-started) + ' ms';
      say(result.warning, 'warning');
    } catch (error) {
      if (current === revision) {
        approvedPlacement = ''; transfer.hidden = true;
        latestSquares = []; reviewBlocked = true; squareControls.clear(); list.replaceChildren();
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
    if (experimental.checked) { void experimentalScan(); return; }
    if (!stream || video.readyState < 2) { timer = global.setTimeout(scan, 850); return; }
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) { timer = global.setTimeout(scan, 850); return; }
    canvas.width = w; canvas.height = h; ctx.drawImage(video, 0, 0, w, h);
    const ratio = Math.min(1, 480 / w); small.width = Math.max(1, Math.round(w * ratio)); small.height = Math.max(1, Math.round(h * ratio)); sctx.drawImage(video, 0, 0, small.width, small.height);
    const image = sctx.getImageData(0, 0, small.width, small.height), board = global.BoardVision.detectBoard(image);
    lastImage = image; lastBoard = board; controls();
    if (!board) { approvedPlacement = ''; transfer.hidden = true; latestSquares = []; confidence.textContent = 'Osäker'; summary.textContent = 'Inget tydligt 8×8-bräde hittades. Dela en större vy med så lite annat rutmönster som möjligt.'; rulesStatus.textContent = 'Regelkontroll väntar på en identifierad position.'; say('Skärmen delas. Letar efter ett tydligt schackbräde …', 'warning'); }
    else {
      const squares = global.BoardVision.analyzeSquares(image, board, templates);
      const changedPosition = observePosition(squares, board.orientation); latestSquares = squares;
      ctx.strokeStyle = board.score >= 34 ? '#b5ed70' : '#ffc86b'; ctx.lineWidth = Math.max(3, w / 360); ctx.strokeRect(board.x / ratio, board.y / ratio, board.size / ratio, board.size / ratio);
      confidence.textContent = 'Bräde ' + board.confidence + '/99';
      const checked = renderSquares(squares);
      if (changedPosition && checked.valid && checked.advanced) {
        positionKey = signature(squares, board.orientation); pendingPositionKey = ''; pendingPositionFrames = 0;
        // Keep manual corrections attached to the position where they were
        // entered; clear them only after a later, different position is accepted.
        if (corrections.size && correctionPositionKey !== positionKey) {
          corrections.clear(); correctionPositionKey = ''; renderSquares(squares);
        }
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
    try { global.localStorage.setItem(key, JSON.stringify(result.templates)); templates = result.templates; corrections.clear(); correctionPositionKey = ''; positionKey = ''; pendingPositionKey = ''; pendingPositionFrames = 0; global.PositionRules.resetStart(); controls(); say('Kalibrering klar: 32 nya individuella referenser lades till i biblioteket lokalt.', 'success'); }
    catch (error) { say('Webbläsaren kunde inte spara kalibreringen lokalt.', 'error'); }
  }
  function clearTemplates() { try { global.localStorage.removeItem(key); global.localStorage.removeItem('mp-piece-templates-v1'); global.localStorage.removeItem('mp-piece-templates-v2'); } catch (e) {} templates = global.MPReferenceTemplates || null; corrections.clear(); correctionPositionKey = ''; controls(); say(templates ? 'Egna kalibreringar rensade. Standardreferenserna finns kvar lokalt.' : 'Pjäskalibreringen är rensad.', 'info'); }
  function rereadNow() { if (stream) { if (timer) global.clearTimeout(timer); timer = 0; scan(); } }
  async function startShare() {
    if (!side() || !ack.checked) { say('Välj färg och bekräfta användningen innan du delar skärmen.', 'warning'); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) { say('Skärmdelning kräver en modern webbläsare via localhost eller HTTPS.', 'error'); return; }
    try { say('Välj ett webbläsarfönster, en flik eller en skärm i delningsdialogen …'); stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 6, max: 10 } }, audio: false }); localImage?.close(); localImage = null; file.value = ''; resetReview(); video.srcObject = stream; preview.hidden = false; await video.play(); stream.getVideoTracks()[0].addEventListener('ended', stopShare, { once: true }); controls(); say('Skärmen delas lokalt. Ingen bild skickas till en extern tjänst.', 'success'); scan(); }
    catch (error) { if (stream) stream.getTracks().forEach(track => track.stop()); stream = null; controls(); say(error.name === 'NotAllowedError' ? 'Skärmdelningen avbröts eller nekades.' : 'Kunde inte starta skärmdelning: ' + (error.message || error.name), 'warning'); }
  }
  function resetReview() {
    approvedPlacement = ''; transfer.hidden = true; transfer.reset(); transferStatus.textContent = '';
    revision++; queued = false; reviewBlocked = false; latestSquares = [];
    corrections.clear(); correctionPositionKey = ''; positionKey = ''; pendingPositionKey = ''; pendingPositionFrames = 0;
    squareControls.clear(); list.replaceChildren();
    rulesStatus.textContent = 'Regelkontroll väntar på en identifierad position.';
  }
  function stopShare() { if (timer) global.clearTimeout(timer); timer = 0; if (stream) stream.getTracks().forEach(track => track.stop()); stream = null; localImage?.close(); localImage = null; direction.value = ''; file.value = ''; lastImage = null; lastBoard = null; resetReview(); document.querySelectorAll('input[name="player-side"]').forEach(input => { input.checked = false; }); ack.checked = false; video.srcObject = null; preview.hidden = true; controls(); if (status.dataset.kind !== 'error') say('Skärmdelningen är stoppad. Välj färg igen för en ny analys.'); }
  function recordCorrection(select) {
    const observed = lastBoard && latestSquares.length ? signature(latestSquares, lastBoard.orientation) : '';
    if (pendingPositionKey && correctionPositionKey !== observed) corrections.clear();
    if (select.value === 'auto') corrections.delete(select.dataset.square); else corrections.set(select.dataset.square, select.value);
    if (observed) correctionPositionKey = observed;
    if (latestSquares.length) renderSquares(latestSquares);
  }
  list.addEventListener('change', event => { const select = event.target.closest('select[data-square]'); if (select) recordCorrection(select); });
  transferStart.addEventListener('click', () => {
    if (approvedPlacement !== startPlacement) return;
    const fields = transfer.elements;
    fields.turn.value = startTurn;
    fields.enPassant.value = startEnPassant;
    fields.halfmove.value = startHalfmove;
    fields.fullmove.value = startFullmove;
    for (const right of fields.castling) right.checked = true;
    transferStatus.dataset.kind = 'success';
    transferStatus.textContent = 'Startställningens FEN-uppgifter är ifyllda.';
  });
  transfer.addEventListener('submit', event => {
    event.preventDefault();
    try {
      if (!approvedPlacement) throw new Error('Brädet måste vara granskat och godkänt.');
      if (!ack.checked) throw new Error('Bekräfta träningsanvändningen ovan.');
      const options = new FormData(transfer);
      const castling = options.getAll('castling').join('') || '-';
      const fen = [approvedPlacement, options.get('turn'), castling, options.get('enPassant').trim(),
        options.get('halfmove'), options.get('fullmove')].join(' ');
      global.PositionRules.readAnalysis(fen);
      global.openTrainingPosition(fen);
    } catch (error) {
      transferStatus.dataset.kind = 'error';
      transferStatus.textContent = 'Ställningen kunde inte överföras. ' + error.message;
    }
  });
  start.addEventListener('click', startShare); stop.addEventListener('click', stopShare); ack.addEventListener('change', controls); calibrate.addEventListener('click', calibrateStart); clearCalibration.addEventListener('click', clearTemplates); reread.addEventListener('click', rereadNow);
  document.querySelectorAll('input[name="player-side"]').forEach(input => input.addEventListener('change', controls));
  experimental.addEventListener('change', () => {
    $('experimental-controls').hidden = !experimental.checked;
    resetReview(); controls();
    if (!experimental.checked) { localImage?.close(); localImage = null; file.value = ''; if (!stream) preview.hidden = true; }
    if (stream) rereadNow();
  });
  direction.addEventListener('change', () => {
    resetReview();
    if (stream) rereadNow(); else if (localImage) scan();
  });
  file.addEventListener('change', async () => {
    if (!file.files[0] || stream) return;
    resetReview();
    const current = revision;
    try {
      const image = await createImageBitmap(file.files[0]);
      if (current !== revision) { image.close(); return; }
      localImage?.close(); localImage = image; controls(); scan();
    } catch (error) { say('Bildfilen kunde inte läsas: ' + error.message, 'error'); }
  });
  global.stopScreenReader = stopShare; controls();
}(window));
