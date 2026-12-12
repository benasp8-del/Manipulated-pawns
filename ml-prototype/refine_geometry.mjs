// Experimental geometry. Does not participate in the production reader.
const luminance = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function light(image, x, y) {
  const i = 4 * (y * image.width + x);
  return luminance(image.data[i], image.data[i + 1], image.data[i + 2]);
}

function lineEvidence(image, coarse, axis) {
  const extent = axis === 'x' ? image.width : image.height;
  const across = axis === 'x' ? coarse.y : coarse.x;
  const pitch = coarse.size / 8;
  const step = Math.max(1, Math.round(pitch * .075));
  const radius = Math.max(3, Math.round(pitch * .30));
  const at = (p, q) => axis === 'x' ? light(image, p, q) : light(image, q, p);
  const lines = [];
  for (let k = 1; k < 8; k++) {
    const target = coarse[axis] + k * pitch;
    const candidates = [];
    for (let p = Math.max(step, Math.round(target) - radius);
      p <= Math.min(extent - step, Math.round(target) + radius); p++) {
      const bands = [];
      for (let band = 0; band < 8; band++) {
        const samples = [];
        for (const fraction of [.16, .28, .40, .52, .64, .76, .88]) {
          const q = Math.round(across + (band + fraction) * pitch);
          samples.push((at(p + step - 1, q) - at(p - step, q)) * (band % 2 ? -1 : 1));
        }
        bands.push(median(samples));
      }
      const direction = Math.sign(median(bands));
      const supported = bands.filter(v => v * direction > 9);
      const score = Math.abs(median(bands)) * supported.length / 8;
      candidates.push({ p, score, bands: supported.length, direction });
    }
    candidates.sort((a, b) => b.score - a.score);
    const peak = candidates[0];
    if (!peak || peak.bands < 5 || peak.score < 11) continue;
    const plateau = candidates.filter(v => Math.abs(v.p - peak.p) <= 2 * step && v.score >= peak.score * .96);
    lines.push({ k, p: (Math.min(...plateau.map(v => v.p)) + Math.max(...plateau.map(v => v.p))) / 2,
      direction: peak.direction * (k % 2 ? -1 : 1), candidates });
  }
  if (lines.length < 5) return { rejected: 'edges', lines };
  // Fit a uniform grid after checking that the measured transitions alternate.
  const polarity = Math.sign(lines.reduce((sum, l) => sum + l.direction, 0));
  const consistent = lines.filter(l => l.direction === polarity);
  if (consistent.length < 5) return { rejected: 'polarity', lines };
  let selected = [];
  let lowestError = Infinity;
  for (const a of consistent) for (const b of consistent) {
    if (b.k - a.k < 3) continue;
    const spacing = (b.p-a.p)/(b.k-a.k);
    if (Math.abs(spacing / pitch - 1) > .10) continue;
    const limit = Math.max(1.25, spacing * .035);
    const inliers = consistent.flatMap(l => {
      const prediction = a.p + spacing*(l.k-a.k);
      if (Math.abs(l.p-prediction) <= limit) return [l];
      // Occlusion can shift the strongest response to a piece or an overlay.
      // Recover the line only if a nearby alternating transition still supports it.
      const support = l.candidates.filter(v => Math.abs(v.p-prediction) <= limit
        && v.direction * (l.k % 2 ? -1 : 1) === polarity && v.bands >= 5
        && v.score >= Math.max(11, l.candidates[0].score * .65));
      if (!support.length) return [];
      return [{ ...l, p: Math.min(Math.max(prediction, Math.min(...support.map(v => v.p))),
        Math.max(...support.map(v => v.p))) }];
    });
    const error = inliers.reduce((sum, l) => sum + Math.abs(l.p-a.p-spacing*(l.k-a.k)), 0);
    if (inliers.length > selected.length || (inliers.length === selected.length && error < lowestError)) {
      selected = inliers;
      lowestError = error;
    }
  }
  if (selected.length < 5) return { rejected: 'no-grid-consensus', lines };
  const midK = selected.reduce((sum, l) => sum + l.k, 0) / selected.length;
  const midP = selected.reduce((sum, l) => sum + l.p, 0) / selected.length;
  const spacing = selected.reduce((sum, l) => sum + (l.k - midK) * (l.p - midP), 0)
    / selected.reduce((sum, l) => sum + (l.k - midK) ** 2, 0);
  const origin = midP - spacing * midK;
  const residual = Math.max(...selected.map(l => Math.abs(l.p - origin - l.k * spacing)));
  const clipped = Math.max(0, -origin, origin + spacing * 8 - extent);
  if (residual > Math.max(1.5, spacing * .035) || Math.abs(spacing / pitch - 1) > .10
    || clipped > spacing * .26) {
    return { rejected: 'fit', selected, residual, spacing, origin, extent };
  }
  return { lines: Array.from({ length: 9 }, (_, i) => origin + spacing * i),
    spacing, residual, supported: selected.length, polarity, clipped };
}

export function refineGeometry(image, coarse) {
  if (!coarse) return { certain: false, reason: 'coarse-board-missing' };
  const x = lineEvidence(image, coarse, 'x');
  const y = lineEvidence(image, coarse, 'y');
  if (x.rejected || y.rejected || x.polarity !== y.polarity || Math.abs(x.spacing / y.spacing - 1) > .06) {
    return { certain: false, reason: 'insufficient-consistent-grid-edges', x, y };
  }
  // Captured screenshots can end inside the last rank or file. The extrapolated
  // grid must not include the surrounding page in those outermost tiles.
  for (const [axis, along, across] of [['x',x,y], ['y',y,x]]) {
    along.visibleLines = [...along.lines];
    for (const end of [0,8]) {
      const observed = visibleEdge(image, axis, along, across, end);
      if (observed !== null) along.visibleLines[end] = observed;
    }
  }
  return { certain: true, x, y };
}

function visibleEdge(image, axis, along, across, end) {
  const extent = axis === 'x' ? image.width : image.height;
  const edge = along.lines[end], sign = end ? 1 : -1;
  const distance = Math.max(2, Math.round(along.spacing*.045));
  const at = (p,q) => axis === 'x' ? light(image,p,q) : light(image,q,p);
  const radius = Math.round(along.spacing*.25);
  let best = null;
  for (let p = Math.max(distance,Math.round(edge)-radius);
    p <= Math.min(extent-1-distance,Math.round(edge)+radius); p++) {
    const interior = [], exterior = [];
    for (let band=0; band<8; band++) {
      const q = Math.round((across.lines[band]+across.lines[band+1])/2);
      interior.push(at(p-sign*distance,q));
      exterior.push(at(p+sign*distance,q));
    }
    const a = median(interior.filter((_,i) => i%2===0));
    const b = median(interior.filter((_,i) => i%2===1));
    const outside = median(exterior);
    if (Math.abs(a-b)<22 || exterior.filter(v => Math.abs(v-outside)<12).length<7) continue;
    if (interior.filter((v,i) => Math.abs(v-(i%2 ? b : a))<16).length<6) continue;
    const transitions = interior.map((v,i) => Math.abs(v-exterior[i]));
    if (transitions.filter(v => v>18).length<6) continue;
    const strength = median(transitions);
    const adjacent = median(interior.map((_,i) => {
      const q = Math.round((across.lines[i]+across.lines[i+1])/2);
      return Math.abs(at(p,q)-at(p-1,q));
    }));
    const score = strength+2*adjacent;
    if (!best || score>best.score || (score===best.score && Math.abs(p-edge)<Math.abs(best.p-edge))) best = {p,score};
  }
  return best?.p ?? null;
}

function rankGlyph(image, geometry, row) {
  const x = geometry.x.lines[0], y = geometry.y.lines[row];
  const w = geometry.x.spacing, h = geometry.y.spacing;
  // Inner coordinate labels on supported themes sit in the upper left corner.
  const background = median([.35, .50, .65].map(k =>
    light(image, Math.floor(x + w * k), Math.floor(y + h * .06))));
  const left = Math.max(0, Math.floor(x + .012*w)), top = Math.max(0, Math.floor(y + .015*h));
  const width = Math.min(image.width-left, Math.ceil(w*.22)), height = Math.min(image.height-top, Math.ceil(h*.29));
  const mask = [];
  for (let r = 0; r < height; r++) {
    mask.push(Array.from({ length: width }, (_, c) =>
      Math.abs(light(image, left+c, top+r) - background) > 25));
  }
  const points = mask.flatMap((line, r) => line.flatMap((on, c) => on ? [[r,c]] : []));
  if (!points.length) return null;
  const minR = Math.min(...points.map(([r]) => r)), maxR = Math.max(...points.map(([r]) => r));
  const minC = Math.min(...points.map(([,c]) => c)), maxC = Math.max(...points.map(([,c]) => c));
  const tall = maxR-minR+1, wide = maxC-minC+1;
  if (tall < h*.09 || maxR >= height-1 || maxC >= width-1 || wide/tall < .2 || wide/tall > 1) return null;
  const visiting = mask.map(line => line.map(() => false));
  let holes = 0;
  for (let r = minR; r <= maxR; r++) for (let c = minC; c <= maxC; c++) {
    if (mask[r][c] || visiting[r][c]) continue;
    const queue = [[r,c]];
    visiting[r][c] = true;
    let touches = false;
    for (const [a,b] of queue) {
      if (a === minR || a === maxR || b === minC || b === maxC) touches = true;
      for (const [u,v] of [[a-1,b],[a+1,b],[a,b-1],[a,b+1]]) {
        if (u < minR || u > maxR || v < minC || v > maxC || mask[u][v] || visiting[u][v]) continue;
        visiting[u][v] = true;
        queue.push([u,v]);
      }
    }
    if (!touches && queue.length >= 2) holes++;
  }
  return { holes, aspect: wide/tall };
}

export function resolveOrientation(image, geometry, override) {
  if (override != null) {
    if (!['white-bottom', 'black-bottom'].includes(override)) throw Error('Invalid manual orientation');
    return { value: override, evidence: 'manual' };
  }
  if (!geometry.certain) return { value: null, evidence: 'geometry-uncertain' };
  const top = rankGlyph(image, geometry, 0), bottom = rankGlyph(image, geometry, 7);
  const isOne = glyph => glyph?.holes === 0 && glyph.aspect <= .68;
  if (top?.holes === 2 && isOne(bottom)) return { value: 'white-bottom', evidence: 'rank-8/1', top, bottom };
  if (bottom?.holes === 2 && isOne(top)) return { value: 'black-bottom', evidence: 'rank-1/8', top, bottom };
  return { value: null, evidence: 'manual-choice-required', top, bottom };
}
