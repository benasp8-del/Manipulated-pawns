import { playUci } from './coach-chess.mjs';

const $ = id => document.getElementById('exercise-' + id);
const board = $('board'), feedback = $('feedback');
// Each list offers a different legal starting position for each level.
const positions = {
  opening: [
    ['', 'Ta plats i centrum med en bonde.'],
    ['e4 e5 Nf3 Nc6', 'Utveckla löparen eller etablera ytterligare centrumkontroll.'],
    ['d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7', 'Håll trycket i centrum medan du förbereder kungssäkerhet.'],
  ],
  tactics: [
    ['e4 e5 Qh5 Nc6 Bc4 Nf6', 'Hitta matt i ett drag.', 1],
    ['f3 e5 g4', 'Hitta matt med svart. Kontrollera diagonalen mot vits kung.', 1],
    ['e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1', 'Utnyttja att svarts kung fortfarande står i centrum. Hitta matt i två.', 2],
  ],
  endgame: [
    ['7k/P7/8/8/8/8/8/4K3 w - - 0 1', 'Promovera bonden till dam.'],
    ['7k/8/5KQ1/8/8/8/8/8 w - - 0 1', 'Hitta ett drag som ger matt. Undvik patt.', 1],
    ['8/8/8/8/4k3/8/4PK2/8 w - - 0 1', 'Förbättra kungens position och försök säkra bondens avancemang.'],
  ],
};
const levels = ['beginner', 'intermediate', 'advanced'];
const indexes = new Map();
const names = { p: 'bonde', n: 'springare', b: 'löpare', r: 'torn', q: 'dam', k: 'kung' };
const release = new URL(import.meta.url).search;
let exercise, selected, response, played, request, player;

function initial(notation) {
  if (notation.includes('/')) return window.PositionRules.readAnalysis(notation);
  const game = new window.Chess();
  for (const move of notation.split(' ').filter(Boolean)) game.move(move);
  return game;
}

function showBoard() {
  const cells = exercise.board().flatMap((row, rank) =>
    row.map((piece, file) => ({ piece, square: 'abcdefgh'[file] + (8 - rank), light: (file + rank) % 2 === 0 })));
  if (player === 'b') cells.reverse();
  const destinations = selected ? exercise.moves({ square: selected, verbose: true }) : [];
  board.replaceChildren(...cells.map(({ piece, square, light }) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'analysis-square ' + (light ? 'light' : 'dark');
    tile.dataset.square = square;
    tile.setAttribute('aria-pressed', String(square === selected));
    tile.setAttribute('aria-label', [square, piece && (piece.color === 'w' ? 'vit ' : 'svart ') + names[piece.type]].filter(Boolean).join(', '));
    if (piece) {
      const image = document.createElement('img');
      image.alt = '';
      image.src = new URL('./ml-prototype/assets/pieces/cburnett/Chess_' + piece.type +
        (piece.color === 'w' ? 'l' : 'd') + 't45.svg' + release, import.meta.url);
      tile.append(image);
    }
    const move = destinations.find(candidate => candidate.to === square);
    if (move) tile.dataset.target = move.captured ? 'capture' : 'empty';
    return tile;
  }));
}

function setup(advance = false) {
  request?.abort();
  request = null;
  const topic = $('topic').value, level = $('level').value, key = topic + level;
  const index = ((indexes.get(key) ?? levels.indexOf(level)) + Number(advance)) % positions[topic].length;
  indexes.set(key, index);
  const [notation, goal, mate] = positions[topic][index];
  exercise = initial(notation);
  player = exercise.turn();
  response = { goal, mate, fen: exercise.fen({ forceEnpassantSquare: true }) };
  selected = played = null;
  $('promotion').disabled = false;
  $('hint').disabled = false;
  $('remember').hidden = true;
  $('goal').textContent = goal + ' ' + (player === 'w' ? 'Vit' : 'Svart') + ' vid draget.';
  feedback.textContent = '';
  showBoard();
}

async function analyze() {
  if (response.engine) return response.engine;
  window.trainingSession.pause();
  const job = new AbortController();
  request = job;
  const result = await window.StockfishEngine.analyze(response.fen, { depth: 13, multiPv: 3, signal: job.signal });
  job.signal.throwIfAborted();
  response.engine = result;
  return result;
}

const resultMove = uci => playUci(new window.Chess(response.fen), uci);
const variation = line => {
  const copy = new window.Chess(response.fen);
  return line.pv.slice(0, 4).map(uci => playUci(copy, uci).san).join(' ');
};
function reportError(error) {
  if (error.name !== 'AbortError') feedback.textContent = 'Kunde inte kontrollera draget. ' + error.message;
}

board.onclick = async event => {
  const square = event.target.closest('button')?.dataset.square;
  if (!square || played || request && !response.engine) return;
  if (exercise.get(square)?.color === player) {
    selected = selected === square ? null : square;
    showBoard();
    board.querySelector('[data-square="' + square + '"]').focus();
    return;
  }
  if (!selected) return;
  try { played = exercise.move({ from: selected, to: square, promotion: $('promotion').value }); }
  catch { feedback.textContent = 'Draget är olagligt. Välj en markerad ruta.'; return; }
  selected = null;
  showBoard();
  $('promotion').disabled = true;
  $('hint').disabled = true;
  feedback.textContent = 'Kontrollerar ' + played.san + ' med Stockfish …';
  const current = response;
  try {
    const result = await analyze();
    if (current !== response) return;
    const best = resultMove(result.bestmove);
    const line = result.variations.find(candidate => candidate.pv[0] === played.lan);
    const winning = response.mate ? exercise.isCheckmate() || (line?.scoreType === 'mate' && line.score === response.mate) :
      result.bestmove === played.lan || Boolean(line && line.scoreType === 'cp' && result.variations[0].scoreType === 'cp' &&
        result.variations[0].score - line.score <= 30);
    let explanation = ' Stockfish väljer ' + best.san + ' på djup ' + result.depth +
      '. Huvudvariant: ' + variation(result.variations[0]) + '.';
    if (exercise.isStalemate()) explanation = ' Ditt drag gav patt.' + explanation;
    else if (exercise.isCheckmate()) explanation = ' Ditt drag gav schackmatt.' + explanation;
    else if (played.captured) explanation = ' Ditt drag slog en ' + names[played.captured] + '.' + explanation;
    if (line && line.scoreType === 'cp' && result.variations[0].scoreType === 'cp') {
      explanation += ' Skillnad mot förstavalet: ' + ((result.variations[0].score - line.score) / 100).toFixed(2) + ' bönder.';
    }
    feedback.textContent = (winning ? 'Bra löst. ' : 'Prova gärna igen. ') + played.san + '.' + explanation;
    $('remember').hidden = winning;
  } catch (error) { reportError(error); }
};

$('hint').onclick = async () => {
  $('hint').disabled = true;
  const current = response;
  try {
    feedback.textContent = 'Tar fram ledtråd …';
    const result = await analyze();
    if (current !== response || played) return;
    const move = resultMove(result.bestmove);
    feedback.textContent = 'Titta på din ' + names[move.piece] + ' på ' + move.from + '. ' + response.goal;
  } catch (error) { reportError(error); }
  finally {
    if (current === response && !played) {
      request = null;
      $('hint').disabled = false;
    }
  }
};
$('remember').onclick = () => {
  if (!played || !response.engine) return;
  const expected = resultMove(response.engine.bestmove);
  document.dispatchEvent(new CustomEvent('mp-coach-mistake', {
    detail: response.goal + ' Jag valde ' + played.san + ', Stockfish föredrog ' + expected.san + '.',
  }));
  $('remember').hidden = true;
  feedback.textContent += ' Sparat i AI-minnet.';
};
$('next').onclick = () => setup(true);
$('retry').onclick = () => setup();
$('topic').onchange = $('level').onchange = () => setup();
setup();
