export function playUci(game, uci) {
  return game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
}

export function trainingNotes(question) {
  const subjects = [
    [/centr|öppning|utveckl/i, 'Centrumrutorna är d4, e4, d5 och e5. Centrumkontroll ger pjäserna fler vägar. Tidig utveckling av lätta pjäser och kungssäkerhet konkurrerar ibland med att ta mer plats.'],
    [/rockad|rocker/i, 'Vid rockad flyttar kungen två rutor mot tornet och tornet ställs på andra sidan kungen. Båda pjäserna måste vara oberörda och mellanrummen tomma. Kungen får inte stå i, passera genom eller landa i schack.'],
    [/passant/i, 'En passant kan göras direkt efter att motståndarens bonde gått två steg och passerat en ruta som din bonde angriper. Din bonde går till den passerade rutan och den andra bonden tas bort.'],
    [/promotion|promover/i, 'En bonde som når sista raden byts omedelbart till dam, torn, löpare eller springare av samma färg.'],
    [/gaffel|bindning|spett|taktik/i, 'En gaffel angriper två mål samtidigt. Vid en bindning skulle den främre pjäsen blotta ett viktigare mål om den flyttade. Vid ett spett angrips det viktigare målet först.'],
    [/patt|schackmatt/i, 'Schackmatt kräver att kungen står i schack och sidan saknar lagliga drag. Patt innebär att sidan saknar lagliga drag utan att stå i schack; det ger remi.'],
    [/slutspel|opposition/i, 'I kung- och bondeslutspel är en aktiv kung ofta viktig. Vid direkt opposition står kungarna med en ruta emellan och sidan vid draget kan tvingas lämna vägen fri, beroende på bondens placering och möjliga väntedrag.'],
  ];
  return subjects.filter(([pattern]) => pattern.test(question)).slice(0, 2).map(([, note]) => note);
}

export async function collectFacts(fen, signal, suggestedMove = '') {
  const game = window.PositionRules.readAnalysis(fen);
  const exact = game.fen({ forceEnpassantSquare: true });
  const facts = ['FEN: ' + exact, (game.turn() === 'w' ? 'Vit' : 'Svart') + ' vid draget.'];
  if (game.isCheck()) facts.push('Sidan vid draget står i schack.');
  if (game.isGameOver()) {
    facts.push(game.isCheckmate() ? 'Schackmatt.' : game.isStalemate() ? 'Patt.' : 'Remi enligt ställningen.');
    return facts;
  }
  window.trainingSession.pause();
  const result = await window.StockfishEngine.analyze(exact, { depth: 13, multiPv: 3, signal });
  const score = line => line.scoreType === 'mate' ? 'mattvärde ' + line.score : (line.score / 100).toFixed(2) + ' bönder';
  for (const [index, line] of result.variations.entries()) {
    const copy = new window.Chess(exact);
    const moves = line.pv.slice(0, 6).map(uci => playUci(copy, uci));
    if (!moves.length) continue;
    const first = moves[0];
    facts.push((index === 0 ? 'Stockfishs förstaval ' : 'Alternativ ') + first.san +
      ' (' + first.from + '–' + first.to + '), djup ' + line.depth + ', ' + score(line) +
      ' för sidan vid draget. Variant ' + moves.map(move => move.san).join(' ') + '.');
  }
  if (suggestedMove) {
    const copy = new window.Chess(exact);
    let move;
    try { move = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(suggestedMove) ? playUci(copy, suggestedMove) : copy.move(suggestedMove, { strict: true }); }
    catch { facts.push('Det angivna draget ' + suggestedMove + ' är olagligt i den bifogade ställningen.'); }
    if (move) {
      if (copy.isCheckmate()) facts.push(move.san + ' är schackmatt.');
      else if (copy.isGameOver()) facts.push(move.san + ' ger remi.');
      else {
        const reply = await window.StockfishEngine.analyze(copy.fen({ forceEnpassantSquare: true }), { depth: 13, multiPv: 1, signal });
        const line = reply.variations[0];
        if (line) {
          facts.push('Efter det föreslagna draget ' + move.san + ' svarar Stockfish ' + playUci(copy, reply.bestmove).san +
            ' med ' + score(line) + ' ur motståndarens perspektiv, på djup ' + line.depth + '.');
        }
      }
    }
  }
  return facts;
}
