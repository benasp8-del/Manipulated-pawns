// User-approved examples stay in the current browser profile.
(function (global) {
  const key = 'mp-confirmed-corrections-v1';
  const limit = 300;
  const validLabel = /^(?:[wb][kqrbnp]|empty)$/;
  const validGroup = /^(?:[prnbqkPRNBQK1-8]+\/){7}[prnbqkPRNBQK1-8]+$/;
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
        const type = { king:'k', queen:'q', rook:'r', bishop:'b', knight:'n', pawn:'p' }[observed.piece?.type];
        const proposed = type ? observed.piece.color[0] + type : null;
        examples.push({ ...sample, label, group, proposed });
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
    corrections() {
      return examples.filter(item => validLabel.test(item.proposed || '') && item.proposed !== item.label)
        .map(({ proposed, label }) => ({ proposed, label }));
    },
    export() { return { format: 'mp-correction-references', version: 1, examples: structuredClone(examples) }; },
    import(data) {
      if (data?.format !== 'mp-correction-references' || data.version !== 1 ||
          !Array.isArray(data.examples) || data.examples.length > limit) throw Error('Ogiltigt referensformat.');
      const incoming = data.examples.map(item => {
        if (!item || typeof item.label !== 'string' || !validLabel.test(item.label) ||
            typeof item.mask !== 'string' || !/^[01]{1,2048}$/.test(item.mask) ||
            !Number.isFinite(item.tone) || item.tone < 0 || item.tone > 1 ||
            typeof item.group !== 'string' || item.group.length > 71 || !validGroup.test(item.group) ||
            (item.proposed != null && (typeof item.proposed !== 'string' || !validLabel.test(item.proposed)))) {
          throw Error('En referens innehåller ogiltiga värden.');
        }
        return { label: item.label, mask: item.mask, tone: item.tone, group: item.group, proposed: item.proposed || null };
      });
      for (const item of incoming) {
        if (!examples.some(old => old.label === item.label && old.group === item.group && similarity(old, item) >= .96)) {
          examples.push(item);
        }
      }
      examples = examples.slice(-limit);
      return save();
    },
    clear() { examples = []; return save(); },
  };
}(window));
