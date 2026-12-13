// User-approved examples stay in the current browser profile.
(function (global) {
  const key = 'mp-confirmed-corrections-v1';
  const limit = 300;
  const validLabel = /^(?:[wb][kqrbnp]|empty)$/;
  let examples = [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved)) examples = saved.filter(item => item && validLabel.test(item.label) &&
      typeof item.mask === 'string' && /^[01]+$/.test(item.mask) && item.mask.length <= 2048 &&
      Number.isFinite(item.tone) && typeof item.group === 'string').slice(-limit);
  } catch { /* use memory if storage is unavailable */ }

  function feature(observed) {
    if (!observed?.occupied || !observed.sample?.mask || !Number.isFinite(observed.sample.foregroundTone)) return null;
    return { mask: Array.from(observed.sample.mask).join(''), tone: observed.sample.foregroundTone };
  }

  function similarity(a, b) {
    if (a.mask.length !== b.mask.length || Math.abs(a.tone - b.tone) > .10) return 0;
    let shared = 0, union = 0;
    for (let i = 0; i < a.mask.length; i++) {
      shared += Number(a.mask[i] === '1' && b.mask[i] === '1');
      union += Number(a.mask[i] === '1' || b.mask[i] === '1');
    }
    return union ? shared / union : 0;
  }

  function save() {
    try { localStorage.setItem(key, JSON.stringify(examples)); return true; }
    catch { return false; }
  }

  global.CorrectionLearning = {
    learn(corrections, group) {
      for (const { value: label, observed } of corrections) {
        const sample = feature(observed);
        if (!sample || !validLabel.test(label)) continue;
        if (examples.some(item => item.label === label && item.group === group && similarity(item, sample) >= .96)) continue;
        examples.push({ ...sample, label, group });
      }
      examples = examples.slice(-limit);
      save();
    },
    suggest(cell) {
      const sample = feature(cell);
      if (!sample) return null;
      const votes = new Map();
      for (const example of examples) {
        if (similarity(sample, example) < .88) continue;
        if (!votes.has(example.label)) votes.set(example.label, new Set());
        votes.get(example.label).add(example.group);
      }
      if (votes.size !== 1) return null;
      const [[label, sources]] = votes;
      return sources.size >= 3 ? { label, support: sources.size } : null;
    },
    count: () => examples.length,
    clear() { examples = []; return save(); },
  };
}(window));
