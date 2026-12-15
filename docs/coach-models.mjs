export function recentTurns(messages) {
  const turns = messages.slice(-7).map(({ role, content }) => ({ role, content: content.slice(-800) }));
  if (turns[0]?.role === 'assistant') turns.shift();
  return turns.reduce((history, turn) => {
    if (history.at(-1)?.role === turn.role) history.at(-1).content += '\n' + turn.content;
    else history.push(turn);
    return history;
  }, []);
}

export function checkedReply(raw, engineFacts) {
  const answer = raw.replace(/<think>[\s\S]*?<\/think>/gu, '').trim();
  if (answer.includes('<think>') || !answer || /([\p{L}]{4,})\1{3}/iu.test(answer)) return '';
  if (!engineFacts.length) return answer;
  const technical = /\b(?:[KQRBN]?[a-h]?[1-8]?x[a-h][1-8](?:=[QRBN])?|[KQRBN]?[a-h][1-8](?:[a-h][1-8])?(?:=[QRBN])?|O-O(?:-O)?)\b[+#]?|[+−-]?\d+[.,]\d+|\b(?:matt (?:i|om)|djup) \d+/gu;
  const normalize = value => value.replaceAll(',', '.').replaceAll('−', '-').replace(/^\+(?=\d)/, '');
  const allowed = new Set(engineFacts.flatMap(fact => fact.match(technical) || []).map(normalize));
  return (answer.match(technical) || []).every(value => allowed.has(normalize(value))) ? answer : '';
}
