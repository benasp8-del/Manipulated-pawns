(function (global) {
  'use strict';
  const TYPES = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  let game = null;

  function boardMap(chess) {
    const map = new Map();
    chess.board().forEach((row, r) => row.forEach((piece, c) => {
      if (piece) map.set(String.fromCharCode(97 + c) + (8 - r), (piece.color === 'w' ? 'white' : 'black') + '-' + TYPES[piece.type]);
    }));
    return map;
  }
  function placementOf(cells) {
    if (!Array.isArray(cells) || cells.length !== 64) return { valid: false, message: 'Ogiltig ställning: brädet måste innehålla exakt 64 rutor.' };
    const seen = new Set();
    for (const cell of cells) {
      if (!cell || !/^[a-h][1-8]$/.test(cell.square || '')) return { valid: false, message: 'Ogiltig ställning: en ruta saknas eller har en ogiltig koordinat.' };
      if (seen.has(cell.square)) return { valid: false, message: 'Ogiltig ställning: rutan ' + cell.square + ' förekommer mer än en gång.' };
      seen.add(cell.square);
    }
    if (cells.some(cell => cell.uncertain)) return { valid: false, message: 'Regelkontroll pausad: korrigera osäkra rutor innan positionen godkänns.' };
    const pieces = cells.filter(cell => cell && cell.piece);
    if (pieces.length > 32) return { valid: false, message: 'Ogiltig ställning: högst 32 pjäser får finnas på brädet.' };
    if (pieces.some(cell => !['white', 'black'].includes(cell.piece.color) || !Object.values(TYPES).includes(cell.piece.type))) return { valid: false, message: 'Ogiltig ställning: en ruta innehåller en okänd pjäs eller färg.' };
    const kings = { w: 0, b: 0 };
    pieces.forEach(cell => { if (cell.piece.type === 'king') kings[cell.piece.color === 'white' ? 'w' : 'b']++; });
    if (kings.w !== 1 || kings.b !== 1) return { valid: false, message: 'Ogiltig ställning: positionen måste ha exakt en kung per färg.' };
    if (!global.Chess) return { valid: false, message: 'chess.js kunde inte startas.' };
    const fenRows = [];
    for (let rank = 8; rank >= 1; rank--) {
      let row = '', empty = 0;
      for (let file = 0; file < 8; file++) {
        const cell = cells.find(x => x && x.square === String.fromCharCode(97 + file) + rank), piece = cell && cell.piece;
        if (!piece) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        const char = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' }[piece.type];
        if (!char) return { valid: false, message: 'Okänd pjäs i positionen.' };
        row += piece.color === 'white' ? char.toUpperCase() : char;
      }
      if (empty) row += empty;
      fenRows.push(row);
    }
    return { valid: true, placement: fenRows.join('/') };
  }
  function readAnalysis(fen) {
    const fields = fen.trim().split(/\s+/);
    if (fields.length !== 6 || !/^(?:-|K?Q?k?q?)$/.test(fields[2]) ||
        !/^\d+$/.test(fields[4]) || !/^[1-9]\d*$/.test(fields[5]) ||
        !fields.slice(4).every(n => Number.isSafeInteger(Number(n)))) {
      throw new Error('Ange alla sex FEN-fält med giltiga rockadrättigheter och dragräknare.');
    }
    const position = new global.Chess(fields.join(' '));
    const pieces = position.board().flat().filter(Boolean);
    for (const color of ['w', 'b']) {
      if (pieces.filter(p => p.color === color).length > 16 ||
          pieces.filter(p => p.color === color && p.type === 'p').length > 8) {
        throw new Error('En färg har för många pjäser eller bönder.');
      }
    }
    const waiting = position.turn() === 'w' ? 'b' : 'w';
    const king = pieces.find(p => p.type === 'k' && p.color === waiting);
    if (position.isAttacked(king.square, position.turn())) {
      throw new Error('Kungen för sidan som inte är vid draget står i schack.');
    }
    for (const [right, rook, color, home] of [
      ['K', 'h1', 'w', 'e1'], ['Q', 'a1', 'w', 'e1'],
      ['k', 'h8', 'b', 'e8'], ['q', 'a8', 'b', 'e8'],
    ]) {
      if (fields[2].includes(right) && (position.get(home)?.type !== 'k' ||
          position.get(home)?.color !== color || position.get(rook)?.type !== 'r' ||
          position.get(rook)?.color !== color)) {
        throw new Error('Rockadrätt ' + right + ' kräver rätt kung och torn på sina startrutor.');
      }
    }
    if (fields[3] !== '-') {
      const file = fields[3][0], white = position.turn() === 'w';
      const pawn = position.get(file + (white ? '5' : '4'));
      if (position.get(fields[3]) || position.get(file + (white ? '7' : '2')) ||
          pawn?.type !== 'p' || pawn.color !== waiting || Number(fields[4]) !== 0) {
        throw new Error('En passant kräver ett möjligt föregående dubbelt bondedrag och halvdragsräknare 0.');
      }
    }
    return position;
  }
  function validate(cells) {
    const result = placementOf(cells);
    if (!result.valid) return result;
    try { new global.Chess(result.placement + ' w - - 0 1'); }
    catch (error) { return { valid: false, message: 'Schackreglerna avvisar positionen: ' + error.message }; }
    if (!game) return { valid: true, message: 'Kungar kontrollerade. Kalibrera startställningen för att kontrollera drag.' };
    const pieces = cells.filter(cell => cell.piece);
    const observed = new Map(pieces.map(cell => [cell.square, cell.piece.color + '-' + cell.piece.type]));
    if (sameMap(observed, boardMap(game))) return { valid: true, message: 'Positionen stämmer med senast godkända drag.' + checkMessage(game), fen: game.fen() };
    const legal = game.moves({ verbose: true });
    for (const move of legal) {
      const candidate = new global.Chess(game.fen());
      candidate.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
      if (sameMap(observed, boardMap(candidate))) { game = candidate; return { valid: true, message: 'Positionen stämmer med ett lagligt drag (' + move.san + ').' + checkMessage(candidate), fen: candidate.fen() }; }
    }
    return { valid: false, message: 'Positionen matchar inte ett lagligt nästa drag från den senast kontrollerade ställningen.' };
  }
  function validateVision(cells) {
    const previousFen = game && game.fen();
    const strict = validate(cells);
    if (strict.valid) return { ...strict, advanced: Boolean(strict.fen && strict.fen !== previousFen) };
    if (!game || !Array.isArray(cells) || cells.length !== 64 || !cells.some(cell => cell && cell.uncertain)) return { ...strict, advanced: false };

    const seen = new Set();
    for (const cell of cells) {
      if (!cell || !/^[a-h][1-8]$/.test(cell.square || '') || seen.has(cell.square) || typeof cell.occupied !== 'boolean') return { ...strict, advanced: false };
      seen.add(cell.square);
    }
    if (cells.filter(cell => cell.occupied).length > 32) return { valid: false, message: 'Ogiltig ställning: högst 32 pjäser får finnas på brädet.', advanced: false };

    const previous = boardMap(game), candidates = [];
    for (const move of game.moves({ verbose: true })) {
      const next = new global.Chess(game.fen());
      next.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
      const expected = boardMap(next);
      let compatible = true;
      for (const cell of cells) {
        const oldPiece = previous.get(cell.square), expectedPiece = expected.get(cell.square);
        if (cell.occupied !== Boolean(expectedPiece)) { compatible = false; break; }
        const changed = oldPiece !== expectedPiece;
        if (!expectedPiece) continue;
        const actual = cell.piece && cell.piece.color + '-' + TYPES[({ king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' })[cell.piece.type]];
        if (!cell.uncertain) {
          if (actual !== expectedPiece) { compatible = false; break; }
          continue;
        }
        // A known piece on an unchanged square may be carried forward from the
        // last approved board. A newly occupied square needs visual support for
        // the expected identity; chess legality alone is never enough.
        if (changed) {
          const evidence = Array.isArray(cell.candidateClasses) ? cell.candidateClasses.find(item => item.color + '-' + TYPES[({ king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' })[item.type]] === expectedPiece) : null;
          const bestDistance = cell.candidateClasses?.[0]?.distance ?? Infinity;
          if (!evidence || evidence.matchScore < .72 || evidence.distance > bestDistance + .08) { compatible = false; break; }
        } else if (oldPiece !== expectedPiece) { compatible = false; break; }
      }
      if (compatible) candidates.push({ next, move });
    }
    if (candidates.length !== 1) return { valid: false, message: 'Regelkontroll pausad: bildinformationen räcker inte för att bekräfta ett enda lagligt drag.', advanced: false };
    const { next, move } = candidates[0];
    game = next;
    return { valid: true, advanced: true, message: 'Positionen bekräftar lagligt drag ' + move.san + ' med visuell pjäsinformation.' + checkMessage(next), fen: next.fen() };
  }
  function sameMap(a, b) { if (a.size !== b.size) return false; for (const [square, piece] of a) if (b.get(square) !== piece) return false; return true; }
  function checkMessage(position) { return position.isCheck() ? ' ' + (position.turn() === 'w' ? 'Vit' : 'Svart') + ' står i schack.' : ''; }
  function resetStart() { game = new global.Chess(); }
  function legalMoves() { return game ? game.moves({ verbose: true }) : []; }
  global.PositionRules = { validate, validateVision, placementOf, readAnalysis, resetStart, legalMoves };
}(window));
