// Pillow's RGB resize uses normalized, separable filters with 22-bit coefficients.
const precision = 2 ** 22;
const half = precision / 2;
const sinc = x => x === 0 ? 1 : Math.sin(Math.PI*x)/(Math.PI*x);
const filters = {
  lanczos: { support: 3, sample: x => Math.abs(x) < 3 ? sinc(x)*sinc(x/3) : 0 },
  bilinear: { support: 1, sample: x => Math.max(0, 1-Math.abs(x)) },
};
const cache = new Map();

function coefficients(length, size, mode) {
  const key = `${length}/${size}/${mode}`;
  if (cache.has(key)) return cache.get(key);
  const filter = filters[mode], scale = length/size;
  const stretch = Math.max(1, scale), support = filter.support*stretch;
  const result = Array.from({ length: size }, (_, i) => {
    const center = (i+.5)*scale;
    const start = Math.max(0, Math.trunc(center-support+.5));
    const end = Math.min(length, Math.trunc(center+support+.5));
    const weights = Array.from({ length: end-start }, (_, j) =>
      filter.sample((j+start-center+.5)/stretch));
    const total = weights.reduce((sum,value) => sum+value, 0);
    return { start, weights: weights.map(w => Math.sign(w)*Math.floor(Math.abs(w/total)*precision+.5)) };
  });
  if (cache.size >= 128) cache.delete(cache.keys().next().value);
  cache.set(key,result);
  return result;
}

export function resizeRGB(image, box, size, mode) {
  const [left, top, right, bottom] = box;
  const w = right-left, h = bottom-top;
  if (w < 1 || h < 1) throw Error('Rutans utsnitt ligger utanför bilden.');
  const x = coefficients(w, size, mode), y = coefficients(h, size, mode);
  const intermediate = new Uint8ClampedArray(h*size*3);
  const output = new Uint8ClampedArray(size*size*4);
  for (let row=0; row<h; row++) for (let col=0; col<size; col++) {
    const { start, weights } = x[col];
    const base = ((row+top)*image.width+left+start)*4;
    for (let c=0; c<3; c++) {
      let sum = half;
      for (let k=0; k<weights.length; k++) sum += image.data[base+k*4+c]*weights[k];
      intermediate[(row*size+col)*3+c] = Math.floor(sum/precision);
    }
  }
  for (let row=0; row<size; row++) for (let col=0; col<size; col++) {
    const { start, weights } = y[row], pos = (row*size+col)*4;
    for (let c=0; c<3; c++) {
      let sum = half;
      for (let k=0; k<weights.length; k++) sum += intermediate[((start+k)*size+col)*3+c]*weights[k];
      output[pos+c] = Math.floor(sum/precision);
    }
    output[pos+3] = 255;
  }
  return output;
}

function roundEven(value) {
  const base = Math.floor(value);
  return value-base === .5 ? base+(base%2 !== 0 ? 1 : 0) : Math.round(value);
}

export function squareBox(image, geometry, row, col, inset) {
  const { x, y } = geometry;
  const left = x.lines[col], right = x.lines[col+1], top = y.lines[row], bottom = y.lines[row+1];
  return [Math.max(0,roundEven(x.visibleLines?.[0] ?? 0),roundEven(left+inset*(right-left))),
    Math.max(0,roundEven(y.visibleLines?.[0] ?? 0),roundEven(top+inset*(bottom-top))),
    Math.min(image.width,roundEven(x.visibleLines?.[8] ?? image.width),roundEven(right-inset*(right-left))),
    Math.min(image.height,roundEven(y.visibleLines?.[8] ?? image.height),roundEven(bottom-inset*(bottom-top)))];
}
