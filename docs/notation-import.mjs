export function readNotation(text, Chess, readFen) {
  const input = text.trim();
  if (!input || input.length > 200_000) throw Error('Ange en FEN eller ett enskilt PGN-parti på högst 200 000 tecken.');
  const exact = game => game.fen({ forceEnpassantSquare: true });
  if (/^[prnbqkPRNBQK1-8]+\//.test(input)) {
    try { return { type: 'FEN', positions: [{ label: 'Importerad ställning', fen: exact(readFen(input)) }] }; }
    catch (error) { throw Error('Ogiltig FEN. ' + error.message); }
  }
  const game = new Chess();
  try { game.loadPgn(input, { strict: true }); }
  catch { throw Error('PGN kunde inte läsas. Kontrollera att texten innehåller ett lagligt parti.'); }
  const history = game.history({ verbose: true });
  const start = history[0]?.before || exact(game);
  if (!history.length && !game.getHeaders().FEN) throw Error('PGN innehåller varken drag eller en uttrycklig startställning.');
  if (history.length > 1200) throw Error('PGN innehåller fler än 1 200 halvdrag.');
  const headers = game.getHeaders();
  if (headers.FEN) readFen(headers.FEN);
  const replay = readFen(headers.FEN || start);
  const positions = [{ label: 'Start', fen: exact(replay) }];
  for (const move of history) {
    const turnNumber = exact(replay).split(' ')[5];
    const prefix = turnNumber + (move.color === 'w' ? '. ' : '… ');
    replay.move({ from: move.from, to: move.to, promotion: move.promotion });
    const fen = exact(replay);
    readFen(fen);
    positions.push({ label: prefix + move.san, fen });
  }
  return { type: 'PGN', positions };
}

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById('notation-' + id);
  const form = $('form'), field = $('text'), file = $('file'), picker = $('position');
  let reviewed, revision = 0;
  const status = (message, kind = 'info') => {
    $('status').textContent = message;
    $('status').dataset.kind = kind;
  };
  function invalidate() {
    revision++;
    reviewed = null;
    $('confirm').checked = false;
    $('review').hidden = true;
    status('Granska ställningen innan du överför den.');
  }
  function describe() {
    const selected = reviewed?.positions[Number(picker.value)];
    if (!selected) return;
    $('fen').textContent = selected.fen;
    status(reviewed.type === 'PGN' ? 'Huvudlinjen är kontrollerad. Valt halvdrag ' + picker.value +
      ' av ' + (reviewed.positions.length - 1) + '. Kontrollera FEN före överföring.' : 'FEN är regelkontrollerad. Kontrollera ställningen före överföring.');
  }
  function review() {
    invalidate();
    try {
      reviewed = readNotation(field.value, window.Chess, window.PositionRules.readAnalysis);
      picker.replaceChildren(...reviewed.positions.map(({ label }, index) => new Option(label, index)));
      picker.value = reviewed.positions.length - 1;
      $('pick').hidden = reviewed.type !== 'PGN';
      $('review').hidden = false;
      describe();
    } catch (error) { status(error.message, 'error'); }
  }
  field.addEventListener('input', invalidate);
  picker.addEventListener('change', () => {
    revision++;
    $('confirm').checked = false;
    describe();
  });
  $('confirm').addEventListener('change', () => { revision++; });
  form.addEventListener('submit', event => { event.preventDefault(); review(); });
  file.addEventListener('change', async () => {
    const [selected] = file.files;
    if (!selected) return;
    invalidate();
    const current = revision;
    try {
      if (selected.size > 200_000) throw Error('Välj en fil på högst 200 kB.');
      const content = await selected.text();
      if (current !== revision) return;
      field.value = content;
      review();
    } catch (error) { if (current === revision) status(error.message, 'error'); }
    finally { file.value = ''; }
  });
  let sending = false;
  async function send(toSession) {
    const selected = reviewed?.positions[Number(picker.value)];
    if (!selected || sending) return;
    if (!$('confirm').checked) { status('Bekräfta först att ställningen är avsedd för träning.', 'error'); return; }
    const current = revision;
    const source = reviewed.type === 'PGN' ? 'pgn' : 'notation';
    sending = true;
    try {
      if (toSession && !window.trainingSession.active && !await window.trainingSession.startImport()) {
        if (current === revision) status('Välj träningsfärg och starta analysfönstret igen.', 'error');
        return;
      }
      if (current !== revision) return;
      window.loadTrainingFen(selected.fen, { source });
      status('Godkänd ' + reviewed.type + ' överförd till träningsbrädet.', 'success');
    } catch (error) { status(error.message, 'error'); }
    finally { sending = false; }
  }
  $('send').addEventListener('click', () => void send(true));
  $('board').addEventListener('click', () => void send(false));
}
