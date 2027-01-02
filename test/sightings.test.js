// The evidence layer (sightings.mjs): the reads of one place on the screen, grouped into the texts that stood there.
// It knows nothing of the game, so these tests use made-up texts. Each builds a few readings by hand and asks what
// stood on screen: how many sightings, which reads each holds, and which candidate texts with which weight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alike, messageSightings, popupSightings, SAME_GAP_S, SLIP_SHARE } from '../sightings.mjs';

// Readings a quarter of a second apart from `t`, one for each entry: a string is a one-line box, an array its lines.
const at = (t, boxes, step = 0.25) => boxes.map((b, i) => ({ t: +(t + i * step).toFixed(2), frame: Math.round((t + i * step) * 60), lines: [b].flat() }));
const texts = (s) => s.texts.map((c) => c.text);
const WHOLE = 'Alder threw the long blue ball!';
const OTHER = 'Birch caught it with one hand.';

test('a message read five times is one sighting with one candidate', () => {
  const [s, ...more] = messageSightings(at(10, Array(5).fill(WHOLE)));
  assert.equal(more.length, 0);
  assert.deepEqual([s.kind, s.t0, s.t1, s.reads.length], ['message', 10, 11, 5]);
  assert.deepEqual(s.texts, [{ text: WHOLE, reads: 5, weight: 5, first: 0 }]);
  assert.deepEqual(s.reads.map((r) => r.text), Array(5).fill(WHOLE));
});

test('a read with a glyph wrong stays in the sighting as a lighter candidate', () => {
  const slip = WHOLE.replace('blue', 'bluc');
  const [s, ...more] = messageSightings(at(10, [WHOLE, WHOLE, slip, WHOLE, WHOLE]));
  assert.equal(more.length, 0);
  assert.equal(s.reads.length, 5);
  assert.deepEqual(s.texts.map((c) => [c.text, c.reads, c.weight, c.first]), [[WHOLE, 4, 4, 0], [slip, 1, 1, 2]]);
});

test('a text typed in is one sighting; the whole text read most weighs most, a part less than one read', () => {
  const [s, ...more] = messageSightings(at(10, ['Alder threw', 'Alder threw the long', WHOLE, WHOLE]));
  assert.equal(more.length, 0);
  assert.deepEqual(texts(s), [WHOLE, 'Alder threw the long', 'Alder threw']);
  assert.equal(s.texts[0].weight, 2);
  assert.ok(s.texts[1].weight < 1 && s.texts[2].weight < s.texts[1].weight);
});

// The tail of a message on its way out is not a new message: it is what is left of the one that stood there. So
// it stays in that sighting, as a candidate lighter than one whole read, and whoever reads the sighting sees both.
test('the tail of a message leaving the box stays in its sighting as a light candidate', () => {
  const tail = 'long blue ball!';
  const [s, ...more] = messageSightings(at(10, [WHOLE, WHOLE, WHOLE, tail]));
  assert.equal(more.length, 0);
  assert.equal(s.reads.at(-1).text, tail);
  assert.deepEqual(texts(s), [WHOLE, tail]);
  assert.equal(s.texts[1].weight, tail.length / WHOLE.length);
});

test('a read that lost its start between two whole reads stays in the sighting, also with a slip in it', () => {
  const [s, ...more] = messageSightings(at(10, [WHOLE, WHOLE, 'Ider threw the long blue ball!', WHOLE]));
  assert.equal(more.length, 0);
  assert.deepEqual(s.texts.map((c) => c.reads), [3, 1]);
});

test('a message that scrolls through a two-line box is one sighting, each read with the lines above it', () => {
  const a = 'Alder and the tall', b = 'Birch both lost', c = 'their footing!';
  const [s, ...more] = messageSightings(at(10, [[a, b], [a, b], [b], [b, c], [b, c], [b, c]]));
  assert.equal(more.length, 0);
  assert.deepEqual(s.reads.map((r) => r.head), [[], [], [a], [a], [a], [a]]);
  assert.deepEqual(s.reads.at(-1).lines, [b, c]);
  assert.equal(texts(s)[0], a + b + c);
  assert.deepEqual(s.texts.map((t) => [t.text, t.reads]), [[a + b + c, 3], [a + b, 3]]);
  // English puts a space between two lines.
  assert.equal(messageSightings(at(10, [[a, b], [b, c]]), { joiner: ' ' })[0].texts[0].text, `${a} ${b} ${c}`);
});

test('the lines above a scrolled message are worded as most reads of them were', () => {
  const a = 'Alder and the tall', b = 'Birch both lost', c = 'their footing!';
  const s = messageSightings(at(10, [[a, b], ['Alder and the tali', b], [a, b], [b, c]]));
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].reads.at(-1).head, [a]);
});

test('a new message that begins with the line the box scrolled to is not given the scrolled message\'s lines', () => {
  const a = 'Alder and the tall', b = 'Birch both lost', c = 'their footing!', d = 'patience at last!';
  const s = messageSightings(at(10, [[a, b], [b, c], [b, d]]));
  assert.deepEqual(s.map(texts), [[a + b + c, a + b], [b + d]]);
});

test('two different messages back to back are two sightings', () => {
  const s = messageSightings(at(10, [WHOLE, WHOLE, OTHER, OTHER, OTHER]));
  assert.deepEqual(s.map((x) => [x.t0, x.t1, x.reads.length, texts(x)]), [[10, 10.25, 2, [WHOLE]], [10.5, 11, 3, [OTHER]]]);
});

test('a message that begins like the one before it is a sighting of its own', () => {
  // The start of the next message, half typed, is also the start of the one that stood there: less of a text at
  // its start is never what is left of a message, which goes from its start.
  const s = messageSightings(at(10, ['Alder threw the ball!', 'Alder thr', 'Alder threw a fit at Birch!']));
  assert.deepEqual(s.map(texts), [['Alder threw the ball!'], ['Alder threw a fit at Birch!', 'Alder thr']]);
});

test('the same text shown twice with a gap between is two sightings; read again within the gap it is one', () => {
  const twice = messageSightings([...at(10, [WHOLE, WHOLE]), ...at(10.25 + SAME_GAP_S + 0.01, [WHOLE])]);
  assert.deepEqual(twice.map((x) => x.reads.length), [2, 1]);
  const once = messageSightings([...at(10, [WHOLE, WHOLE]), ...at(10.25 + SAME_GAP_S, [WHOLE])]);
  assert.deepEqual(once.map((x) => x.reads.length), [3]);
});

test('a text that comes back after a read of something else stood there all the while: one sighting', () => {
  const [s, ...more] = messageSightings(at(10, [WHOLE, WHOLE, 'Aldr thw te lng ble bal', WHOLE, WHOLE]));
  assert.equal(more.length, 0);
  assert.deepEqual(s.texts.map((c) => [c.text, c.reads]), [[WHOLE, 4], ['Aldr thw te lng ble bal', 1]]);
  assert.deepEqual([s.t0, s.t1, s.reads.length], [10, 11, 5]);
  // Also when the read in between was typed on before the text came back.
  const typed = messageSightings(at(10, [WHOLE, 'Alder', 'Alder threw', WHOLE]));
  assert.deepEqual(typed.map((x) => x.reads.length), [4]);
  // Not once it has been gone for longer than a text stands between two reads.
  const late = messageSightings([...at(10, [WHOLE, OTHER]), ...at(10.01 + SAME_GAP_S, [WHOLE])]);
  assert.deepEqual(late.map(texts), [[WHOLE], [OTHER], [WHOLE]]);
});

test('a read of a message box with a line not read is a read of the text that stood there', () => {
  const a = 'Alder threw', b = 'the long blue', c = 'ball at Birch!';
  for (const cut of [[a], [a, b], [a, c]]) {
    const s = messageSightings(at(10, [[a, b, c], cut, [a, b, c]]));
    assert.deepEqual(s.map((x) => x.reads.length), [3], cut.join(' / '));
    assert.equal(s[0].texts[0].text, a + b + c);
  }
  // Its last line alone is the box scrolled: the lines above it still go before it.
  assert.deepEqual(messageSightings(at(10, [[a, b, c], [c]]))[0].reads[1].head, [a, b]);
});

test('a read keeps where its first line began, its least sure line and whatever else the reading carried', () => {
  const [s] = messageSightings([{ t: 1, frame: 60, from: 'here', lines: [{ text: 'Alder threw', x: 0.17, y: 0.4, conf: 0.9 }, { text: 'the ball!', x: 0.17, y: 0.7, conf: 0.6 }] }]);
  assert.deepEqual(s.reads[0], { t: 1, frame: 60, from: 'here', lines: ['Alder threw', 'the ball!'], head: [], x: 0.17, conf: 0.6, text: 'Alder threwthe ball!' });
  assert.deepEqual(messageSightings([{ t: 1, frame: 60, lines: [] }]), []);
});

test('a reading that grows gives the sightings it gave before, the last one longer', () => {
  const a = 'Alder and the tall', b = 'Birch both lost', c = 'their footing!';
  const all = [...at(10, [WHOLE, 'long blue ball!', OTHER, OTHER]), ...at(12, [[a, b], [b], [b, c]]), ...at(20, [WHOLE])];
  const whole = messageSightings(all);
  for (let n = 1; n < all.length; n++) {
    const part = messageSightings(all.slice(0, n));
    assert.deepEqual(part.slice(0, -1), whole.slice(0, part.length - 1), `${n} readings: the closed sightings`);
    const open = part.at(-1), later = whole[part.length - 1];
    assert.deepEqual([open.t0, open.reads], [later.t0, later.reads.slice(0, open.reads.length)], `${n} readings: the open sighting`);
  }
});

test('a pop-up sliding in, standing and sliding back is one sighting, its candidates as most reads gave them', () => {
  const s = popupSightings(at(30, [['Ald', 'Stur'], ["Alder's", 'Sturdy'], ["Alder's", 'Sturdy'], ["Alder's", 'Sturdy'], ["Alde", 'Sturd']]));
  assert.equal(s.length, 1);
  assert.equal(s[0].kind, 'popup');
  assert.deepEqual(s[0].texts.map((c) => [c.text, c.reads, c.first]), [["Alder's\nSturdy", 3, 1], ['Alde\nSturd', 1, 4], ['Ald\nStur', 1, 0]]);
});

test('a pop-up is compared line by line: another name over the same second line is another pop-up', () => {
  const s = popupSightings(at(30, [["Al's", 'Sturdy Old Boots'], ["El's", 'Sturdy Old Boots']]));
  assert.equal(s.length, 2);
  // As one text the two would differ by one glyph in twenty-one, a slip.
  assert.ok(alike("Al's\nSturdy Old Boots", "El's\nSturdy Old Boots"));
});

test('the slip allowed between two reads of a line is a share of the longer one, none below five glyphs', () => {
  assert.equal(SLIP_SHARE, 0.2);
  assert.ok(alike('abcde', 'abcdx') && !alike('abcd', 'abcx'));
  assert.ok(alike('abcdefghij', 'abxdefghiy') && !alike('abcdefghij', 'xbxdefghiy'));
});
