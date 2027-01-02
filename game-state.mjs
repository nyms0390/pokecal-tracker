// The one game model: what is true of a battle now, and the rules of the game that say what follows from a line.
// It is driven one event at a time (`apply`) and answers questions in between, so two users stand on it:
//  - the review's loop (battle-loop.mjs) replays a finished turn log through it and adds what only a review needs
//    (items, abilities, the boards its rules judge);
//  - the parser (parse.mjs) applies each event as it decides it, and reads the state back while it is still deciding.
// It knows nothing of how a line was read, and it never looks ahead: what a later line shows is told to it by whoever
// has the whole log (`nextField`).
//
// Where the parser and the loop went different ways before they shared this file, both ways are kept here under their
// own names, so that nothing either of them writes has changed: `field` and `told`, `nameNow` (which the loop
// overrides), NOT_IN_THE_LOOP. docs/design.md ("One game model") lists them.
import { normalizeId } from 'pokecal/src/identifiers.js';

export const SIDES = ['you', 'opp'];
export const SLOTS = ['left', 'right'];
export const TEAM_SIZE = 4; // the Pokémon a side brings to a battle
export const NO_STAGES = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
// A status as the turn log writes it -> the engine's word for it.
export const STATUS = { brn: 'burn', par: 'paralysis', psn: 'poison', tox: 'toxic', slp: 'sleep', frz: 'freeze' };

export const slotKey = (side, slot) => `${side}.${slot}`;
export const sideOf = (slot) => slot.split('.')[0];

// ---------- what sets a weather, a terrain or a room ----------

// value -> what it is, the moves that set it, the abilities that set it as their Pokémon comes in (`entry`) and those
// that set it some other way (`later`: when their Pokémon is hit).
export const SETTERS = {
  rain: { what: 'weather', moves: ['Rain Dance'], entry: ['Drizzle'] },
  sun: { what: 'weather', moves: ['Sunny Day'], entry: ['Drought', 'Orichalcum Pulse'] },
  sand: { what: 'weather', moves: ['Sandstorm'], entry: ['Sand Stream'], later: ['Sand Spit'] },
  snow: { what: 'weather', moves: ['Snowscape', 'Chilly Reception'], entry: ['Snow Warning'] },
  grassy: { what: 'terrain', moves: ['Grassy Terrain'], entry: ['Grassy Surge'], later: ['Seed Sower'] },
  electric: { what: 'terrain', moves: ['Electric Terrain'], entry: ['Electric Surge', 'Hadron Engine'] },
  psychic: { what: 'terrain', moves: ['Psychic Terrain'], entry: ['Psychic Surge'] },
  misty: { what: 'terrain', moves: ['Misty Terrain'], entry: ['Misty Surge'] },
  trickRoom: { what: 'trickRoom', moves: ['Trick Room'] },
  gravity: { what: 'gravity', moves: ['Gravity'] },
  tailwind: { what: 'tailwind', moves: ['Tailwind'] },
};
const lasting = Object.entries(SETTERS).filter(([, s]) => s.what === 'weather' || s.what === 'terrain');
// The moves and the abilities that set each value, by name: who set it is looked up here when its message is read.
export const SETTING_MOVES = Object.fromEntries(Object.entries(SETTERS).map(([value, s]) => [value, s.moves]));
export const SETTING_ABILITIES = Object.fromEntries(lasting.map(([value, s]) => [value, [...s.entry, ...s.later ?? []]]));
// The abilities that set each value as their Pokémon comes in, by id.
export const SETS_ON_ENTRY = Object.fromEntries(lasting.map(([value, s]) => [value, s.entry.map(normalizeId)]));
// The setters the loop did not count as changing the field for the moves after them in the same turn, before the two
// tables were one. They stay out so that no review changes: taking one in is the owner's call. Orichalcum Pulse and
// Hadron Engine are not in the Champions catalog; Chilly Reception is.
export const NOT_IN_THE_LOOP = ['orichalcumpulse', 'hadronengine', 'chillyreception'];
const inTheLoop = (names, value, what) => names.map(normalizeId).filter((id) => !NOT_IN_THE_LOOP.includes(id)).map((id) => [id, { [what]: value }]);
// What changes the field for the moves after it in the same turn: abilities as their Pokémon comes in, and moves.
export const ABILITY_FIELD = Object.fromEntries(lasting.flatMap(([value, s]) => inTheLoop(s.entry, value, s.what)));
export const MOVE_FIELD = Object.fromEntries(lasting.flatMap(([value, s]) => inTheLoop(s.moves, value, s.what)));
export const SCREEN_MOVES = { reflect: 'Reflect', lightscreen: 'Light Screen', auroraveil: 'Aurora Veil' };
// Moves that end a screen on the other side, or the terrain.
export const BREAKS_SCREENS = new Set(['brickbreak', 'psychicfangs', 'ragingbull', 'defog']);
export const ENDS_TERRAIN = new Set(['icespinner', 'steelroller', 'defog']);
// Trick Room lasts five turns counting the one it was set in.
const TRICK_ROOM_TURNS = 5;

// ---------- what a move can be aimed at ----------

// The catalog's target kinds: one Pokémon, everyone next to the user (or every foe), nobody in particular.
export const SINGLE_TARGET = new Set(['normal', 'any', 'adjacentFoe', 'randomNormal', 'adjacentAlly', 'adjacentAllyOrSelf', 'scripted']);
export const SPREAD_TARGET = new Set(['allAdjacent', 'allAdjacentFoes']);
export const NO_TARGET = new Set(['self', 'allySide', 'foeSide', 'all', 'allyTeam']);
// Whether a move of this kind, used from `from` ({ side, slot }), can have the Pokémon at `to` as a target: never its
// user, nobody for a move that aims at no one, no partner for a move that hits every foe. This is as far as the
// parser went: a kind the three sets do not name ('allies', or none) can reach anyone but the user, and a move for a
// foe can still be given its user's partner.
export function canTarget(kind, from, to) {
  if (to.side === from.side && to.slot === from.slot) return false;
  if (NO_TARGET.has(kind)) return false;
  return !(kind === 'allAdjacentFoes' && to.side === from.side);
}

// ---------- HP changes of a fixed size ----------

// What the end of a turn does to HP. The amounts and who is exempt were compared with Pokémon Showdown's Champions
// rules (smogon/pokemon-showdown, data/mods/champions over the base data, read 2026-12-29): they are the main games'
// except Salt Cure, and Black Sludge and Safety Goggles are not in the game, so they have no row. Showdown is other
// players' reading of the game, not the game. share: of the Pokémon's full HP, + healed, - lost.
// cause: how the turn log names an HP change of it. on(battle, mon): true where the state says it happens, 'maybe'
// where that hangs on something the log does not show (an item nobody showed, an ability), false where it cannot.
// confirmed: a Champions recording showed this amount. No row is confirmed yet, so nothing is concluded from the
// table: it names what fits, and the report counts how often what was read agrees with it.
const typed = (mon, ...types) => (mon.entry?.types ?? []).some((t) => types.includes(t));
const holds = (mon, name) => (mon.item === null ? 'maybe' : normalizeId(mon.item) === normalizeId(name));
const has = (battle, mon, ...ids) => (mon.ability ? ids.includes(mon.ability) : battle.canHave(mon.side, mon.species, ids) ? 'maybe' : false);
const both = (a, b) => (a === false || b === false ? false : a === true && b === true ? true : 'maybe');
const not = (x) => (x === 'maybe' ? 'maybe' : !x);
// A weather, a terrain or a status is sure at the end of a turn where the choose screens before and after both have
// it; on one of them only (or set during the turn), it may have begun or ended before the turn's end.
const lasts = (mon, what, ...values) => (values.includes(mon.before[what]) && values.includes(mon.after[what]) ? true : [mon.before[what], mon.after[what], mon.during[what]].some((v) => values.includes(v)) ? 'maybe' : false);
// detail: what the turn log names on a change of this row ({ item } | { status } | { weather }): a change that names
// another is not this row's.
export const END_OF_TURN = [
  { id: 'sandstorm', cause: 'weather', detail: { weather: 'sand' }, share: -1 / 16, confirmed: false, on: (b, mon) => both(both(lasts(mon, 'weather', 'sand'), !typed(mon, 'Rock', 'Ground', 'Steel')), not(has(b, mon, 'sandveil', 'sandrush', 'sandforce', 'overcoat', 'magicguard'))) },
  { id: 'grassy-terrain', cause: 'terrain', share: 1 / 16, confirmed: false, on: (b, mon) => both(both(lasts(mon, 'terrain', 'grassy'), !typed(mon, 'Flying')), both(not(has(b, mon, 'levitate')), not(holds(mon, 'Air Balloon')))) },
  { id: 'leftovers', cause: 'item', detail: { item: 'Leftovers' }, share: 1 / 16, confirmed: false, on: (b, mon) => holds(mon, 'Leftovers') },
  { id: 'burn', cause: 'status', detail: { status: 'brn' }, share: -1 / 16, confirmed: false, on: (b, mon) => both(lasts(mon, 'status', 'brn'), not(has(b, mon, 'magicguard'))) },
  { id: 'poison', cause: 'status', detail: { status: 'psn' }, share: -1 / 8, confirmed: false, on: (b, mon) => both(lasts(mon, 'status', 'psn'), not(has(b, mon, 'magicguard', 'poisonheal'))) },
  { id: 'poison-heal', cause: 'ability', share: 1 / 8, confirmed: false, on: (b, mon) => both(lasts(mon, 'status', 'psn', 'tox'), has(b, mon, 'poisonheal')) },
  // Badly poisoned: 1/16 more each turn it stays in. The log does not count those turns, so any step up to 15/16 fits.
  { id: 'toxic', cause: 'status', detail: { status: 'tox' }, share: -1 / 16, steps: 15, confirmed: false, on: (b, mon) => both(lasts(mon, 'status', 'tox'), not(has(b, mon, 'magicguard', 'poisonheal'))) },
  { id: 'leech-seed', cause: 'leech-seed', share: -1 / 8, confirmed: false, on: (b, mon) => (b.seeded && !typed(mon, 'Grass') ? 'maybe' : false) },
  { id: 'leech-seed-heals', cause: 'leech-seed', share: 1 / 8, loose: true, confirmed: false, on: (b) => (b.seeded ? 'maybe' : false) },
  // Half of the main games' amount: Showdown's Champions rules have 1/16, and 1/8 for a Water or Steel type.
  { id: 'salt-cure', cause: 'salt-cure', share: -1 / 16, confirmed: false, on: (b, mon) => (b.used.has('saltcure') ? both('maybe', !typed(mon, 'Water', 'Steel')) : false) },
  { id: 'salt-cure-water-steel', cause: 'salt-cure', share: -1 / 8, confirmed: false, on: (b, mon) => (b.used.has('saltcure') ? both('maybe', typed(mon, 'Water', 'Steel')) : false) },
  { id: 'curse', cause: 'curse', share: -1 / 4, confirmed: false, on: (b) => (b.used.has('curse') ? 'maybe' : false) },
  { id: 'bound', cause: 'bound', share: -1 / 8, confirmed: false, on: (b) => (b.used.has('bind') ? 'maybe' : false) },
  { id: 'aqua-ring', cause: 'heal', share: 1 / 16, confirmed: false, on: (b) => (b.used.has('aquaring') ? 'maybe' : false) },
  { id: 'ingrain', cause: 'heal', share: 1 / 16, confirmed: false, on: (b) => (b.used.has('ingrain') ? 'maybe' : false) },
  { id: 'rain-dish', cause: 'ability', share: 1 / 16, confirmed: false, on: (b, mon) => both(lasts(mon, 'weather', 'rain'), has(b, mon, 'raindish')) },
  { id: 'ice-body', cause: 'ability', share: 1 / 16, confirmed: false, on: (b, mon) => both(lasts(mon, 'weather', 'snow'), has(b, mon, 'icebody')) },
  { id: 'dry-skin-rain', cause: 'ability', share: 1 / 8, confirmed: false, on: (b, mon) => both(lasts(mon, 'weather', 'rain'), has(b, mon, 'dryskin')) },
  { id: 'dry-skin-sun', cause: 'ability', share: -1 / 8, confirmed: false, on: (b, mon) => both(lasts(mon, 'weather', 'sun'), has(b, mon, 'dryskin', 'solarpower')) },
];
// Changes of a fixed size that are not the end of a turn's. A Sitrus Berry is the other change that comes with a text
// of its own; a Life Orb and a Rocky Helmet belong to the move before them.
export const SITRUS = { id: 'sitrus-berry', cause: 'item', detail: { item: 'Sitrus Berry' }, share: 1 / 4 };
export const DURING_A_TURN = [
  { id: 'life-orb', cause: 'item', detail: { item: 'Life Orb' }, share: -1 / 10 },
  { id: 'rocky-helmet', cause: 'item', detail: { item: 'Rocky Helmet' }, share: -1 / 6 },
];
// The share of its full HP that the change of this id is.
export const hpShareOf = (id) => [...END_OF_TURN, SITRUS, ...DURING_A_TURN].find((row) => row.id === id).share;
// Whether a change the log names (its cause, and with it an item, a status or a weather) can be this row's.
export const namedAs = (row, e) => (e.cause ?? 'unknown') === 'unknown' || (e.cause === row.cause && Object.entries(row.detail ?? {}).every(([k, v]) => e[k] == null || normalizeId(e[k]) === normalizeId(v)));

// Whether an HP change (from, to; max: the full HP, 100 for a percent) has the size of a row. A change that ends at
// full HP or at none may be smaller than the row says. In HP the game rounds the share down. A percent is the
// difference of two whole numbers, each up to one off, of a share that was rounded down in HP first: up to 2 under
// the share and 1 over it (a sixteenth reads as 5, 6 or 7, an eighth as 11, 12 or 13).
export function sizeFits(row, { from, to }, max, unit) {
  const change = to - from;
  if (!change || Math.sign(change) !== Math.sign(row.share)) return false;
  if (row.loose) return true;
  const capped = to >= max || to <= 0, by = Math.abs(change);
  for (let n = 1; n <= (row.steps ?? 1); n++) {
    const size = Math.abs(row.share) * n * max;
    const fits = unit === 'hp' ? by === Math.max(1, Math.floor(size)) : by >= size - 2 && by <= size + 1;
    if (fits || (capped && by < size)) return true;
  }
  return false;
}

// ---------- the state ----------

// know: what the state is told of the catalog, each optional: idOf(species): one id for a Pokémon under every name it
// has in a battle (its Mega form too), isSpecies(name): whether a name is a Pokémon's, moveOf(name): the catalog's
// move, fullHp(species): your Pokémon's full HP.
export class GameState {
  constructor(know = {}) {
    this.know = know;
    this.game = -1;
    this.startGame();
  }

  // One id for both forms of a Pokémon, and that id on a side: the key of everything kept about it.
  baseId(species) { return this.know.idOf ? this.know.idOf(species) : species; }
  ref(side, species) { return `${side}:${this.baseId(species)}`; }
  // Whether a name is a Pokémon's: a line can carry one that was not made out.
  known(species) { return typeof species === 'string' && (this.know.isSpecies ? this.know.isSpecies(species) : true); }

  // A game begins: nothing is carried over but what the state was told of the catalog.
  startGame() {
    this.game += 1;
    this.turn = 0; // the number of the last choose screen
    this.active = new Map(); // "side.slot" -> the species there, under the name it has now
    this.fainted = new Set(); // "side:id" of each Pokémon that fainted this game
    this.emptied = new Set(); // "side.slot" of each place a faint left empty, until somebody stands there again
    this.shown = new Set(); // the sides of whose places something is known: a screen showed them, or a line changed them
    this.team = { you: new Map(), opp: new Map() }; // "side:id" -> the name a Pokémon of that side was first seen under
    this.stages = new Map(); // "side:id" -> its stat stages
    this.touched = new Map(); // "side:id" -> the stats that changed since it came in, in the order they first did
    this.statuses = new Map(); // "side:id" -> its status, as the turn log writes it ('brn', …)
    this.hpShare = new Map(); // "side:id" -> percent of its HP, as last read (null: it changed by an amount not read)
    this.evolved = new Map(); // "side:id" of each Pokémon that has Mega Evolved in this game -> its form
    this.megaAt = new Map(); // "side:id" -> when it Mega Evolved (the line's `t`)
    // The field as the last choose screen showed it, with what the moves and abilities since then set (the loop).
    this.field = {};
    // What the next choose screen shows of the field, for whoever knows it (null: not known, a move's own word counts).
    this.nextField = null;
    // The field as the messages told it: a weather or terrain from its start to its end line, a Trick Room until the
    // turn it runs out (the parser writes a choose screen's field from this).
    this.told = { weather: null, terrain: null, trickRoomUntil: null, gravity: false, tailwind: { you: false, opp: false }, screens: { you: new Set(), opp: new Set() } };
    // of the turn:
    this.moves = []; // the first move of each Pokémon this turn, in order
    this.turnMoves = []; // every move this turn
    this.lastMove = null;
  }

  // ----- the events -----

  // One event of the turn log, in the order they happened. Two more kinds tell the state what the log has no line
  // for: { type: 'status', side, species, status } (null: it ended) and { type: 'swap', side } (partners change places).
  apply(e) {
    if (e.type === 'turn') this.seeTurn(e);
    else if (e.type === 'switch') this.comeIn(e);
    else if (e.type === 'mega') this.megaEvolve(e);
    else if (e.type === 'faint') this.faint(e);
    else if (e.type === 'stat') this.statChange(e);
    else if (e.type === 'hp') this.hpRead(e);
    else if (e.type === 'field') this.tell(e);
    else if (e.type === 'status') this.setStatus(e);
    else if (e.type === 'swap') this.swap(e.side);
    else if (e.type === 'lead') this.meet(e.side, e.species);
    else if (e.type === 'move') {
      const move = this.know.moveOf?.(e.move) ?? null;
      this.moved(e);
      if (move?.id === 'revivalblessing') this.revive(e.side);
      if (move) this.moveSetsField(e, move);
    }
    return this;
  }

  // A Pokémon of a side is named: it is one of that side's.
  meet(side, species) {
    if (!this.team[side] || !this.known(species)) return;
    const id = this.ref(side, species);
    if (!this.team[side].has(id)) this.team[side].set(id, species);
  }

  // A choose screen: the turn's number, its field and who stands where, with their HP and status. `each.before(side,
  // a, id, share)` is called for each Pokémon before its HP and status are taken, `each.after(side, a, id)` once they are.
  seeTurn(e, each = {}) {
    this.turn = e.n;
    this.field = e.field ?? {};
    if (!this.trickRoomTurns(e.n)) this.told.trickRoomUntil = null;
    this.moves = [];
    this.turnMoves = [];
    this.lastMove = null;
    this.active.clear();
    for (const side of SIDES) {
      for (const [slot, a] of Object.entries(e.active?.[side] ?? {})) {
        const id = this.ref(side, a.species);
        this.stand(side, slot, this.nameNow(side, a.species));
        this.meet(side, a.species);
        const share = a.hp?.pct ?? (a.hp?.max ? a.hp.cur / a.hp.max * 100 : null);
        each.before?.(side, a, id, share);
        if (share != null) this.hpShare.set(id, share);
        if (STATUS[a.status]) this.statuses.set(id, a.status); else this.statuses.delete(id);
        this.fainted.delete(id);
        each.after?.(side, a, id);
      }
    }
  }

  // A Pokémon comes in: it stands in the place, with no stat stages.
  comeIn(e) {
    if (e.out) this.meet(e.side, e.out);
    if (!e.in) return;
    const id = this.ref(e.side, e.in);
    this.meet(e.side, e.in);
    this.stand(e.side, e.slot, e.in);
    this.stages.delete(id);
    this.touched.delete(id);
  }

  // Somebody stands in a place. A place that is not one of the two (the line did not say where) is kept as it was
  // told, and says nothing of the side's places.
  stand(side, slot, name) {
    this.active.set(slotKey(side, slot), name);
    if (!SLOTS.includes(slot)) return;
    this.emptied.delete(slotKey(side, slot));
    this.shown.add(side);
  }

  megaEvolve(e) {
    const id = this.ref(e.side, e.form);
    this.active.set(slotKey(e.side, e.slot), e.form);
    this.evolved.set(id, e.form);
    if (e.t != null && !this.megaAt.has(id)) this.megaAt.set(id, e.t);
  }

  faint(e) {
    this.meet(e.side, e.species);
    this.active.delete(slotKey(e.side, e.slot));
    this.fainted.add(this.ref(e.side, e.species));
    if (SLOTS.includes(e.slot)) this.emptied.add(slotKey(e.side, e.slot));
    if (this.known(e.species) && this.team[e.side]) this.shown.add(e.side);
  }
  // A Revival Blessing: the side's fainted can come back.
  revive(side) { for (const id of this.fainted) if (id.startsWith(`${side}:`)) this.fainted.delete(id); }

  statChange(e) {
    const id = this.ref(e.side, e.species);
    const s = { ...(this.stages.get(id) ?? NO_STAGES) }, order = this.touched.get(id) ?? [];
    for (const [k, v] of Object.entries(e.stages ?? {})) {
      s[k] = Math.max(-6, Math.min(6, (s[k] ?? 0) + v));
      if (!order.includes(k)) order.push(k);
    }
    this.stages.set(id, s);
    this.touched.set(id, order);
  }

  // An HP change as the log has it: the Pokémon's HP is where the change ended, or not known where that was not read.
  hpRead(e) {
    if (e.to == null) { this.hpShare.set(this.ref(e.side, e.species), null); return; }
    const max = e.unit === 'hp' ? this.know.fullHp?.(e.species) : 100;
    if (max) this.hpShare.set(this.ref(e.side, e.species), e.to / max * 100);
  }

  // A status starts or ends where no choose screen says so yet. The damage of a bad poison is told as poison: it
  // stays a bad one.
  setStatus({ side, species, status }) {
    const id = this.ref(side, species);
    if (!status) this.statuses.delete(id);
    else if (!(status === 'psn' && this.statuses.get(id) === 'tox')) this.statuses.set(id, status);
  }

  // Partners change places (Ally Switch).
  swap(side) {
    const [l, r] = SLOTS.map((slot) => this.active.get(slotKey(side, slot)));
    for (const [slot, name] of [['left', r], ['right', l]]) if (name == null) this.active.delete(slotKey(side, slot)); else this.active.set(slotKey(side, slot), name);
    const [el, er] = SLOTS.map((slot) => this.emptied.has(slotKey(side, slot)));
    for (const [slot, was] of [['left', er], ['right', el]]) if (was) this.emptied.add(slotKey(side, slot)); else this.emptied.delete(slotKey(side, slot));
    if (this.team[side]) this.shown.add(side);
  }

  // A move is used. `first(earlier)` is called with the Pokémon that moved before it this turn, before it joins them:
  // a second move of one Pokémon in a turn (Instruct, Dancer) is not its turn to move. Before turn 1 nothing is in order.
  moved(m, first = null) {
    this.lastMove = m;
    this.turnMoves.push(m);
    this.meet(m.side, m.species);
    if (this.turn > 0 && !this.moves.some((x) => x.side === m.side && x.species === m.species)) {
      first?.(this.moves);
      this.moves.push(m);
    }
  }

  // A move that was taken for one and is none (its line read twice, the first time garbled): it was never used.
  unmove(m) {
    for (const list of [this.moves, this.turnMoves]) if (list.includes(m)) list.splice(list.indexOf(m), 1);
    if (this.lastMove === m) this.lastMove = this.turnMoves.at(-1) ?? null;
  }

  // What a move does to the field for the moves after it. A Tailwind, a Trick Room or a screen counts from the move
  // on when the next choose screen has it (or that screen is not known).
  moveSetsField(m, move) {
    const next = this.nextField, holdsNext = (test) => !next || test(next);
    const other = m.side === 'you' ? 'opp' : 'you';
    let f = this.field;
    if (BREAKS_SCREENS.has(move.id)) f = { ...f, screens: { ...f.screens, [other]: (f.screens?.[other] ?? []).filter((x) => next?.screens?.[other]?.includes(x)) } };
    if (ENDS_TERRAIN.has(move.id) && next?.terrain !== f.terrain) f = { ...f, terrain: '' };
    if (MOVE_FIELD[move.id]) f = { ...f, ...MOVE_FIELD[move.id] };
    if (move.id === 'tailwind' && holdsNext((x) => x.tailwind?.[m.side])) f = { ...f, tailwind: { ...f.tailwind, [m.side]: true } };
    if (move.id === 'trickroom' && holdsNext((x) => Boolean(x.trickRoom) !== Boolean(f.trickRoom))) f = { ...f, trickRoom: !f.trickRoom };
    if (SCREEN_MOVES[move.id] && holdsNext((x) => x.screens?.[m.side]?.includes(SCREEN_MOVES[move.id]))) f = { ...f, screens: { ...f.screens, [m.side]: [...f.screens?.[m.side] ?? [], SCREEN_MOVES[move.id]] } };
    this.field = f;
  }
  // What an ability sets as its Pokémon comes in.
  abilitySetsField(ability) {
    const sets = ABILITY_FIELD[ability];
    if (sets) this.field = { ...this.field, ...sets };
  }

  // A `field` line: a message said that a condition of the field or of one side starts or ends.
  tell(e) {
    const t = this.told;
    if (e.what === 'weather' || e.what === 'terrain') t[e.what] = e.on ? e.value : null;
    else if (e.what === 'trickRoom') t.trickRoomUntil = e.on ? this.turn + TRICK_ROOM_TURNS - 1 : null;
    else if (e.what === 'gravity') t.gravity = Boolean(e.on);
    else if (e.what === 'tailwind' && t.tailwind[e.side] != null) t.tailwind[e.side] = Boolean(e.on);
    else if (e.what === 'screen' && t.screens[e.side]) { if (e.on) t.screens[e.side].add(e.value); else t.screens[e.side].delete(e.value); }
  }

  // ----- the questions -----

  // Who stands in a place (null: nobody), under the name it has now; and everyone on a side, by place.
  whoAt(side, slot) { return this.active.get(slotKey(side, slot)) ?? null; }
  activeOn(side) { return Object.fromEntries(SLOTS.map((slot) => [slot, this.whoAt(side, slot)]).filter(([, name]) => name != null)); }
  // The place a Pokémon stands in, under either of its names (null: not on the field).
  slotOf(side, species) {
    const id = this.ref(side, species);
    return SLOTS.find((slot) => this.whoAt(side, slot) != null && this.ref(side, this.whoAt(side, slot)) === id) ?? null;
  }
  hasFainted(side, species) { return this.fainted.has(this.ref(side, species)); }
  // Whether anything is known of a side's places yet (before its first choose screen, and with no line that changed
  // them, nothing is), and whether a place is empty because the Pokémon in it fainted and nobody has come for it.
  placesKnown(side) { return this.shown.has(side); }
  emptiedAt(side, slot) { return this.emptied.has(slotKey(side, slot)); }
  // A side's two places as a turn begins, for whoever follows them through the turn (Places): who stands there,
  // null where a faint left the place empty, undefined where nothing says. `as(name)`: the name to go by.
  placesOf(side, as = (name) => name) {
    const at = Object.fromEntries(SLOTS.map((slot) => [slot, this.whoAt(side, slot) != null ? as(this.whoAt(side, slot)) : this.placesKnown(side) && this.emptiedAt(side, slot) ? null : undefined]));
    const own = (id) => id.startsWith(`${side}:`);
    return new Places(at, { gone: [...this.fainted].filter(own).map((id) => id.slice(side.length + 1)), team: [...this.team[side].keys()].map((id) => id.slice(side.length + 1)) });
  }
  // The side that has nobody left to fight with: every Pokémon it brought has fainted, or one fainted and nobody
  // stands in either of its places.
  hasNoneLeft(side) { return this.fallen(side) >= TEAM_SIZE || (this.fallen(side) > 0 && SLOTS.every((slot) => this.whoAt(side, slot) == null)); }
  // How many of a side have fainted so far.
  fallen(side) { return [...this.fainted].filter((id) => id.startsWith(`${side}:`)).length; }
  // The Pokémon of a side seen so far, each under the name it was first seen with; and those of them that are
  // neither on the field nor fainted.
  teamOf(side) { return [...this.team[side].values()]; }
  bench(side) {
    const on = new Set(SLOTS.map((slot) => this.whoAt(side, slot)).filter((name) => name != null).map((name) => this.ref(side, name)));
    return [...this.team[side]].filter(([id]) => !on.has(id) && !this.fainted.has(id)).map(([, name]) => name);
  }
  // Percent of its HP as last read: null where a change was read without its end, undefined where nothing was read.
  hpOf(side, species) { return this.hpShare.get(this.ref(side, species)); }
  stagesOf(side, species) { return this.stages.get(this.ref(side, species)) ?? NO_STAGES; }
  // Its stat stages that changed since it came in, in the order they first did (a stage back at 0 is still listed).
  stagesChanged(side, species) {
    const id = this.ref(side, species), s = this.stages.get(id) ?? {};
    return Object.fromEntries((this.touched.get(id) ?? []).map((k) => [k, s[k]]));
  }
  // Every Pokémon whose stat stages changed since it came in, as "side:id", in the order they first did.
  staged() { return [...this.stages.keys()]; }
  statusOf(side, species) { return this.statuses.get(this.ref(side, species)) ?? null; }
  // The Mega form a Pokémon has taken in this game (null: none), its name now, and its name at a time `t`.
  megaFormOf(side, species) { return this.evolved.get(this.ref(side, species)) ?? null; }
  nameNow(side, species) { return this.megaFormOf(side, species) ?? species; }
  nameAt(side, species, t) { return t >= (this.megaAt.get(this.ref(side, species)) ?? -Infinity) ? this.nameNow(side, species) : species; }
  // The turns a Trick Room the messages told of has left at turn `n`, that turn counted (0: none).
  trickRoomTurns(n = this.turn) {
    const until = this.told.trickRoomUntil;
    return until != null && n <= until ? until - n + 1 : 0;
  }
  // Whether a Pokémon has used a move since the last choose screen.
  hasMoved(side, species) {
    const id = this.ref(side, species);
    return this.turnMoves.some((m) => this.ref(m.side, m.species) === id);
  }
  // The target kind a move has now: Expanding Force hits both foes in the Psychic Terrain the messages told of.
  reach(move) {
    return move?.name === 'Expanding Force' && this.told.terrain === 'psychic' ? 'allAdjacentFoes' : move?.target;
  }
  // Whether a Pokémon in `from` ({ side, slot }) can aim this move at the one in `to` now.
  canTarget(move, from, to) { return canTarget(this.reach(move), from, to); }
  // Why an event cannot happen in the state as it is: [] where nothing speaks against it. Only what the state itself
  // knows is judged: who is on the field, who has fainted, who has moved, who has Mega Evolved.
  illegal(e) {
    const why = [], on = (name) => SIDES.includes(e.side) && this.slotOf(e.side, name) != null;
    if (e.type === 'move') {
      if (this.hasFainted(e.side, e.species)) why.push('fainted');
      else if (!on(e.species)) why.push('not on the field');
      if (this.hasMoved(e.side, e.species)) why.push('moved already');
      const from = { side: e.side, slot: e.slot }, move = this.know.moveOf?.(e.move);
      for (const target of e.targets ?? []) {
        const [side, slot] = target.split('.');
        if (move && !this.canTarget(move, from, { side, slot })) why.push(`cannot target ${target}`);
      }
    } else if (e.type === 'faint') {
      if (this.hasFainted(e.side, e.species)) why.push('fainted');
      else if (!on(e.species)) why.push('not on the field');
    } else if (e.type === 'switch') {
      if (e.in && this.hasFainted(e.side, e.in)) why.push('fainted');
      if (e.in && on(e.in)) why.push('on the field already');
      if (e.out && !on(e.out)) why.push('not on the field');
      if (e.in && !this.team[e.side]?.has(this.ref(e.side, e.in)) && this.team[e.side]?.size >= TEAM_SIZE) why.push('not one of the side\'s Pokémon');
    } else if (e.type === 'mega') {
      if (!on(e.species)) why.push('not on the field');
      if (this.megaFormOf(e.side, e.form ?? e.species)) why.push('Mega Evolved already');
    }
    return why;
  }
  legal(e) { return this.illegal(e).length === 0; }
}


// ---------- a side's two places during one turn ----------

// Who stands in a side's two places, and what the game lets happen to them between two choose screens. It is what
// the turn solver (turn-solver.mjs) walks through: each method answers with every way the game allows the thing to
// happen ([] where it does not), as new Places, so that accounts can be tried side by side. Names are the ids the
// caller goes by (a Pokémon's name without its Mega form).
//
// A place holds { who }: a name, null (empty) or undefined (nothing says who stands there, as before a side's first
// choose screen). An empty place also holds how it was emptied ('faint' | 'exit': its Pokémon left alive), `name`,
// who left it, and `by`, whatever the caller handed in for the thing that emptied it.
//
// The rules, all of them the game's:
//  - a Pokémon acts from the field: it moves, leaves or faints only while it stands in a place;
//  - a Pokémon can stand there under the name of another of its side until it is shown for what it is (Illusion);
//  - a Pokémon that came in this turn does not move in it: coming in took the place of its move;
//  - a Pokémon does not come into the place it has just left, one that fainted does not come in again, and one that is seen later in the game has not fainted;
//  - a side brings TEAM_SIZE Pokémon: once that many are known, nobody else comes in;
//  - a place a Pokémon left alive (called back, a move that takes its user back, an item, dragged out) is filled at
//    once; a place a faint emptied is filled when the turn is over, after which nobody moves until the next turn.
const other = (slot) => (slot === 'left' ? 'right' : 'left');
export class Places {
  // at: { left, right } as above. gone: who has fainted. team: the side's Pokémon known so far. seenLater: who is
  // seen again later in the game.
  constructor(at = {}, { gone = [], team = [], seenLater = [] } = {}) {
    this.at = Object.fromEntries(SLOTS.map((slot) => [slot, { who: at[slot] === undefined ? undefined : at[slot], how: at[slot] === null ? 'faint' : null, name: null, by: null }]));
    this.gone = new Set(gone);
    this.team = new Set(team);
    this.seenLater = new Set(seenLater);
    this.moved = new Set(); // who has moved this turn
    this.came = new Set(); // who came in this turn
    this.over = false; // the turn's moves are over: a place a faint emptied has been filled
  }
  fork(at = {}) {
    const p = Object.assign(Object.create(Places.prototype), this, { at: { ...this.at, ...at }, gone: new Set(this.gone), team: new Set(this.team), moved: new Set(this.moved), came: new Set(this.came) });
    return p;
  }
  who(slot) { return this.at[slot].who; }
  slotOf(name) { return SLOTS.find((slot) => this.at[slot].who === name) ?? null; }
  // The places `name` can be standing in: its own, or any of which nothing says who stands there.
  standing(name) {
    const slot = this.slotOf(name);
    return slot ? [slot] : this.gone.has(name) ? [] : SLOTS.filter((s) => this.at[s].who === undefined);
  }
  board() { return Object.fromEntries(SLOTS.map((slot) => [slot, this.at[slot].who])); }
  key() { return [...SLOTS.map((slot) => { const a = this.at[slot]; return a.who === undefined ? '?' : a.who ?? `-${a.how}:${a.name}`; }), [...this.moved].sort(), [...this.came].sort(), [...this.gone].sort(), this.over].join('|'); }

  // It is on the field at this moment (a line names it).
  here(name) { return this.standing(name).map((slot) => ({ to: this.fork({ [slot]: { who: name, how: null, name: null, by: null } }), slot })); }
  // A Pokémon that stood there under another's name is shown to be `name` (an Illusion that wore off): nobody left
  // and nobody came.
  unmask(name) {
    if (this.slotOf(name) || this.gone.has(name)) return [];
    return SLOTS.filter((slot) => this.at[slot].who !== null).map((slot) => {
      const to = this.fork({ [slot]: { ...this.at[slot], who: name } }), was = this.at[slot].who;
      for (const set of [to.moved, to.came]) if (set.delete(was)) set.add(name);
      to.team.add(name);
      return { to, slot };
    });
  }
  // It uses a move. `again`: it had moved already this turn, which only another Pokémon's move makes it do.
  move(name) {
    if (this.over || this.came.has(name)) return [];
    return this.here(name).map(({ to, slot }) => { const again = to.moved.has(name); to.moved.add(name); return { to, slot, again }; });
  }
  // It leaves the field alive. `called`: its trainer called it back, which is done before the turn's first move
  // and instead of its own (the caller knows whether a move was made yet).
  leave(name, by = null, { called = false } = {}) {
    if (this.over || (called && (this.moved.has(name) || this.came.has(name)))) return [];
    return this.standing(name).map((slot) => ({ to: this.fork({ [slot]: { who: null, how: 'exit', name, by } }), slot }));
  }
  faint(name, by = null) {
    if (this.seenLater.has(name)) return [];
    return this.standing(name).map((slot) => { const to = this.fork({ [slot]: { who: null, how: 'faint', name, by } }); to.gone.add(name); return { to, slot }; });
  }
  canCome(name) { return this.slotOf(name) == null && !this.gone.has(name) && (this.team.has(name) || this.team.size < TEAM_SIZE); }
  // It comes into an empty place, or into one of which nothing says who stood there. `left`: what emptied the place.
  enter(name) {
    if (!this.canCome(name)) return [];
    return SLOTS.filter((slot) => this.at[slot].who == null && this.at[slot].name !== name).map((slot) => {
      const was = this.at[slot], to = this.fork({ [slot]: { who: name, how: null, name: null, by: null } });
      to.came.add(name); to.team.add(name);
      if (was.who === null && was.how !== 'exit') to.over = true;
      return { to, slot, left: was.who === undefined ? { how: 'unknown', name: null, by: null } : { how: was.how, name: was.name, by: was.by } };
    });
  }
  // It is dragged in: whoever stands in the place goes out alive.
  drag(name) {
    if (!this.canCome(name)) return [];
    return SLOTS.filter((slot) => this.at[slot].who !== null).map((slot) => {
      const to = this.fork({ [slot]: { who: name, how: null, name: null, by: null } });
      to.came.add(name); to.team.add(name);
      return { to, slot, left: { how: 'drag', name: this.at[slot].who ?? null, by: null } };
    });
  }
  // Partners change places. `mover`: the one whose move it was, where that is known.
  swap(mover = null) {
    if (this.over || (mover != null && (this.slotOf(mover) == null || this.moved.has(mover) || this.came.has(mover)))) return [];
    const to = this.fork({ left: this.at.right, right: this.at.left });
    if (mover != null) to.moved.add(mover);
    return [{ to }];
  }
  // The next turn begins.
  newTurn() { const to = this.fork(); to.moved.clear(); to.came.clear(); to.over = false; return [{ to }]; }
  // Whether the stretch can end like this before a choose screen that shows `end` ({ left, right }: a name, null for
  // a place that is empty, undefined for one not read; null: no screen follows): every place read is as it shows.
  // A place left alive is filled before the next screen. `zero`: who was read at 0 HP: such a Pokémon has fainted.
  fits(end, zero = []) {
    if (zero.some((name) => !this.gone.has(name))) return false;
    if (!end) return true;
    return SLOTS.every((slot) => {
      const a = this.at[slot], shown = end[slot];
      if (shown === undefined) return true;
      if (a.who === undefined) return true;
      return shown === null ? a.who === null && a.how !== 'exit' : a.who === shown;
    });
  }
}
