// Luck on the Totals pages: what was expected of each move goes by what the log shows at that move (stat stages,
// the field, an ability or an item that is known), not by the move's own figures alone. Small built turn logs, each
// through the game loop (battle-loop.mjs) and gameStats (ui/totals-model.mjs), as the server runs them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { critRatio } from 'pokecal/src/engine/critical.js';
import { battleOf, loadContext } from '../review.mjs';
import { allTotals, boardsOf, gameStats, inGameOf, moveFacts } from '../ui/totals-model.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const catalog = (name) => JSON.parse(readFileSync(join(root, 'node_modules/pokecal/public/mcp-catalogs', `${name}.json`), 'utf8'));
const moveOf = moveFacts(catalog('moves')), inGame = inGameOf(catalog('abilities'), catalog('items'));
const ctx = loadContext();

const at = (place) => ({ side: place.split('.')[0], slot: place.split('.')[1] });
// A choose screen: your HP in points, theirs in percent, as a player's own game shows them.
const mon = (hp, species, status) => ({ species, hp, ...(status ? { status } : {}) });
const turn = (n, you, opp, field = {}) => ({ type: 'turn', n, field, active: { you: { left: mon({ cur: 200, max: 200 }, ...[you[0]].flat()), right: mon({ cur: 200, max: 200 }, ...[you[1]].flat()) },
  opp: { left: mon({ pct: 100 }, ...[opp[0]].flat()), right: mon({ pct: 100 }, ...[opp[1]].flat()) } } });
const move = (place, species, name, targets, more = {}) => ({ type: 'move', ...at(place), species, move: name, targets, ...more });
const hp = (place, species, more = {}) => ({ type: 'hp', ...at(place), species, from: 100, to: 60, unit: 'pct', cause: 'move', ...more });
const stat = (place, species, stages) => ({ type: 'stat', ...at(place), species, stages });
const reveal = (side, species, what) => ({ type: 'reveal', side, species, ...what });
const field = (what, on, value) => ({ type: 'field', what, on, ...(value ? { value } : {}) });
const sheet = (...sets) => sets.map(([species, item, ability]) => `${species}${item ? ` @ ${item}` : ''}${ability ? `\nAbility: ${ability}` : ''}`).join('\n\n');

// One game's luck by side, with the game loop reading the same log. `match`: what the match line says of the sets.
function luck(events, match = {}) {
  const log = [{ type: 'match', players: { you: 'a', opp: 'b' }, ...match }, ...events];
  const { sides } = gameStats(events, moveOf, boardsOf(battleOf(ctx, log), log, { inGame }));
  return { you: sides.you.luck, opp: sides.opp.luck };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0005, `${a} is not ${b}`);
const T1 = turn(1, ['Milotic', 'Latios'], ['Incineroar', 'Sneasler']);

test('a miss is expected by the accuracy and evasion stages the log shows at that move', () => {
  const { you, opp } = luck([T1,
    stat('you.left', 'Milotic', { accuracy: -1 }), stat('opp.left', 'Incineroar', { evasion: 1 }), stat('you.left', 'Milotic', { evasion: 1 }),
    // Muddy Water (85%): two stages down against Incineroar (85 × 3/5 = 51), one against Sneasler (85 × 3/4, 63 whole).
    move('you.left', 'Milotic', 'Muddy Water', ['opp.left', 'opp.right']), hp('opp.left', 'Incineroar'), hp('opp.right', 'Sneasler'),
    // Draco Meteor (90%) against one stage of evasion: 90 × 3/4, 67 whole.
    move('you.right', 'Latios', 'Draco Meteor', ['opp.left']), hp('opp.left', 'Incineroar', { from: 60, to: 20 }),
    // Darkest Lariat takes no notice of the target's evasion; Close Combat does (100 × 3/4).
    move('opp.left', 'Incineroar', 'Darkest Lariat', ['you.left']), hp('you.left', 'Milotic'),
    move('opp.right', 'Sneasler', 'Close Combat', ['you.left']), hp('you.left', 'Milotic', { from: 60, to: 10 }),
  ]);
  assert.deepEqual([you.missed.of, opp.missed.of], [2, 2]);
  near(you.missed.expected, (1 - 0.51 * 0.63) + (1 - 0.67));
  near(opp.missed.expected, 0.25);
  // The stages stop at six: seven drops are six, 3/9 of the accuracy.
  const low = luck([T1, stat('you.right', 'Latios', { accuracy: -6 }), stat('you.right', 'Latios', { accuracy: -1 }), move('you.right', 'Latios', 'Draco Meteor', ['opp.left']), hp('opp.left', 'Incineroar')]);
  near(low.you.missed.expected, 1 - 0.30);
  // A Pokémon that went out and came back has its stages no more.
  const back = luck([T1, stat('you.right', 'Latios', { accuracy: -2 }), { type: 'switch', ...at('you.right'), out: 'Latios', in: 'Metagross' },
    turn(2, ['Milotic', 'Metagross'], ['Incineroar', 'Sneasler']), { type: 'switch', ...at('you.right'), out: 'Metagross', in: 'Latios' },
    turn(3, ['Milotic', 'Latios'], ['Incineroar', 'Sneasler']), move('you.right', 'Latios', 'Draco Meteor', ['opp.left']), hp('opp.left', 'Incineroar')]);
  near(back.you.missed.expected, 0.1);
});

test('Gravity raises every accuracy by two thirds, from the line that starts it, and leaves a one-hit knock-out move alone', () => {
  // Stone Edge (80%): 80 × 6840/4096 is over 100. Sheer Cold from a Pokémon that is no Ice type stays at 20%.
  const started = luck([T1, field('gravity', true), move('you.left', 'Milotic', 'Stone Edge', ['opp.left']), hp('opp.left', 'Incineroar'),
    move('you.right', 'Latios', 'Sheer Cold', ['opp.right'], { missed: ['opp.right'] })]);
  assert.deepEqual([started.you.missed.of, started.you.missed.n], [2, 1]);
  near(started.you.missed.expected, 0.8);
  // The choose screen says so too; Will-O-Wisp (85%) is sure, and once Gravity is over it is not.
  const shown = luck([turn(1, ['Milotic', 'Latios'], ['Incineroar', 'Sneasler'], { gravity: true }), move('you.left', 'Milotic', 'Will-O-Wisp', ['opp.right']),
    field('gravity', false), move('you.right', 'Latios', 'Will-O-Wisp', ['opp.right'])]);
  near(shown.you.missed.expected, 0.15);
});

test('Thunder, Hurricane and Blizzard go by the weather', () => {
  const thunder = (weather, name = 'Thunder') => luck([turn(1, ['Milotic', 'Latios'], ['Incineroar', 'Sneasler'], weather ? { weather } : {}),
    move('you.right', 'Latios', name, ['opp.left']), hp('opp.left', 'Incineroar')]).you.missed.expected;
  near(thunder(null), 0.3);
  near(thunder('rain'), 0);
  near(thunder('sun'), 0.5);
  near(thunder('rain', 'Hurricane'), 0);
  near(thunder('snow', 'Blizzard'), 0);
  near(thunder('rain', 'Blizzard'), 0.3);
  // Rain that a move of the same turn brought counts for the moves after it.
  const set = luck([T1, move('you.left', 'Milotic', 'Rain Dance', []), field('weather', true, 'rain'), move('you.right', 'Latios', 'Thunder', ['opp.left']), hp('opp.left', 'Incineroar')]);
  near(set.you.missed.expected, 0);
});

test('an ability that is known changes the chance to hit: Compound Eyes, Hustle, No Guard, Sand Veil', () => {
  const T = turn(1, ['Vivillon', 'Flapple'], ['Machamp', 'Garchomp'], { weather: 'sand' });
  const { you, opp } = luck([T, reveal('opp', 'Machamp', { ability: 'No Guard' }), reveal('opp', 'Garchomp', { ability: 'Sand Veil' }),
    // Hurricane (70%) with Compound Eyes (5325/4096): against Garchomp in sand with Sand Veil (3277/4096): 73 whole.
    move('you.left', 'Vivillon', 'Hurricane', ['opp.right']), hp('opp.right', 'Garchomp'),
    // Hustle takes a fifth from a physical move (Grav Apple, 100%: 80), and nothing from a special one (Draco Meteor 90%).
    move('you.right', 'Flapple', 'Grav Apple', ['opp.right']), hp('opp.right', 'Garchomp', { from: 60, to: 30 }),
    // No Guard: Dynamic Punch (50%) cannot miss, and neither can a move used on Machamp.
    move('opp.left', 'Machamp', 'Dynamic Punch', ['you.left']), hp('you.left', 'Vivillon'),
    // Stone Edge (80%) from Garchomp at Vivillon: nothing changes it.
    move('opp.right', 'Garchomp', 'Stone Edge', ['you.left']), hp('you.left', 'Vivillon', { from: 60, to: 0 }),
  ], { yourTeam: sheet(['Vivillon', 'Focus Sash', 'Compound Eyes'], ['Flapple', 'Lum Berry', 'Hustle']) });
  near(you.missed.expected, (1 - 0.73) + (1 - 0.64));
  near(opp.missed.expected, 0 + 0.2);
  const more = luck([T, reveal('opp', 'Machamp', { ability: 'No Guard' }), move('you.left', 'Vivillon', 'Hurricane', ['opp.left']), hp('opp.left', 'Machamp'),
    move('you.right', 'Flapple', 'Draco Meteor', ['opp.right']), hp('opp.right', 'Garchomp')],
  { yourTeam: sheet(['Vivillon', 'Focus Sash', 'Compound Eyes'], ['Flapple', 'Lum Berry', 'Hustle']) });
  // Garchomp's ability was not shown here: its plain 90% stands, and the move is one worked out without knowing it.
  near(more.you.missed.expected, 0 + 0.1);
  assert.equal(more.you.missed.unknown, 1);
});

test('an item that is known changes the chance to hit: Wide Lens, Bright Powder, and Zoom Lens once the target has moved', () => {
  const sets = { yourTeam: sheet(['Milotic', 'Wide Lens'], ['Latios', 'Zoom Lens']), oppSheet: sheet(['Incineroar', 'Bright Powder', 'Intimidate'], ['Sneasler', 'Focus Sash', 'Unburden']) };
  const { you, opp } = luck([T1,
    // Muddy Water (85%) with Wide Lens (4505/4096) is 93; against Bright Powder (3686/4096) the two together give 84.
    move('you.left', 'Milotic', 'Muddy Water', ['opp.left', 'opp.right']), hp('opp.left', 'Incineroar'), hp('opp.right', 'Sneasler'),
    // Zoom Lens (4915/4096) counts against Sneasler, which has moved, and not against Incineroar, which has not.
    move('opp.right', 'Sneasler', 'Close Combat', ['you.left']), hp('you.left', 'Milotic'),
    move('you.right', 'Latios', 'Draco Meteor', ['opp.right']), hp('opp.right', 'Sneasler', { from: 60, to: 0 }),
  ], sets);
  near(you.missed.expected, (1 - 0.84 * 0.93) + 0);
  assert.deepEqual([you.missed.unknown, opp.missed.unknown], [0, 0]);
  const early = luck([T1, move('you.right', 'Latios', 'Draco Meteor', ['opp.left']), hp('opp.left', 'Incineroar')], sets);
  // Draco Meteor (90%) against Bright Powder, before Incineroar moved: 81.
  near(early.you.missed.expected, 1 - 0.81);
});

test('a target behind Protect, out of reach in the air, or one a Lock-On was used on, is no chance to miss', () => {
  const kept = luck([T1, move('opp.left', 'Incineroar', 'Protect', []), move('you.right', 'Latios', 'Draco Meteor', ['opp.left']),
    move('you.left', 'Milotic', 'Muddy Water', ['opp.left', 'opp.right']), hp('opp.right', 'Sneasler')]);
  // Draco Meteor met Protect: not a move that could miss. Muddy Water could miss Sneasler only.
  assert.equal(kept.you.missed.of, 1);
  near(kept.you.missed.expected, 0.15);
  // Staraptor flew up: the Draco Meteor it avoided is no miss and no chance of one. Once it has struck, it is.
  const T = (n) => turn(n, ['Milotic', 'Latios'], ['Staraptor', 'Sneasler']);
  const flown = luck([T(1), move('opp.left', 'Staraptor', 'Fly', []), move('you.right', 'Latios', 'Draco Meteor', ['opp.left'], { missed: ['opp.left'] }),
    T(2), move('opp.left', 'Staraptor', 'Fly', ['you.left']), hp('you.left', 'Milotic', { unit: 'hp', from: 200, to: 120 }), move('you.right', 'Latios', 'Draco Meteor', ['opp.left']), hp('opp.left', 'Staraptor')]);
  assert.deepEqual([flown.you.missed.n, flown.you.missed.of], [0, 1]);
  near(flown.you.missed.expected, 0.1);
  const aimed = luck([T1, move('you.right', 'Latios', 'Lock-On', ['opp.left']),
    turn(2, ['Milotic', 'Latios'], ['Incineroar', 'Sneasler']), move('you.right', 'Latios', 'Sheer Cold', ['opp.left']), hp('opp.left', 'Incineroar'),
    turn(3, ['Milotic', 'Latios'], ['Incineroar', 'Sneasler']), move('you.right', 'Latios', 'Draco Meteor', ['opp.right']), hp('opp.right', 'Sneasler')]);
  // The move after Lock-On cannot miss its target; the one after that is an ordinary 90%.
  assert.equal(aimed.you.missed.of, 2);
  near(aimed.you.missed.expected, 0 + 0.1);
});

test('a critical hit is expected by its stage: the move, Super Luck, Scope Lens, a Leek, Focus Energy', () => {
  const crits = (events, match) => luck(events, match).you.crits.expected;
  const T = turn(1, ['Absol', 'Farfetch’d'], ['Incineroar', 'Sneasler']);
  const slash = [move('you.left', 'Absol', 'Night Slash', ['opp.left']), hp('opp.left', 'Incineroar')];
  // Night Slash is one stage up (1 in 8); Super Luck makes it two (1 in 2); with a Scope Lens it is three: always.
  near(crits([T, ...slash], { yourTeam: sheet(['Absol', 'Focus Sash', 'Justified']) }), 1 / 8);
  near(crits([T, ...slash], { yourTeam: sheet(['Absol', 'Focus Sash', 'Super Luck']) }), 1 / 2);
  near(crits([T, ...slash], { yourTeam: sheet(['Absol', 'Scope Lens', 'Super Luck']) }), 1);
  // The stage PokéCal's own engine gives for the same set is the one counted.
  const state = { item: { id: 'scopelens' }, ability: { id: 'superluck' } };
  assert.equal(critRatio({ move: moveOf('Night Slash'), attacker: ctx.pokemonLookup.get('absol'), attackerState: state }), 4);
  // A Leek is two stages for Farfetch'd and nothing for another Pokémon.
  const poke = (who, species) => [move(who, species, 'Brave Bird', ['opp.right']), hp('opp.right', 'Sneasler')];
  near(crits([T, ...poke('you.right', 'Farfetch’d')], { yourTeam: sheet(['Farfetch’d', 'Leek', 'Defiant']) }), 1 / 2);
  near(crits([T, ...poke('you.left', 'Absol')], { yourTeam: sheet(['Absol', 'Leek', 'Justified']) }), 1 / 24);
  // Focus Energy is two stages from when it was used until the Pokémon leaves the field.
  const pumped = [T, move('you.left', 'Absol', 'Focus Energy', []), turn(2, ['Absol', 'Farfetch’d'], ['Incineroar', 'Sneasler']), ...poke('you.left', 'Absol')];
  near(crits(pumped, { yourTeam: sheet(['Absol', 'Focus Sash', 'Justified']) }), 1 / 2);
  const left = [...pumped.slice(0, 3), { type: 'switch', ...at('you.left'), out: 'Absol', in: 'Milotic' }, turn(3, ['Milotic', 'Farfetch’d'], ['Incineroar', 'Sneasler']),
    { type: 'switch', ...at('you.left'), out: 'Milotic', in: 'Absol' }, turn(4, ['Absol', 'Farfetch’d'], ['Incineroar', 'Sneasler']), ...poke('you.left', 'Absol')];
  near(crits(left, { yourTeam: sheet(['Absol', 'Focus Sash', 'Justified']) }), 1 / 24);
  // Dragon Cheer gives its partner one stage, and a Dragon type two.
  const cheered = (partner) => crits([turn(1, ['Absol', partner], ['Incineroar', 'Sneasler']), move('you.left', 'Absol', 'Dragon Cheer', ['you.right']),
    move('you.right', partner, 'Brave Bird', ['opp.right']), hp('opp.right', 'Sneasler')], { yourTeam: sheet(['Absol', 'Focus Sash', 'Justified'], [partner, 'Focus Sash', partner === 'Latios' ? 'Levitate' : 'Defiant']) });
  near(cheered('Farfetch’d'), 1 / 8);
  near(cheered('Latios'), 1 / 2);
});

test('no critical hit is expected on Shell Armor unless the user breaks through, and always with Merciless on a poisoned target', () => {
  const T = turn(1, ['Toxapex', 'Excadrill'], ['Torkoal', ['Sneasler', 'psn']]);
  const sets = { yourTeam: sheet(['Toxapex', 'Rocky Helmet', 'Merciless'], ['Excadrill', 'Focus Sash', 'Mold Breaker']) };
  const { you } = luck([T, reveal('opp', 'Torkoal', { ability: 'Shell Armor' }),
    // Toxapex on Torkoal: none. Toxapex on the poisoned Sneasler: sure. Excadrill through Torkoal's Shell Armor: 1 in 24.
    move('you.left', 'Toxapex', 'Liquidation', ['opp.left']), hp('opp.left', 'Torkoal'),
    move('you.left', 'Toxapex', 'Liquidation', ['opp.right']), hp('opp.right', 'Sneasler'),
    move('you.right', 'Excadrill', 'Iron Head', ['opp.left']), hp('opp.left', 'Torkoal', { from: 60, to: 30 }),
  ], sets);
  assert.equal(you.crits.of, 3);
  near(you.crits.expected, 0 + 1 + 1 / 24);
  // A move that deals a set amount of damage cannot land one.
  near(luck([T, move('you.right', 'Excadrill', 'Seismic Toss', ['opp.right']), hp('opp.right', 'Sneasler')], sets).you.crits.expected, 0);
});

test('a side effect is no chance with Sheer Force, on Shield Dust, on a type it cannot touch or a stat at its limit', () => {
  const effects = (events, match) => luck(events, match).you.effects;
  const T = turn(1, ['Conkeldurr', 'Milotic'], ['Vivillon', 'Incineroar']);
  const punch = (target, species, name = 'Ice Punch') => [move('you.left', 'Conkeldurr', name, [target]), hp(target, species)];
  const plainSet = { yourTeam: sheet(['Conkeldurr', 'Flame Orb', 'Guts'], ['Milotic', 'Leftovers', 'Competitive']) };
  // Ice Punch freezes one time in ten.
  near(effects([T, ...punch('opp.right', 'Incineroar')], plainSet).expected, 0.1);
  // Sheer Force takes the effect away.
  assert.deepEqual(effects([T, ...punch('opp.right', 'Incineroar')], { yourTeam: sheet(['Conkeldurr', 'Life Orb', 'Sheer Force']) }), { n: 0, of: 0, expected: 0, unknown: 0 });
  // Shield Dust keeps it off.
  assert.equal(effects([T, reveal('opp', 'Vivillon', { ability: 'Shield Dust' }), ...punch('opp.left', 'Vivillon')], plainSet).of, 0);
  // Scald cannot burn a Fire type, Thunder Punch cannot paralyse an Electric type, Poison Jab cannot poison a Steel type.
  assert.equal(effects([T, move('you.right', 'Milotic', 'Scald', ['opp.right']), hp('opp.right', 'Incineroar')], plainSet).of, 0);
  const T2 = turn(1, ['Conkeldurr', 'Milotic'], ['Raichu', 'Metagross']);
  assert.equal(effects([T2, ...punch('opp.left', 'Raichu', 'Thunder Punch'), ...punch('opp.right', 'Metagross', 'Poison Jab')], plainSet).of, 0);
  near(effects([T2, ...punch('opp.right', 'Metagross', 'Thunder Punch')], plainSet).expected, 0.1);
  // Nothing freezes in the sun.
  assert.equal(effects([turn(1, ['Conkeldurr', 'Milotic'], ['Vivillon', 'Incineroar'], { weather: 'sun' }), ...punch('opp.right', 'Incineroar')], plainSet).of, 0);
  // Dire Claw picks sleep, poison or paralysis: on a Poison type one of the three cannot come, 30% × 2/3.
  const claw = (species) => luck([turn(1, [species, 'Milotic'], ['Incineroar', 'Sneasler']), move('opp.right', 'Sneasler', 'Dire Claw', ['you.left']), hp('you.left', species)]).opp.effects.expected;
  near(claw('Incineroar'), 0.3);
  near(claw('Toxapex'), 0.2);
  // Muddy Water cannot lower an accuracy that is six stages down already.
  const mud = (drop) => effects([T, stat('opp.right', 'Incineroar', { accuracy: drop }), move('you.right', 'Milotic', 'Muddy Water', ['opp.right']), hp('opp.right', 'Incineroar')], plainSet);
  near(mud(-5).expected, 0.3);
  assert.equal(mud(-6).of, 0);
});

test('with an ability or an item not known the plain figure stands, and the chance is counted as worked out without it', () => {
  // Nothing is known of either side: Muddy Water is its own 85% at each of two, and the hit is 1 in 24.
  const events = [T1, move('you.left', 'Milotic', 'Muddy Water', ['opp.left', 'opp.right']), hp('opp.left', 'Incineroar'), hp('opp.right', 'Sneasler')];
  const blind = luck(events).you;
  near(blind.missed.expected, 1 - 0.85 ** 2);
  near(blind.crits.expected, 2 / 24);
  near(blind.effects.expected, 0.6);
  // Your Milotic's item could be a Wide Lens or a Scope Lens. No ability Milotic, Incineroar or Sneasler can have
  // changes a side effect, and no item in the game does, so those two chances are not in doubt.
  assert.deepEqual([blind.missed.unknown, blind.crits.unknown, blind.effects.unknown], [1, 2, 0]);
  // With both sides' sets on the match line nothing is in doubt, and the figures are the same.
  const known = luck(events, { yourTeam: sheet(['Milotic', 'Leftovers', 'Competitive']), oppSheet: sheet(['Incineroar', 'Sitrus Berry', 'Intimidate'], ['Sneasler', 'Focus Sash', 'Unburden']) }).you;
  assert.deepEqual([known.missed.unknown, known.crits.unknown, known.effects.unknown], [0, 0, 0]);
  near(known.missed.expected, 1 - 0.85 ** 2);
  // A Pokémon that Mega Evolves in the game holds its stone, and its ability as a Mega is its own: nothing to guess.
  const mega = luck([T1, { type: 'mega', ...at('you.right'), species: 'Latios', form: 'Latios-Mega' }, move('you.right', 'Latios-Mega', 'Draco Meteor', ['opp.left']), hp('opp.left', 'Incineroar')],
    { oppSheet: sheet(['Incineroar', 'Sitrus Berry', 'Intimidate']) }).you;
  assert.deepEqual([mega.missed.unknown, mega.crits.unknown], [0, 0]);
  // Numbers worked out with no game loop at all are the plain ones, every chance in doubt.
  const bare = gameStats(events, moveOf).sides.you.luck;
  near(bare.missed.expected, 1 - 0.85 ** 2);
  assert.deepEqual([bare.missed.unknown, bare.crits.unknown, bare.effects.unknown], [1, 2, 2]);
});

test('the pages add the chances in doubt up with the rest', () => {
  const events = [T1, move('you.left', 'Milotic', 'Muddy Water', ['opp.left', 'opp.right']), hp('opp.left', 'Incineroar'), hp('opp.right', 'Sneasler'), { type: 'end', winner: 'you' }];
  const log = [{ type: 'match', players: { you: 'a', opp: 'b' } }, ...events];
  const stats = gameStats(events, moveOf, boardsOf(battleOf(ctx, log), log, { inGame }));
  const game = { id: 'a', game: 0, result: 'won', you: { team: [], teamKey: null, six: [] }, opp: {}, stats };
  const all = allTotals([game, game]);
  assert.deepEqual([all.luck.you.missed.unknown, all.luck.you.crits.unknown, all.luck.opp.crits.unknown], [2, 4, 0]);
});
