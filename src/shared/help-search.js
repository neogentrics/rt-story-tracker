// Which guides have every word that was typed, in their title or their text.
export function searchGuides(guides, query) {
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return guides.filter((guide) => {
    const text = `${guide.title} ${guide.body.join(' ')}`.toLowerCase().replace(/’/g, "'");
    return words.every((word) => text.includes(word.replace(/’/g, "'")));
  });
}
