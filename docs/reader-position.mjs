export function prepareNextPosition(readFen, previousFen, placement) {
  const previous = readFen(previousFen);
  if (previous.fen().split(' ')[0] === placement) return { state: 'same' };
  let match;
  for (const move of previous.moves({ verbose: true })) {
    const played = previous.move(move);
    const fields = previous.fen({ forceEnpassantSquare: true }).split(' ');
    previous.undo();
    if (fields[0] !== placement) continue;
    if (match) return { state: 'ambiguous' };
    // FEN records the target of every double pawn move, including when
    // chess.js omits it because the opposing side cannot capture.
    if (played.isBigPawn()) {
      fields[3] = played.from[0] + (Number(played.from[1]) + Number(played.to[1])) / 2;
    }
    const fen = fields.join(' ');
    readFen(fen);
    match = { state: 'ready', fen, move: played.san, from: played.from, to: played.to };
  }
  return match || { state: 'unmatched' };
}
