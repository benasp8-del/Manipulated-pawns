const release = new URL(import.meta.url).search;
const { Chess } = await import('./chess.js' + release);
window.Chess = Chess;
await import('./board-vision.js' + release);
await import('./position-rules.js' + release);
try {
  const response = await fetch(new URL('./piece-templates.json' + release, import.meta.url));
  if (response.ok) window.MPReferenceTemplates = await response.json();
} catch (error) {
  console.warn('Lokala pjäsreferenser kunde inte läsas; använd manuell kalibrering.', error);
}
await import('./correction-learning.js' + release);
await import('./engine-controller.js' + release);
await import('./training-session.js' + release);
await import('./notation-import.mjs' + release);
await import('./learning-center.mjs' + release);
await import('./screen-reader.js' + release);
await import('./chess-coach.js' + release);
await import('./coach-exercises.mjs' + release);
await import('./app.js' + release);
