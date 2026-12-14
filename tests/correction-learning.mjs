import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const storage = new Map();
const script = readFileSync(new URL('../correction-learning.js', import.meta.url), 'utf8');
function load() {
  const window = {};
  const localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) };
  runInNewContext(script, { window, localStorage, structuredClone });
  return window.CorrectionLearning;
}
const bishop = { occupied: true, sample: {mask:[0,1,1,0,1,1,1,0], foregroundTone:.22} };
const white = { occupied: true, sample: {...bishop.sample, foregroundTone:.9} };
const correction = {value:'bb', observed:bishop};
let memory = load();
memory.learn([correction, correction], 'position-1');
assert.equal(memory.count(),1);
memory.learn([correction], 'position-2');
assert.equal(memory.suggest(bishop),null);
memory = load();
memory.learn([correction], 'position-3');
assert.equal(memory.suggest(bishop).label,'bb');
assert.equal(memory.suggest(white),null);
assert.equal(memory.suggest({ ...bishop, occupied:false }),null);
memory.learn([{ ...correction, value:'br' }], 'position-4');
assert.equal(memory.suggest(bishop),null);
assert.equal(memory.clear(),true);
assert.equal(load().count(),0);
const placement = '4k3/8/8/8/8/8/8/4K3';
const imported = {
  format: 'mp-correction-references', version: 1,
  examples: [{ label: 'bb', proposed: 'br', group: placement, mask: '01101110', tone: .22 }],
};
assert.equal(memory.import(imported), true);
assert.equal(memory.import(imported), true);
assert.equal(memory.count(), 1);
assert.equal(memory.corrections()[0].proposed, 'br');
assert.deepEqual(JSON.parse(JSON.stringify(memory.export())), imported);
assert.throws(() => memory.import({ ...imported, examples: [{ ...imported.examples[0], mask: '123' }] }));
assert.equal(memory.count(), 1);
console.log('PASS correction learning: deduplication, separate evidence, conflict, color, reload, reset, import and export');
