// Pasting from other programs. The page already keeps only the formatting it knows. What's left to put right is Word's lists,
// which arrive as ordinary paragraphs with the bullet or number typed in front: here they become lists again.

const LEVEL = /mso-list\s*:[^;'"]*\blevel(\d)/i;
const NUMBERED = /^\(?(\d+|[a-z]|[ivxl]+)[.)]$/i;

export function cleanPastedHTML(html) {
  if (!/mso-list/i.test(html)) return html;
  const page = new DOMParser().parseFromString(html, 'text/html');
  const items = new Map();
  for (const paragraph of page.body.querySelectorAll('p, h1, h2, h3, h4, h5, h6')) {
    const level = LEVEL.exec(paragraph.getAttribute('style') ?? '');
    const marker = [...paragraph.querySelectorAll('[style]')].find((node) => /mso-list\s*:\s*Ignore/i.test(node.getAttribute('style')));
    // A heading numbered by Word stays a heading, without its typed number.
    if (!level && !marker) continue;
    const typed = (marker?.textContent ?? '').replace(/\s/g, '');
    marker?.remove();
    if (level && paragraph.tagName === 'P') items.set(paragraph, { level: Number(level[1]), numbered: NUMBERED.exec(typed) });
  }
  let open = []; // the lists being filled, outermost first
  let after = null; // the paragraph the next item has to follow to carry a list on
  for (const [paragraph, { level, numbered }] of items) {
    if (paragraph.previousElementSibling !== after) open = [];
    const kind = numbered ? 'OL' : 'UL';
    while (open.length && (open.length > level || (open.length === level && open.at(-1).tagName !== kind))) open.pop();
    while (open.length < level) {
      const list = page.createElement(kind);
      const start = Number(numbered?.[1]);
      if (start > 1) list.setAttribute('start', String(start));
      const inside = open.at(-1)?.lastElementChild;
      if (inside) inside.append(list);
      else if (open.length) open.at(-1).append(list);
      else paragraph.before(list);
      open.push(list);
    }
    const item = page.createElement('li');
    item.append(paragraph);
    open.at(-1).append(item);
    // The next item follows the whole list in the page, now that this paragraph is inside it.
    after = open[0];
  }
  return page.body.innerHTML;
}
