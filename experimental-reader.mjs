import { refineGeometry, resolveOrientation } from './ml-prototype/refine_geometry.mjs';
import { resizeRGB, squareBox } from './reader-resize.mjs';

const runtime = new URL('./vendor/onnxruntime-web/', import.meta.url);
const models = {
  V3B: { url: './ml-prototype/cnn-v3/V3B/piece-cnn.onnx', size: 48 },
  V4B: { url: './ml-prototype/cnn-v4/V4B/piece-cnn.onnx', size: 64 },
};
const labels = ['black', 'white'].flatMap(color =>
  ['bishop', 'king', 'knight', 'pawn', 'queen', 'rook'].map(type => ({ color, type })));
const loaded = new Map();

async function load(model) {
  const ort = await import(new URL('ort.wasm.min.mjs', runtime));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = runtime.href;
  const url = new URL(model.url, import.meta.url);
  url.search = new URL(import.meta.url).search;
  const session = await ort.InferenceSession.create(url.href, { executionProviders: ['wasm'] });
  return { ort, session };
}

export async function infer(input, count, variant = 'V3B') {
  if (!count) return new Float32Array();
  const model = models[variant];
  if (!model) throw new Error('Okänd CNN-modell.');
  if (!loaded.has(variant)) loaded.set(variant, load(model).catch(error => { loaded.delete(variant); throw error; }));
  const { ort, session } = await loaded.get(variant);
  const output = await session.run({ image: new ort.Tensor('float32', input, [count, 3, model.size, model.size]) });
  return output.logits.data;
}

function resample48(pixels, buffer, index) {
  const scaled = resizeRGB({width:64, height:64, data:pixels}, [0,0,64,64], 48, 'bilinear');
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    for (let channel = 0; channel < 3; channel++) {
      buffer[(index*3+channel)*2304+y*48+x] = scaled[(y*48+x)*4+channel]/255;
    }
  }
}

export function prepareCrop(pixels) {
  const buffer = new Float32Array(3*48*48);
  resample48(pixels, buffer, 0);
  return buffer;
}

export async function analyze(image, coarse, templates, manual, inspectCrop, variant = 'V3B') {
  const geometry = refineGeometry(image, coarse);
  const orientation = resolveOrientation(image, geometry, manual || undefined);
  if (!geometry.certain) return {
    warning: 'Osäker rutgeometri. Reservmetoden visas som förslag och positionen kan inte godkännas.',
    squares: orientation.value ? BoardVision.analyzeSquares(image, { ...coarse,
      orientation: orientation.value, orientationConfidence: 1 }, templates) : [],
    blocked: true, method: orientation.value ? 'templates' : null,
  };
  if (!orientation.value) return {
    warning: 'Orienteringen är osäker. Välj vit eller svart längst ned.',
    squares: [], blocked: true, method: null,
  };
  const source = document.createElement('canvas');
  source.width = image.width; source.height = image.height;
  source.getContext('2d').putImageData(image, 0, 0);
  const grid = document.createElement('canvas');
  grid.width = grid.height = 512;
  const gridCtx = grid.getContext('2d', { willReadFrequently: true });
  gridCtx.imageSmoothingQuality = 'high';
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const [left, top, right, bottom] = squareBox(image, geometry, row, col, 0);
    gridCtx.drawImage(source, left, top, right-left, bottom-top, col*64, row*64, 64, 64);
  }
  const squares = BoardVision.analyzeSquares(gridCtx.getImageData(0, 0, 512, 512),
    { x: 0, y: 0, size: 512, orientation: orientation.value, orientationConfidence: 1 }, templates);
  const occupied = squares.map((cell, index) => ({ cell, index })).filter(item => item.cell.occupied);
  const size = models[variant].size, plane = size * size;
  const input = new Float32Array(occupied.length*3*plane);
  occupied.forEach(({ index, cell }, i) => {
    const box = squareBox(image, geometry, index >> 3, index & 7, .12);
    const pixels = resizeRGB(image, box, 64, 'lanczos');
    if (size === 48) resample48(pixels, input, i);
    else for (let x = 0; x < plane; x++) for (let channel = 0; channel < 3; channel++) {
      input[(i*3+channel)*plane+x] = pixels[x*4+channel]/255;
    }
    inspectCrop?.(cell.square, box, pixels, input.subarray(i*3*plane,(i+1)*3*plane));
  });
  let logits;
  try { logits = await infer(input, occupied.length, variant); }
  catch (error) {
    return { squares, geometry, orientation, method: 'templates', blocked: true,
      warning: 'CNN kunde inte köras. Reservförslag från mallarna visas. ' + error.message };
  }
  const lowResolution = Math.min(geometry.x.spacing, geometry.y.spacing) < 48;
  for (const [i, { cell }] of occupied.entries()) {
    const scores = logits.subarray(i*12, i*12+12);
    const template = cell.piece;
    cell.templatePiece = template;
    cell.uncertain = true;
    if (scores.length !== labels.length || !scores.every(Number.isFinite)) {
      cell.piece = null;
      cell.cnnMissing = true;
      continue;
    }
    const maximum = Math.max(...scores);
    const bestIndex = scores.indexOf(maximum);
    const cnn = labels[bestIndex];
    let alternativeIndex = bestIndex === 0 ? 1 : 0;
    for (let index = 0; index < scores.length; index++) {
      if (index !== bestIndex && scores[index] > scores[alternativeIndex]) alternativeIndex = index;
    }
    const agreement = template?.color === cnn.color && template.type === cnn.type;
    cell.cnnScore = 1 / scores.reduce((sum, score) => sum + Math.exp(score-maximum), 0);
    cell.cnnAlternative = labels[alternativeIndex];
    cell.cnnAlternativeScore = cell.cnnScore * Math.exp(scores[alternativeIndex] - maximum);
    cell.agreement = agreement;
    cell.piece = cnn;
  }
  return { squares, geometry, orientation, method: 'cnn', blocked: false,
    warning: lowResolution ? 'Låg upplösning. Kontrollera alla förslag manuellt.' :
      'Granska CNN:s förslag och korrigera fel innan du bekräftar hela brädet.' };
}
