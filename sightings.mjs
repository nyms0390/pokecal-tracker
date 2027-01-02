// The evidence layer: what stood on screen, as the reader saw it, before anything decides what it means.
//
// The reader samples a place on the screen (the message box, a pop-up's box) several times while one text stands there,
// and each sample is a reading of its own: half typed, whole, with a glyph wrong, scrolled up by a line, on its way
// out. A sighting is one text as it stood on screen, with every reading of it kept and the distinct texts they gave
// as candidates. Nothing is dropped here and nothing is chosen: which candidate the text was is for the user of the
// sightings to decide.
//
// This file knows nothing of the game: no Pokémon, moves, sides or message templates, and no language. It knows how a
// text comes to a place on a screen and leaves it: it grows at its end, it is read again with a slip, and it goes away
// either from its start (a message box scrolls up) or from its end (a pop-up slides back the way it came).
//
//   reading:  { t, frame, lines: [string | { text, x?, y?, conf? }] }   the lines read at one place on one sample, top
//             to bottom, at least one. Anything else on a reading is kept on its read.
//   sighting: { kind, t0, t1, reads: [read], texts: [candidate] }
//   read:     { ...reading, lines: [string], head: [string], text, x?, conf? }   `head`: the lines that had scrolled
//             out above `lines` when this was read; `text`: head and lines joined; `x`: where the first line began;
//             `conf`: the least sure line's.
//   candidate: { text, reads, weight, first }   a distinct text, how many reads gave it, and the index in `reads` of
//             the first that did. `weight` is reads − 1 + its length as a share of the longest candidate's, so a text
//             read more often always weighs more, and of two read as often the more complete one. Heaviest first.

// The numbers of the grouping rule, all of them.
// The longest time between two reads of one text that still stands. The reader looks at a standing text again every
// 2 s at the latest (reader/gates.mjs, AGAIN_S); the half second on top is one slow sample.
export const SAME_GAP_S = 2.5;
// Two readings of one line may differ in this share of the longer one's glyphs (a fifth: one glyph in five read
// wrong, lost or added). Below five glyphs that is none: short lines must be equal, or one a part of the other.
export const SLIP_SHARE = 0.2;

const glyphs = (s) => [...s];
export function editDistance(a, b) {
  const A = glyphs(a), B = glyphs(b);
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[B.length];
}
// The same line read twice, but for a slip.
export const alike = (a, b) => a === b || editDistance(a, b) <= Math.floor(Math.max(glyphs(a).length, glyphs(b).length) * SLIP_SHARE);

// One place on the screen. `leaves`: where a text goes away from, 'start' or 'end'. `byLine`: its lines are texts of
// their own (a pop-up's name and what it says), so two readings are compared line by line; else the lines are one
// text that the box wrapped, compared as one.
function sightingsOf(kind, readings, { joiner, leaves, byLine }) {
  const join = (ls) => ls.join(joiner);
  const each = (fits, was, now) => (byLine && was.length === now.length ? was.every((l, i) => fits(l, now[i])) : fits(join(was), join(now)));
  // More of `was` has come: a text grows at its end, wherever it leaves from.
  const grown = (was, now) => now.startsWith(was);
  // `now` is what is left of `was` as it goes: as much of its end, or of its start, but for a slip.
  const left = (was, now) => {
    const W = glyphs(was), n = glyphs(now).length;
    return n > 0 && n <= W.length && alike((leaves === 'start' ? W.slice(-n) : W.slice(0, n)).join(''), now);
  };
  // `now` is `was` with lines not read: its first line, and of the lines under it some, in their order (a box
  // whose lines are one text).
  const firstLines = (was, now) => {
    if (byLine || now.length >= was.length || !alike(now[0], was[0])) return false;
    let i = 1;
    return now.slice(1).every((l) => { while (i < was.length && !alike(l, was[i])) i++; return i++ < was.length; });
  };
  const out = [];
  let open = null;
  let given = new Map(); // the open sighting's distinct readings, by their lines: the newest read of each
  for (const reading of readings) {
    const lines = reading.lines.map((l) => (typeof l === 'string' ? l : l.text));
    if (!lines.length) continue;
    const first = reading.lines[0], confs = reading.lines.map((l) => l.conf).filter((c) => typeof c === 'number');
    const read = { ...reading, lines, head: [], ...(typeof first?.x === 'number' ? { x: first.x } : {}), ...(confs.length ? { conf: Math.min(...confs) } : {}) };
    let same = false;
    if (open && read.t - open.t1 <= SAME_GAP_S) {
      const last = open.reads.at(-1);
      // 1. More of what the read before it gave. 2. A text this sighting already gave, read again.
      const from = (each(grown, last.lines, lines) ? last : null) ?? given.get(join(lines)) ?? [...given.values()].findLast((r) => each(alike, r.lines, lines) || firstLines(r.lines, lines));
      if (from) { same = true; read.head = from.head; }
      else {
        // 3. A box that scrolled: its first lines are the last lines of what stood there before it, so the lines
        // above those belong before it. What stood there is the read before this one and every read alike it; the
        // lines above are as most of them gave them, of as many the newest.
        const above = leaves === 'start' ? open.reads.filter((r) => each(alike, r.lines, last.lines)).flatMap((r) => {
          const k = Math.min(r.lines.length - 1, lines.length);
          return k >= 1 && r.lines.slice(-k).every((l, i) => alike(l, lines[i])) ? [[...r.head, ...r.lines.slice(0, -k)]] : [];
        }) : [];
        const count = (h) => above.filter((x) => join(x) === join(h)).length;
        // 4. What is left of a text this sighting gave, as it goes.
        const of = above.length ? null : [...given.values()].findLast((r) => each(left, r.lines, lines));
        if (above.length) { same = true; read.head = above.reduce((best, h) => (count(h) >= count(best) ? h : best)); }
        else if (of) { same = true; read.head = of.head; }
      }
    }
    // 5. A text the sighting before this one gave, read again while it can still stand: it stood there all the
    // while, and the reads in between (a line not read, a garbled one) were reads of it too. The two are one.
    const before = out.at(-2);
    if (before && read.t - before.t1 <= SAME_GAP_S) {
      const from = before.given.get(join(lines)) ?? [...before.given.values()].findLast((r) => each(alike, r.lines, lines) || firstLines(r.lines, lines));
      if (from) {
        read.head = from.head;
        before.reads.push(...out.pop().reads);
        for (const [k, r] of given) if (!before.given.has(k)) before.given.set(k, r);
        same = true; open = before; given = before.given;
      }
    }
    read.text = join([...read.head, ...lines]);
    if (!same) { given = new Map(); out.push(open = { kind, t0: read.t, t1: read.t, reads: [], texts: [], given }); }
    given.delete(join(lines));
    given.set(join(lines), read);
    open.t1 = read.t;
    open.reads.push(read);
  }
  for (const s of out) {
    delete s.given;
    const by = new Map();
    s.reads.forEach((r, i) => { const c = by.get(r.text) ?? { text: r.text, reads: 0, weight: 0, first: i }; c.reads++; by.set(r.text, c); });
    const longest = Math.max(...[...by.keys()].map((k) => glyphs(k).length));
    s.texts = [...by.values()].map((c) => ({ ...c, weight: c.reads - 1 + glyphs(c.text).length / longest })).sort((a, b) => b.weight - a.weight);
  }
  return out;
}

// The message box: a message is typed in, stands, and scrolls up and out line by line. `joiner` is what stands
// between two lines of one text (nothing in Chinese, a space in English).
export const messageSightings = (readings, { joiner = '' } = {}) => sightingsOf('message', readings, { joiner, leaves: 'start', byLine: false });
// A pop-up's box: it slides in, stands and slides back, so a cut reading is the start of its lines.
export const popupSightings = (readings, { joiner = '\n' } = {}) => sightingsOf('popup', readings, { joiner, leaves: 'end', byLine: true });
