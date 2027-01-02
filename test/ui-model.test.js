// The Replay page's model: a saved turn log rebuilt into steps, checked on the real fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReplay, splitGames } from '../ui/replay-model.mjs';
import { stepText, hpLabel } from '../ui/replay-text.mjs';

const log = (name) => readFileSync(new URL(`../fixtures/${name}/turn-log.jsonl`, import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const game = (name, n) => { const g = splitGames(log(name))[n - 1]; return buildReplay(g.events, g.match); };
const stepAt = (replay, raw, t) => { const s = replay.steps.find((x) => x.event.raw === raw && (t == null || x.event.t === t)); assert.ok(s, `no step for "${raw}"`); return s; };

test('a broadcast log splits into its games, each with its own turns', () => {
  const games = splitGames(log('floette-window2'));
  assert.equal(games.length, 3);
  assert.deepEqual(games.map((g) => g.match.game), [1, 2, 3]);
  const replay = buildReplay(games[1].events, games[1].match);
  assert.deepEqual(replay.turns.map((t) => t.n), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(replay.steps.length, games[1].events.length);
});

test('HP follows the log step by step, and a value the reader missed stays marked unread', () => {
  const g1 = game('floette-window2', 1); // the recording starts mid-game
  // Sludge Bomb hits Floette: the log has from 48, to null.
  const hit = stepAt(g1, "It's super effective on Floette!", 124);
  assert.equal(hit.turn, 2);
  assert.deepEqual(hit.state.active.you.left, { ...hit.state.active.you.left, species: 'Floette', hp: { pct: 48 }, hpUnread: true });
  assert.deepEqual(hit.focus, { actor: 'opp.right', targets: ['you.left'], move: 'Sludge Bomb', effect: 'super', crit: false });
  // Glimmora's recoil and terrain healing in the same turn.
  assert.deepEqual(stepAt(g1, 'The opposing Glimmora lost some of its HP!', 128).state.active.opp.right.hp, { pct: 72 });
  assert.deepEqual(stepAt(g1, 'The opposing Glimmora had its HP restored.', 136.5).state.active.opp.right.hp, { pct: 78 });
  // The poison line gives the reading back.
  const psn = stepAt(g1, 'Floette was hurt by its poisoning!', 142).state.active.you.left;
  assert.deepEqual([psn.hp, psn.hpUnread, psn.status], [{ pct: 9 }, false, 'psn']);
});

test('a switch replaces the slot, benches the one that left and shows a revealed ability', () => {
  const g1 = game('floette-window2', 1);
  const sw = stepAt(g1, 'Go! Rillaboom!', 104);
  assert.equal(sw.state.active.you.right.species, 'Rillaboom');
  assert.ok(sw.state.bench.you.some((b) => b.species === 'Incineroar' && !b.fainted));
  assert.equal(stepText(sw), 'Incineroar → Rillaboom');
  const reveal = stepAt(g1, "Rillaboom's / Grassy Surge", 112.75);
  assert.equal(reveal.state.active.you.right.ability, 'Grassy Surge');
  // The next choose screen keeps what was revealed.
  const turn3 = g1.steps.find((s) => s.event.type === 'turn' && s.event.n === 3);
  assert.equal(turn3.state.active.you.right.ability, 'Grassy Surge');
  assert.equal(turn3.state.field.terrain, 'grassy');
});

test('a faint, a Mega Evolution and own HP in points (iPad log)', () => {
  const g = game('ipad-ladder-1', 1);
  const faint = g.steps.find((s) => s.event.type === 'faint' && s.event.species === 'Maushold');
  const maushold = faint.state.active.opp.right;
  assert.deepEqual([maushold.species, maushold.fainted, maushold.hp], ['Maushold', true, { pct: 0 }]);
  const mega = g.steps.find((s) => s.event.type === 'mega' && s.event.form === 'Golisopod-Mega');
  assert.deepEqual([mega.state.active.you.right.species, mega.state.active.you.right.mega], ['Golisopod-Mega', true]);
  const own = g.steps.find((s) => s.event.type === 'hp' && s.event.unit === 'hp' && s.event.to != null);
  const mon = own.state.active[own.event.side][own.focus.targets[0].split('.')[1]];
  assert.equal(mon.hp.cur, own.event.to);
  assert.equal(g.result.winner, 'you');
});

test('every fixture replays to the end without losing an event', () => {
  for (const name of ['floette-window2', 'ipad-ladder-1', 'live-1', 'live-2']) {
    const events = log(name);
    const games = splitGames(events);
    const steps = games.flatMap((g) => buildReplay(g.events, g.match).steps);
    assert.equal(steps.length, events.filter((e) => e.type !== 'match').length, name);
    for (const s of steps) assert.equal(typeof stepText(s), 'string');
  }
});

// ----- cases the saved fixtures don't hold, built from the turn-log format -----
const ev = (e) => ({ src: 'ocr', conf: 'sure', ...e });
const turn = (n, you, opp) => ev({ type: 'turn', n, field: {}, active: {
  you: { left: you[0] && { species: you[0], hp: you[2] ?? { pct: 100 } }, right: you[1] && { species: you[1], hp: { pct: 100 } } },
  opp: { left: opp[0] && { species: opp[0], hp: { pct: 100 } }, right: opp[1] && { species: opp[1], hp: { pct: 100 } } },
} });

test('an event about a Pokémon the field does not show never changes another Pokémon', () => {
  // The reader missed the switch Glimmora -> Whimsicott at opp.left.
  const r = buildReplay([
    turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']),
    ev({ type: 'hp', side: 'opp', slot: 'left', species: 'Whimsicott', from: 100, to: 35, unit: 'pct', cause: 'move' }),
    ev({ type: 'faint', side: 'opp', slot: 'left', species: 'Whimsicott' }),
    ev({ type: 'hp', side: 'opp', slot: null, species: 'Sneasler', from: 100, to: 50, unit: 'pct', cause: 'move' }),
  ], { type: 'match' });
  const end = r.steps.at(-1).state;
  assert.deepEqual([end.active.opp.left.species, end.active.opp.left.fainted, end.active.opp.left.hp], ['Whimsicott', true, { pct: 0 }]);
  const glimmora = end.bench.opp.find((b) => b.species === 'Glimmora');
  assert.deepEqual([glimmora.fainted, glimmora.hp], [false, { pct: 100 }]);
  assert.deepEqual(end.active.opp.right.hp, { pct: 100 }, 'an event with no slot for an unseen Pokémon changes nothing');
});

test('a game that starts mid-recording shows nothing it has not read before the first choose screen', () => {
  const r = buildReplay([
    ev({ type: 'hp', side: 'opp', slot: 'right', species: 'Indeedee', from: 30, to: 0, unit: 'pct', cause: 'move' }),
    ev({ type: 'faint', side: 'opp', slot: 'right', species: 'Indeedee' }),
    ev({ type: 'switch', side: 'opp', slot: 'right', out: null, in: 'Whimsicott' }),
    turn(4, ['Floette', 'Rillaboom'], ['Glimmora', 'Whimsicott']),
  ], { type: 'match', partial: true });
  const [hit, , sw, t4] = r.steps.map((s) => s.state);
  assert.deepEqual(hit.active.you, { left: null, right: null }, 'the later line-up is not shown early');
  assert.equal(hit.active.opp.left, null);
  assert.deepEqual([sw.active.opp.right.species, sw.active.opp.right.fainted, sw.active.opp.right.hp], ['Whimsicott', false, null]);
  assert.ok(sw.bench.opp.some((b) => b.species === 'Indeedee' && b.fainted));
  assert.deepEqual(t4.active.opp.right.hp, { pct: 100 });
});

test('a Mega Evolved Pokémon keeps its Mega form on the following choose screens', () => {
  for (const [name, n, form, side, slot] of [['ipad-ladder-1', 1, 'Golisopod-Mega', 'you', 'right'], ['floette-window2', 2, 'Floette-Mega', 'you', 'left']]) {
    const g = game(name, n);
    const megaAt = g.steps.findIndex((s) => s.event.type === 'mega' && s.event.form === form);
    const later = g.steps.slice(megaAt).filter((s) => s.event.type === 'turn' && s.event.active[side][slot]?.mega);
    assert.ok(later.length, `${name}: a choose screen after the Mega Evolution`);
    for (const s of later) assert.equal(s.state.active[side][slot].species, form, `${name} turn ${s.event.n}`);
  }
});

test('a turn number that repeats inside one game is two turns, each with its own steps', () => {
  // Two matches the splitter merged: live-2 without its second match line and its end lines.
  const merged = log('live-2').filter((e, i) => !(e.type === 'match' && i > 0) && e.type !== 'end');
  const [g] = splitGames(merged);
  const r = buildReplay(g.events, g.match);
  assert.deepEqual(r.turns.map((t) => t.n), [0, 1, 1, 2, 3, 4]);
  assert.deepEqual(r.turns.map((t) => t.index), [0, 1, 2, 3, 4, 5]);
  const second = r.steps.filter((s) => s.turnIndex === 2);
  assert.equal(second[0].event.type, 'turn');
  assert.ok(second.every((s) => s.turn === 1 && s.event.t >= second[0].event.t));
  assert.ok(r.steps.filter((s) => s.turnIndex === 1).every((s) => s.event.t < second[0].event.t));
});

test('status and max HP come back with a Pokémon that switched out', () => {
  const r = buildReplay([
    ev({ type: 'turn', n: 1, field: {}, active: { you: { left: { species: 'Incineroar', hp: { cur: 150, max: 202 }, status: 'brn' }, right: { species: 'Floette', hp: { cur: 149, max: 149 } } }, opp: { left: { species: 'Glimmora', hp: { pct: 100 } }, right: null } } }),
    ev({ type: 'switch', side: 'you', slot: 'left', out: 'Incineroar', in: 'Politoed' }),
    ev({ type: 'hp', side: 'you', slot: 'left', species: 'Politoed', from: 197, to: 22, unit: 'hp', cause: 'move' }),
    ev({ type: 'switch', side: 'you', slot: 'left', out: 'Politoed', in: 'Incineroar' }),
  ], { type: 'match' });
  assert.deepEqual(r.steps[2].state.active.you.left.hp, { cur: 22, max: null });
  const back = r.steps[3].state.active.you.left;
  assert.deepEqual([back.species, back.status, back.hp], ['Incineroar', 'brn', { cur: 150, max: 202 }]);
});

test('a target the log spells wrongly is dropped from the highlight', () => {
  const r = buildReplay([turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']),
    ev({ type: 'move', side: 'you', slot: 'left', species: 'Floette', move: 'Moonblast', targets: ['opp.left', 'opp."]x', 'nowhere'] })], { type: 'match' });
  assert.deepEqual(r.steps[1].focus.targets, ['opp.left']);
});

// ----- one Pokémon, one record -----
const baseName = (s) => s.replace(/-Mega(-[XY])?$/, '');
function assertOnce(replay, label) {
  for (const s of replay.steps) for (const side of ['you', 'opp']) {
    const names = [...Object.values(s.state.active[side]).filter(Boolean), ...s.state.bench[side]].map((m) => baseName(m.species));
    assert.equal(new Set(names).size, names.length, `${label} step ${s.index} ${side}: ${names.join(', ')}`);
  }
}

test('no Pokémon is ever on the field twice or on the field and the bench at once', () => {
  for (const name of ['floette-window2', 'ipad-ladder-1', 'live-1', 'live-2']) splitGames(log(name)).forEach((g, i) => assertOnce(buildReplay(g.events, g.match), `${name} game ${i + 1}`));
  const cases = {
    'slots swapped on the next choose screen': [turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']), turn(2, ['Incineroar', 'Floette'], ['Glimmora', 'Indeedee'])],
    'one stays, one new': [turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']), turn(2, ['Incineroar', 'Rillaboom'], ['Glimmora', 'Indeedee'])],
    'switch names a Pokémon already on the field': [turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']), ev({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Indeedee' })],
    'same, with no slot after a faint': [turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']), ev({ type: 'faint', side: 'opp', slot: 'left', species: 'Glimmora' }), ev({ type: 'switch', side: 'opp', slot: null, out: null, in: 'Indeedee' })],
    'an event names the other slot\'s Pokémon': [turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']), ev({ type: 'hp', side: 'opp', slot: 'left', species: 'Indeedee', from: 100, to: 40, unit: 'pct', cause: 'move' })],
  };
  for (const [label, events] of Object.entries(cases)) assertOnce(buildReplay(events, { type: 'match' }), label);
});

test('a Pokémon that changes slot between choose screens keeps its stat stages and leaves no copy behind', () => {
  const r = buildReplay([
    turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']),
    ev({ type: 'stat', side: 'you', slot: 'left', species: 'Floette', stages: { spa: 2 } }),
    turn(2, ['Incineroar', 'Floette'], ['Glimmora', 'Indeedee']),
  ], { type: 'match' });
  const end = r.steps.at(-1).state;
  assert.deepEqual([end.active.you.left.species, end.active.you.right.species, end.active.you.right.stages], ['Incineroar', 'Floette', { spa: 2 }]);
  assert.deepEqual(end.bench.you, []);
});

test('an unread HP change stays unread when the Pokémon switches out and back', () => {
  const r = buildReplay([
    ev({ type: 'turn', n: 1, field: {}, active: { you: { left: { species: 'Incineroar', hp: { cur: 150, max: 150 } }, right: null }, opp: { left: { species: 'Glimmora', hp: { pct: 100 } }, right: null } } }),
    ev({ type: 'hp', side: 'you', slot: 'left', species: 'Incineroar', from: 150, to: null, unit: 'hp', cause: 'move' }),
    ev({ type: 'switch', side: 'you', slot: 'left', out: 'Incineroar', in: 'Politoed' }),
    ev({ type: 'switch', side: 'you', slot: 'left', out: 'Politoed', in: 'Incineroar' }),
  ], { type: 'match' });
  const back = r.steps.at(-1).state.active.you.left;
  assert.deepEqual([back.species, back.hp, back.hpUnread], ['Incineroar', { cur: 150, max: 150 }, true]);
});

test('a Pokémon the model had as fainted that the log sends out again is not shown at 0%', () => {
  // floette-window2 game 3 ends in a highlight replay the reader did not skip: a fainted Glimmora is sent out.
  const g3 = game('floette-window2', 3);
  const s = g3.steps.find((x) => x.event.type === 'switch' && x.event.in === 'Glimmora' && x.event.t === 1507.75);
  const slot = s.focus.targets[0].split('.')[1];
  const glimmora = s.state.active.opp[slot];
  assert.deepEqual([glimmora.species, glimmora.fainted, glimmora.hp], ['Glimmora', false, null]);
});

test('a move with a malformed target list still replays', () => {
  const r = buildReplay([turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']), ev({ type: 'move', side: 'you', slot: 'left', species: 'Floette', move: 'Moonblast', targets: 'opp.left' })], { type: 'match' });
  assert.deepEqual(r.steps[1].focus.targets, []);
});

// ----- behaviours the tests above did not pin down (each failed against a build without it) -----
const lineup = () => turn(1, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee']);

test('a fainted Pokémon still in its slot that the log sends out again is no longer fainted', () => {
  const r = buildReplay([lineup(),
    ev({ type: 'faint', side: 'opp', slot: 'left', species: 'Glimmora' }),
    ev({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Glimmora' }),
    ev({ type: 'hp', side: 'opp', slot: 'left', species: 'Glimmora', from: 100, to: 60, unit: 'pct', cause: 'move' }),
  ], { type: 'match' });
  const [, , sw, hit] = r.steps.map((s) => s.state.active.opp.left);
  assert.deepEqual([sw.fainted, sw.hp], [false, null]);
  assert.deepEqual([hit.fainted, hit.hp], [false, { pct: 60 }]);
});

test('a switch naming a healthy Pokémon already on the field changes nothing', () => {
  const r = buildReplay([lineup(),
    ev({ type: 'stat', side: 'opp', slot: 'right', species: 'Indeedee', stages: { spa: 1 } }),
    ev({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Indeedee' }),
  ], { type: 'match' });
  assert.deepEqual(r.steps[2].state, { ...r.steps[1].state });
  assert.deepEqual(r.steps[2].focus.targets, ['opp.right']);
});

test('an earlier step is not rewritten by later events', () => {
  for (const name of ['floette-window2', 'ipad-ladder-1', 'live-1', 'live-2']) for (const g of splitGames(log(name))) {
    const full = buildReplay(g.events, g.match);
    const firstTurn = g.events.findIndex((e) => e.type === 'turn');
    // Before the first choose screen a full game shows the turn 1 line-up, which a shorter prefix cannot know.
    for (const k of [firstTurn, firstTurn + 3, Math.floor(g.events.length / 2)].filter((i) => i >= firstTurn && i >= 0 && i < g.events.length)) {
      assert.deepEqual(full.steps[k].state, buildReplay(g.events.slice(0, k + 1), g.match).steps[k].state, `${name} step ${k}`);
    }
  }
  const r = buildReplay([lineup(), ev({ type: 'stat', side: 'you', slot: 'left', species: 'Floette', stages: { spa: 1 } }), ev({ type: 'stat', side: 'you', slot: 'left', species: 'Floette', stages: { spa: 1 } }),
    ev({ type: 'turn', n: 2, field: { weather: 'rain' }, active: lineup().active })], { type: 'match' });
  assert.deepEqual([r.steps[1].state.active.you.left.stages, r.steps[2].state.active.you.left.stages], [{ spa: 1 }, { spa: 2 }]);
  assert.deepEqual([r.steps[2].state.field, r.steps[3].state.field], [{}, { weather: 'rain' }]);
});

test('stat stages are gone after a Pokémon leaves the field, by a switch or by the next choose screen', () => {
  const boost = ev({ type: 'stat', side: 'you', slot: 'left', species: 'Floette', stages: { spa: 2 } });
  const bySwitch = buildReplay([lineup(), boost,
    ev({ type: 'switch', side: 'you', slot: 'left', out: 'Floette', in: 'Rillaboom' }),
    ev({ type: 'switch', side: 'you', slot: 'left', out: 'Rillaboom', in: 'Floette' })], { type: 'match' });
  assert.deepEqual(bySwitch.steps[1].state.active.you.left.stages, { spa: 2 });
  assert.deepEqual(bySwitch.steps.at(-1).state.active.you.left.stages, {});
  const byScreen = buildReplay([lineup(), boost, turn(2, ['Rillaboom', 'Incineroar'], ['Glimmora', 'Indeedee']), turn(3, ['Floette', 'Incineroar'], ['Glimmora', 'Indeedee'])], { type: 'match' });
  assert.deepEqual(byScreen.steps.at(-1).state.active.you.left.stages, {});
});

test('a revealed Pokémon that has not been on the field is not on the bench, and brings what was revealed when it enters', () => {
  const r = buildReplay([lineup(),
    ev({ type: 'reveal', side: 'opp', species: 'Whimsicott', item: 'Focus Sash' }),
    ev({ type: 'switch', side: 'opp', slot: 'left', out: 'Glimmora', in: 'Whimsicott' })], { type: 'match' });
  assert.deepEqual(r.steps[1].state.bench.opp, []);
  const w = r.steps[2].state.active.opp.left;
  assert.deepEqual([w.species, w.item, w.hp], ['Whimsicott', 'Focus Sash', { pct: 100 }], 'first entry in a game seen from its start is at full HP');
  assert.deepEqual(r.steps[2].state.bench.opp.map((b) => b.species), ['Glimmora']);
});

test('in a game seen from its start, events before the first choose screen show the turn 1 line-up', () => {
  const r = buildReplay([ev({ type: 'stat', side: 'opp', slot: 'right', species: 'Indeedee', stages: { atk: -1 } }), lineup()], { type: 'match' });
  const before = r.steps[0].state.active;
  assert.deepEqual([before.you.left.species, before.opp.left.species, before.opp.right.stages], ['Floette', 'Glimmora', { atk: -1 }]);
  assert.deepEqual(r.steps[1].state.active.opp.right.stages, { atk: -1 }, 'and the stage carries into turn 1');
});

test('a benched Pokémon keeps the HP it left with, and says when its last change was not read', async () => {
  const r = buildReplay([
    { type: 'match', schema: 1 },
    { type: 'turn', n: 1, t: 1, active: { you: { left: { species: 'Incineroar', hp: { cur: 202, max: 202 } }, right: { species: 'Floette', hp: { cur: 149, max: 149 } } }, opp: { left: { species: 'Glimmora', hp: { pct: 100 } }, right: { species: 'Whimsicott', hp: { pct: 100 } } } } },
    { type: 'hp', t: 2, side: 'you', slot: 'left', species: 'Incineroar', from: 202, to: 120, unit: 'hp' },
    { type: 'hp', t: 3, side: 'opp', slot: 'left', species: 'Glimmora', from: 100, to: null, unit: 'pct' },
    { type: 'switch', t: 4, side: 'you', slot: 'left', out: 'Incineroar', in: 'Sneasler' },
    { type: 'switch', t: 5, side: 'opp', slot: 'left', out: 'Glimmora', in: 'Garchomp' },
    { type: 'faint', t: 6, side: 'you', slot: 'right', species: 'Floette' },
    { type: 'switch', t: 7, side: 'you', slot: 'right', out: 'Floette', in: 'Kingambit' },
  ]);
  const end = r.steps.at(-1).state.bench;
  const [inc, flo] = ['Incineroar', 'Floette'].map((n) => end.you.find((b) => b.species === n));
  const glim = end.opp.find((b) => b.species === 'Glimmora');
  assert.deepEqual([inc.hp, inc.hpUnread], [{ cur: 120, max: 202 }, false]);
  assert.equal(hpLabel(inc), '120 / 202');
  assert.equal(glim.hpUnread, true);
  assert.equal(hpLabel(glim), '100% → not read');
  assert.equal(flo.fainted, true);
  assert.equal(hpLabel({ hp: null, hpUnread: false }), 'HP not read');
  assert.equal(hpLabel({ hp: { cur: 57, max: null }, hpUnread: false }), '57 HP');
});

test('a Mega with a letter (Z, as X and Y) is the same Pokémon as before it Mega Evolved', () => {
  for (const letter of ['X', 'Y', 'Z']) {
    const events = [
      { type: 'match', players: {} },
      { type: 'turn', n: 1, active: { you: { left: { species: 'Lucario', hp: { cur: 148, max: 148 } } }, opp: {} } },
      { type: 'mega', side: 'you', slot: 'left', species: 'Lucario', form: `Lucario-Mega-${letter}` },
      { type: 'hp', side: 'you', slot: 'left', species: `Lucario-Mega-${letter}`, from: 148, to: 91, unit: 'hp', cause: 'move' },
    ];
    const last = buildReplay(events).steps.at(-1).state;
    assert.deepEqual([last.active.you.left.species, last.active.you.left.hp.cur, last.bench.you.length], [`Lucario-Mega-${letter}`, 91, 0]);
  }
});

test('the leads stand on the field before turn 1 is read, and keep the HP of its plates once it is', () => {
  const lead = (side, slot, species) => ({ type: 'lead', t: 1, src: 'ocr', conf: 'sure', side, slot, species });
  const leads = [lead('opp', 'right', 'Regieleki'), lead('opp', 'left', 'Froslass'), lead('you', 'left', 'Gengar')];
  const live = buildReplay(leads, { type: 'match' });
  assert.deepEqual(live.steps.map((s) => s.focus.targets), [['opp.right'], ['opp.left'], ['you.left']]);
  const { active, bench } = live.steps.at(-1).state;
  assert.deepEqual([active.opp.left.species, active.opp.left.hp, active.opp.right.species, active.you.left.species, active.you.right], ['Froslass', { pct: 100 }, 'Regieleki', 'Gengar', null]);
  assert.equal(active.you.left.hp, null, 'your HP is in points nobody has read yet');
  assert.deepEqual(bench, { you: [], opp: [] });
  assert.deepEqual(live.steps.map((s) => stepText(s)), ['Opposing sent out Regieleki', 'Opposing sent out Froslass', 'sent out Gengar']);
  const plates = { you: { left: { species: 'Gengar', hp: { cur: 145, max: 145 } } }, opp: { left: { species: 'Froslass', hp: { pct: 100 } }, right: { species: 'Regieleki', hp: { pct: 100 } } } };
  const read = buildReplay([...leads, { type: 'turn', n: 1, t: 5, field: {}, active: plates }], { type: 'match' });
  assert.deepEqual(read.steps[2].state.active.you.left.hp, { cur: 145, max: 145 });
  assert.deepEqual(read.steps.at(-1).state.bench, { you: [], opp: [] });
});

test('a Pokémon that could not move and a roll the game showed are steps with words, in both languages', async () => {
  const { setLocale } = await import('../ui/i18n.mjs');
  const { stepRows } = await import('../ui/replay-text.mjs');
  const turn = { type: 'turn', n: 1, active: { you: { left: { species: 'Grapploct', hp: { cur: 100, max: 100 } }, right: { species: 'Malamar', hp: { cur: 100, max: 100 } } }, opp: { left: { species: 'Rillaboom', hp: { pct: 100 } }, right: { species: 'Arcanine', hp: { pct: 100 } } } } };
  const on = { side: 'you', slot: 'left', species: 'Grapploct' };
  const events = [turn,
    { type: 'move', side: 'opp', slot: 'left', species: 'Rillaboom', move: 'Fake Out', targets: ['you.left'] },
    { type: 'cant', ...on, reason: 'flinch' }, { type: 'cant', ...on, reason: 'par' }, { type: 'cant', ...on, reason: 'slp' }, { type: 'cant', ...on, reason: 'frz' },
    { type: 'roll', ...on, what: 'confusion' }, { type: 'roll', ...on, what: 'hits', n: 3 }, { type: 'roll', ...on, what: 'item', item: 'Quick Claw' },
    { type: 'roll', ...on, what: 'protect' }, { type: 'roll', ...on, what: 'protect', failed: true }];
  const replay = buildReplay(events, { type: 'match' });
  assert.equal(replay.steps.length, events.length, 'every line is a step');
  const texts = () => replay.steps.slice(2).map((s) => stepText(s));
  try {
    assert.deepEqual(texts(), ['Grapploct flinched', "Grapploct is paralysed and can't move", 'Grapploct is fast asleep', 'Grapploct is frozen solid',
      'Grapploct is confused', 'Grapploct hit 3 times', "Grapploct's Quick Claw worked", 'Grapploct protected itself', 'Grapploct failed to protect itself']);
    const rows = stepRows(replay.steps).slice(2);
    assert.deepEqual(rows.map((r) => [r.who, r.text]), [['Grapploct', 'flinched'], ['Grapploct', "is paralysed and can't move"], ['Grapploct', 'is fast asleep'], ['Grapploct', 'is frozen solid'],
      ['Grapploct', 'is confused'], ['Grapploct', 'hit 3 times'], ['Grapploct', 'Quick Claw worked'], ['Grapploct', 'protected itself'], ['Grapploct', 'failed to protect itself']]);
    // Not moving is that Pokémon's own turn, not a result of the move before it.
    assert.deepEqual(rows.slice(0, 5).map((r) => [r.kind, r.under]), Array(5).fill(['action', false]));
    assert.deepEqual(replay.steps[2].focus.targets, ['you.left'], 'the step points at the Pokémon');
    setLocale('zh-TW');
    assert.deepEqual(texts(), ['Grapploct畏縮了', 'Grapploct因麻痺而無法行動', 'Grapploct正在睡覺', 'Grapploct被凍住了',
      'Grapploct正在混亂中', 'Grapploct擊中了 3 次', 'Grapploct的Quick Claw發動了', 'Grapploct守住了自己', 'Grapploct沒能守住自己']);
    assert.ok(stepRows(replay.steps).slice(2).every((r) => /[\u4e00-\u9fff]/.test(r.text)), 'every row has Chinese words');
  } finally { setLocale('en'); }
});
