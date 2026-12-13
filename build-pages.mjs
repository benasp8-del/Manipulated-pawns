import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const out = join(root, 'docs');
const files = [
  'index.html', 'styles.css', 'knight-favicon.svg',
  'app-loader.js', 'app.js', 'board-vision.js', 'chess.js', 'engine-controller.js', 'training-session.js',
  'experimental-reader.mjs', 'piece-templates.json', 'position-rules.js',
  'reader-resize.mjs', 'screen-reader.js',
  'CHESS_JS_LICENSE.txt', 'STOCKFISH_NOTICES.md', 'CBURNETT_NOTICES.md',
  'assets/logo.png/Minimalistiskt schackmärke med riddare.png',
  ...[...'kqrbnp'].flatMap(piece => ['l', 'd'].map(color =>
    'ml-prototype/assets/pieces/cburnett/Chess_' + piece + color + 't45.svg')),
  'ml-prototype/refine_geometry.mjs', 'ml-prototype/cnn-v3/V3B/piece-cnn.onnx',
  'vendor/fonts/dm-mono-400.woff2', 'vendor/fonts/dm-mono-500.woff2',
  'vendor/fonts/dm-sans.woff2', 'vendor/fonts/manrope.woff2',
  'vendor/fonts/DM-Mono-OFL.txt', 'vendor/fonts/DM-Sans-OFL.txt', 'vendor/fonts/Manrope-OFL.txt',
  'vendor/onnxruntime-web/LICENSE', 'vendor/onnxruntime-web/ThirdPartyNotices.txt',
  'vendor/onnxruntime-web/README.md', 'vendor/onnxruntime-web/ort.wasm.min.mjs',
  'vendor/onnxruntime-web/ort-wasm-simd-threaded.mjs', 'vendor/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  'vendor/stockfish/COPYING.txt', 'vendor/stockfish/stockfish-19-lite-single.js',
  'vendor/stockfish/stockfish-19-lite-single.wasm',
  'vendor/stockfish/stockfish-js-v19.0.2-source.tar.gz', 'vendor/stockfish/nn-61e7af4bb97d.nnue',
];
const cBurnett = 'ml-prototype/assets/pieces/cburnett/LICENSE.md';
const allowedOutput = new Set([...files, '.nojekyll']);

function checkOutput(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    const name = relative(out, path).replaceAll('\\', '/');
    if (entry.isDirectory()) {
      if (![...allowedOutput].some(file => file.startsWith(name + '/'))) throw Error('Okänd mapp i docs: ' + name);
      checkOutput(path);
    } else if (!entry.isFile() || !allowedOutput.has(name)) {
      throw Error('Okänd fil eller länk i docs: ' + name);
    }
  }
}

for (const name of files) {
  const source = join(root, name === 'CBURNETT_NOTICES.md' ? cBurnett : name);
  if (!lstatSync(source).isFile()) throw Error('Publiceringskällan är inte en vanlig fil: ' + name);
}
if (existsSync(out)) {
  if (!lstatSync(out).isDirectory()) throw Error('docs måste vara en vanlig mapp.');
  checkOutput(out);
}

let bytes = 0;
for (const name of files) {
  const source = join(root, name === 'CBURNETT_NOTICES.md' ? cBurnett : name);
  const dest = join(out, name);
  const content = readFileSync(source);
  mkdirSync(dirname(dest), { recursive: true });
  if (!existsSync(dest) || !content.equals(readFileSync(dest))) copyFileSync(source, dest);
  bytes += content.length;
  console.log(`docs/${name}`);
}
writeFileSync(join(out, '.nojekyll'), '');
console.log(`docs/.nojekyll\n${allowedOutput.size} filer · ${bytes} byte`);
