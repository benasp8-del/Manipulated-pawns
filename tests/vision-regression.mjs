import { Chess } from '../chess.js';

globalThis.window = globalThis;
globalThis.Chess = Chess;
await import('../board-vision.js');
await import('../position-rules.js');

const board = { x: 0, y: 0, size: 480, orientation: 'white-bottom' };
const cases = [
  ['Startställning', new Chess()],
  ['Mitt i partiet', new Chess('r1bq1rk1/1pp1bppp/p1np1n2/4p3/B3P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 8'), { light: [236,226,210], dark: [89,115,103], white: [249,246,231], black: [28,33,30], scale: .94 }],
  ['Flera slagna pjäser', new Chess('r3k2r/pp3ppp/2p5/3p4/3P4/2P5/PP3PPP/R3K2R w KQkq - 0 18'), { light: [197,214,224], dark: [84,111,135], white: [251,250,242], black: [16,21,28], scale: 1.05 }],
  ['Kung i schack', new Chess('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'), { scale: .97 }]
];

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i], [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function silhouette(type, x, y) {
  const polygons = {
    pawn: [[.5,.08],[.68,.22],[.64,.38],[.56,.43],[.69,.75],[.85,.88],[.15,.88],[.31,.75],[.44,.43],[.36,.38],[.32,.22]],
    rook: [[.16,.08],[.38,.08],[.38,.2],[.62,.2],[.62,.08],[.84,.08],[.84,.34],[.72,.38],[.75,.79],[.9,.88],[.1,.88],[.25,.79],[.28,.38],[.16,.34]],
    bishop: [[.5,.05],[.7,.2],[.62,.36],[.74,.69],[.9,.84],[.86,.9],[.14,.9],[.1,.84],[.26,.69],[.38,.36],[.3,.2]],
    queen: [[.1,.12],[.28,.32],[.36,.08],[.49,.31],[.66,.08],[.73,.34],[.91,.13],[.78,.55],[.75,.78],[.91,.9],[.09,.9],[.25,.78],[.22,.55]],
    king: [[.45,.04],[.55,.04],[.55,.22],[.72,.22],[.72,.31],[.55,.31],[.58,.48],[.73,.78],[.9,.9],[.1,.9],[.27,.78],[.42,.48],[.45,.31],[.28,.31],[.28,.22],[.45,.22]],
    knight: [[.14,.9],[.21,.69],[.34,.5],[.27,.31],[.38,.13],[.66,.08],[.87,.26],[.72,.32],[.84,.45],[.67,.43],[.78,.59],[.72,.77],[.9,.9]]
  };
  if (type === 'knight') return insidePolygon(x, y, polygons.knight);
  return insidePolygon(x, y, polygons[type]);
}
function render(chess, theme = {}) {
  const data = new Uint8ClampedArray(480 * 480 * 4);
  const lightSquare = theme.light || [226, 218, 198], darkSquare = theme.dark || [108, 132, 112], whitePiece = theme.white || [255, 255, 255], blackPiece = theme.black || [18, 20, 18], scale = theme.scale || 1;
  for (let y = 0; y < 480; y++) for (let x = 0; x < 480; x++) {
    const squareX = Math.floor(x / 60), squareY = Math.floor(y / 60), light = (squareX + squareY) % 2 === 0;
    let rgb = light ? lightSquare : darkSquare;
    const piece = chess.board()[squareY]?.[squareX];
    if (piece) {
      let u = (x % 60 - 7) / 46, v = (y % 60 - 3) / 54;
      u = (u - .5) / scale + .5; v = (v - .5) / scale + .5;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && silhouette(({ p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king' })[piece.type], u, v)) rgb = piece.color === 'w' ? whitePiece : blackPiece;
    }
    const i = (y * 480 + x) * 4; data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255;
  }
  return { data, width: 480, height: 480 };
}
function truthMap(chess) {
  const out = new Map();
  chess.board().forEach((row, r) => row.forEach((piece, c) => {
    if (piece) out.set(String.fromCharCode(97 + c) + (8 - r), (piece.color === 'w' ? 'white-' : 'black-') + ({ p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king' })[piece.type]);
  }));
  return out;
}

const startImage = render(new Chess());
const startPieces = BoardVision.analyzePieces(startImage, board, null);
console.log('Startpositions kandidater:', startPieces.length);
const calibration = BoardVision.learnStartPosition(startImage, board, startPieces);
if (calibration.error) throw new Error('Kalibrering misslyckades: ' + calibration.error);
const templates = calibration.templates;
console.log(`Kalibrering: ${calibration.exampleCount} individuella referenser, ${Object.keys(templates).length}/12 färg- och pjäsgrupper.`);
const uncertainOrientation = BoardVision.analyzeSquares(startImage, { ...board, orientationConfidence: 0 }, templates);
if (uncertainOrientation.some(cell => cell.occupied && !cell.uncertain)) throw new Error('Positionen godkändes trots osäker brädorientering.');
console.log('Orientering: osäker orientering blockerar pjäsidentifieringens godkännande.');
for (const [name, chess, theme] of cases) {
  const expected = truthMap(chess), cells = BoardVision.analyzeSquares(render(chess, theme), board, templates), found = new Map();
  for (const cell of cells) if (cell.piece) found.set(cell.square, cell.piece.color + '-' + cell.piece.type);
  let correct = 0, wrong = 0, missed = 0, unsure = 0;
  const cellsBySquare = new Map(cells.map(cell => [cell.square, cell]));
  const perPiece = new Map();
  for (const [square, piece] of expected) {
    const type = piece.replace('-', ' ');
    if (!perPiece.has(type)) perPiece.set(type, { total: 0, right: 0 });
    const score = perPiece.get(type); score.total++;
    if (found.get(square) === piece) { correct++; score.right++; } else if (found.has(square)) wrong++; else {
      missed++;
      if (!cellsBySquare.get(square)?.uncertain) throw new Error('En pjäs saknades utan osäkerhetsmarkering på ' + square + '.');
    }
  }
  for (const cell of cells) if (cell.uncertain) unsure++;
  for (const cell of cells) if (cell.occupied && (cell.matchScore < .72 || cell.marginScore < .5) && !cell.uncertain) throw new Error('Låg matchpoäng eller klassmarginal saknar osäkerhetsmarkering på ' + cell.square + '.');
  const matchValues = cells.filter(cell => cell.occupied).map(cell => cell.matchScore);
  const marginValues = cells.filter(cell => cell.occupied).map(cell => cell.marginScore);
  const averageMatch = matchValues.reduce((sum, value) => sum + value, 0) / Math.max(1, matchValues.length);
  const averageMargin = marginValues.reduce((sum, value) => sum + value, 0) / Math.max(1, marginValues.length);
  const falsePositives = [...found.keys()].filter(square => !expected.has(square));
  console.log(`${name}: rätt ${correct}/${expected.size}; fel ${wrong}; missade ${missed}; falska rutor ${falsePositives.length}; osäkra rutor ${unsure}.`);
  console.log(`  Matchpoäng i snitt: ${Math.round(averageMatch * 100)}; klassmarginal i snitt: ${Math.round(averageMargin * 100)} (bildpoäng, inte sannolikheter).`);
  console.log('  Per pjäs: ' + [...perPiece].map(([type, score]) => `${type} ${score.right}/${score.total}`).join(', '));
  if (name === 'Startställning' && (correct !== 32 || wrong || missed || falsePositives.length)) throw new Error('Startställningen kände inte igen alla pjäser.');
  if (name === 'Kung i schack' && !chess.isCheck()) throw new Error('Testställningen placerade inte kungen i schack.');
}

function rulesCells(chess) {
  const pieces = truthMap(chess);
  return Array.from({ length: 64 }, (_, index) => {
    const square = String.fromCharCode(97 + (index % 8)) + (8 - Math.floor(index / 8)), value = pieces.get(square);
    if (!value) return { square, piece: null, uncertain: false };
    const [color, type] = value.split('-');
    return { square, piece: { color, type }, uncertain: false };
  });
}
const tracker = PositionRules;
tracker.resetStart();
const startCheck = tracker.validate(rulesCells(new Chess()));
if (!startCheck.valid || startCheck.fen !== new Chess().fen()) throw new Error('Regelkontrollen avvisade startställningen eller skapade fel FEN.');
const missingKing = rulesCells(new Chess()); missingKing.find(cell => cell.square === 'e8').piece = null;
if (tracker.validate(missingKing).valid) throw new Error('Regelkontrollen godkände en position utan svart kung.');
if (tracker.validate(missingKing.slice(1)).message !== 'Ogiltig ställning: brädet måste innehålla exakt 64 rutor.') throw new Error('Regelkontrollen validerade inte antalet rutor.');
const duplicateSquare = rulesCells(new Chess()); duplicateSquare[1].square = duplicateSquare[0].square;
if (!tracker.validate(duplicateSquare).message.includes('förekommer mer än en gång')) throw new Error('Regelkontrollen upptäckte inte en dubbel ruta.');
const tooManyPieces = rulesCells(new Chess()); tooManyPieces.find(cell => cell.square === 'a3').piece = { color: 'white', type: 'pawn' };
if (!tracker.validate(tooManyPieces).message.includes('högst 32')) throw new Error('Regelkontrollen upptäckte inte fler än 32 pjäser.');
const played = new Chess();
played.move('e4');
const uncertainE4 = rulesCells(played); uncertainE4.find(cell => cell.square === 'e4').uncertain = true;
const withheld = tracker.validate(uncertainE4);
if (withheld.valid || withheld.fen) throw new Error('Osäker position godkändes eller fick en FEN.');
if (!tracker.validate(rulesCells(new Chess())).valid) throw new Error('Osäker position ändrade den senast godkända schackställningen.');
const e4Check = tracker.validate(rulesCells(played));
if (!e4Check.valid || e4Check.fen !== played.fen()) throw new Error('Regelkontrollen avvisade lagliga draget e4 eller skapade fel FEN.');
const impossible = rulesCells(played);
impossible.find(cell => cell.square === 'a2').piece = null;
impossible.find(cell => cell.square === 'a3').piece = { color: 'white', type: 'pawn' };
if (tracker.validate(impossible).valid) throw new Error('Regelkontrollen godkände två drag från samma sida.');
tracker.resetStart();
const checkingLine = new Chess();
for (const move of ['e4', 'f6', 'd4', 'g5', 'Qh5#']) {
  checkingLine.move(move);
  const result = tracker.validate(rulesCells(checkingLine));
  if (!result.valid) throw new Error('Regelkontrollen avvisade laglig dragserie: ' + move);
  if (move === 'Qh5#' && !result.message.includes('Svart står i schack.')) throw new Error('Schack upptäcktes inte i den lagliga dragserien.');
}
for (const [label, fen, moves, flag] of [
  ['slag', undefined, ['e4','d5','exd5'], 'c'],
  ['rockad', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', [], 'k'],
  ['promotion', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', [], 'p'],
  ['en passant', undefined, ['e4','a6','e5','d5'], 'e']
]) {
  const chess = new Chess(fen);
  for (const move of moves) chess.move(move);
  if (!chess.moves({ verbose: true }).some(move => move.flags.includes(flag))) throw new Error('chess.js saknar väntat drag för ' + label + '.');
  console.log('chess.js specialdrag (' + label + '): PASS');
}
console.log('Regelkontroll: start och lagliga drag godkända; omöjligt drag avvisat.');
const approved = tracker.placementOf(rulesCells(new Chess()));
if (approved.placement !== new Chess().fen().split(' ')[0] || tracker.placementOf(uncertainE4).valid) {
  throw new Error('Placering för träningsanalys måste vara komplett och säker.');
}
const analysisFen = '4k3/8/8/3pP3/8/8/8/R3K2R w KQ d6 0 42';
const analysisPosition = tracker.readAnalysis(analysisFen);
if (analysisPosition.fen({ forceEnpassantSquare: true }) !== analysisFen ||
    !analysisPosition.moves().includes('exd6') || !analysisPosition.moves().includes('O-O')) {
  throw new Error('Fenfält för träningsanalys ändrades eller tappade ett lagligt drag.');
}
for (const fen of [
  analysisFen.replace('d6 0', 'd6 2'),
  analysisFen.replace('d6', 'c6'),
  analysisFen.replace('KQ', 'KQk'),
  '7k/6Q1/6K1/8/8/8/8/8 w - - 0 1',
]) {
  let rejected = false;
  try { tracker.readAnalysis(fen); } catch { rejected = true; }
  if (!rejected) throw new Error('Ogiltig tränings-FEN godkändes.');
}
console.log('Tränings-FEN: placering, rockad, en passant och dragräknare kontrollerade.');
