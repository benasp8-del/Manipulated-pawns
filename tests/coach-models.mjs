import assert from 'node:assert/strict';
import { recentTurns, checkedReply } from '../coach-models.mjs';

assert.deepEqual(recentTurns([
  { role: 'assistant', content: 'Äldre svar' },
  { role: 'user', content: 'Avbruten fråga' },
  { role: 'user', content: 'Ny fråga' },
  { role: 'assistant', content: 'Svar' },
]), [
  { role: 'user', content: 'Avbruten fråga\nNy fråga' },
  { role: 'assistant', content: 'Svar' },
]);

const facts = ['Stockfish väljer Nxe5 på djup 13 med 0.44 bönder.'];
assert.equal(checkedReply('Stockfish väljer Nxe5 på djup 13 med +0,44.', facts), 'Stockfish väljer Nxe5 på djup 13 med +0,44.');
assert.equal(checkedReply('Stockfish väljer Nxd5.', facts), '');
assert.equal(checkedReply('Stockfish väljer Nxe5 med +0,84.', facts), '');
assert.equal(checkedReply('<think>Inte klart', []), '');
assert.equal(checkedReply('<think>Intern text</think>Nej.', []), 'Nej.');
console.log('PASS chatt: sammanhängande historik, färdigt svar och kontroll av motorvärden och notation.');
