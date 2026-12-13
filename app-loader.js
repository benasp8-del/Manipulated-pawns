import { Chess } from './chess.js';

window.Chess = Chess;
const release = new URL(import.meta.url).search;
await import('./board-vision.js');
await import('./position-rules.js');
try {
  const response = await fetch(new URL('./piece-templates.json', import.meta.url));
  if (response.ok) window.MPReferenceTemplates = await response.json();
} catch (error) {
  console.warn('Lokala pjäsreferenser kunde inte läsas; använd manuell kalibrering.', error);
}
await import('./screen-reader.js');
await import('./engine-controller.js' + release);
await import('./training-session.js' + release);
await import('./app.js');
