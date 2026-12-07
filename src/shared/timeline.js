// What the timeline works out from the events: their order, which ones a filter keeps, where they sit along the line, and where
// the story contradicts itself. Nothing here is stored, so it's always about the records as they are now.
const { certainlyBefore, compareKeys, eraOf, formatDate, isDate, sortKey } = require('./calendar');
const { withInside } = require('./records');

const byName = (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }) || a.id.localeCompare(b.id);

// Events that share a place in the order, with each one after those its "After" names. A circle can't be put in order, so what's
// in one goes by name.
function afterOrder(events) {
  const here = new Map(events.map((event) => [event.id, event]));
  const waiting = [...events].sort(byName);
  const done = new Set();
  const out = [];
  while (waiting.length) {
    let at = waiting.findIndex((event) => event.after.every((id) => !here.has(id) || done.has(id)));
    if (at < 0) at = 0;
    const [next] = waiting.splice(at, 1);
    done.add(next.id);
    out.push(next);
  }
  return out;
}

// { dated, undated }, both in story order: by date, then by "After", then by name. An event with no date this calendar can read
// is undated.
function orderEvents(calendar, events) {
  const keyed = [];
  const undated = [];
  for (const event of events) {
    if (isDate(calendar, event.when)) keyed.push({ event, key: sortKey(calendar, event.when) });
    else undated.push(event);
  }
  keyed.sort((a, b) => compareKeys(a.key, b.key));
  const dated = [];
  for (let at = 0; at < keyed.length; ) {
    let end = at + 1;
    while (end < keyed.length && compareKeys(keyed[at].key, keyed[end].key) === 0) end += 1;
    dated.push(...afterOrder(keyed.slice(at, end).map((one) => one.event)));
    at = end;
  }
  return { dated, undated: afterOrder(undated) };
}

// The series or book picked, and a series' books with it.
function seriesAndBooks(id, series) {
  return new Set([id, ...series.filter((item) => item.seriesId === id).map((item) => item.id)]);
}

function filterEvents(data, { series = '', place = '', who = '' } = {}) {
  const wantedSeries = series ? seriesAndBooks(series, data.series) : null;
  const inside = new Map(data.places.map((one) => [one.id, one.inside]));
  const wantedPlaces = place ? withInside(place, inside.keys(), (id) => inside.get(id)) : null;
  return data.events.filter(
    (event) =>
      (!wantedSeries || event.series.some((id) => wantedSeries.has(id))) &&
      (!wantedPlaces || event.where.some((id) => wantedPlaces.has(id))) &&
      (!who || event.who.includes(who)),
  );
}

// The rows of the line: one for each series, and for each book that's in none, in the outline's order. A book in a series shares
// its series' row, an event in two is in both, and events in none have a row of their own at the end.
function lanes(series, events) {
  const rowOf = new Map(series.map((item) => [item.id, item.seriesId ?? item.id]));
  const held = new Map();
  const none = [];
  for (const event of events) {
    const rows = new Set(event.series.map((id) => rowOf.get(id)).filter(Boolean));
    if (!rows.size) none.push(event);
    for (const row of rows) held.set(row, [...(held.get(row) ?? []), event]);
  }
  const found = series.filter((item) => held.has(item.id)).map((item) => ({ id: item.id, title: item.title || 'Untitled', events: held.get(item.id) }));
  if (none.length) found.push({ id: '', title: found.length ? 'No series' : 'Events', events: none });
  return found;
}

// The years from one date to a later one, or null where the calendar can't say: two eras with no known length between them.
function yearsBetween(calendar, from, to) {
  const part = (date) => {
    const month = date.month ? calendar.months.findIndex((one) => one.id === date.month) : 0;
    return (month + (date.day ? (date.day - 1) / 31 : 0)) / Math.max(calendar.months.length, 1);
  };
  if (from.era === to.era) {
    const sign = eraOf(calendar, from.era).down ? -1 : 1;
    return Math.abs(sign * to.year + part(to) - (sign * from.year + part(from)));
  }
  const first = calendar.eras.findIndex((era) => era.id === from.era);
  if (calendar.eras[first + 1]?.id !== to.era) return null;
  const before = calendar.eras[first];
  // An era counting down ends at its year nought. One counting up has to say what its last year was.
  const left = before.down ? from.year : before.last === null || before.last === undefined ? null : before.last - from.year;
  if (left === null) return null;
  return Math.max(0, left + to.year + part(to) - part(from));
}

// Where the dates sit along the line, in column widths. Each date gets a column, so nothing overlaps, and there's more room
// between dates that are further apart: enough to see, never to scale. `broken` marks a gap of unknown length.
function lineColumns(calendar, dated) {
  const columns = [];
  for (const event of dated) {
    const key = sortKey(calendar, event.when);
    const last = columns.at(-1);
    if (last && compareKeys(last.key, key) === 0) {
      last.events.push(event.id);
      continue;
    }
    const years = last ? yearsBetween(calendar, last.date, event.when) : 0;
    const broken = years === null;
    const extra = broken ? 0.6 : Math.min(1.5, Math.log10(1 + years) / 2);
    columns.push({ key, date: event.when, era: event.when.era, events: [event.id], broken, x: last ? last.x + 1 + extra : 0 });
  }
  const eras = [];
  for (const column of columns) {
    const band = eras.at(-1);
    if (band?.id === column.era) band.to = column.x + 1;
    else eras.push({ id: column.era, name: eraOf(calendar, column.era).name, from: column.x, to: column.x + 1 });
  }
  return { columns, eras, width: columns.length ? columns.at(-1).x + 1 : 0 };
}

// Clashes

// The loops in the "After" links: each is the events that, one after another, come back to where they started.
function circles(events) {
  const here = new Map(events.map((event) => [event.id, event]));
  const index = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const found = [];
  let next = 0;
  // Tarjan's way, without recursion, so a very long chain can't run out of stack.
  for (const start of events) {
    if (index.has(start.id)) continue;
    const work = [{ id: start.id, at: 0 }];
    while (work.length) {
      const frame = work.at(-1);
      if (frame.at === 0 && !index.has(frame.id)) {
        index.set(frame.id, next);
        low.set(frame.id, next);
        next += 1;
        stack.push(frame.id);
        onStack.add(frame.id);
      }
      const links = here.get(frame.id).after.filter((id) => here.has(id));
      if (frame.at < links.length) {
        const to = links[frame.at];
        frame.at += 1;
        if (!index.has(to)) work.push({ id: to, at: 0 });
        else if (onStack.has(to)) low.set(frame.id, Math.min(low.get(frame.id), index.get(to)));
        continue;
      }
      work.pop();
      const parent = work.at(-1);
      if (parent) low.set(parent.id, Math.min(low.get(parent.id), low.get(frame.id)));
      if (low.get(frame.id) !== index.get(frame.id)) continue;
      const members = stack.splice(stack.indexOf(frame.id));
      for (const id of members) onStack.delete(id);
      if (members.length > 1 || links.includes(frame.id)) found.push(members.map((id) => here.get(id)));
    }
  }
  return found;
}

// Every clash among the events. Only what's certain is one: a missing date, or a rough one, never is. Each has a `key` made of
// what it's about, dates included, so one the author has said is meant comes back if a date changes.
function findClashes(data) {
  const { calendar, events, places, people } = data;
  if (!calendar) return [];
  const found = [];
  const eventOf = new Map(events.map((event) => [event.id, event]));
  const placeOf = new Map(places.map((place) => [place.id, place]));
  const personOf = new Map(people.map((person) => [person.id, person]));
  const named = (event) => `“${event.title}”`;
  const on = (date) => formatDate(calendar, date);
  const stamp = (date) => (date ? [date.era, date.year, date.month ?? '', date.day ?? ''].join('.') : '');
  const before = (a, b) => certainlyBefore(calendar, a, b);
  const add = (rule, ids, about, dates, text) => found.push({ rule, events: ids, about, key: [rule, ...ids, ...about, ...dates.map(stamp)].join('|'), text });
  const end = (event) => (isDate(calendar, event.until) ? event.until : event.when);

  for (const event of events) {
    const { when } = event;
    if (before(event.until, when)) add('ends-first', [event.id], [], [when, event.until], `${named(event)} ends (${on(event.until)}) before it starts (${on(when)}).`);
    for (const id of event.after) {
      const earlier = eventOf.get(id);
      if (earlier && before(when, earlier.when)) add('order', [event.id, id], [], [when, earlier.when], `${named(event)} (${on(when)}) is dated before ${named(earlier)} (${on(earlier.when)}), which it comes after.`);
    }
    for (const id of event.who) {
      const person = personOf.get(id);
      if (!person) continue;
      if (before(person.died, when)) add('dead', [event.id], [id], [when, person.died], `${person.title} is in ${named(event)} (${on(when)}) after dying (${on(person.died)}).`);
      if (before(end(event), person.born)) add('unborn', [event.id], [id], [end(event), person.born], `${person.title} is in ${named(event)} (${on(when)}) before being born (${on(person.born)}).`);
    }
    for (const id of event.where) {
      const place = placeOf.get(id);
      if (!place) continue;
      if (before(end(event), place.founded)) add('before-founded', [event.id], [id], [end(event), place.founded], `${named(event)} (${on(when)}) happens at ${place.title} before it was founded (${on(place.founded)}).`);
      if (before(place.destroyed, when)) add('after-destroyed', [event.id], [id], [when, place.destroyed], `${named(event)} (${on(when)}) happens at ${place.title} after it was destroyed (${on(place.destroyed)}).`);
    }
  }

  for (const members of circles(events)) {
    const sorted = [...members].sort(byName);
    add('circle', sorted.map((event) => event.id), [], [], `The “After” links go in a circle: ${sorted.map(named).join(', ')}.`);
  }

  // Two places at once: only for events that each fall on one known day.
  const oneDay = (event) => {
    const { when, until } = event;
    if (!isDate(calendar, when) || !when.month || !when.day || when.about) return null;
    if (until && !(isDate(calendar, until) && !until.about && stamp(until) === stamp(when))) return null;
    return stamp(when);
  };
  const days = new Map();
  for (const event of events) {
    const day = oneDay(event);
    if (!day || !event.where.some((id) => placeOf.has(id))) continue;
    for (const who of event.who) {
      const key = `${who}|${day}`;
      days.set(key, [...(days.get(key) ?? []), event]);
    }
  }
  const above = (id) => {
    const chain = new Set();
    for (let at = id; at && !chain.has(at); at = placeOf.get(at)?.inside) chain.add(at);
    return chain;
  };
  const together = (a, b) => a.where.some((p) => b.where.some((q) => above(p).has(q) || above(q).has(p)));
  const where = (event) => event.where.map((id) => placeOf.get(id)?.title).filter(Boolean).join(' and ');
  const names = data.names ?? {};
  for (const [key, same] of days) {
    const who = key.slice(0, key.indexOf('|'));
    const sorted = [...same].sort(byName);
    for (let a = 0; a < sorted.length; a += 1) {
      for (let b = a + 1; b < sorted.length; b += 1) {
        const [one, two] = [sorted[a], sorted[b]];
        if (together(one, two)) continue;
        add('two-places', [one.id, two.id], [who], [one.when], `${personOf.get(who)?.title ?? names[who] ?? 'Someone'} is at ${where(one)} (${named(one)}) and at ${where(two)} (${named(two)}) on ${on(one.when)}.`);
      }
    }
  }
  return found;
}

// The clashes split into those to warn about and those the author has said are meant.
function clashesFor(data) {
  const meant = new Set(data.events.flatMap((event) => event.meant ?? []));
  const all = findClashes(data);
  return { open: all.filter((clash) => !meant.has(clash.key)), meant: all.filter((clash) => meant.has(clash.key)) };
}

module.exports = { clashesFor, filterEvents, findClashes, lanes, lineColumns, orderEvents, yearsBetween };
