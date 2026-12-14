const key = 'mp-coach-memory-v1';
export const levels = { beginner: 'Nybörjare', intermediate: 'Medel', advanced: 'Avancerad' };

export function newConversation() {
  return { id: crypto.randomUUID(), title: 'Ny konversation', messages: [] };
}

export function readMemory() {
  const defaults = { threads: [], goals: '', mistakes: '', level: 'beginner', save: true, useHistory: false };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (!saved) return defaults;
    return {
      threads: Array.isArray(saved.threads) ? saved.threads.filter(thread =>
        thread && typeof thread.id === 'string' && typeof thread.title === 'string' &&
        Array.isArray(thread.messages) && thread.messages.every(message =>
          ['user', 'assistant'].includes(message.role) && typeof message.content === 'string')).slice(0, 20) : [],
      goals: typeof saved.goals === 'string' ? saved.goals.slice(0, 500) : '',
      mistakes: typeof saved.mistakes === 'string' ? saved.mistakes.slice(0, 500) : '',
      level: Object.hasOwn(levels, saved.level) ? saved.level : defaults.level,
      save: saved.save !== false,
      useHistory: saved.useHistory === true,
    };
  } catch { return defaults; }
}

export function writeMemory(memory) {
  try {
    localStorage.setItem(key, JSON.stringify({
      ...memory,
      threads: memory.save ? memory.threads.slice(0, 20).map(thread =>
        ({ ...thread, messages: thread.messages.slice(-60) })) : [],
    }));
    return true;
  } catch { return false; }
}

export function storageSnapshot() {
  const keys = [key, 'mp-confirmed-corrections-v1', 'mp-gmd-reports-v1'];
  return Object.fromEntries(keys.map(name => {
    try { return [name, new Blob([localStorage.getItem(name) || '']).size]; }
    catch { return [name, null]; }
  }));
}
