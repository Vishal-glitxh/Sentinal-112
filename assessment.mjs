const signals = [
  { pattern: /\b(unconscious|not breathing|cannot breathe|can't breathe|heavy bleeding|heart attack|stroke)\b/i, service: 'Ambulance', immediate: true },
  { pattern: /\b(fire|building on fire|trapped in smoke|explosion)\b/i, service: 'Fire and rescue', immediate: true },
  { pattern: /\b(attack|weapon|shooting|stabbing|assault)\b/i, service: 'Police', immediate: true },
  { pattern: /\b(accident|crash|injur\w*|ambulance)\b/i, service: 'Ambulance', immediate: false },
];
const misuse = /\b(this is a prank|just a prank|called as a joke|diall?ed accidentally|wrong number)\b/i;
export function assess(text, dropped = false) {
  const matches = signals.flatMap(rule => {
    const match = text.match(rule.pattern);
    return match ? [{ ...rule, quote: match[0] }] : [];
  });
  const immediate = matches.some(match => match.immediate);
  const location = (text.match(/\b(?:near|at|opposite|outside)\s+([^.!?\n;]{3,75})/i)?.[1] || '').split(/\s+(?:and|where|with)\s+/i)[0].trim();
  const misuseCue = text.match(misuse)?.[0] || '';
  const evidence = matches.map(match => `Transcript mentions “${match.quote}”.`);
  if (!text.trim()) evidence.push('No usable speech was captured. Distress is still possible.');
  if (dropped) evidence.push('The connection dropped before verification.');
  if (!matches.length && text.trim() && !dropped) evidence.push('The transcript contains insufficient evidence to establish urgency.');
  return {
    urgency: immediate ? 'Immediate' : matches.length ? 'Priority review' : 'Needs review',
    service: [...new Set(matches.map(match => match.service))].join(' / ') || 'Operator to determine',
    location, misuseCue, evidence,
    followUp: dropped || !text.trim()
      ? 'Review available caller details and decide whether to attempt a callback.'
      : location ? 'Can you confirm the exact location and tell me what is happening now?'
      : 'Can you confirm the nearest landmark and tell me what is happening now?',
  };
}
export function relatedCalls(call, calls) {
  if (!call.assessment.location || call.assessment.service === 'Operator to determine') return [];
  return calls.filter(other => other.id !== call.id &&
    other.assessment.location.toLowerCase() === call.assessment.location.toLowerCase() &&
    other.assessment.service === call.assessment.service);
}
