import assert from 'node:assert/strict';
import { estimateMode, trackMode } from '../game-mode.mjs';

for (const [text, quality, expected] of [
  ['Board Analysis\nExplore\nFEN', 92, 'analysis'],
  ['Analys\nStällningsredigerare', 92, 'analysis'],
  ['Analys\nStäll in position\nNy analys\nSparade analyser', 92, 'analysis'],
  ['Play Computer\nSelect a bot', 92, 'bot'],
  ['Spela mot datorn', 92, 'bot'],
  ['Spela mot botar · Botchatt', 92, 'bot'],
  ['Play Bots · Bot Chat', 92, 'bot'],
  ['Game over. White wins. Rematch', 92, 'completed'],
  ['Partiet är slut. Svart vann!', 92, 'completed'],
  ['Live Chess\nResign\nOffer draw', 92, 'human'],
  ['Liveschack\nGe upp', 92, 'human'],
  ['Board Analysis\nLive Chess\nResign', 92, 'unknown'],
  ['Analysis · Play · Learn', 92, 'unknown'],
  ['Board Analysis', 59, 'unknown'],
  ['', undefined, 'unknown'],
]) assert.equal(estimateMode(text, quality).mode, expected, text);

let state = trackMode(null, { mode: 'analysis' });
state = trackMode(state, { mode: 'unknown' });
assert.equal(state.latest.mode, 'unknown');
assert.equal(state.confirmed, 'analysis');
state = trackMode(state, { mode: 'bot' });
assert.equal(state.confirmed, 'analysis');
assert.equal(state.pending, 'bot');
state = trackMode(state, { mode: 'bot' });
assert.equal(state.confirmed, 'bot');
assert.equal(trackMode(null, { mode: 'unknown' }).confirmed, '');
console.log('15 spellägesfall och stabilitet över flera avläsningar godkända.');
