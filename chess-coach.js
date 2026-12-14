(function () {
  const $ = id => document.getElementById('coach-' + id);
  const fen = document.getElementById('analysis-fen');
  const names = { p:'bonde', n:'springare', b:'löpare', r:'torn', q:'dam', k:'kung' };
  const languageOptions = {
    expectedInputs: [{ type:'text', languages:['en'] }],
    expectedOutputs: [{ type:'text', languages:['en'] }],
  };
  let review, request;

  function reset() {
    request?.abort();
    review = null;
    $('fen').textContent = fen.value;
    $('source').textContent = window.trainingSession.positionSource;
    const stale = window.trainingImportWarning();
    $('status').textContent = stale;
    $('answer').hidden = $('result').hidden = $('explanation').hidden = true;
    $('analyze').disabled = $('exercise').disabled = $('explain').disabled = Boolean(stale);
  }

  function moveAt(game, text) {
    const uci = text.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
    return game.move(uci ? { from:uci[1], to:uci[2], promotion:uci[3] } : text, { strict:true });
  }

  function describe(position, result) {
    const game = new window.Chess(position.fen());
    const line = result.variations.find(candidate => candidate.pv[0] === result.bestmove);
    if (!line) throw new Error('Stockfish gav ingen kontrollerbar huvudvariant.');
    const moves = line.pv.slice(0,6).map(uci => moveAt(game,uci));
    const first = moves[0];
    const facts = [
      'Stockfish väljer ' + first.san + ' på djup ' + line.depth + '.',
      'Flytta ' + names[first.piece] + ' från ' + first.from + ' till ' + first.to + '.',
      'Huvudvariant: ' + moves.map(move=>move.san).join(' ') + '.',
    ];
    if (first.captured) facts.push('Draget slår en ' + names[first.captured] + '.');
    if (first.san.endsWith('#')) facts.push('Draget ger schackmatt.');
    else if (first.san.endsWith('+')) facts.push('Draget ger schack.');
    if (line.scoreType === 'cp') facts.push('Motorvärdering för sidan vid draget: ' + (line.score / 100).toFixed(2) + ' bönder.');
    else facts.push(line.score > 0 ? 'Motorn ser matt i ' + line.score + ' drag.' :
      'Motorn bedömer att sidan vid draget blir matt inom ' + Math.abs(line.score) + ' drag.');
    return facts;
  }

  function reveal() {
    $('facts').replaceChildren(...review.facts.map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
    $('result').hidden = false;
  }

  async function analyze(exercise) {
    reset();
    if (window.trainingImportWarning()) return;
    const job = new AbortController();
    request = job;
    $('analyze').disabled = $('exercise').disabled = true;
    try {
      const game = window.PositionRules.readAnalysis(fen.value);
      if (game.isGameOver()) {
        $('status').textContent = game.isCheckmate() ? 'Ställningen är schackmatt.' : 'Ställningen är remi.';
        return;
      }
      const paused = window.trainingSession.pause();
      $('status').textContent = paused ? 'Stockfish analyserar … Analyssessionen är pausad.' : 'Stockfish analyserar …';
      const result = await window.StockfishEngine.analyze(game.fen({forceEnpassantSquare:true}), {depth:14,multiPv:1,signal:job.signal});
      if (job.signal.aborted) return;
      review = { fen:game.fen(), best:result.bestmove, facts:describe(game,result) };
      $('status').textContent = (exercise ? 'Vilket drag rankar Stockfish högst?' : 'Analys klar.') +
        (paused ? ' Analyssessionen kan återupptas i analysfönstret.' : '');
      if (exercise) { $('answer').reset(); $('answer').hidden = false; $('move').focus(); }
      else reveal();
    } catch (error) {
      if (!job.signal.aborted) $('status').textContent = error.message;
    } finally {
      if (!job.signal.aborted) $('analyze').disabled = $('exercise').disabled = false;
    }
  }

  document.addEventListener('mp-import-stale', reset);
  $('analyze').addEventListener('click', () => analyze(false));
  $('exercise').addEventListener('click', () => analyze(true));
  $('answer').addEventListener('submit', event => {
    event.preventDefault();
    if (!review) return;
    try {
      const move = moveAt(new window.Chess(review.fen), $('move').value.trim());
      const correct = move.from + move.to + (move.promotion || '') === review.best;
      $('status').textContent = correct ? 'Ditt drag matchar Stockfishs förstaval.' : 'Ditt drag är lagligt. Här är Stockfishs förstaval.';
      reveal();
    } catch { $('status').textContent = 'Ange ett lagligt drag för sidan vid draget.'; }
  });
  $('explain').addEventListener('click', async () => {
    if (!review) return;
    const job = request;
    $('explain').disabled = true;
    $('explanation').hidden = true;
    let session;
    try {
      const api = window.LanguageModel;
      if (!api || await api.availability(languageOptions) !== 'available') {
        $('language').textContent = 'En färdiginstallerad lokal språkmodell är inte tillgänglig här. De verifierade schackfakta ovan kan fortfarande användas.';
        return;
      }
      job.signal.throwIfAborted();
      $('language').textContent = 'Den lokala modellen formulerar en övningsförklaring på engelska …';
      session = await api.create({ ...languageOptions, signal:job.signal });
      const response = await session.prompt(
        'Use the following verified chess facts to write one short beginner training explanation in English. ' +
        'Do not add moves, evaluations, or factual claims. Describe a general exercise based on the move.\n' +
        review.facts.join('\n'), {signal:job.signal});
      if (job.signal.aborted) return;
      $('language').textContent = 'Förklaring från lokal språkmodell. Schackfakta kontrolleras i listan ovan.';
      $('explanation').textContent = response;
      $('explanation').hidden = false;
    } catch (error) {
      if (!job.signal.aborted) $('language').textContent = 'Språkmodellen kunde inte användas. ' + error.message;
    } finally {
      session?.destroy();
      if (!job.signal.aborted) $('explain').disabled = false;
    }
  });
  document.addEventListener('mp-training-position', reset);
  reset();
}());
