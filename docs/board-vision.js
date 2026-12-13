(function (global) {
  'use strict';

  const FILES = 'abcdefgh';
  const TYPES = ['king', 'queen', 'rook', 'bishop', 'knight', 'pawn'];
  const SYMBOLS = { white: { king: '♔', queen: '♕', rook: '♖', bishop: '♗', knight: '♘', pawn: '♙' }, black: { king: '♚', queen: '♛', rook: '♜', bishop: '♝', knight: '♞', pawn: '♟' } };
  const GRID = 18;

  function pixel(image, x, y) {
    const ix = Math.max(0, Math.min(image.width - 1, Math.round(x)));
    const iy = Math.max(0, Math.min(image.height - 1, Math.round(y)));
    const i = (iy * image.width + ix) * 4;
    return [image.data[i], image.data[i + 1], image.data[i + 2]];
  }
  function luminance(rgb) { return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2]; }
  function gridScore(image, x, y, size) {
    const sums = [0, 0], squares = [0, 0], counts = [0, 0];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) for (const t of [.22, .78]) {
      const parity = (r + c) & 1, value = luminance(pixel(image, x + (c + t) * size / 8, y + (r + t) * size / 8));
      sums[parity] += value; squares[parity] += value * value; counts[parity]++;
    }
    const means = sums.map((v, i) => v / counts[i]);
    const spread = means.map((v, i) => Math.sqrt(Math.max(0, squares[i] / counts[i] - v * v)));
    return { contrast: Math.abs(means[0] - means[1]) - (spread[0] + spread[1]) * .45, means };
  }
  function detectBoard(image) {
    const min = Math.min(image.width, image.height);
    if (min < 120) return null;
    let rough = null;
    for (let size = Math.max(120, Math.floor(min * .32)); size <= min; size += 12) {
      const step = Math.max(6, Math.floor(size / 14));
      for (let y = 0; y + size <= image.height; y += step) for (let x = 0; x + size <= image.width; x += step) {
        const q = gridScore(image, x, y, size), score = q.contrast + size * .003;
        if (!rough || score > rough.score) rough = { x, y, size, score, means: q.means };
      }
    }
    if (!rough) return null;
    let best = null;
    for (let size = Math.max(120, rough.size - 24); size <= Math.min(min, rough.size + 24); size += 2)
      for (let y = Math.max(0, rough.y - 14); y <= Math.min(image.height - size, rough.y + 14); y += 2)
        for (let x = Math.max(0, rough.x - 14); x <= Math.min(image.width - size, rough.x + 14); x += 2) {
          const q = gridScore(image, x, y, size), objective = q.contrast + size * .08;
          if (!best || objective > best.objective) best = { x, y, size, score: q.contrast, objective, means: q.means };
        }
    if (!best || best.score < 18) return null;
    const dark = best.means[0] < best.means[1] ? 0 : 1;
    // Checkerboard parity is unchanged by a 180° rotation, so it cannot tell
    // which player is at the bottom. Use the signed piece/background contrast
    // on the back two ranks; this is stable across square colors and highlights.
    const edgeTone = (rows) => {
      const tones = [];
      for (const row of rows) for (let col = 0; col < 8; col++) {
        const sample = sampleSquare(image, best, row, col);
        if (sample.occupancy >= .13 && Math.abs(sample.colorTone) >= .035) tones.push(sample.colorTone);
      }
      return tones.length ? tones.reduce((sum, tone) => sum + tone, 0) / tones.length : 0;
    };
    const topTone = edgeTone([0, 1]), bottomTone = edgeTone([6, 7]);
    const toneSeparation = Math.abs(topTone - bottomTone);
    if (topTone * bottomTone < 0 && toneSeparation > .09) {
      best.orientation = topTone > bottomTone ? 'black-bottom' : 'white-bottom';
      best.orientationConfidence = Math.min(1, toneSeparation / .35);
    } else {
      // Fallback convention for positions where edge ranks provide too little
      // color evidence (for example a sparse endgame).
      best.orientation = dark === 1 ? 'white-bottom' : 'black-bottom';
      best.orientationConfidence = 0;
    }
    best.confidence = Math.max(0, Math.min(99, Math.round((best.score - 18) * .9)));
    return best;
  }
  function backgroundColors(image, board) {
    const sums = [[0, 0, 0], [0, 0, 0]], counts = [0, 0], cell = board.size / 8;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) for (const oy of [.17, .83]) for (const ox of [.17, .83]) {
      const parity = (r + c) & 1, color = pixel(image, board.x + (c + ox) * cell, board.y + (r + oy) * cell);
      color.forEach((v, i) => sums[parity][i] += v); counts[parity]++;
    }
    return sums.map((v, i) => v.map(n => n / counts[i]));
  }
  function localBackground(image, board, row, col) {
    const cell = board.size / 8, bins = new Map(), samples = 17;
    // Board bounds can be a few pixels off after a browser-tab capture is resized.
    // Corner-only sampling then mixes this square with its neighbours and makes a
    // plain square look fully occupied. Estimate the background from its dominant
    // interior colour instead; piece art and move dots cover less than half a square.
    for (let y = 0; y < samples; y++) for (let x = 0; x < samples; x++) {
      const color = pixel(image, board.x + (col + .08 + x * .84 / (samples - 1)) * cell, board.y + (row + .08 + y * .84 / (samples - 1)) * cell);
      const key = ((color[0] >> 3) << 10) | ((color[1] >> 3) << 5) | (color[2] >> 3);
      let bin = bins.get(key);
      if (!bin) { bin = { count: 0, rgb: [0, 0, 0] }; bins.set(key, bin); }
      bin.count++; color.forEach((value, channel) => bin.rgb[channel] += value);
    }
    let dominant = null;
    for (const bin of bins.values()) if (!dominant || bin.count > dominant.count) dominant = bin;
    return dominant ? dominant.rgb.map(value => value / dominant.count) : [0, 0, 0];
  }
  function sampleSquare(image, board, row, col) {
    const cell = board.size / 8, mask = new Uint8Array(GRID * GRID), parity = (row + col) & 1;
    let changed = 0, minX = GRID, minY = GRID, maxX = -1, maxY = -1, luminances = [];
    const bg = localBackground(image, board, row, col);
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const color = pixel(image, board.x + (col + .19 + x * .62 / (GRID - 1)) * cell, board.y + (row + .19 + y * .62 / (GRID - 1)) * cell);
      const delta = Math.hypot(color[0] - bg[0], color[1] - bg[1], color[2] - bg[2]);
      if (delta > 24) { mask[y * GRID + x] = 1; changed++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); luminances.push(luminance(color)); }
    }
    luminances.sort((a, b) => a - b);
    const median = luminances.length ? luminances[Math.floor(luminances.length / 2)] : 0;
    const width = maxX >= minX ? maxX - minX + 1 : 0, height = maxY >= minY ? maxY - minY + 1 : 0;
    return { mask, occupancy: changed / mask.length, minX, minY, maxX, maxY, aspect: height ? width / height : 0, colorTone: (median - luminance(bg)) / 255, foregroundTone: median / 255, grid: GRID };
  }
  function normalizedMask(mask, minX, minY, maxX, maxY) {
    const result = new Uint8Array(GRID * GRID), width = maxX - minX + 1, height = maxY - minY + 1;
    if (width <= 0 || height <= 0) return result;
    // Resample the observed silhouette into a standard body box to tolerate different piece scale.
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const sx = minX + x * (width - 1) / (GRID - 1), sy = minY + y * (height - 1) / (GRID - 1);
      result[y * GRID + x] = mask[Math.round(sy) * GRID + Math.round(sx)];
    }
    return result;
  }
  function silhouetteDistance(a, b) {
    let onA = 0, onB = 0, overlap = 0;
    for (let i = 0; i < a.length; i++) { if (a[i]) onA++; if (b[i]) onB++; if (a[i] && b[i]) overlap++; }
    return onA + onB ? 1 - (2 * overlap) / (onA + onB) : 1;
  }
  function projectionDistance(a, b) {
    // Row and column occupancy profiles retain useful crown/body details that
    // whole-mask IoU can blur after tiny scale or antialiasing changes.
    const side = Math.round(Math.sqrt(a.length));
    if (side * side !== a.length || b.length !== a.length) return 1;
    let error = 0;
    for (let axis = 0; axis < 2; axis++) for (let line = 0; line < side; line++) {
      let left = 0, right = 0;
      for (let offset = 0; offset < side; offset++) {
        const i = axis === 0 ? line * side + offset : offset * side + line;
        left += a[i] ? 1 : 0; right += b[i] ? 1 : 0;
      }
      error += Math.abs(left - right) / side;
    }
    return error / (side * 2);
  }
  function toneDistance(a, b) {
    const floor = .035;
    if (Math.abs(a) < floor || Math.abs(b) < floor) return .55;
    if (Math.sign(a) !== Math.sign(b)) return 1;
    // Highlights change contrast magnitude; preserve the stable light/dark polarity.
    return Math.min(.25, Math.abs(Math.abs(a) - Math.abs(b)) * .2);
  }
  function classify(sample, templates) {
    if (!templates) return { color: 'unknown', type: 'unknown', certainty: 0, matchScore: 0, marginScore: 0, candidates: [] };
    const shape = normalizedMask(sample.mask, sample.minX, sample.minY, sample.maxX, sample.maxY), classes = new Map();
    for (const [key, examples] of Object.entries(templates)) {
      if (!Array.isArray(examples)) continue;
      const split = key.indexOf('-'), color = key.slice(0, split), type = key.slice(split + 1);
      if (!['white', 'black'].includes(color) || !TYPES.includes(type)) continue;
      const distances = [];
      for (const example of examples) {
        const hasRaw = Boolean(example && example.raw), rawRef = hasRaw ? example.raw : example && example.mask ? example.mask : example;
        const shapeRef = example && example.shape ? example.shape : example && example.mask ? example.mask : example;
        if (!rawRef || rawRef.length !== sample.mask.length || !shapeRef || shapeRef.length !== shape.length) continue;
        const shapeDistance = silhouetteDistance(shape, shapeRef), rawDistance = hasRaw ? silhouetteDistance(sample.mask, rawRef) : shapeDistance;
        const aspectDistance = Number.isFinite(example.aspect) ? Math.min(1, Math.abs(sample.aspect - example.aspect)) : 0;
        const colorDistance = Number.isFinite(example.tone) ? toneDistance(sample.colorTone, example.tone) : .55;
        const profileDistance = projectionDistance(shape, shapeRef);
        distances.push(rawDistance * .20 + shapeDistance * .40 + profileDistance * .14 + aspectDistance * .12 + colorDistance * .14);
      }
      if (!distances.length) continue;
      distances.sort((a, b) => a - b);
      // Use the two closest examples when available. A single unusual template
      // cannot dominate the class, and one bad comparison has less influence.
      const count = Math.min(2, distances.length);
      const distance = distances.slice(0, count).reduce((sum, value) => sum + value, 0) / count;
      classes.set(key, { color, type, distance });
    }
    const matches = [...classes.values()].sort((a, b) => a.distance - b.distance);
    const first = matches[0], next = matches[1];
    const matchScore = first ? Math.max(0, Math.min(1, 1 - first.distance / .55)) : 0;
    const gap = next ? Math.max(0, next.distance - first.distance) : 0;
    const marginScore = next ? Math.max(0, Math.min(1, gap / Math.max(.001, next.distance))) : 0;
    const candidates = matches.map(match => ({ color: match.color, type: match.type, distance: match.distance, matchScore: Math.max(0, Math.min(1, 1 - match.distance / .55)) }));
    // This is a conservative quality gate, not a probability: both visual fit
    // and separation from the runner-up must be adequate on their own.
    const certainty = Math.min(matchScore, marginScore);
    if (!first || first.distance > .7 || matchScore < .72 || marginScore < .5) return { color: 'unknown', type: 'unknown', certainty, matchScore, marginScore, bestDistance: first?.distance ?? 1, nextDistance: next?.distance ?? 1, candidates };
    return { color: first.color, type: first.type, certainty, matchScore, marginScore, bestDistance: first.distance, nextDistance: next?.distance ?? 1, candidates };
  }
  function squareName(board, row, col) { const flipped = board.orientation === 'black-bottom', rank = flipped ? row + 1 : 8 - row, file = flipped ? 7 - col : col; return FILES[file] + rank; }
  function analyzeSquares(image, board, templates) {
    const squares = [], orientationUncertain = Number.isFinite(board.orientationConfidence) && board.orientationConfidence < .5;
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const sample = sampleSquare(image, board, row, col), square = squareName(board, row, col);
      if (sample.occupancy < .13) { squares.push({ square, occupied: false, piece: null, confidence: Math.max(0, 1 - sample.occupancy * 3), matchScore: Math.max(0, 1 - sample.occupancy * 3), marginScore: 1, uncertain: false, sample }); continue; }
      const guess = classify(sample, templates), piece = guess.type === 'unknown' ? null : { color: guess.color, type: guess.type, symbol: SYMBOLS[guess.color][guess.type] };
      squares.push({ square, occupied: true, piece, confidence: guess.certainty, matchScore: guess.matchScore, marginScore: guess.marginScore, bestDistance: guess.bestDistance, nextDistance: guess.nextDistance, candidateClasses: guess.candidates, uncertain: orientationUncertain || !piece || guess.matchScore < .72 || guess.marginScore < .5, sample });
    }
    return squares;
  }
  function analyzePieces(image, board, templates) {
    return analyzeSquares(image, board, templates).filter(s => s.occupied).map(s => {
      const [file, rank] = s.square;
      return { file, rank, color: s.piece?.color || 'unknown', type: s.piece?.type || 'unknown', symbol: s.piece?.symbol || '?', typeCertainty: s.confidence, matchScore: s.matchScore, marginScore: s.marginScore, colorTone: s.sample?.colorTone ?? 0, uncertain: s.uncertain };
    });
  }
  function learnStartPosition(image, board, pieces) {
    if (pieces.length !== 32) return { error: 'Startställningen kunde inte läsas säkert med 32 upptäckta pjäser.' };
    const templates = {}, back = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'];
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      if (![0, 1, 6, 7].includes(row)) continue;
      const whiteBottom = board.orientation === 'white-bottom', color = whiteBottom ? (row >= 6 ? 'white' : 'black') : (row <= 1 ? 'white' : 'black');
      const type = row === 1 || row === 6 ? 'pawn' : back[col], s = sampleSquare(image, board, row, col);
      if (s.occupancy < .13) return { error: 'Alla rutor i startställningen måste innehålla en pjäs.' };
      const key = color + '-' + type, shape = normalizedMask(s.mask, s.minX, s.minY, s.maxX, s.maxY);
      if (!templates[key]) templates[key] = [];
      templates[key].push({ raw: Array.from(s.mask), shape: Array.from(shape), tone: s.colorTone, aspect: s.aspect });
    }
    return { templates, orientation: board.orientation, exampleCount: Object.values(templates).reduce((sum, examples) => sum + examples.length, 0) };
  }
  function addPositionReferences(image, board, fen, existing = {}) {
    if (!global.Chess) return { error: 'chess.js kunde inte startas.' };
    if (Number.isFinite(board.orientationConfidence) && board.orientationConfidence < .5) return { error: 'Referensens brädriktning är osäker.' };
    let position;
    try { position = new global.Chess(fen); } catch (error) { return { error: 'Ogiltig FEN-referens: ' + error.message }; }
    const templates = JSON.parse(JSON.stringify(existing || {})), labels = { k:'king', q:'queen', r:'rook', b:'bishop', n:'knight', p:'pawn' };
    let added = 0;
    position.board().forEach((row, r) => row.forEach((piece, c) => {
      if (!piece) return;
      const screenRow = board.orientation === 'black-bottom' ? 7 - r : r;
      const screenCol = board.orientation === 'black-bottom' ? 7 - c : c;
      const sample = sampleSquare(image, board, screenRow, screenCol);
      if (sample.occupancy < .13) return;
      const color = piece.color === 'w' ? 'white' : 'black', type = labels[piece.type], key = color + '-' + type;
      const shape = normalizedMask(sample.mask, sample.minX, sample.minY, sample.maxX, sample.maxY);
      if (!templates[key]) templates[key] = [];
      templates[key].push({ raw: Array.from(sample.mask), shape: Array.from(shape), tone: sample.colorTone, aspect: sample.aspect });
      added++;
    }));
    const expected = position.board().flat().filter(Boolean).length;
    if (added !== expected) return { error: `Endast ${added} av ${expected} referenspjäser kunde mätas.` };
    return { templates, added, exampleCount: Object.values(templates).reduce((sum, examples) => sum + examples.length, 0) };
  }
  global.BoardVision = { detectBoard, analyzePieces, analyzeSquares, learnStartPosition, addPositionReferences };
}(window));
