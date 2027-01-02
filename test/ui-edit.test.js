// Corrections to a turn log from the Replay page (ui/log-edit.mjs): pure, checked on the saved fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyEdit, EditError } from '../ui/log-edit.mjs';
import { splitGames, buildReplay } from '../ui/replay-model.mjs';

const log = (name) => readFileSync(new URL(`../fixtures/${name}/turn-log.jsonl`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const gdansk = () => log('floette-window2');
const refuses = (fn, pattern) => assert.throws(fn, (e) => e instanceof EditError && pattern.test(e.message));

test('updating a step changes only the given fields, marks it manual and leaves the input alone', () => {
  const events = gdansk();
  const index = events.findIndex((e) => e.type === 'hp' && e.to === null);
  const before = JSON.stringify(events);
  const { events: out, at } = applyEdit(events, { op: 'update', index, fields: { to: 20 } });
  assert.equal(JSON.stringify(events), before);
  assert.equal(at, index);
  assert.deepEqual(out[index], { ...events[index], to: 20, src: 'manual', conf: 'sure' });
  assert.deepEqual(out.filter((_, i) => i !== index), events.filter((_, i) => i !== index));
});

test('a corrected HP shows in the replay where "not read" was', () => {
  const events = gdansk();
  const g = splitGames(events)[0];
  const unread = buildReplay(g.events, g.match).steps.find((s) => s.event.type === 'hp' && s.event.to === null);
  const index = events.indexOf(unread.event);
  const { events: out } = applyEdit(events, { op: 'update', index, fields: { to: 20 } });
  const g2 = splitGames(out)[0];
  const step = buildReplay(g2.events, g2.match).steps[unread.index];
  const mon = step.state.active[unread.event.side][unread.event.slot];
  assert.deepEqual([mon.hp, mon.hpUnread], [{ pct: 20 }, false]);
});

test('an empty optional field is removed, and a field the step type does not have is refused', () => {
  const events = gdansk();
  const index = events.findIndex((e) => e.type === 'hp' && e.effect);
  const { events: out } = applyEdit(events, { op: 'update', index, fields: { effect: '', crit: true } });
  assert.equal('effect' in out[index], false);
  assert.equal(out[index].crit, true);
  refuses(() => applyEdit(events, { op: 'update', index, fields: { move: 'Tackle' } }), /"move"/);
  refuses(() => applyEdit(events, { op: 'update', index, fields: { type: 'faint' } }), /"type"/);
});

test('values a turn log cannot hold are refused with the field named', () => {
  const events = gdansk();
  const hp = events.findIndex((e) => e.type === 'hp' && e.unit === 'pct');
  const move = events.findIndex((e) => e.type === 'move');
  refuses(() => applyEdit(events, { op: 'update', index: hp, fields: { to: 140 } }), /To.*0 to 100/);
  refuses(() => applyEdit(events, { op: 'update', index: hp, fields: { to: 'lots' } }), /To/);
  refuses(() => applyEdit(events, { op: 'update', index: hp, fields: { side: 'them' } }), /Side/);
  refuses(() => applyEdit(events, { op: 'update', index: hp, fields: { species: ' ' } }), /Pokémon/);
  refuses(() => applyEdit(events, { op: 'update', index: move, fields: { targets: ['opp.middle'] } }), /Targets/);
  refuses(() => applyEdit(events, { op: 'update', index: 9999, fields: {} }), /no step/i);
  refuses(() => applyEdit(events, { op: 'explode', index: 1 }), /explode/);
});

test('a choose screen can have its turn number, a name and an HP corrected', () => {
  const events = gdansk();
  const index = events.findIndex((e) => e.type === 'turn');
  const active = structuredClone(events[index].active);
  active.opp.left = { ...active.opp.left, species: 'Garchomp', hp: { pct: 64 } };
  const { events: out } = applyEdit(events, { op: 'update', index, fields: { n: 9, active } });
  assert.equal(out[index].n, 9);
  assert.deepEqual(out[index].active.opp.left, { ...events[index].active.opp.left, species: 'Garchomp', hp: { pct: 64 } });
  assert.deepEqual(out[index].field, events[index].field);
  refuses(() => applyEdit(events, { op: 'update', index, fields: { n: 0 } }), /Turn/);
  refuses(() => applyEdit(events, { op: 'update', index, fields: { active: {} } }), /Line-up.*at least one/);
  refuses(() => applyEdit(events, { op: 'insert', index, event: { type: 'turn', n: 2, active: {} } }), /Line-up.*at least one/);
  refuses(() => applyEdit(events, { op: 'update', index, fields: { active: { you: { left: { species: 'X', hp: { pct: 300 } } } } } }), /HP/);
});

test('deleting a step removes it, and the line that starts a game cannot be deleted that way', () => {
  const events = gdansk();
  const index = events.findIndex((e) => e.type === 'faint');
  const { events: out, at } = applyEdit(events, { op: 'delete', index });
  assert.equal(out.length, events.length - 1);
  assert.deepEqual(out[index], events[index + 1]);
  assert.equal(at, index - 1);
  refuses(() => applyEdit(events, { op: 'delete', index: 0 }), /Join/);
});

test('a step added after another takes its time and is marked manual', () => {
  const events = gdansk();
  const index = events.findIndex((e) => e.type === 'move');
  const added = { type: 'faint', side: 'opp', slot: 'left', species: 'Glimmora' };
  const { events: out, at } = applyEdit(events, { op: 'insert', index, event: added });
  assert.equal(at, index + 1);
  assert.deepEqual(out[index + 1], { type: 'faint', t: events[index].t, src: 'manual', conf: 'sure', raw: '', side: 'opp', slot: 'left', species: 'Glimmora' });
  assert.equal(out.length, events.length + 1);
  refuses(() => applyEdit(events, { op: 'insert', index, event: { type: 'match' } }), /Start a new game here/);
  refuses(() => applyEdit(events, { op: 'insert', index, event: { type: 'faint', side: 'opp', slot: 'left' } }), /Pokémon/);
});

test('"Start a new game here" cuts one game in two and numbers the games again', () => {
  const events = gdansk();
  const games = splitGames(events);
  const cutAt = games[1].events.find((e) => e.type === 'turn' && e.n === 4);
  const index = events.indexOf(cutAt);
  const { events: out, at } = applyEdit(events, { op: 'split', index });
  const after = splitGames(out);
  assert.deepEqual(after.map((g) => [g.match.game, g.events.filter((e) => e.type === 'turn').length]), [[1, 3], [2, 3], [3, 4], [4, 6]]);
  assert.deepEqual(out[at], cutAt);
  const made = after[2].match;
  assert.deepEqual([made.src, made.t, made.partial, made.players, made.profile], ['manual', cutAt.t, undefined, games[1].match.players, games[1].match.profile]);
  // Every event is still there, in order.
  assert.deepEqual(out.filter((e) => e !== made).map((e) => ({ ...e, game: undefined })), events.map((e) => ({ ...e, game: undefined })));
  refuses(() => applyEdit(events, { op: 'split', index: events.indexOf(games[1].events[0]) }), /already starts/);
});

test('a game started by hand keeps the nicknames the cut game had learned', () => {
  const events = gdansk();
  const games = splitGames(events);
  games[1].match.nicknames = { opp: { Flo: 'Floette-Eternal' } };
  const index = events.indexOf(games[1].events.find((e) => e.type === 'turn' && e.n === 4));
  const { events: out } = applyEdit(events, { op: 'split', index });
  assert.deepEqual(splitGames(out)[2].match.nicknames, { opp: { Flo: 'Floette-Eternal' } });
});

test('"Join with previous game" removes the cut, and undoes a split exactly', () => {
  const events = gdansk();
  const third = events.findIndex((e) => e.type === 'match' && e.game === 3);
  const { events: out } = applyEdit(events, { op: 'join', index: third + 1 });
  assert.deepEqual(splitGames(out).map((g) => [g.match.game, g.events.filter((e) => e.type === 'turn').length]), [[1, 3], [2, 13]]);
  assert.equal(out.length, events.length - 1);

  const cut = events.indexOf(splitGames(events)[1].events.find((e) => e.type === 'turn' && e.n === 4));
  const split = applyEdit(events, { op: 'split', index: cut });
  assert.deepEqual(applyEdit(split.events, { op: 'join', index: split.at }).events, events);
  refuses(() => applyEdit(events, { op: 'join', index: 1 }), /first game/);
});

test('a log with one game gets game numbers when it is split and loses them when joined back', () => {
  const events = log('ipad-ladder-1');
  assert.equal('game' in events[0], false);
  const index = events.findIndex((e) => e.type === 'turn' && e.n === 2);
  const split = applyEdit(events, { op: 'split', index });
  assert.deepEqual(split.events.filter((e) => e.type === 'match').map((m) => m.game), [1, 2]);
  assert.deepEqual(applyEdit(split.events, { op: 'join', index: split.at }).events, events);
});

test('a change to one field keeps values the form has no choice for: no slot, an unlisted cause', () => {
  const events = log('live-2');
  const index = events.findIndex((e) => e.type === 'hp' && e.cause === 'unknown');
  assert.ok(index > 0, 'the fixture has an hp step with cause "unknown"');
  const out = applyEdit(events, { op: 'update', index, fields: { crit: true } }).events[index];
  assert.deepEqual(out, { ...events[index], crit: true, src: 'manual', conf: 'sure' });

  const g = gdansk();
  const noSlot = g.findIndex((e) => e.type === 'hp' && e.slot === null);
  assert.ok(noSlot > 0, 'the fixture has an hp step with no slot');
  const kept = applyEdit(g, { op: 'update', index: noSlot, fields: { from: 50 } }).events[noSlot];
  assert.deepEqual(kept, { ...g[noSlot], from: 50, src: 'manual', conf: 'sure' });
  refuses(() => applyEdit(g, { op: 'update', index: noSlot, fields: {} }), /Nothing/);
});

test('deleting the first step of a later game stays in that game', () => {
  const events = gdansk();
  const start = events.findIndex((e) => e.type === 'match' && e.game === 2);
  const { events: out, at } = applyEdit(events, { op: 'delete', index: start + 1 });
  assert.equal(at, start + 1);
  assert.deepEqual(out[at], events[start + 2]);
  // The only step of the last game: there is nothing after it, so the place before is the best there is.
  const tail = [...events, { type: 'match', schema: 1, game: 4 }, { type: 'end', winner: 'you' }];
  assert.equal(applyEdit(tail, { op: 'delete', index: tail.length - 1 }).at, tail.length - 2);
});

test('on a choose screen the Mega flag follows the Pokémon when two names are swapped', () => {
  const events = gdansk();
  const index = events.findIndex((e) => e.type === 'turn' && Object.values(e.active.you).some((m) => m?.mega));
  const { left, right } = events[index].active.you;
  const megaName = left.mega ? left.species : right.species;
  const active = structuredClone(events[index].active);
  active.you.left = { species: right.species, hp: right.hp ?? null, status: right.status ?? null };
  active.you.right = { species: left.species, hp: left.hp ?? null, status: left.status ?? null };
  const out = applyEdit(events, { op: 'update', index, fields: { active } }).events[index].active.you;
  assert.deepEqual([out.left, out.right], [right, left]);
  assert.equal(Object.values(out).find((m) => m.mega).species, megaName);
  // A new name in a slot does not inherit the flag of the Pokémon that stood there.
  const megaSlot = left.mega ? 'left' : 'right';
  active.you[megaSlot] = { species: 'Garchomp', hp: null, status: null };
  assert.equal('mega' in applyEdit(events, { op: 'update', index, fields: { active } }).events[index].active.you[megaSlot], false);
  // The form says it outright, so a corrected name keeps the flag and a wrong flag can be taken off.
  active.you[megaSlot] = { species: 'Garchomp', hp: null, status: null, mega: true };
  assert.equal(applyEdit(events, { op: 'update', index, fields: { active } }).events[index].active.you[megaSlot].mega, true);
  active.you[megaSlot] = { species: megaName, hp: null, status: null, mega: false };
  assert.equal('mega' in applyEdit(events, { op: 'update', index, fields: { active } }).events[index].active.you[megaSlot], false);
  active.you[megaSlot].mega = 'yes';
  refuses(() => applyEdit(events, { op: 'update', index, fields: { active } }), /Mega/);
});

test('a game cut from another keeps the name of the video it came from', () => {
  const events = log('ipad-ladder-1');
  assert.equal(typeof events[0].video, 'string');
  const index = events.findIndex((e) => e.type === 'turn' && e.n === 2);
  const { events: out, at } = applyEdit(events, { op: 'split', index });
  assert.equal(out[at - 1].video, events[0].video);
});

test('a step for a Pokémon that could not move, or for a roll, can be corrected and added like the others', async () => {
  const { FIELDS, STEP_NAME } = await import('../ui/log-edit.mjs');
  const events = [{ type: 'match', schema: 1 }, { type: 'cant', t: 5, src: 'ocr', conf: 'sure', raw: 'x', side: 'you', slot: 'left', species: 'Grapploct', reason: 'par' },
    { type: 'roll', t: 6, src: 'ocr', conf: 'sure', raw: 'y', side: 'opp', slot: 'right', species: 'Cloyster', what: 'hits', n: 3 }];
  assert.ok(STEP_NAME.cant && STEP_NAME.roll && FIELDS.cant && FIELDS.roll);
  const fixed = applyEdit(events, { op: 'update', index: 1, fields: { reason: 'flinch', side: 'opp' } }).events[1];
  assert.deepEqual([fixed.reason, fixed.side, fixed.src, fixed.conf], ['flinch', 'opp', 'manual', 'sure']);
  assert.equal(applyEdit(events, { op: 'update', index: 2, fields: { n: 5 } }).events[2].n, 5);
  assert.throws(() => applyEdit(events, { op: 'update', index: 1, fields: { reason: 'bored' } }), EditError);
  assert.throws(() => applyEdit(events, { op: 'update', index: 2, fields: { n: 0 } }), EditError);
  const added = applyEdit(events, { op: 'insert', index: 1, event: { type: 'cant', side: 'you', slot: 'right', species: 'Malamar', reason: 'slp' } });
  assert.deepEqual(added.events[added.at].reason, 'slp');
});
