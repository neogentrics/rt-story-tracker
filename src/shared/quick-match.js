// Which names match what has been typed into Quick Open or the command palette, best first: the letters typed, in order,
// wherever they are in the name. A name that starts with them beats one that holds them together, which beats one that
// only has them scattered. Accents and capitals don't matter.

const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function score(name, query) {
  const text = plain(name);
  const wanted = plain(query).trim();
  if (!wanted) return 0;
  if (text.startsWith(wanted)) return 0;
  const words = text.split(/[^\p{L}\p{N}]+/u);
  if (words.some((word) => word.startsWith(wanted))) return 1;
  if (text.includes(wanted)) return 2;
  let from = 0;
  for (const letter of wanted.replace(/\s+/g, '')) {
    from = text.indexOf(letter, from) + 1;
    if (!from) return null;
  }
  return 3;
}

// Entries that match, best first. Those that match equally well stay in the order they came in.
export function rank(entries, query) {
  return entries
    .map((entry, index) => ({ entry, index, at: score(entry.name, query) }))
    .filter(({ at }) => at !== null)
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ entry }) => entry);
}
