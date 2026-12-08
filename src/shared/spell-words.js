'use strict';
// Matches any of the dictionary's words and their other forms: whole words only, in any capitals, with an "'s" if there is one.
function dictionaryPattern(words) {
  const all = [...new Set((words ?? []).flatMap((one) => [one.word, ...(one.forms ?? [])]).map((word) => String(word).trim()).filter(Boolean))];
  if (!all.length) return null;
  // The longest first, so a name of two words is taken whole.
  const escaped = all.sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${escaped.join('|')})(?:['’]s)?(?![\\p{L}\\p{N}_])`, 'giu');
}

module.exports = { dictionaryPattern };
