'use strict';
// Finding people, places, objects, groups and dates in the words of a chapter (issue 133). It is a set of rules over the text,
// not an AI: it reads capital letters, the words around a name and the calendar. It will miss things and get some wrong, which is
// why everything it adds waits to be kept or removed.
const { parseDate } = require('./calendar');

const set = (words) => new Set(words.split(' '));
// Words that start a sentence with a capital without being anybody's name.
const COMMON = set(`a an and or but nor so yet if then than that this these those the there their theirs them they he she it we you i me my mine your yours his her hers its our ours
who whom whose what when where why how which whether while whilst because since until unless although though as at by for from in into of off on onto out over to up upon with
without within after before again also always never now not no yes oh ah well okay just only even once still soon later finally meanwhile however instead maybe perhaps suddenly
here all any both each every few more most other some such one two three four five six seven eight nine ten first second third last next same very too can could may might must
shall should will would do does did done be been being is am are was were has have had let us get got go went come came see saw look said say tell told ask asked thank thanks please
sorry hello hey goodbye good great fine right left back down away around through across along nothing something anything everything nobody somebody anybody everybody someone
anyone everyone none much many little long new old own another either neither between against during under above below behind beside beyond toward towards near far inside outside
chapter part book prologue epilogue page note monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november
december today tomorrow yesterday tonight morning evening night afternoon noon midnight spring summer autumn fall winter god lord lady sir madam mother father mum mom dad
stop wait listen run help know think mean want need make made take took give gave keep kept put set find found leave sure really quite rather almost already ever else whatever
english french german spanish italian grandpa grandma granny grandad granddad gran mama papa mommy mummy daddy`.replace(/\s+/g, ' '));
const TITLES = set('captain lord lady sir dame mr mrs ms miss dr doctor professor king queen prince princess master mistress aunt uncle sister brother father mother general commander lieutenant sergeant major colonel admiral emperor empress duke duchess count countess baron elder saint');
// Words a name may have inside it: "Order of the Ash", "Anna van Leer".
const JOINS = set('of the de del van von der la le');
const PLACE_WORDS = set('city town village river lake mountain mountains forest wood woods keep castle hall harbor harbour isle island islands valley road street gate tower bay desert sea ocean kingdom empire province port bridge square market inn tavern temple cavern caves hills falls pass marsh fields');
const GROUP_WORDS = set('guild order council company clan brotherhood sisterhood legion society army court family tribe circle watch guard guards academy alliance union house crew band cult league fleet');
const OBJECT_WORDS = set('sword blade ring crown stone staff key amulet dagger bow shield orb lantern mirror map scroll chalice gem crystal hammer spear axe pendant compass relic');
const SPEECH = set('said says asked asks replied whispered shouted muttered answered murmured called cried snapped added continued agreed insisted growled yelled told');
const ACTS = set('nodded nods smiled smiles laughed laughs sighed sighs frowned frowns shrugged shrugs looked looks turned turns thought thinks walked walks stood stands sat sits knelt ran runs stared stares grinned grins watched watches felt feels knew knows wanted wants took takes gave gives held holds stepped steps');
const OWNED = set('eyes eye hand hands voice face head heart mouth shoulders hair smile arm arms fingers back mother father sister brother wife husband son daughter');
const INTO_PLACE = set('in at to from near into toward towards across outside beyond through');

const WORD = /\p{L}[\p{L}\p{M}’'-]*/gu;
const upper = (word) => /^\p{Lu}/u.test(word) && !(word.length > 3 && word === word.toUpperCase());
// "Marit's" is Marit; "Don't" and "I'm" are nobody.
const bare = (word) => word.replace(/[’']s$/u, '').replace(/[’'-]+$/u, '');
const contraction = (word) => /[’'](t|d|ll|re|ve|m)$/iu.test(word);

// The full stop after these doesn't end a sentence.
const SHORTENED = /(?<![\p{L}])(?:Mr|Mrs|Ms|Dr|Prof|St|Mt|Capt|Lt|Sgt|Col|Gen|Fr|Sr|Jr)\.$/u;

/** A chapter's words as sentences, one paragraph at a time. */
function sentences(text) {
  return String(text ?? '').split(/\r?\n/).flatMap((line) => line.split(/(?<=[.!?…]["”’']?)\s+(?=["“‘']?\p{Lu}|["“‘'\d])/u).reduce((out, part) => {
    if (out.length && SHORTENED.test(out.at(-1))) out[out.length - 1] += ` ${part}`;
    else out.push(part);
    return out;
  }, [])).map((one) => one.trim()).filter(Boolean);
}

// The capitalized runs of one sentence, with the word before and after each.
function runs(sentence) {
  const words = [...sentence.matchAll(WORD)].map((match) => ({ text: match[0], at: match.index, end: match.index + match[0].length }));
  const joined = (a, b) => /^[ \u00A0]+$|^\.[ \u00A0]+$/.test(sentence.slice(a.end, b.at)) && (sentence[a.end] !== '.' || TITLES.has(a.text.toLowerCase()));
  // A capital right after the start of the sentence, or of something said, tells nothing by itself.
  const opens = (word) => /(^|["“‘:])\s*["“‘'(\[]*$/u.test(sentence.slice(0, word.at));
  const found = [];
  let at = 0;
  while (at < words.length) {
    if (!upper(words[at].text) || contraction(words[at].text)) {
      at += 1;
      continue;
    }
    const run = [words[at]];
    let next = at + 1;
    while (next < words.length && joined(words[next - 1], words[next])) {
      const word = words[next];
      if (upper(word.text) && !contraction(word.text)) {
        run.push(word);
        next += 1;
        continue;
      }
      // "of the", inside a name: only when a capital follows.
      let over = next;
      while (over < words.length && JOINS.has(words[over].text) && joined(words[over - 1], words[over])) over += 1;
      if (over > next && over < words.length && over - next <= 2 && upper(words[over].text) && joined(words[over - 1], words[over])) {
        run.push(...words.slice(next, over + 1));
        next = over + 1;
        continue;
      }
      break;
    }
    at = next;
    let start = opens(run[0]);
    let honoured = false;
    while (run.length && (COMMON.has(run[0].text.toLowerCase()) || TITLES.has(run[0].text.toLowerCase()) || JOINS.has(run[0].text))) {
      if (TITLES.has(run[0].text.toLowerCase())) honoured = true;
      run.shift();
      // What follows a dropped word is as sure as any word inside a sentence.
      start = false;
    }
    while (run.length && (COMMON.has(run.at(-1).text.toLowerCase()) || JOINS.has(run.at(-1).text)) && !PLACE_WORDS.has(run.at(-1).text.toLowerCase()) && !GROUP_WORDS.has(run.at(-1).text.toLowerCase())) run.pop();
    if (!run.length) continue;
    const name = bare(sentence.slice(run[0].at, run.at(-1).end));
    const first = words.indexOf(run[0]);
    const last = words.indexOf(run.at(-1));
    found.push({
      name,
      start,
      honoured,
      owns: /[’']s$/u.test(run.at(-1).text),
      before: (words[first - 1]?.text ?? '').toLowerCase(),
      before2: (words[first - 2]?.text ?? '').toLowerCase(),
      after: (words[last + 1]?.text ?? '').toLowerCase(),
    });
  }
  return found;
}

function cues(mention) {
  let person = 0;
  let place = 0;
  if (mention.honoured) person += 3;
  if (SPEECH.has(mention.after) || SPEECH.has(mention.before)) person += 2;
  if (ACTS.has(mention.after)) person += 1;
  if (mention.owns && OWNED.has(mention.after)) person += 2;
  if (INTO_PLACE.has(mention.before) && !SPEECH.has(mention.before2)) place += 1;
  // "outside the Corn Exchange"
  if (mention.before === 'the' && INTO_PLACE.has(mention.before2)) place += 2;
  if (mention.before === 'of' && PLACE_WORDS.has(mention.before2)) place += 3;
  return { person, place };
}

function sortOf(name, person, place) {
  const words = name.toLowerCase().split(/\s+/);
  if (words.length > 1 || /^the /i.test(name)) {
    if (words.some((word) => GROUP_WORDS.has(word))) return 'group';
    if (words.some((word) => OBJECT_WORDS.has(word))) return 'object';
    if (words.some((word) => PLACE_WORDS.has(word))) return 'place';
  }
  return place > person ? 'place' : 'character';
}

/**
 * The names in `text` that aren't already known, as [{ name, kind, sentence, count }], the most often first. `known` holds names
 * (in small letters) that are already records, titles, or were removed once.
 */
function findNames(text, known = new Set()) {
  const small = new Set(String(text).match(/(?<![\p{L}’'])\p{Ll}[\p{L}’'-]*/gu) ?? []);
  const names = new Map();
  for (const sentence of sentences(text)) {
    for (const mention of runs(sentence)) {
      if (mention.name.length < 2 || mention.name.length > 60) continue;
      const key = mention.name.toLowerCase();
      const one = names.get(key) ?? { name: mention.name, count: 0, sure: 0, person: 0, place: 0, sentence: '' };
      one.count += 1;
      if (!mention.start) one.sure += 1;
      const { person, place } = cues(mention);
      one.person += person;
      one.place += place;
      // The sentence shown with it is the first where it stands inside, which says the most.
      if (!one.sentence || (!mention.start && one.weak)) {
        one.sentence = sentence;
        one.weak = mention.start;
      }
      names.set(key, one);
    }
  }
  // "Marit" and "Marit Vale" are one person where only one longer name fits.
  for (const [key, one] of names) {
    if (key.includes(' ')) continue;
    const longer = [...names].filter(([other]) => other !== key && other.includes(' ') && (other.startsWith(`${key} `) || other.endsWith(` ${key}`)));
    if (longer.length !== 1) continue;
    const [, full] = longer[0];
    full.count += one.count;
    full.sure += one.sure;
    full.person += one.person;
    full.place += one.place;
    names.delete(key);
  }
  return [...names.entries()]
    .filter(([key, one]) => {
      if (known.has(key)) return false;
      // A single word that also appears without its capital is an ordinary word.
      if (!key.includes(' ') && small.has(key)) return false;
      if (!one.sure) return false;
      // "The Order of the Grey Lantern" says what it is in its own name.
      const titled = key.includes(' ') && sortOf(one.name, 0, 0) !== 'character';
      return one.count >= 3 || (one.count >= 2 && (titled || one.person + one.place >= 2));
    })
    .map(([, one]) => ({ name: one.name, kind: sortOf(one.name, one.person, one.place), sentence: one.sentence, count: one.count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const literal = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\./g, '\\.?');
const either = (words) => [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length).map(literal).join('|');

// The shapes a date can take in this calendar's own words. parseDate has the last word on each.
function datePatterns(calendar) {
  const normal = calendar.preset === 'normal';
  const months = either([...calendar.months.map((month) => month.name), ...(normal ? ['Jan', 'Feb', 'Mar', 'Apr', 'Jun', 'Jul', 'Aug', 'Sept', 'Sep', 'Oct', 'Nov', 'Dec'] : [])]);
  const eras = either([...calendar.eras.flatMap((era) => [era.short, era.name]), ...(normal ? ['BCE', 'CE'] : [])]);
  const units = either((calendar.units ?? []).map((unit) => unit.name));
  const era = eras ? `(?:,?\\s+(?:${eras})(?![\\p{L}]))` : '';
  const patterns = [];
  if (months) {
    patterns.push(`\\d{1,3}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${months})\\.?,?\\s+\\d{1,9}${era}?`);
    patterns.push(`(?:${months})\\.?\\s+\\d{1,3}(?:st|nd|rd|th)?,\\s*\\d{1,9}${era}?`);
    patterns.push(`(?:${months})\\.?,?\\s+\\d{3,9}${era}?`);
  }
  if (eras) {
    patterns.push(`\\d{1,9}\\s*(?:${eras})(?![\\p{L}])`);
    patterns.push(`(?:${eras})\\s+\\d{1,9}`);
  }
  if (units) {
    patterns.push(`(?:the\\s+)?\\d{1,9}(?:st|nd|rd|th)\\s+(?:${units})(?![\\p{L}])`);
    patterns.push(`(?:${units})\\s+\\d{1,9}`);
  }
  // "In 1804," with normal dates: a year by itself has to read as one.
  const year = normal ? '(?<=\\b[Ii]n\\s)(?:1\\d{3}|20\\d{2})(?=\\s*(?:[,.;:!?]|\\s(?:the|a|an|he|she|they|it|there|we|I)\\b))' : '';
  if (year) patterns.push(year);
  return patterns.length ? new RegExp(`(?<![\\p{L}\\d])(?:${patterns.join('|')})`, 'gu') : null;
}

/** The dates written in `text`, as [{ written, date, until?, sentence }], in this calendar. */
function findDates(text, calendar) {
  const pattern = calendar ? datePatterns(calendar) : null;
  if (!pattern) return [];
  const out = [];
  const seen = new Set();
  for (const sentence of sentences(text)) {
    for (const match of sentence.matchAll(pattern)) {
      const written = match[0].trim();
      const read = parseDate(calendar, written);
      if (read.problem) continue;
      const key = `${JSON.stringify(read)}\n${sentence}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ written, ...read, sentence });
    }
  }
  return out;
}

module.exports = { findDates, findNames, sentences };
