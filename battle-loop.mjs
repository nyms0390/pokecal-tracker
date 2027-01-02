// The game loop: one battle state that a turn log drives. It never picks a move and never rolls: the log says what
// happened, and the loop keeps what follows from it. A game goes choose screen, the turn's lines in order, the end of
// the turn, and the next choose screen, against which the turn is closed (closeTurn below): what the end of a turn
// does to HP is worked out from the state and set beside what was read.
//
// The review (review.mjs) is built on it: the loop follows the battle and calls the review's rules where something
// can be judged (`play(rules)`); the rules read the state here and keep none of their own about the battle.
//
// By itself it is the checker of a turn log: node end-of-turn.mjs <turn-log.jsonl> lists, for each turn that has the
// choose screen after it, the end-of-turn HP changes no text was read for and the effect that fits their size.
import { createField } from 'pokecal/src/engine/field.js';
import { normalizeId } from 'pokecal/src/identifiers.js';
import { History, withHistory } from './review-history.mjs';

const CONSUMABLE = /berry|herb|seed|sash|gem|booster|balloon/i;
const FRISKED = /frisk|察覺/i; // a berry another Pokémon's Frisk shows is still held
// Moves that use another move, so what follows them in that turn was not picked by the Pokémon.
const CALLS_A_MOVE = new Set(['assist', 'copycat', 'mefirst', 'metronome', 'mirrormove', 'naturepower', 'sleeptalk']);
// Moves after which a Pokémon's item is not the one it came with: its user's, and its target's.
const CHANGES_OWN_ITEM = new Set(['trick', 'switcheroo', 'thief', 'covet', 'bestow', 'fling']);
export const CHANGES_TARGET_ITEM = new Set(['trick', 'switcheroo', 'thief', 'covet', 'bestow', 'knockoff', 'corrosivegas']);
// What changes the field for the moves after it in the same turn: abilities as their Pokémon comes in, and moves.
const ABILITY_FIELD = { grassysurge: { terrain: 'grassy' }, psychicsurge: { terrain: 'psychic' }, electricsurge: { terrain: 'electric' }, mistysurge: { terrain: 'misty' }, drought: { weather: 'sun' }, drizzle: { weather: 'rain' }, sandstream: { weather: 'sand' }, snowwarning: { weather: 'snow' } };
const MOVE_FIELD = { grassyterrain: { terrain: 'grassy' }, psychicterrain: { terrain: 'psychic' }, electricterrain: { terrain: 'electric' }, mistyterrain: { terrain: 'misty' }, sunnyday: { weather: 'sun' }, raindance: { weather: 'rain' }, sandstorm: { weather: 'sand' }, snowscape: { weather: 'snow' } };
const SCREEN_MOVES = { reflect: 'Reflect', lightscreen: 'Light Screen', auroraveil: 'Aurora Veil' };
// Abilities that change the hits of everyone on the field.
const FIELD_ABILITIES = new Set(['fairyaura', 'darkaura', 'swordofruin', 'beadsofruin', 'tabletsofruin', 'vesselofruin']);
export const STATUS = { brn: 'burn', par: 'paralysis', psn: 'poison', tox: 'toxic', slp: 'sleep', frz: 'freeze' };
// Moves that end a screen on the other side, or the terrain.
export const BREAKS_SCREENS = new Set(['brickbreak', 'psychicfangs', 'ragingbull', 'defog']);
const ENDS_TERRAIN = new Set(['icespinner', 'steelroller', 'defog']);
// What lets a move go through the target's ability, and what makes an ability another one during the battle.
export const BREAKS_ABILITIES = ['moldbreaker', 'teravolt', 'turboblaze'];
const CHANGES_ABILITY = new Set(['skillswap', 'entrainment', 'worryseed', 'gastroacid', 'simplebeam', 'roleplay', 'doodle', 'coreenforcer']);
const SPREADS_BY_CONTACT = ['mummy', 'wanderingspirit', 'lingeringaroma'];
export const TAKES_ANOTHER = ['trace', 'receiver', 'powerofalchemy', 'imposter'];
// Moves that make another Pokémon move out of its turn.
const BENDS_ORDER = new Set(['afteryou', 'quash']);
// Your moves after which a berry that was not eaten says nothing: they stop the healing, or eat or burn the berry.
const STOPS_BERRY = new Set(['psychicnoise', 'healblock', 'bugbite', 'pluck', 'incinerate', 'embargo']);
// What sets a weather or a terrain as its holder comes in.
const SETS_ON_ENTRY = { rain: ['drizzle'], sun: ['drought', 'orichalcumpulse'], sand: ['sandstream'], snow: ['snowwarning'], grassy: ['grassysurge'], electric: ['electricsurge', 'hadronengine'], psychic: ['psychicsurge'], misty: ['mistysurge'] };
export const NO_STAGES = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const SIDES = ['you', 'opp'];

export const slotKey = (side, slot) => `${side}.${slot}`;
const sideOf = (slot) => slot.split('.')[0];

// ---------- the end of a turn ----------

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
const BINDS = new Set(['bind', 'wrap', 'firespin', 'whirlpool', 'sandtomb', 'clamp', 'infestation', 'magmastorm', 'snaptrap', 'thundercage']);
// A Sitrus Berry is no end-of-turn effect, but it is the other change that comes with a text of its own.
const SITRUS = { id: 'sitrus-berry', cause: 'item', detail: { item: 'Sitrus Berry' }, share: 1 / 4 };
// Whether a change the log names (its cause, and with it an item, a status or a weather) can be this row's.
const namedAs = (row, e) => (e.cause ?? 'unknown') === 'unknown' || (e.cause === row.cause && Object.entries(row.detail ?? {}).every(([k, v]) => e[k] == null || normalizeId(e[k]) === normalizeId(v)));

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

// ---------- the loop ----------

// know: what the loop is told of the catalog and the sets, { entryOf(species), moveOf(name), isMega(entry),
// sheetAbility(side, entry): the ability a team sheet shows, setAbility(side, species): the ability of a Pokémon whose
// whole set is given (undefined where it is not), fullHp(species): your Pokémon's full HP as the game showed it,
// oppPreview: the names on the opponent's team preview, joint: neither side's sets are known (a broadcast) }.
export class Battle {
  constructor(events, know) {
    this.events = events;
    this.know = know;
    this.first = events.findIndex((e) => e.type === 'match');
    // The Mega form each Pokémon takes in this log ("side:id" -> its entry): before and after it is one Pokémon.
    this.megaOf = new Map();
    for (const e of events) for (const side of SIDES) {
      const names = e.type === 'turn' ? Object.values(e.active?.[side] ?? {}).map((x) => x?.species) : e.side === side ? [e.form, e.species, e.in] : [];
      for (const entry of names.filter((n) => typeof n === 'string').map((n) => know.entryOf(n))) if (know.isMega(entry)) this.megaOf.set(`${side}:${this.baseId(entry.name)}`, entry);
    }
    // The games in which the log has the Mega Evolution itself ("game|side:id"). There the form on the field goes by
    // that line: a log can name the Mega form in lines before it (the name it had when the game ended).
    this.megaRead = new Set();
    { let g = 0; for (const [i, e] of events.entries()) { if (e.type === 'match' && i !== this.first) g += 1; if (e.type === 'mega') this.megaRead.add(`${g}|${e.side}:${this.baseId(e.form ?? e.species)}`); } }
    // What each side's Pokémon showed: "side:entry id" -> { item, ability }.
    this.reveals = new Map();
    for (const e of events) {
      if (e.type !== 'reveal' || !e.side) continue;
      const id = know.entryOf(e.species)?.id;
      if (!id) continue;
      const r = this.reveals.get(`${e.side}:${id}`) ?? {};
      if (e.item) r.item = e.item;
      if (e.ability) r.ability = e.ability;
      this.reveals.set(`${e.side}:${id}`, r);
    }
    this.disguises = new Map(); // side -> whether a Zoroark is known on its team
    this.history = new History(); // what earlier moves left on each Pokémon and on this turn (review-history.mjs)
    this.game = -1;
    this.at = 0; // the line of the event being read
    this.nextField = null; // the field the next choose screen shows: whether a Tailwind or Trick Room of this turn took hold
    this.coming = new Map(); // "side:id" -> a status the next choose screen shows and this one did not: taken some time this turn
    this.turns = []; // every turn that was closed against the choose screen after it
    this.closing = false;
    this.#newGame();
  }

  // ----- names -----

  // Stat stages, consumed items and hits taken stay with the Pokémon when it Mega Evolves: one id for both forms.
  baseId(species) {
    const entry = this.know.entryOf(species);
    return this.know.entryOf(entry?.baseSpecies)?.id ?? entry?.id;
  }
  ref(side, species) { return `${side}:${this.baseId(species)}`; }
  // The name of the form a Pokémon has on the field now, for the name a line gives it.
  nameNow(side, species) {
    const id = this.ref(side, species), mega = this.megaOf.get(id);
    if (!mega || !this.megaRead.has(`${this.game}|${id}`)) return species;
    return this.evolved.has(id) ? mega.name : this.know.entryOf(mega.baseSpecies)?.name ?? species;
  }
  #asSeen(e) {
    if (!e.side || typeof e.species !== 'string' || e.type === 'mega' || e.type === 'reveal') return e;
    const species = this.nameNow(e.side, e.species);
    return species === e.species ? e : { ...e, species };
  }

  // ----- the state -----

  #newGame() {
    this.game += 1;
    this.turn = 0;
    this.field = {};
    this.active = new Map(); // "side.slot" -> the species there
    this.stages = new Map(); // "side:id" -> its stat stages
    this.consumed = new Set(); // "side:id" of each Pokémon whose item is used up or knocked off
    this.hitsReceived = new Map();
    this.hpShare = new Map(); // "side:id" -> percent of its HP, as last read
    this.statuses = new Map(); // "side:id" -> the engine's word for its status
    this.fieldAbility = new Map(); // "side:id" -> its ability, where a line showed it
    this.fainted = new Set(); // "side:id" of each Pokémon that fainted this game
    this.evolved = new Set(); // "side:id" of each Pokémon that has Mega Evolved in this game, where the log has that line
    this.picked = new Map(); // "side:id" of a Pokémon on the field -> the move it picked since it came in
    this.itemUnknown = new Set(); // "side:id" of each Pokémon whose item may not be the one it came with
    this.itemMoved = new Set(); // the same, without those whose item was only aimed at: a hit that was blocked, a Mega Stone
    this.itemsTaken = []; // the same, of the last move's targets: they had their item when it hit them
    this.aimed = new Set(); // "side:id" of each Pokémon a move that takes items was used on this turn, with no hit read
    this.landed = new Set(); // "side:id" of each Pokémon the last move hit
    this.abilityUnknown = new Set(); // "side:id" of each Pokémon on the field whose ability may not be the one it came with
    this.lasting = new Map(); // 'weather' | 'terrain' | 'screen|name|side' -> what is on now and who set it
    this.ended = []; // a weather, terrain or screen that ended this turn, judged at the next choose screen
    this.counted = true; // every choose screen since the game began is in the log, so turns can be counted
    this.lowAt = new Map(); // an opposing Pokémon -> the line of its first HP reading at three quarters or less (-1: its berry may be gone or stopped some other way)
    this.lastShare = new Map(); // an opposing Pokémon -> its HP as last read
    this.wished = new Set(); // the sides that used Wish this game: it heals a turn later, whoever stands there
    this.used = new Set(); // what was used this game that the end of each later turn goes by: 'saltcure', 'curse', 'bind', 'aquaring', 'ingrain'
    this.seeded = false; // a Leech Seed was used this game: HP moves between the sides at the end of each turn
    this.worn = false; // a Curse or a Salt Cure was used this game: HP goes at the end of each turn
    this.roomed = false; // a Magic Room or an Embargo was used this game, by either side: items may be doing nothing
    this.noBerry = false; // a Heal Block or a Psychic Noise was used this game: a berry may not have been eaten
    // of the turn:
    this.moves = []; // the first move of each Pokémon this turn, in order
    this.turnMoves = []; // every move this turn
    this.megas = []; // each Mega Evolution this turn, in order
    this.lastMove = null;
    this.helped = new Set(); // "side:id" of each Pokémon given a Helping Hand this turn
    this.called = new Set(); // "side:id" of each Pokémon that used a move this turn which uses another one
    this.enduring = new Set(); // "side:id" of each Pokémon that used Endure this turn
    this.cameIn = []; // [side, species] of whoever came in this turn
    this.entered = []; // [side, species] of each Pokémon that came in (or Mega Evolved) since the last move
    this.stayed = new Set(); // their Pokémon on the field since this turn's choose screen, with no status on it
    this.abilityOdd = false; // a move changed or switched off an ability this turn
    this.broke = false; // one of yours that can break through abilities was on the field this turn
    this.bent = false; // a move this turn made another Pokémon move out of its turn
    this.replayed = false; // a broadcast shows earlier moves again: what is read until the next choose screen is not this turn's
    this.record = null; // this turn, as it is closed against the next choose screen
    this.history.clear();
  }

  // How many of a side have fainted so far.
  fallen(side) { return [...this.fainted].filter((id) => id.startsWith(`${side}:`)).length; }

  // Everything a move meets: what changes during its turn, also by the move itself, must not reach back to it.
  snapshot() {
    return { field: this.field, stages: new Map(this.stages), consumed: new Set(this.consumed), statuses: new Map(this.statuses), hp: new Map(this.hpShare), helped: new Set(this.helped), past: this.history.snapshot(), active: new Map(this.active), itemMoved: new Set(this.itemMoved) };
  }

  // A set as the engine needs it, for a Pokémon as it stood on a board.
  stateFor(board, side, species, base) {
    const id = this.ref(side, species);
    const gone = board.consumed.has(id);
    return withHistory(board.past, id, {
      ...base,
      stages: board.stages.get(id) ?? NO_STAGES,
      itemConsumed: gone || undefined,
      ...(gone ? { item: null } : {}),
      status: board.statuses.get(id) ?? '',
      tailwind: Boolean(board.field.tailwind?.[side]),
    });
  }

  // The field of a board for a hit, or for who moves first when no attacker is given.
  fieldFor(board, attacker = null, target = null) {
    const f = board.field;
    const on = [...board.active].map(([slot, species]) => [sideOf(slot), species]);
    const screens = target && !BREAKS_SCREENS.has(attacker.moveEntry?.id) ? f.screens?.[target.side] ?? [] : [];
    return createField({
      format: 'doubles', weather: f.weather ?? '', terrain: f.terrain ?? '', trickRoom: Boolean(f.trickRoom),
      attackerSide: { helpingHand: Boolean(attacker && board.helped.has(this.ref(attacker.side, attacker.species))) },
      defenderSide: { reflect: screens.includes('Reflect'), lightScreen: screens.includes('Light Screen'), auroraVeil: screens.includes('Aurora Veil'), friendGuard: Boolean(target && on.some(([side, sp]) => side === target.side && this.baseId(sp) !== this.baseId(target.species) && this.abilityOn(side, sp) === 'friendguard')) },
      bystanderAbilities: on.map(([side, sp]) => this.abilityOn(side, sp)).filter((a) => FIELD_ABILITIES.has(a)),
    });
  }

  // ----- abilities and items, as far as the log shows them -----

  // Its ability where that is sure: a Mega's own, one a line or a sheet showed, or the only one it can have.
  abilityOn(side, species) {
    const entry = this.know.entryOf(species);
    if (!entry) return '';
    if (this.know.isMega(entry)) return normalizeId(entry.abilities?.[0]);
    // The log gives a Mega's ability under its first name too, so only one this form can have is taken.
    const can = (entry.abilities ?? []).map(normalizeId);
    return [this.fieldAbility.get(this.ref(side, species)), this.know.sheetAbility(side, entry), this.reveals.get(`${side}:${entry.id}`)?.ability, can.length === 1 ? can[0] : ''].map(normalizeId).find((a) => can.includes(a)) ?? '';
  }
  // Whether a Pokémon can have one of these abilities: the one it is known to have, or any its species can.
  canHave(side, species, ids) {
    const entry = this.know.entryOf(species);
    const given = this.know.setAbility(side, species, this.closing);
    const known = given === undefined ? this.abilityOn(side, species) : given;
    return known ? ids.includes(normalizeId(known)) : (entry?.abilities ?? []).some((a) => ids.includes(normalizeId(a)));
  }
  // Your move goes through the target's ability.
  mayBreak(species) { return this.canHave('you', species, BREAKS_ABILITIES); }
  // The same, counting the Mega form it can become: that form's ability is its own.
  #breaks(species) { return this.mayBreak(species) || (this.megaOf.get(`you:${this.baseId(species)}`)?.abilities ?? []).some((a) => BREAKS_ABILITIES.includes(normalizeId(a))); }
  // A side that may have a Zoroark on the field under another name: what its Pokémon are seen doing is not known to be theirs.
  mayDisguise(side) {
    if (!this.disguises.has(side)) {
      const names = [...(side === 'opp' ? this.know.oppPreview ?? [] : []), ...this.events.flatMap((e) => (e.side === side ? [e.species, e.in, e.out] : e.type === 'turn' ? Object.values(e.active?.[side] ?? {}).map((a) => a?.species) : []))];
      this.disguises.set(side, names.some((n) => typeof n === 'string' && /^zoroark/i.test(n)));
    }
    return this.disguises.get(side);
  }
  // Its ability now is the one it came with, and what it is seen doing is its own.
  abilityStands(side, species) {
    return !this.abilityUnknown.has(this.ref(side, species)) && !this.mayDisguise(side) && !this.canHave(side, species, TAKES_ANOTHER);
  }
  // The item it is known to hold now: a name, '' for none (used up, knocked off), null where the log does not say.
  itemOn(side, species) {
    const id = this.ref(side, species), entry = this.know.entryOf(species);
    if (this.consumed.has(id)) return '';
    if (this.itemUnknown.has(id) || !entry) return null;
    const given = this.know.setItem?.(side, species, this.closing);
    if (given !== undefined) return given;
    const base = this.know.entryOf(entry.baseSpecies) ?? entry;
    return this.reveals.get(`${side}:${entry.id}`)?.item ?? this.reveals.get(`${side}:${base.id}`)?.item ?? null;
  }

  // ----- the walk -----

  // Reads the log from its first line to its last. rules: what to call where something can be judged, each optional:
  // turnEnds(record, next), lasted(rec, total), status(active), statChanged(e), replayFound(e, fainted),
  // order(first, second), megaOrder(first, second), picks(m, move, before), hit(m, hp, unchecked), moved(m): every move that is
  // not a broadcast's replay, before anything it does, with the board it meets (m.board). They are called with the state as it is then.
  play(rules = {}) {
    for (const [index, logged] of this.events.entries()) {
      this.at = index;
      const e = this.#asSeen(logged);
      // The next game of the same match: the sets are the same, everything else starts over.
      if (e.type === 'match' && index > this.first) { this.#newGame(); continue; }
      if (['turn', 'switch', 'move'].includes(e.type)) this.#settleItems();
      if (e.type === 'turn') this.#chooseScreen(e, index, rules);
      else if (e.type === 'switch') this.#switch(e);
      else if (e.type === 'mega') this.#mega(e, rules);
      else if (e.type === 'faint') this.#faint(e);
      else if (e.type === 'stat') this.#stat(e, rules);
      else if (e.type === 'reveal' && e.item && CONSUMABLE.test(e.item) && !FRISKED.test(e.raw ?? '')) this.consumed.add(this.ref(e.side, e.species));
      else if (e.type === 'reveal' && e.ability) this.#showsAbility(e);
      else this.#line(e, rules);
    }
    return this;
  }

  // What a move that takes items did to its targets is known once the lines after it are read.
  #settleItems() {
    for (const id of this.itemsTaken) {
      this.itemUnknown.add(id);
      if (this.megaOf.has(id)) continue;
      // A status move (Trick) leaves no line to tell whether it worked. A hit without one was blocked, or not read.
      if (this.landed.has(id) || this.lastMove?.moveEntry?.category === 'Status') this.itemMoved.add(id); else this.aimed.add(id);
    }
    this.landed.clear();
    this.itemsTaken = [];
  }

  #chooseScreen(e, index, rules) {
    this.called = new Set();
    this.enduring = new Set();
    this.helped = new Set();
    this.replayed = false;
    this.bent = false;
    if (e.n !== this.turn + 1) { this.counted = false; this.lasting.clear(); this.record = null; this.ended = []; }
    // The turn that just ended, with the choose screen after it.
    if (this.record) {
      this.closing = true; // what is looked up for the end of the turn is not the review's own looking
      this.#closeTurn(this.record, e);
      this.closing = false;
      rules.turnEnds?.(this.record, e);
    }
    for (const x of this.ended) rules.lasted?.(x.rec, x.total);
    this.ended = [];
    // A status counts against an ability only where it came in the turn that just ended, with the Pokémon on the
    // field from that turn's choose screen on, and nothing in that turn could have gone around the ability: a changed
    // ability, or one of yours that breaks through.
    const plain = e.n === this.turn + 1 && !this.abilityOdd && !this.broke, clean = this.stayed;
    this.cameIn = [];
    // An ability that came in with the leads set it, unless another lead could have: the log names the one it saw.
    if (e.n === 1) for (const [k, rec] of this.lasting) if (rec.ability && SIDES.some((side) => Object.values(e.active?.[side] ?? {}).some((a) => a && !(side === rec.side && this.baseId(a.species) === this.baseId(rec.species)) && this.canHave(side, a.species, SETS_ON_ENTRY[rec.value] ?? [])))) this.lasting.delete(k);
    // HP at three quarters or less, or more HP than was last read with nothing read for it: a Sitrus Berry may be eaten.
    for (const a of Object.values(e.active?.opp ?? {})) {
      if (!a || a.hp?.pct == null) continue;
      const id = this.ref('opp', a.species), was = this.lastShare.get(id);
      if ((a.hp.pct <= 75 && !this.lowAt.has(id)) || (was != null && a.hp.pct > was + 1)) this.lowAt.set(id, -1);
      this.lastShare.set(id, a.hp.pct);
    }
    this.record = { game: this.game, n: e.n, at: index, active: e.active ?? {}, field: e.field ?? {}, hp: new Map(), moves: [], swapped: new Set(), heals: new Set(), close: null };
    this.#turnsLeft(e, rules);
    // The leads come in as the game starts; a later choose screen brings nobody in.
    this.entered = this.turn === 0 ? SIDES.flatMap((side) => Object.values(e.active?.[side] ?? {}).map((a) => [side, a.species])) : [];
    this.turn = e.n;
    this.field = e.field ?? {};
    const next = this.events.slice(index + 1).find((x) => x.type === 'turn' || x.type === 'match' || x.type === 'end');
    this.nextField = next?.field ?? null;
    this.coming = new Map(SIDES.flatMap((side) => Object.values(next?.active?.[side] ?? {}).filter((a) => STATUS[a?.status]).map((a) => [this.ref(side, a.species), STATUS[a.status]])));
    this.moves = [];
    this.abilityOdd = false;
    this.turnMoves = [];
    this.megas = [];
    this.lastMove = null;
    this.active.clear();
    for (const side of SIDES) {
      for (const [slot, a] of Object.entries(e.active?.[side] ?? {})) {
        const id = this.ref(side, a.species);
        this.active.set(slotKey(side, slot), this.nameNow(side, a.species));
        const share = a.hp?.pct ?? (a.hp?.max ? a.hp.cur / a.hp.max * 100 : null);
        // It has less HP than was read last, so the hit may have landed.
        if (this.aimed.has(id) && !(share >= (this.hpShare.get(id) ?? 101))) this.itemMoved.add(id);
        if (share != null) this.hpShare.set(id, share);
        if (STATUS[a.status]) this.statuses.set(id, STATUS[a.status]); else this.statuses.delete(id);
        if (this.coming.get(id) === STATUS[a.status]) this.coming.delete(id);
        this.fainted.delete(id);
        if (side === 'opp' && a.status && plain && clean.has(id)) rules.status?.(a);
      }
    }
    this.stayed = new Set(Object.values(e.active?.opp ?? {}).filter((a) => a && !a.status).map((a) => this.ref('opp', a.species)));
    this.broke = Object.values(e.active?.you ?? {}).some((a) => a && this.#breaks(a.species));
    this.aimed.clear();
    const there = [...this.active].map(([slot, species]) => this.ref(sideOf(slot), species));
    this.history.newTurn();
    this.history.onField(there, (id) => this.fallen(id.split(':')[0]));
    for (const id of this.picked.keys()) if (!there.includes(id)) this.picked.delete(id);
  }

  #switch(e) {
    if (e.out) this.stayed.delete(this.ref(e.side, e.out));
    if (e.side === 'you' && e.in && this.#breaks(e.in)) this.broke = true;
    if (e.out) { this.history.leaves(this.ref(e.side, e.out)); this.abilityUnknown.delete(this.ref(e.side, e.out)); this.record?.swapped.add(this.ref(e.side, e.out)); }
    if (!e.in) return;
    const id = this.ref(e.side, e.in);
    this.record?.swapped.add(id);
    this.cameIn.push([e.side, e.in]);
    this.abilityUnknown.delete(id);
    this.entered.push([e.side, e.in]);
    this.active.set(slotKey(e.side, e.slot), e.in);
    this.stages.delete(id);
    this.picked.delete(id);
    this.history.comesIn(id, this.fallen(e.side));
    this.#comesIn(e.side, e.in);
  }

  // What its ability sets as it comes in.
  #comesIn(side, species) {
    const sets = ABILITY_FIELD[this.abilityOn(side, species)];
    if (sets) this.field = { ...this.field, ...sets };
  }

  #mega(e, rules) {
    // Those that Mega Evolve in one turn do so before any move, the faster first: each with the board it met, under
    // the name it had before (pre).
    const pre = this.know.entryOf(this.know.entryOf(e.form)?.baseSpecies)?.name ?? e.species;
    // Showdown's rules fix the order when the turn starts: weather or terrain that a Pokémon coming in set before
    // this line (shifted) did not count for it.
    const start = this.record?.field ?? {};
    const shifted = (this.field.weather ?? null) !== (start.weather ?? null) || (this.field.terrain ?? null) !== (start.terrain ?? null);
    const m = { ...e, at: this.at, pre, board: this.snapshot(), late: this.turnMoves.length > 0, shifted };
    if (this.turn > 0 && !this.replayed) for (const earlier of this.megas) rules.megaOrder?.(earlier, m);
    this.megas.push(m);
    this.active.set(slotKey(e.side, e.slot), e.form);
    this.evolved.add(this.ref(e.side, e.form));
    this.history.megaEvolves(this.ref(e.side, e.form));
    this.entered.push([e.side, e.form]);
    this.#comesIn(e.side, e.form);
  }

  #faint(e) {
    const id = this.ref(e.side, e.species);
    this.active.delete(slotKey(e.side, e.slot));
    this.fainted.add(id);
    this.abilityUnknown.delete(id);
    this.history.leaves(id);
  }

  #stat(e, rules) {
    const id = this.ref(e.side, e.species);
    const s = { ...(this.stages.get(id) ?? NO_STAGES) };
    for (const [k, v] of Object.entries(e.stages ?? {})) s[k] = Math.max(-6, Math.min(6, (s[k] ?? 0) + v));
    this.stages.set(id, s);
    this.history.statChanged(id, e.stages);
    if (!this.replayed) rules.statChanged?.(e);
  }

  #showsAbility(e) {
    // An ability known before has done its part when its Pokémon came in; read again, it undoes nothing set since.
    const id = this.ref(e.side, e.species), before = this.fieldAbility.get(id);
    this.fieldAbility.set(id, e.ability);
    if (normalizeId(before) !== normalizeId(e.ability)) this.#comesIn(e.side, e.species);
  }

  // A move, a field line or an HP change.
  #line(e, rules) {
    const { know } = this;
    if (know.joint && e.type === 'move' && !this.replayed && know.entryOf(e.species)) {
      const id = this.ref(e.side, e.species);
      const again = this.moves.some((m) => this.ref(m.side, m.species) === id) && !this.called.has(id) && !know.moveOf(e.move)?.flags?.dance;
      // A Pokémon that has fainted, or has moved already, is seen in a highlight (or in a turn whose start was not read).
      this.replayed = this.fainted.has(id) || again;
      if (this.replayed) rules.replayFound?.(e, this.fainted.has(id));
    }
    if (this.replayed && ['move', 'hp', 'stat'].includes(e.type)) return;
    if (e.type === 'move') { this.#move(e, rules); return; }
    if (e.type === 'field') { if (!this.replayed) this.#fieldLine(e); return; }
    if (e.type !== 'hp') return;
    // Whoever is hit, by its partner too. The hit comes after the board it met was taken.
    const m = this.lastMove;
    if (e.side && know.entryOf(e.species)) {
      const id = this.ref(e.side, e.species);
      if (this.record) {
        if (!this.record.hp.has(id)) this.record.hp.set(id, []);
        this.record.hp.get(id).push({ at: this.at, e, by: e.cause === 'move' ? m : null, board: e.cause === 'move' ? null : this.snapshot() });
      }
      if (e.side === 'opp' && e.to != null) {
        if (e.to <= 75 && !this.lowAt.has(id)) this.lowAt.set(id, this.at);
        this.lastShare.set(id, e.to);
      }
      if (e.cause === 'move' && m) this.history.hit(id, this.ref(m.side, m.species), m.moveEntry, e);
      else this.history.hurtOtherwise(id, e);
      // A touch passes Mummy on (or swaps Wandering Spirit) between the two.
      if (e.cause === 'move' && m?.moveEntry?.flags?.contact && [[e.side, e.species], [m.side, m.species]].some(([side, sp]) => this.canHave(side, sp, SPREADS_BY_CONTACT))) {
        this.abilityUnknown.add(id); this.abilityUnknown.add(this.ref(m.side, m.species)); this.abilityOdd = true;
      }
    }
    if (e.cause === 'move' && m && m.side !== e.side) {
      m.read = true;
      if (e.effect !== 'immune') this.landed.add(this.ref(e.side, e.species));
      const unchecked = this.#lands(m, e);
      rules.hit?.(m, e, unchecked);
    }
    this.#setHp(e);
  }

  // A hit of the other side's move lands. Answers why its size says nothing ('ko-unread', 'endured'), '' where it can
  // be worked out, and null for what is no hit with HP on both ends.
  #lands(m, hp) {
    if (hp.effect === 'immune' || !m.moveEntry || m.moveEntry.category === 'Status') return null;
    const id = this.ref(hp.side, hp.species);
    this.hitsReceived.set(id, (this.hitsReceived.get(id) ?? 0) + 1);
    if (hp.from == null || hp.to == null) return null;
    // A KO after an earlier attack this turn that may have hit the same Pokémon, with no HP read for it, did less than
    // the HP the log starts it from.
    const target = `${hp.side}.${hp.slot}`;
    if (hp.to === 0 && this.turnMoves.some((x) => x !== m && x.side === m.side && !x.read && x.moveEntry && x.moveEntry.category !== 'Status' && (!(x.targets ?? []).length || x.targets.includes(target)))) return 'ko-unread';
    // Endure leaves 1 HP whatever the hit would have done.
    if (hp.to > 0 && hp.to <= 1 && this.enduring.has(id)) return 'endured';
    // Knock Off takes the item it hits: from here on the target holds none.
    if (m.moveEntry.id === 'knockoff' && hp.from > hp.to && hp.to > 0 && !this.megaOf.has(id)) this.consumed.add(id);
    return '';
  }

  #setHp(e) {
    if (e.to == null) { this.hpShare.set(this.ref(e.side, e.species), null); return; }
    const max = e.unit === 'hp' ? this.know.fullHp(e.species) : 100;
    if (max) this.hpShare.set(this.ref(e.side, e.species), e.to / max * 100);
  }

  #move(e, rules) {
    const move = this.know.moveOf(e.move), id = this.ref(e.side, e.species);
    const m = { ...e, at: this.at, moveEntry: move, priority: move?.priority ?? 0, board: this.snapshot(), hitsReceived: this.hitsReceived.get(id) ?? 0, fallen: this.fallen(e.side) };
    this.lastMove = m;
    this.turnMoves.push(m);
    rules.moved?.(m);
    // A second move in one turn (Instruct, Dancer) says nothing of the order.
    if (this.turn > 0 && !this.moves.some((x) => x.side === m.side && x.species === m.species)) {
      for (const earlier of this.moves) rules.order?.(earlier, m);
      this.moves.push(m);
    }
    this.entered = [];
    this.record?.moves.push(m);
    this.ended = [];
    if (move?.flags?.heal || move?.id === 'pollenpuff') this.record?.heals.add(m.side);
    if (move?.id === 'wish') this.wished.add(m.side);
    if (move?.id === 'leechseed') this.seeded = true;
    if (['magicroom', 'embargo'].includes(move?.id)) this.roomed = true;
    if (['healblock', 'psychicnoise'].includes(move?.id)) this.noBerry = true;
    if (['curse', 'saltcure'].includes(move?.id)) this.worn = true;
    if (['curse', 'saltcure', 'aquaring', 'ingrain'].includes(move?.id)) this.used.add(move.id);
    if (BINDS.has(move?.id)) this.used.add('bind');
    if (STOPS_BERRY.has(move?.id)) for (const [slot, species] of this.active) if (slot.startsWith('opp')) this.lowAt.set(this.ref('opp', species), -1);
    if (BENDS_ORDER.has(move?.id)) this.bent = true;
    // From here on its user and whoever it was used on may have another ability, or none.
    if (CHANGES_ABILITY.has(move?.id)) {
      this.abilityOdd = true;
      for (const slot of [slotKey(m.side, m.slot), ...(m.targets?.length ? m.targets : this.active.keys())]) if (this.active.has(slot)) this.abilityUnknown.add(this.ref(sideOf(slot), this.active.get(slot)));
    }
    if (!move) return;
    if (move.id === 'instruct') for (const slot of m.targets?.length ? m.targets : this.active.keys()) this.called.add(this.ref(sideOf(slot), this.active.get(slot)));
    if (move.id === 'revivalblessing') for (const x of this.fainted) if (x.startsWith(`${m.side}:`)) this.fainted.delete(x);
    if (move.id === 'endure') this.enduring.add(id);
    if (m.side === 'opp' || this.know.joint) this.#picks(m, move, rules);
    if (CHANGES_OWN_ITEM.has(move.id)) {
      this.itemUnknown.add(id);
      if (!this.megaOf.has(id)) this.itemMoved.add(id);
    }
    if (CHANGES_TARGET_ITEM.has(move.id)) {
      // A target that was not read could be anyone else, the partner too; Corrosive Gas reaches everyone else.
      const others = [...this.active.keys()].filter((slot) => slot !== slotKey(m.side, m.slot));
      const targets = m.targets?.length && move.id !== 'corrosivegas' ? m.targets : others;
      this.itemsTaken = targets.map((slot) => this.ref(sideOf(slot), this.active.get(slot)));
    }
    this.#changesField(m, move);
    const targets = (m.targets ?? []).map((slot) => this.active.has(slot) && this.ref(sideOf(slot), this.active.get(slot))).filter(Boolean);
    this.history.uses(id, move, targets, (x) => this.turnMoves.some((t) => t.moveEntry?.stallingMove && this.ref(t.side, t.species) === x));
  }

  // The move a Pokémon picked: not one another move used, or Dancer copied. After Transform the moves are another
  // Pokémon's. rules.picks hears of it with the move it picked before, since it came in.
  #picks(m, move, rules) {
    if (m.conf === 'unsure' || move.id === 'struggle') return;
    const id = this.baseId(m.species) && this.ref(m.side, m.species);
    if (!id || this.called.has(id) || (move.flags?.dance && (this.know.entryOf(m.species)?.abilities ?? []).map(normalizeId).includes('dancer'))) return;
    if (CALLS_A_MOVE.has(move.id)) this.called.add(id);
    if (move.id === 'transform' || this.itemUnknown.has(id)) return;
    const before = this.picked.get(id);
    this.picked.set(id, move);
    rules.picks?.(m, move, before);
  }

  // A Tailwind, a Trick Room or a screen counts from the move on when the next choose screen has it (or there is none).
  #changesField(m, move) {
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
    if (move.id === 'helpinghand') for (const [slot, species] of this.active) if (slot.startsWith(`${m.side}.`) && slot !== slotKey(m.side, m.slot)) this.helped.add(this.ref(m.side, species));
  }

  // ----- how long a weather, a terrain or a screen lasts -----

  // One starts or ends. The turn a move sets it in is the first of its turns, so one of five ends at the end of turn
  // S + 4; what the leads' abilities set lasts through turn 5. `since` is the last turn before its first. What an
  // ability sets later is not counted: it may have come in at the start of a turn or at its end, and the count
  // differs by one.
  #fieldLine(e) {
    if (!['weather', 'terrain', 'screen'].includes(e.what)) return;
    const k = e.what === 'screen' ? `screen|${e.value}|${e.side}` : e.what;
    const rec = this.lasting.get(k);
    this.lasting.delete(k);
    if (e.on) {
      // Whose it is, with the item it came with, and from when: not when it was already on when first seen.
      const by = e.by?.species && this.know.entryOf(e.by.species) ? e.by : null;
      const since = e.by?.move ? (this.turn >= 1 ? this.turn - 1 : null) : e.by?.ability && this.turn === 0 ? 0 : null;
      if (by && !e.late && this.counted && since != null) this.lasting.set(k, { what: e.what, value: e.value, since, ability: Boolean(e.by.ability) && !e.by.move, side: by.side, species: by.species, known: !this.itemUnknown.has(this.ref(by.side, by.species)) });
      return;
    }
    if (!rec || rec.value !== e.value || !this.counted || e.late) return;
    // Ended by a move, it says nothing of how long it would have lasted.
    const breaks = e.what === 'screen' ? new Set([...BREAKS_SCREENS, 'courtchange']) : e.what === 'terrain' ? ENDS_TERRAIN : new Set();
    if (this.turnMoves.some((m) => !m.moveEntry || breaks.has(m.moveEntry.id))) return;
    if (e.what === 'screen' && this.cameIn.some(([side, species]) => this.canHave(side, species, ['screencleaner']))) return;
    // It runs out at the end of a turn: a move that comes after it says a move ended it, so this waits for the choose screen.
    this.ended.push({ key: k, rec, total: this.turn - rec.since });
  }
  // The turns left that the choose screen shows for the weather, with the turns it has been on already.
  #turnsLeft(e, rules) {
    const rec = this.lasting.get('weather'), left = e.field?.weatherTurns;
    if (!rec || !this.counted || !Number.isInteger(left) || e.field?.weather !== rec.value) return;
    // The digit is one small read: it counts once two choose screens count the same total.
    const total = left + e.n - 1 - rec.since;
    rec.shown = rec.shown ?? new Map();
    rec.shown.set(total, (rec.shown.get(total) ?? 0) + 1);
    if (rec.shown.get(total) >= 2 && rec.shown.size === 1) rules.lasted?.(rec, total);
  }

  // ----- the end of the turn -----

  // A turn is closed against the choose screen after it. For each Pokémon that stood on the field through the whole
  // turn: the HP changes read after the turn's last move that are no hit, what the table says the end of the turn
  // does to it, and how the two go together. record.close: [{ side, species, unit, changes: [{ at, cause, from, to,
  // fits: [row ids] }], expected: [{ id, cause, share, sure }], unread: [row ids] }]. A change with cause 'unknown'
  // and a row that fits is one whose text was shown and not read; an expected row that is sure and has no change is
  // in `unread`.
  #closeTurn(record, next) {
    const lastMove = record.moves.at(-1)?.at ?? record.at;
    const shown = (screen, side, species) => Object.values(screen?.[side] ?? {}).find((a) => a && this.baseId(a.species) === this.baseId(species));
    record.close = [];
    for (const side of SIDES) for (const a of Object.values(record.active[side] ?? {})) {
      const entry = a && this.know.entryOf(a.species);
      if (!entry) continue;
      const id = this.ref(side, a.species), after = shown(next.active, side, a.species);
      if (!after || record.swapped.has(id)) continue;
      // Your own HP is read in points with its full HP; the other side's, and both sides of a broadcast, in percent.
      const unit = after.hp?.max ? 'hp' : 'pct', max = unit === 'hp' ? after.hp.max : 100;
      if (unit === 'pct' && after.hp?.pct == null) continue;
      const name = this.nameNow(side, a.species);
      const mon = {
        side, species: name, entry: this.know.entryOf(name) ?? entry, item: this.itemOn(side, a.species), ability: this.abilityStands(side, a.species) ? this.abilityOn(side, a.species) : '',
        before: { weather: record.field.weather ?? '', terrain: record.field.terrain ?? '', status: a.status ?? '' },
        after: { weather: next.field?.weather ?? '', terrain: next.field?.terrain ?? '', status: after.status ?? '' },
        during: { weather: this.field.weather ?? '', terrain: this.field.terrain ?? '' },
      };
      const rows = END_OF_TURN.map((row) => ({ row, on: row.on(this, mon) })).filter((x) => x.on);
      // The lines after the turn's last move that are no hit and can be an end-of-turn row's: a change the log names
      // as something else (recoil, a Life Orb, a Rocky Helmet) belongs to that move.
      const late = (record.hp.get(id) ?? []).filter((x) => x.at > lastMove && x.e.cause !== 'move' && [...END_OF_TURN, SITRUS].some((row) => namedAs(row, x.e)));
      const changes = late.filter((x) => x.e.from != null && x.e.to != null && x.e.to !== x.e.from)
        .map((x) => ({ at: x.at, cause: x.e.cause ?? 'unknown', from: x.e.from, to: x.e.to, sure: x.e.conf !== 'unsure' && x.e.src !== 'inferred', named: rows.filter((r) => (x.e.cause ?? 'unknown') !== 'unknown' && namedAs(r.row, x.e)).map((r) => r.row.id), fits: [...rows.map((r) => r.row), SITRUS].filter((row) => namedAs(row, x.e) && sizeFits(row, x.e, max, unit)).map((row) => row.id) }));
      const expected = rows.map(({ row, on }) => ({ id: row.id, cause: row.cause, share: row.share, sure: on === true }));
      // A sure row with no line of its own: not when the HP had nowhere to go (full for a gain, none for a loss). A
      // line that names the row counts whatever was read of the HP; one with no cause counts by its size.
      const end = unit === 'pct' ? after.hp?.pct : after.hp?.cur;
      const told = (row) => late.some((x) => (x.e.cause ?? 'unknown') !== 'unknown' && namedAs(row, x.e));
      const unread = rows.filter(({ row, on }) => on === true && !told(row) && !changes.some((c) => c.fits.includes(row.id)) && !(row.share > 0 ? end >= max : end <= 0)).map(({ row }) => row.id);
      if (changes.length || expected.length) record.close.push({ side, species: mon.species, unit, changes, expected, unread });
    }
    this.turns.push(record);
  }
}

// ---------- the checker ----------

// What the end-of-turn step found in a played battle: per table row how often a change that was read with its cause
// had the row's size (agrees) or another (differs), and every change with no cause or no change where one is sure.
export function endOfTurnReport(battle) {
  const rows = new Map(END_OF_TURN.map((row) => [row.id, { id: row.id, agrees: 0, differs: 0 }]));
  const unnamed = [], unread = [];
  for (const record of battle.turns) for (const mon of record.close) {
    const where = { game: record.game, turn: record.n, side: mon.side, species: mon.species };
    for (const c of mon.changes) {
      if (c.cause === 'unknown') { unnamed.push({ ...where, from: c.from, to: c.to, unit: mon.unit, fits: c.fits }); continue; }
      // Only a change the log names as one row counts for or against that row's amount.
      if (!c.sure || c.named.length !== 1) continue;
      rows.get(c.named[0])[c.fits.includes(c.named[0]) ? 'agrees' : 'differs'] += 1;
    }
    for (const id of mon.unread) unread.push({ ...where, row: id });
  }
  return { rows: [...rows.values()].filter((r) => r.agrees || r.differs), unnamed, unread };
}

export function formatEndOfTurn(report) {
  const who = (x) => `G${x.game + 1} T${x.turn} ${x.side === 'you' ? 'your' : 'their'} ${x.species}`;
  const lines = ['End of turn: what was read against the table', ''];
  lines.push(report.rows.length ? 'Changes read with their text, by the table row of that cause:' : 'No end-of-turn change was read with a text the table has a row for.');
  for (const r of report.rows) lines.push(`  ${r.id}: ${r.agrees} of the row's size, ${r.differs} of another`);
  lines.push('', `Changes after the turn's last move with no text read (${report.unnamed.length}):`);
  for (const x of report.unnamed) lines.push(`  ${who(x)}: ${x.from} to ${x.to}${x.unit === 'pct' ? '%' : ''}, ${x.fits.length ? `the size of ${x.fits.join(' or ')}` : 'the size of no row (it may belong to that move: recoil, a hit)'}`);
  lines.push('', `Sure by the state, with no change read (${report.unread.length}):`);
  for (const x of report.unread) lines.push(`  ${who(x)}: ${x.row}`);
  return `${lines.join('\n')}\n`;
}
