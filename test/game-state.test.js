// The one game model (game-state.mjs): a state that takes one event at a time and answers what is true of the battle
// in between. The review's loop replays a turn log through it and the parser applies each event as it decides it.
// These tests drive it with small built logs and ask it the questions both of them ask.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABILITY_FIELD, canTarget, GameState, hpShareOf, MOVE_FIELD, NOT_IN_THE_LOOP, SETS_ON_ENTRY, SETTING_ABILITIES, SETTING_MOVES, TEAM_SIZE } from '../game-state.mjs';
import { battleOf, loadContext } from '../review.mjs';

const MOVES = {
  Protect: { id: 'protect', name: 'Protect', target: 'self' },
  Scald: { id: 'scald', name: 'Scald', target: 'normal' },
  'Rain Dance': { id: 'raindance', name: 'Rain Dance', target: 'all' },
  'Trick Room': { id: 'trickroom', name: 'Trick Room', target: 'all' },
  'Heat Wave': { id: 'heatwave', name: 'Heat Wave', target: 'allAdjacentFoes' },
  Earthquake: { id: 'earthquake', name: 'Earthquake', target: 'allAdjacent' },
  'Expanding Force': { id: 'expandingforce', name: 'Expanding Force', target: 'normal' },
  'Revival Blessing': { id: 'revivalblessing', name: 'Revival Blessing', target: 'self' },
};
// The state is told what the parser tells it: a Mega form is the Pokémon it came from.
const know = { idOf: (name) => name?.replace(/-Mega.*/, '') ?? null, moveOf: (name) => MOVES[name], fullHp: () => 200 };
const fresh = () => new GameState(know);
const turn = (n, you, opp, field = {}) => ({ type: 'turn', n, field, active: { you, opp } });
const mon = (species, more = {}) => ({ species, ...more });
const leads = () => turn(1, { left: mon('Politoed', { hp: { cur: 150, max: 200 } }), right: mon('Charizard') }, { left: mon('Kingambit', { hp: { pct: 80 } }), right: mon('Dragapult') });
const move = (side, slot, species, name, targets = []) => ({ type: 'move', side, slot, species, move: name, targets });
const after = (...events) => events.reduce((state, e) => state.apply(e), fresh());

test('a choose screen says who stands where, and a switch, a faint and a swap change it', () => {
  const state = after(leads());
  assert.equal(state.turn, 1);
  assert.deepEqual(state.activeOn('you'), { left: 'Politoed', right: 'Charizard' });
  assert.equal(state.whoAt('opp', 'right'), 'Dragapult');
  assert.equal(state.slotOf('opp', 'Kingambit'), 'left');
  assert.equal(state.slotOf('opp', 'Garchomp'), null);

  state.apply({ type: 'switch', side: 'opp', slot: 'left', out: 'Kingambit', in: 'Garchomp' });
  assert.deepEqual(state.activeOn('opp'), { left: 'Garchomp', right: 'Dragapult' });
  assert.deepEqual(state.bench('opp'), ['Kingambit']);

  state.apply({ type: 'faint', side: 'opp', slot: 'right', species: 'Dragapult' });
  assert.equal(state.whoAt('opp', 'right'), null);
  assert.equal(state.hasFainted('opp', 'Dragapult'), true);
  assert.equal(state.fallen('opp'), 1);
  assert.equal(state.fallen('you'), 0);
  assert.deepEqual(state.teamOf('opp'), ['Kingambit', 'Dragapult', 'Garchomp']);
  assert.deepEqual(state.bench('opp'), ['Kingambit'], 'a fainted Pokémon is not on the bench');

  state.apply({ type: 'swap', side: 'you' });
  assert.deepEqual(state.activeOn('you'), { left: 'Charizard', right: 'Politoed' });
  state.apply({ type: 'swap', side: 'opp' });
  assert.deepEqual(state.activeOn('opp'), { right: 'Garchomp' }, 'an empty place changes sides too');
});

test('the next choose screen is the board: a place it does not show is empty, and who it shows has not fainted', () => {
  const state = after(leads(), { type: 'faint', side: 'you', slot: 'right', species: 'Charizard' }, turn(2, { left: mon('Politoed'), right: mon('Charizard') }, { left: mon('Kingambit') }));
  assert.equal(state.hasFainted('you', 'Charizard'), false);
  assert.deepEqual(state.activeOn('opp'), { left: 'Kingambit' });
  assert.deepEqual(state.bench('opp'), ['Dragapult']);
});

test('stat stages add up between -6 and 6 and are gone when the Pokémon comes in again', () => {
  const state = after(leads(), { type: 'stat', side: 'you', species: 'Politoed', stages: { spe: -1, atk: -1 } }, { type: 'stat', side: 'you', species: 'Politoed', stages: { atk: -6, spa: 2 } });
  assert.deepEqual(state.stagesOf('you', 'Politoed'), { atk: -6, def: 0, spa: 2, spd: 0, spe: -1 });
  assert.deepEqual(Object.entries(state.stagesChanged('you', 'Politoed')), [['spe', -1], ['atk', -6], ['spa', 2]], 'in the order they first changed');
  assert.deepEqual(state.staged(), ['you:Politoed']);
  assert.deepEqual(state.stagesOf('opp', 'Kingambit'), { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });

  state.apply({ type: 'switch', side: 'you', slot: 'left', out: 'Politoed', in: 'Garchomp' });
  state.apply({ type: 'switch', side: 'you', slot: 'left', out: 'Garchomp', in: 'Politoed' });
  assert.deepEqual(state.stagesChanged('you', 'Politoed'), {});
  assert.deepEqual(state.staged(), []);
});

test('a status comes from the choose screen or from a message between two screens', () => {
  const state = after(turn(1, { left: mon('Politoed', { status: 'brn' }) }, { left: mon('Kingambit') }));
  assert.equal(state.statusOf('you', 'Politoed'), 'brn');
  assert.equal(state.statusOf('opp', 'Kingambit'), null);

  state.apply({ type: 'status', side: 'opp', species: 'Kingambit', status: 'tox' });
  state.apply({ type: 'status', side: 'opp', species: 'Kingambit', status: 'psn' });
  assert.equal(state.statusOf('opp', 'Kingambit'), 'tox', 'the damage of a bad poison is told as poison');
  state.apply({ type: 'status', side: 'you', species: 'Politoed', status: null });
  assert.equal(state.statusOf('you', 'Politoed'), null);

  state.apply(turn(2, { left: mon('Politoed') }, { left: mon('Kingambit') }));
  assert.equal(state.statusOf('opp', 'Kingambit'), null, 'the screen shows none');
});

test('a Pokémon is its Mega form from its Mega Evolution on, and one Pokémon under both names', () => {
  const state = after(leads(), { type: 'stat', side: 'you', species: 'Charizard', stages: { spa: 1 } });
  assert.equal(state.nameNow('you', 'Charizard'), 'Charizard');
  state.apply({ type: 'mega', t: 12, side: 'you', slot: 'right', species: 'Charizard', form: 'Charizard-Mega-Y' });
  assert.equal(state.megaFormOf('you', 'Charizard'), 'Charizard-Mega-Y');
  assert.equal(state.megaFormOf('opp', 'Charizard'), null);
  assert.equal(state.nameNow('you', 'Charizard'), 'Charizard-Mega-Y');
  assert.equal(state.nameAt('you', 'Charizard', 11.9), 'Charizard');
  assert.equal(state.nameAt('you', 'Charizard', 12), 'Charizard-Mega-Y');
  assert.equal(state.whoAt('you', 'right'), 'Charizard-Mega-Y');
  assert.equal(state.slotOf('you', 'Charizard'), 'right');
  assert.equal(state.stagesOf('you', 'Charizard-Mega-Y').spa, 1, 'its stages stay with it');

  state.apply(turn(2, { left: mon('Politoed'), right: mon('Charizard') }, { left: mon('Kingambit') }));
  assert.equal(state.whoAt('you', 'right'), 'Charizard-Mega-Y', 'a plate names it without its form');
});

test('HP is what the last choose screen or HP change read', () => {
  const state = after(leads());
  assert.equal(state.hpOf('you', 'Politoed'), 75);
  assert.equal(state.hpOf('opp', 'Kingambit'), 80);
  assert.equal(state.hpOf('opp', 'Dragapult'), undefined, 'never read');
  state.apply({ type: 'hp', side: 'you', species: 'Politoed', from: 150, to: 100, unit: 'hp', cause: 'move' });
  assert.equal(state.hpOf('you', 'Politoed'), 50);
  state.apply({ type: 'hp', side: 'opp', species: 'Kingambit', from: null, to: null, unit: 'pct', cause: 'move' });
  assert.equal(state.hpOf('opp', 'Kingambit'), null, 'it changed by an amount that was not read');
});

test('who has moved this turn, until the next choose screen', () => {
  const scald = move('you', 'left', 'Politoed', 'Scald', ['opp.left']);
  const state = after(leads(), scald);
  assert.equal(state.hasMoved('you', 'Politoed'), true);
  assert.equal(state.hasMoved('opp', 'Kingambit'), false);
  assert.equal(state.lastMove, scald);

  const again = move('you', 'left', 'Politoed', 'Protect');
  state.apply(again);
  assert.deepEqual(state.moves, [scald], 'a second move of one Pokémon is not its turn to move');
  assert.deepEqual(state.turnMoves, [scald, again]);
  state.unmove(again);
  assert.deepEqual(state.turnMoves, [scald]);
  assert.equal(state.lastMove, scald);

  state.apply(turn(2, { left: mon('Politoed') }, { left: mon('Kingambit') }));
  assert.equal(state.hasMoved('you', 'Politoed'), false);
  assert.equal(state.lastMove, null);
});

test('the field the choose screen showed changes with the moves after it', () => {
  const state = after(turn(1, { left: mon('Politoed') }, { left: mon('Kingambit') }, { weather: 'sun' }));
  assert.equal(state.field.weather, 'sun');
  state.apply(move('you', 'left', 'Politoed', 'Rain Dance'));
  assert.equal(state.field.weather, 'rain');
  state.apply(move('opp', 'left', 'Kingambit', 'Trick Room'));
  assert.equal(state.field.trickRoom, true, 'with no later screen known, the move counts');
  state.abilitySetsField('grassysurge');
  assert.equal(state.field.terrain, 'grassy');
  state.apply(turn(2, { left: mon('Politoed') }, { left: mon('Kingambit') }, { weather: 'rain' }));
  assert.deepEqual(state.field, { weather: 'rain' }, 'the next screen is the field');
});

test('a Trick Room the next choose screen does not show was not set', () => {
  const state = after(turn(1, { left: mon('Politoed') }, { left: mon('Kingambit') }));
  state.nextField = {};
  state.apply(move('opp', 'left', 'Kingambit', 'Trick Room'));
  assert.equal(Boolean(state.field.trickRoom), false);
});

test('the field the messages told of: each lasts from its start line to its end line', () => {
  const state = after(leads());
  const line = (what, on, more = {}) => state.apply({ type: 'field', what, on, ...more });
  line('weather', true, { value: 'rain' });
  line('terrain', true, { value: 'psychic' });
  line('tailwind', true, { side: 'opp' });
  line('screen', true, { side: 'you', value: 'Reflect' });
  line('screen', true, { side: 'you', value: 'Light Screen' });
  line('gravity', true);
  assert.equal(state.told.weather, 'rain');
  assert.equal(state.told.terrain, 'psychic');
  assert.deepEqual(state.told.tailwind, { you: false, opp: true });
  assert.deepEqual([...state.told.screens.you], ['Reflect', 'Light Screen']);
  assert.equal(state.told.gravity, true);
  assert.deepEqual(state.field, {}, 'the field the screen showed is another thing');

  line('weather', false, { value: 'rain' });
  line('screen', false, { side: 'you', value: 'Reflect' });
  line('tailwind', false, { side: 'opp' });
  assert.equal(state.told.weather, null);
  assert.deepEqual([...state.told.screens.you], ['Light Screen']);
  assert.deepEqual(state.told.tailwind, { you: false, opp: false });
});

test('a Trick Room lasts five turns counting the one it was set in', () => {
  const screen = (n) => turn(n, { left: mon('Politoed') }, { left: mon('Kingambit') });
  const state = after(screen(1), screen(2), { type: 'field', what: 'trickRoom', on: true });
  assert.equal(state.trickRoomTurns(), 5);
  assert.equal(state.trickRoomTurns(6), 1);
  assert.equal(state.trickRoomTurns(7), 0);
  for (const n of [3, 4, 5, 6]) state.apply(screen(n));
  assert.equal(state.trickRoomTurns(), 1);
  state.apply(screen(7));
  assert.equal(state.told.trickRoomUntil, null);
  state.apply({ type: 'field', what: 'trickRoom', on: true });
  state.apply({ type: 'field', what: 'trickRoom', on: false });
  assert.equal(state.trickRoomTurns(), 0, 'ended by its own line');
});

test('what a move can be aimed at from a place', () => {
  const me = { side: 'you', slot: 'left' }, partner = { side: 'you', slot: 'right' }, foe = { side: 'opp', slot: 'left' };
  assert.equal(canTarget('normal', me, me), false, 'never its user');
  assert.equal(canTarget('normal', me, foe), true);
  assert.equal(canTarget('self', me, foe), false);
  assert.equal(canTarget('allAdjacentFoes', me, partner), false);
  assert.equal(canTarget('allAdjacentFoes', me, foe), true);
  assert.equal(canTarget('allAdjacent', me, partner), true);
  assert.equal(canTarget(undefined, me, partner), true, 'a move the catalog does not know can reach anyone else');

  const state = after(leads());
  assert.equal(state.reach(MOVES['Expanding Force']), 'normal');
  assert.equal(state.canTarget(MOVES['Heat Wave'], me, partner), false);
  state.apply({ type: 'field', what: 'terrain', on: true, value: 'psychic' });
  assert.equal(state.reach(MOVES['Expanding Force']), 'allAdjacentFoes', 'it hits both foes in Psychic Terrain');
  assert.equal(state.canTarget(MOVES['Expanding Force'], me, partner), false);
  assert.equal(state.reach(undefined), undefined);
});

test('whether an event can happen in the state as it is', () => {
  const state = after(leads(), move('you', 'left', 'Politoed', 'Scald', ['opp.left']), { type: 'faint', side: 'opp', slot: 'left', species: 'Kingambit' });
  assert.deepEqual(state.illegal(move('opp', 'right', 'Dragapult', 'Scald', ['you.left'])), []);
  assert.equal(state.legal(move('opp', 'right', 'Dragapult', 'Scald', ['you.left'])), true);
  assert.deepEqual(state.illegal(move('you', 'left', 'Politoed', 'Protect')), ['moved already']);
  assert.deepEqual(state.illegal(move('opp', 'left', 'Kingambit', 'Protect')), ['fainted']);
  assert.deepEqual(state.illegal(move('opp', 'left', 'Garchomp', 'Protect')), ['not on the field']);
  assert.deepEqual(state.illegal(move('you', 'right', 'Charizard', 'Heat Wave', ['opp.right', 'you.left'])), ['cannot target you.left']);
  assert.deepEqual(state.illegal({ type: 'faint', side: 'opp', slot: 'left', species: 'Kingambit' }), ['fainted']);
  assert.deepEqual(state.illegal({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Kingambit' }), ['fainted']);
  assert.deepEqual(state.illegal({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Dragapult' }), ['on the field already']);
  assert.deepEqual(state.illegal({ type: 'switch', side: 'opp', slot: 'right', out: 'Garchomp', in: 'Tyranitar' }), ['not on the field']);
  assert.deepEqual(state.illegal({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Garchomp' }), []);
  assert.deepEqual(state.illegal({ type: 'mega', side: 'you', slot: 'right', species: 'Charizard', form: 'Charizard-Mega-Y' }), []);
  state.apply({ type: 'mega', side: 'you', slot: 'right', species: 'Charizard', form: 'Charizard-Mega-Y' });
  assert.deepEqual(state.illegal({ type: 'mega', side: 'you', slot: 'right', species: 'Charizard', form: 'Charizard-Mega-Y' }), ['Mega Evolved already']);

  // A side brings four: a fifth name is none of its Pokémon.
  for (const name of ['Garchomp', 'Tyranitar']) state.apply({ type: 'lead', side: 'opp', species: name });
  assert.equal(state.teamOf('opp').length, TEAM_SIZE);
  assert.deepEqual(state.illegal({ type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Gengar' }), ['not one of the side\'s Pokémon']);
});

test('a Revival Blessing lets the side\'s fainted come back, and a new game starts from nothing', () => {
  const state = after(leads(), { type: 'faint', side: 'you', slot: 'right', species: 'Charizard' }, move('you', 'left', 'Politoed', 'Revival Blessing'));
  assert.equal(state.hasFainted('you', 'Charizard'), false);
  state.startGame();
  assert.equal(state.game, 1);
  assert.deepEqual([state.turn, state.activeOn('you'), state.teamOf('you'), state.told.weather], [0, {}, [], null]);
});

test('a name that is no Pokémon\'s joins no team', () => {
  const state = new GameState({ ...know, isSpecies: (name) => name !== '順国' });
  state.apply(move('opp', null, '順国', 'Scald'));
  state.apply(move('opp', null, 'Kingambit', 'Scald'));
  assert.deepEqual(state.teamOf('opp'), ['Kingambit']);
});

test('one table says what sets a weather or a terrain, for the parser and for the loop', () => {
  assert.deepEqual(SETTING_MOVES.snow, ['Snowscape', 'Chilly Reception']);
  assert.deepEqual(SETTING_ABILITIES.sand, ['Sand Stream', 'Sand Spit']);
  assert.deepEqual(SETS_ON_ENTRY.sand, ['sandstream'], 'Sand Spit sets it when its Pokémon is hit');
  assert.deepEqual(ABILITY_FIELD.drizzle, { weather: 'rain' });
  assert.deepEqual(MOVE_FIELD.psychicterrain, { terrain: 'psychic' });
  // What the loop left out before the tables were one stays out until the owner says otherwise.
  for (const id of NOT_IN_THE_LOOP) assert.equal(ABILITY_FIELD[id] ?? MOVE_FIELD[id], undefined, id);
  assert.equal(hpShareOf('leftovers'), 1 / 16);
  assert.equal(hpShareOf('rocky-helmet'), -1 / 6);
});

test('the review\'s loop is this state: a log replayed and the same log applied line by line agree', () => {
  const ctx = loadContext();
  const event = (e) => ({ conf: 'sure', ...e });
  const log = [
    { type: 'match', players: { you: 'me', opp: 'them' }, yourTeam: '' },
    turn(1, { left: mon('Politoed', { hp: { cur: 150, max: 200 } }), right: mon('Charizard') }, { left: mon('Kingambit', { hp: { pct: 80 }, status: 'brn' }), right: mon('Dragapult') }),
    { type: 'stat', side: 'opp', slot: 'left', species: 'Kingambit', stages: { atk: -1 } },
    move('you', 'left', 'Politoed', 'Scald', ['opp.right']),
    { type: 'hp', side: 'opp', slot: 'right', species: 'Dragapult', from: 100, to: 0, unit: 'pct', cause: 'move' },
    { type: 'faint', side: 'opp', slot: 'right', species: 'Dragapult' },
    { type: 'switch', side: 'opp', slot: 'right', out: null, in: 'Garchomp' },
  ].map(event);
  const battle = battleOf(ctx, log, { teamPaste: '' }).play();
  assert.ok(battle instanceof GameState);
  const entry = (name) => ctx.pokemon.find((p) => p.name === name);
  const state = new GameState({ idOf: (name) => entry(name)?.id, moveOf: (name) => ctx.moves.find((m) => m.name === name) });
  for (const e of log) state.apply(e);
  assert.deepEqual([...state.active], [...battle.active]);
  assert.deepEqual([...state.active], [['you.left', 'Politoed'], ['you.right', 'Charizard'], ['opp.left', 'Kingambit'], ['opp.right', 'Garchomp']]);
  assert.deepEqual([...state.fainted], [...battle.fainted]);
  assert.deepEqual([...state.stages], [...battle.stages]);
  assert.deepEqual([...state.statuses], [...battle.statuses]);
  assert.equal(state.hasMoved('you', 'Politoed'), battle.hasMoved('you', 'Politoed'));
  assert.equal(battle.hpOf('opp', 'Dragapult'), 0);
  assert.equal(battle.fallen('opp'), 1);
});
