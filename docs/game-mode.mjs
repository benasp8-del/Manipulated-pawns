export const modeLabels = {
  analysis: 'Analysläge',
  bot: 'Botspel',
  completed: 'Avslutat parti',
  human: 'Pågående parti mot en människa',
  unknown: 'Okänt spelläge',
};

export function estimateMode(text, quality) {
  if (!Number.isFinite(quality) || quality < 60) {
    return { mode: 'unknown', reason: 'Texten gick inte att läsa tillräckligt tydligt.' };
  }
  const cleaned = text.toLowerCase().replace(/\s+/gu, ' ');
  const analysisControls = [/\b(ny analys|new analysis)\b/u, /\b(ställ in position|set up position)\b/u,
    /\b(sparade analyser|saved analyses)\b/u, /\b(partisamlingar|game collections)\b/u];
  const cues = {
    analysis: /\b(board analysis|analysis board|schackanalysbräde)\b/u.test(cleaned) ||
      /\b(analysis|analys)\b/u.test(cleaned) &&
      (/\b(pgn|fen|self analysis|ställningsredigerare)\b/u.test(cleaned) ||
        analysisControls.filter(pattern => pattern.test(cleaned)).length >= 2),
    bot: /\b(play (the )?bots|play computer|play vs\.? computer|playing (against|vs\.?) (the computer|a bot)|spela mot (datorn?|bott?ar(?:na)?)|bot difficulty|bot chat|botchatt)\b/u.test(cleaned),
    completed: /\b(game over|partiet är slut|rematch|revansch)\b/u.test(cleaned) &&
      /\b(won|wins|draw|resigned|checkmate|schackmatt|remi|vann|gav upp)\b/u.test(cleaned),
    human: /\b(live chess|liveschack|mot en människa|vs\.? human)\b/u.test(cleaned) &&
      /\b(resign|offer draw|ge upp|erbjud remi)\b/u.test(cleaned),
  };
  const matched = Object.keys(cues).filter(mode => cues[mode]);
  return matched.length === 1
    ? { mode: matched[0], reason: 'Uppskattning baserad på synlig text.' }
    : { mode: 'unknown', reason: matched.length ? 'Texten ger motstridiga signaler.' : 'Hittade inga tillräckligt tydliga ledtrådar.' };
}

// Keep the last clear observation through transient OCR failures, and require
// two observations to replace it. The raw sample remains visible separately.
export function trackMode(previous, latest) {
  const { mode } = latest;
  const confirmed = previous?.confirmed || '';
  if (mode === 'unknown') return { latest, confirmed, pending: '' };
  if (!confirmed || mode === confirmed || mode === previous.pending) return { latest, confirmed: mode, pending: '' };
  return { latest, confirmed, pending: mode };
}

const assets = new URL('./vendor/tesseract/', import.meta.url);
const scanInterval = 30_000;
let runtime;

function loadRuntime() {
  if (!runtime) {
    runtime = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('tesseract.min.js', assets).href;
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => {
        script.remove();
        reject(new Error('OCR-biblioteket kunde inte laddas.'));
      };
      document.head.append(script);
    }).catch(error => {
      runtime = undefined;
      throw error;
    });
  }
  return runtime;
}

export function createModeReader(display) {
  let generation = 0, lastScan = -Infinity, job = null, pending;
  const frame = document.createElement('canvas');

  function reset() {
    generation++;
    pending = null;
    lastScan = -Infinity;
    display({ mode: 'unknown', reason: 'Väntar på en träningsbild.' });
  }

  async function scan(source, board, image) {
    const now = performance.now();
    if (job) {
      if (job.generation !== generation) pending = { source, board, image };
      return;
    }
    if (now - lastScan < scanInterval) return;
    const width = source.videoWidth || source.width, height = source.videoHeight || source.height;
    if (!width || !height) return;
    if (!globalThis.Worker || !globalThis.WebAssembly) {
      lastScan = now;
      display({ mode: 'unknown', reason: 'Webbläsaren saknar stöd för lokal OCR.' });
      return;
    }
    const current = generation;
    const ratio = Math.min(1, 1500 / Math.max(width, height));
    frame.width = Math.round(width * ratio);
    frame.height = Math.round(height * ratio);
    lastScan = now;
    job = { worker: null, timedOut: false, generation };
    const active = job;
    display({ scanning: true });
    let timeout;
    let fail;
    const failed = new Promise((resolve, reject) => {
      fail = reject;
      timeout = setTimeout(() => {
        active.timedOut = true;
        reject(new Error('OCR tog för lång tid.'));
      }, 20_000);
    });
    try {
      const context = frame.getContext('2d');
      context.drawImage(source, 0, 0, frame.width, frame.height);
      let scanFrame = frame;
      if (board && image) {
        const sx = frame.width / image.width, sy = frame.height / image.height;
        const padding = board.size * .025;
        const right = Math.ceil((board.x + board.size + padding) * sx);
        context.fillStyle = '#fff';
        context.fillRect((board.x - padding) * sx, (board.y - padding) * sy,
          (board.size + 2 * padding) * sx, (board.size + 2 * padding) * sy);
        // Desktop analysis controls normally sit beside the board. When there
        // is little space beside it, scan the visible areas above and below too.
        if (right >= 0 && frame.width - right >= 160) {
          scanFrame = document.createElement('canvas');
          const regionWidth = frame.width - right;
          const regionHeight = Math.min(frame.height, Math.max(Math.round(board.size * sy), 260));
          const regionTop = Math.max(0, Math.min(frame.height - regionHeight, Math.round(board.y * sy) - 70));
          scanFrame.width = regionWidth * 2;
          scanFrame.height = regionHeight * 2;
          const region = scanFrame.getContext('2d', { willReadFrequently: true });
          region.drawImage(frame, right, regionTop, regionWidth, regionHeight, 0, 0, scanFrame.width, scanFrame.height);
          const raster = region.getImageData(0, 0, scanFrame.width, scanFrame.height);
          const pixels = raster.data;
          let light = 0;
          for (let i = 0; i < pixels.length; i += 4) light += Number(pixels[i] + pixels[i + 1] + pixels[i + 2] > 420);
          if (light < pixels.length / 8) {
            for (let i = 0; i < pixels.length; i += 4) {
              const gray = pixels[i] * .299 + pixels[i + 1] * .587 + pixels[i + 2] * .114;
              pixels[i] = pixels[i + 1] = pixels[i + 2] = 255 - gray;
            }
            region.putImageData(raster, 0, 0);
          }
        }
      }
      const read = async () => {
        const api = await loadRuntime();
        if (current !== generation || active.timedOut) return;
        const worker = await api.createWorker(['eng', 'swe'], 1, {
          workerPath: new URL('worker.min.js', assets).href,
          corePath: new URL('tesseract-core-lstm.wasm.js', assets).href,
          langPath: assets.href,
          workerBlobURL: false,
          cacheMethod: 'none',
          errorHandler: fail,
        });
        if (current !== generation || active.timedOut) { await worker.terminate(); return; }
        active.worker = worker;
        await worker.setParameters({ tessedit_pageseg_mode: api.PSM.SPARSE_TEXT });
        const { data } = await worker.recognize(scanFrame);
        return estimateMode(data.text, data.confidence);
      };
      const result = await Promise.race([read(), failed]);
      if (current === generation && result) display(result);
    } catch (error) {
      if (current === generation) display({ mode: 'unknown', reason: 'Lokal textigenkänning misslyckades. ' + (error.message || String(error)) });
    } finally {
      clearTimeout(timeout);
      await active.worker?.terminate();
      frame.width = frame.height = 1;
      job = null;
      const next = pending;
      pending = null;
      if (next) void scan(next.source, next.board, next.image);
    }
  }

  return { scan, reset };
}
