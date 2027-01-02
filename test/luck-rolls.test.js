// The rest of Luck on the Totals pages: flinches and contact abilities among the side effects, a Pokémon that could
// not move, and the other rolls the log marks (docs/ui.md "Luck"). Small built turn logs, each through the game loop
// (battle-loop.mjs) and gameStats (ui/totals-model.mjs), as the server runs them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { battleOf, loadContext } from '../review.mjs';
import { allTotals, boardsOf, gameStats, inGameOf, luckTone, moveFacts } from '../ui/totals-model.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = (name) => JSON.parse(readFileSync(join(root, 'node_modules/pokecal/public/mcp-catalogs', `${name}.json`), 'utf8'));
const moveOf = moveFacts(catalog('moves')), inGame = inGameOf(catalog('abilities'), catalog('items'));
const ctx = loadContext();

const at = (place) => ({ side: place.split('.')[0], slot: place.split('.')[1] });
const mon = (hp, species, status) => ({ species, hp, ...(status ? { status } : {}) });
const turn = (n, you, opp) => ({ type: 'turn', n, field: {}, active: { you: { left: mon({ cur: 200, max: 200 }, ...[you[0]].flat()), right: mon({ cur: 200, max: 200 }, ...[you[1]].flat()) },
  opp: { left: mon({ pct: 100 }, ...[opp[0]].flat()), right: mon({ pct: 100 }, ...[opp[1]].flat()) } } });
const move = (place, species, name, targets = []) => ({ type: 'move', ...at(place), species, move: name, targets });
const hp = (place, species, more = {}) => ({ type: 'hp', ...at(place), species, from: 100, to: 60, unit: 'pct', cause: 'move', ...more });
const cant = (place, species, reason) => ({ type: 'cant', ...at(place), species, reason });
const roll = (place, species, what, more = {}) => ({ type: 'roll', ...at(place), species, what, ...more });
const faint = (place, species) => ({ type: 'faint', ...at(place), species });
const sheet = (...sets) => sets.map(([species, item, ability]) => `${species}${item ? ` @ ${item}` : ''}${ability ? `\nAbility: ${ability}` : ''}`).join('\n\n');

function stats(events, match = {}) {
  const log = [{ type: 'match', players: { you: 'a', opp: 'b' }, ...match }, ...events];
  return gameStats(events, moveOf, boardsOf(battleOf(ctx, log), log, { inGame })).sides;
}
const luck = (events, match) => { const s = stats(events, match); return { you: s.you.luck, opp: s.opp.luck }; };
const fig = (x) => [x.n, x.of, Math.round(x.expected * 1000) / 1000, x.unknown];
const YOU = ['Milotic', 'Latios'], OPP = ['Tyranitar', 'Sneasler'], T1 = turn(1, YOU, OPP), T2 = turn(2, YOU, OPP), T3 = turn(3, YOU, OPP), T4 = turn(4, YOU, OPP);
const slide = [move('opp.left', 'Tyranitar', 'Rock Slide', ['you.left', 'you.right']), hp('you.left', 'Milotic', { from: 200, to: 150, unit: 'hp' }), hp('you.right', 'Latios', { from: 200, to: 150, unit: 'hp' })];
const bothKnown = { yourTeam: sheet(['Milotic', 'Leftovers', 'Competitive'], ['Latios', 'Life Orb', 'Levitate']), oppSheet: sheet(['Tyranitar', 'Leftovers', 'Sand Stream'], ['Sneasler', 'Focus Sash', 'Unburden']) };

test('a flinch is a side effect of the move that caused it, for each Pokémon hit that had yet to move', () => {
  // Rock Slide (20% in this game) on both; Latios flinches, Milotic moves.
  const s = stats([T1, ...slide, cant('you.right', 'Latios', 'flinch'), move('you.left', 'Milotic', 'Recover')], bothKnown);
  assert.deepEqual(fig(s.opp.luck.effects), [1, 2, 0.4, 0]);
  assert.equal(s.opp.pokemon.find((m) => m.species === 'Tyranitar').effects, 1);
  assert.deepEqual(fig(s.you.luck.effects), [0, 0, 0, 0]);
  assert.deepEqual(fig(s.you.luck.cant), [0, 0, 0, 0], 'a flinch is the attacker\'s luck, not a turn lost to a status');
  // A Pokémon that had moved before the hit cannot flinch: no chance. T2 carries the log's only flinch.
  const late = luck([T1, move('you.right', 'Latios', 'Dragon Pulse', ['opp.left']), ...slide, T2, ...slide, cant('you.right', 'Latios', 'flinch')], bothKnown);
  assert.deepEqual(fig(late.opp.effects), [1, 3, 0.6, 0]);
  // Neither can one that fainted from the hit, nor one asleep (the game shows its sleep, not a flinch).
  const out = luck([T1, ...slide, faint('you.left', 'Milotic'), cant('you.right', 'Latios', 'slp'), T2, cant('you.right', 'Latios', 'flinch')], bothKnown);
  assert.deepEqual(fig(out.opp.effects), [0, 0, 0, 0]);
});

test('a flinch that was sure is no luck, and hides the roll of another move on the same Pokémon', () => {
  const l = luck([T1, move('opp.right', 'Sneasler', 'Fake Out', ['you.right']), hp('you.right', 'Latios', { from: 200, to: 180, unit: 'hp' }), ...slide, cant('you.right', 'Latios', 'flinch')], bothKnown);
  // Rock Slide's chance on Milotic is left; Latios flinched by Fake Out whatever Rock Slide rolled.
  assert.deepEqual(fig(l.opp.effects), [0, 1, 0.2, 0]);
});

test('Inner Focus, a King\'s Rock and a log without flinch lines', () => {
  const lucario = turn(1, ['Lucario', 'Latios'], OPP);
  const hit = [move('opp.left', 'Tyranitar', 'Rock Slide', ['you.left', 'you.right']), hp('you.left', 'Lucario', { from: 200, to: 150, unit: 'hp' }), hp('you.right', 'Latios', { from: 200, to: 150, unit: 'hp' }), cant('you.right', 'Latios', 'flinch')];
  const own = (ability) => ({ yourTeam: sheet(['Lucario', 'Leftovers', ability], ['Latios', 'Life Orb', 'Levitate']), oppSheet: bothKnown.oppSheet });
  assert.deepEqual(fig(luck([lucario, ...hit], own('Inner Focus')).opp.effects), [1, 1, 0.2, 0], 'Inner Focus: no chance on Lucario');
  assert.deepEqual(fig(luck([lucario, ...hit], own('Justified')).opp.effects), [1, 2, 0.4, 0]);
  // Lucario on their side with no sheet: it can have Inner Focus, so the plain figure stands and is counted as a doubt.
  const theirs = luck([turn(1, YOU, ['Lucario', 'Sneasler']), move('you.left', 'Milotic', 'Waterfall', ['opp.left']), hp('opp.left', 'Lucario'), cant('opp.left', 'Lucario', 'flinch')], { yourTeam: bothKnown.yourTeam });
  assert.deepEqual(fig(theirs.you.effects), [1, 1, 0.2, 1]);
  // A King's Rock gives a move with no flinch of its own one in ten; Crunch's own 20% Defense drop stays a chance.
  const rock = (item) => luck([T1, move('opp.left', 'Tyranitar', 'Crunch', ['you.left']), hp('you.left', 'Milotic', { from: 200, to: 150, unit: 'hp' }), cant('you.left', 'Milotic', 'flinch')],
    { ...bothKnown, oppSheet: sheet(['Tyranitar', item, 'Sand Stream'], ['Sneasler', 'Focus Sash', 'Unburden']) });
  assert.deepEqual(fig(rock("King's Rock").opp.effects), [1, 2, 0.3, 0]);
  assert.deepEqual(fig(rock('Leftovers').opp.effects), [0, 1, 0.2, 0], 'no known source: the flinch is nobody\'s side effect');
  // A log with no line of a flinch (written before they were read) counts no flinch chance at all.
  assert.deepEqual(fig(luck([T1, ...slide, move('you.left', 'Milotic', 'Recover')], bothKnown).opp.effects), [0, 0, 0, 0]);
});

test('a contact ability that is known is a chance for its side when a contact move hits it', () => {
  const opp = ['Talonflame', 'Amoonguss'], sets = { yourTeam: sheet(['Sneasler', 'Focus Sash', 'Poison Touch'], ['Incineroar', 'Sitrus Berry', 'Intimidate']), oppSheet: sheet(['Talonflame', 'Sharp Beak', 'Flame Body'], ['Amoonguss', 'Sitrus Berry', 'Effect Spore']) };
  const t = (n, you = ['Sneasler', 'Incineroar']) => turn(n, you, opp);
  // Close Combat into Flame Body: 30%, and the burn the next choose screen shows is it. Sneasler's own Poison Touch is
  // a chance of its move too (30% on a Pokémon that can be poisoned).
  const s = stats([t(1), move('you.left', 'Sneasler', 'Close Combat', ['opp.left']), hp('opp.left', 'Talonflame'), t(2, [['Sneasler', 'brn'], 'Incineroar'])], sets);
  assert.deepEqual(fig(s.opp.luck.effects), [1, 1, 0.3, 0]);
  assert.equal(s.opp.pokemon.find((m) => m.species === 'Talonflame').effects, 1);
  assert.deepEqual(fig(s.you.luck.effects), [0, 1, 0.3, 0]);
  // A move that makes no contact, a Fire type that cannot be burned, and an ability that is not known: no chance.
  const none = (events, match = sets) => fig(luck([t(1), ...events, t(2)], match).opp.effects);
  assert.deepEqual(none([move('you.left', 'Sneasler', 'Sludge Bomb', ['opp.left']), hp('opp.left', 'Talonflame')]), [0, 0, 0, 0]);
  assert.deepEqual(none([move('you.right', 'Incineroar', 'Darkest Lariat', ['opp.left']), hp('opp.left', 'Talonflame')]), [0, 0, 0, 0]);
  assert.deepEqual(none([move('you.left', 'Sneasler', 'Close Combat', ['opp.left']), hp('opp.left', 'Talonflame')], { yourTeam: sets.yourTeam }), [0, 0, 0, 0]);
  // Effect Spore: sleep 11%, paralysis 10%, poison 9%; a Poison type cannot be poisoned (21% left).
  assert.deepEqual(none([move('you.right', 'Incineroar', 'Darkest Lariat', ['opp.right']), hp('opp.right', 'Amoonguss')]), [0, 1, 0.3, 0]);
  assert.deepEqual(none([move('you.left', 'Sneasler', 'Close Combat', ['opp.right']), hp('opp.right', 'Amoonguss')]), [0, 1, 0.21, 0]);
});

test('paralysis: each move of a paralysed Pokémon is one chance in eight of not moving', () => {
  const par = (n) => turn(n, [['Milotic', 'par'], 'Latios'], OPP);
  const l = luck([par(1), move('you.left', 'Milotic', 'Recover'), par(2), cant('you.left', 'Milotic', 'par'), par(3), move('you.left', 'Milotic', 'Recover'), move('you.right', 'Latios', 'Recover')], bothKnown);
  assert.deepEqual(fig(l.you.cant), [1, 3, 0.375, 0]);
  assert.deepEqual(fig(l.opp.cant), [0, 0, 0, 0]);
  // A log without the lines still knows the chances, and counts none.
  assert.deepEqual(fig(luck([par(1), move('you.left', 'Milotic', 'Recover')], bothKnown).you.cant), [0, 1, 0.125, 0]);
});

test('sleep: the second turn asleep is two chances in three, the first and the waking after it are sure; Rest is no luck', () => {
  const slp = (n) => turn(n, [['Milotic', 'slp'], 'Latios'], OPP), sleeps = cant('you.left', 'Milotic', 'slp'), wakes = move('you.left', 'Milotic', 'Scald', ['opp.left']);
  assert.deepEqual(fig(luck([T1, sleeps, slp(2), sleeps, slp(3), wakes], bothKnown).you.cant), [1, 1, 0.667, 0]);
  assert.deepEqual(fig(luck([T1, sleeps, slp(2), wakes], bothKnown).you.cant), [0, 1, 0.667, 0]);
  // Sleep Talk is used asleep: the game says it sleeps, then the move. No waking.
  assert.deepEqual(fig(luck([T1, sleeps, move('you.left', 'Milotic', 'Sleep Talk'), slp(2), sleeps, move('you.left', 'Milotic', 'Sleep Talk')], bothKnown).you.cant), [1, 1, 0.667, 0]);
  assert.deepEqual(fig(luck([T1, move('you.left', 'Milotic', 'Rest'), slp(2), sleeps, slp(3), sleeps, slp(4), wakes], bothKnown).you.cant), [0, 0, 0, 0]);
});

test('a freeze: three chances in four of staying frozen on each of two turns, then the thaw is sure', () => {
  const frz = (n) => turn(n, [['Milotic', 'frz'], 'Latios'], OPP), stays = cant('you.left', 'Milotic', 'frz');
  assert.deepEqual(fig(luck([frz(1), stays, frz(2), stays, frz(3), move('you.left', 'Milotic', 'Recover')], bothKnown).you.cant), [2, 2, 1.5, 0]);
  assert.deepEqual(fig(luck([frz(1), move('you.left', 'Milotic', 'Recover')], bothKnown).you.cant), [0, 1, 0.75, 0]);
  // A move that thaws its user, and a Fire move that hit it first, are no luck.
  assert.deepEqual(fig(luck([frz(1), move('you.left', 'Milotic', 'Scald', ['opp.left'])], bothKnown).you.cant), [0, 0, 0, 0]);
  assert.deepEqual(fig(luck([frz(1), move('opp.left', 'Tyranitar', 'Fire Punch', ['you.left']), hp('you.left', 'Milotic', { from: 200, to: 150, unit: 'hp' }), move('you.left', 'Milotic', 'Recover')], bothKnown).you.cant), [0, 0, 0, 0]);
});

test('confusion: each time the game says a Pokémon is confused is 33% of hitting itself', () => {
  const l = luck([T1, roll('you.left', 'Milotic', 'confusion'), move('you.left', 'Milotic', 'Recover'), T2, roll('you.left', 'Milotic', 'confusion'), hp('you.left', 'Milotic', { cause: 'confusion', from: 200, to: 180, unit: 'hp' })], bothKnown);
  assert.deepEqual(fig(l.you.cant), [1, 2, 0.66, 0]);
  // A log from before the roll was written has the HP line alone: nothing to count it against.
  assert.deepEqual(fig(luck([T1, hp('you.left', 'Milotic', { cause: 'confusion', from: 200, to: 180, unit: 'hp' })], bothKnown).you.cant), [0, 0, 0, 0]);
});

test('other rolls: the hits of a two-to-five-hit move against 3.1', () => {
  const spear = (user, n) => [turn(1, YOU, [user, 'Sneasler']), move('opp.left', user, 'Icicle Spear', ['you.right']), hp('you.right', 'Latios', { from: 200, to: 100, unit: 'hp' }), ...(n ? [roll('opp.left', user, 'hits', { n })] : [])];
  const sets = (user, ability) => ({ yourTeam: bothKnown.yourTeam, oppSheet: sheet([user, 'Leftovers', ability], ['Sneasler', 'Focus Sash', 'Unburden']) });
  assert.deepEqual(fig(luck(spear('Mamoswine', 4), sets('Mamoswine', 'Thick Fat')).opp.other), [4, 5, 3.1, 0]);
  assert.deepEqual(fig(luck(spear('Mamoswine', 0), sets('Mamoswine', 'Thick Fat')).opp.other), [0, 0, 0, 0], 'no count read: left out');
  assert.deepEqual(fig(luck(spear('Cloyster', 5), sets('Cloyster', 'Skill Link')).opp.other), [0, 0, 0, 0], 'Skill Link always hits five times');
  assert.deepEqual(fig(luck(spear('Cloyster', 2), { yourTeam: bothKnown.yourTeam }).opp.other), [2, 5, 3.1, 1], 'it can have Skill Link');
  // Cut short by a knock-out: not the roll.
  assert.deepEqual(fig(luck([...spear('Mamoswine', 2), faint('you.right', 'Latios')], sets('Mamoswine', 'Thick Fat')).opp.other), [0, 0, 0, 0]);
});

test('other rolls: a Quick Claw each turn its holder acts, a Focus Band each time its holder would faint', () => {
  const claw = { ...bothKnown, yourTeam: sheet(['Milotic', 'Quick Claw', 'Competitive'], ['Latios', 'Life Orb', 'Levitate']) };
  const acts = move('you.left', 'Milotic', 'Recover'), works = roll('you.left', 'Milotic', 'item', { item: 'Quick Claw' });
  assert.deepEqual(fig(luck([T1, acts, T2, works, acts, T3, acts], claw).you.other), [1, 3, 0.6, 0]);
  // Theirs is known from the first time it works; the turns before count too, as it held it all along.
  const theirs = luck([T1, move('opp.left', 'Tyranitar', 'Crunch', ['you.left']), T2, roll('opp.left', 'Tyranitar', 'item', { item: 'Quick Claw' }), move('opp.left', 'Tyranitar', 'Crunch', ['you.left'])], { yourTeam: bothKnown.yourTeam });
  assert.deepEqual(fig(theirs.opp.other), [1, 2, 0.4, 0]);
  const band = { ...bothKnown, yourTeam: sheet(['Milotic', 'Focus Band', 'Competitive'], ['Latios', 'Life Orb', 'Levitate']) };
  const crunch = move('opp.left', 'Tyranitar', 'Crunch', ['you.left']);
  const l = luck([T1, crunch, hp('you.left', 'Milotic', { from: 200, to: 1, unit: 'hp' }), roll('you.left', 'Milotic', 'item', { item: 'Focus Band' }),
    T2, crunch, hp('you.left', 'Milotic', { from: 1, to: 0, unit: 'hp' }), faint('you.left', 'Milotic')], band);
  assert.deepEqual(fig(l.you.other), [1, 2, 0.2, 0]);
  // A Pokémon with another item that faints is no chance.
  assert.deepEqual(fig(luck([T1, crunch, hp('you.left', 'Milotic', { from: 200, to: 0, unit: 'hp' }), faint('you.left', 'Milotic')], bothKnown).you.other), [0, 0, 0, 0]);
});

test('other rolls: a Protect after a Protect works one time in three, the next one in nine', () => {
  const guard = move('you.left', 'Milotic', 'Protect'), worked = roll('you.left', 'Milotic', 'protect'), failed = roll('you.left', 'Milotic', 'protect', { failed: true });
  assert.deepEqual(fig(luck([T1, guard, T2, guard, worked, T3, guard, failed], bothKnown).you.other), [1, 2, 0.444, 0]);
  // After a failure, or a turn of something else, the next one is sure again: no chance, whatever the log says.
  assert.deepEqual(fig(luck([T1, guard, T2, guard, failed, T3, guard, worked, T4, move('you.left', 'Milotic', 'Recover')], bothKnown).you.other), [0, 1, 0.333, 0]);
  assert.deepEqual(fig(luck([T1, guard, T2, move('you.left', 'Milotic', 'Recover'), T3, guard, worked], bothKnown).you.other), [0, 0, 0, 0]);
  // Not told whether the second worked: not counted.
  assert.deepEqual(fig(luck([T1, guard, T2, guard], bothKnown).you.other), [0, 0, 0, 0]);
});

test('the pages add the new figures up over games, and a figure with nothing counted is never coloured', () => {
  const par = turn(1, [['Milotic', 'par'], 'Latios'], OPP);
  const game = (events) => ({ id: 'a', game: 0, result: 'won', you: { team: [], six: [] }, opp: {}, stats: { turns: 1, sides: stats(events, bothKnown) } });
  const all = allTotals([game([par, cant('you.left', 'Milotic', 'par')]), game([par, move('you.left', 'Milotic', 'Protect'), T2, move('you.left', 'Milotic', 'Protect'), roll('you.left', 'Milotic', 'protect')])]);
  assert.deepEqual(fig(all.luck.you.cant), [1, 2, 0.25, 0]);
  assert.deepEqual(fig(all.luck.you.other), [1, 1, 0.333, 0]);
  // Numbers kept from before these figures were counted add up as nothing.
  const old = game([par]); delete old.stats.sides.you.luck.cant; delete old.stats.sides.you.luck.other;
  assert.deepEqual(fig(allTotals([old]).luck.you.other), [0, 0, 0, 0]);
  // Other rolls: more is lucky, but none counted says nothing (a log from before the marks has none).
  assert.equal(luckTone(0, 2.5, true, true), '');
  assert.equal(luckTone(1, 2.5, true, true), 'bad');
  assert.equal(luckTone(4, 2.5, true, true), 'good');
  assert.equal(luckTone(0, 2.5, true), 'bad', 'side effects are coloured as before');
});
