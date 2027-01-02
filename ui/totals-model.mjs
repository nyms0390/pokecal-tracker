// Totals: the numbers of one game by side (gameStats), and what the three Totals pages add up from them (allTotals,
// teamTotals). Records go by side, `you` and `opp`, never by a player's name, and a team is its six (games-model.mjs).
// Pure: no page and nothing of Node, so the app, the website and the tests share it.
//
// The rules, all in % of a Pokémon's own HP:
// - Damage is what an `hp` line lost where both its values were read; HP in points is turned into % by the maximum a
//   choose screen showed for that Pokémon, and left out where none did.
// - A hit (cause `move`), and HP lost that no message explained (cause `unknown`), is credited to a move of the same
//   turn: the latest damaging one that names the place among its targets, else the other side's latest damaging one.
//   Anything else (weather, status, recoil, an item) is taken and dealt by nobody.
// - A knock-out goes to the move credited with the fainted Pokémon's last HP loss of the turn; none when that loss
//   was no move's. A side's knock-outs are the other side's faints.
// - Luck is counted against what the game's rules give at each move, as far as the log shows it (the chances below):
//   a miss by the move's accuracy, the accuracy and evasion stages, Gravity, the weather and the abilities and items
//   that are known, for each target of a move that hits both foes; a critical hit by its stage (1 in 24, 1 in 8,
//   1 in 2, always); a side effect by its chance, where it is below 100%, the log can show it (a stat change, a
//   status) and it can come, for each Pokémon hit that had not fainted and, for a status, had none. Where an ability
//   or an item that could change a chance is not known, the plain figure stands and the chance is counted as
//   `unknown`. Without the game loop's boards (boardsOf) every figure is the move's own.
// - A flinch is a side effect of the move that caused it, and a contact ability (Static, Flame Body, Poison Point,
//   Effect Spore, and Poison Touch on the attacker) one of its holder's side, where the ability is known.
// - `cant` is how often a side's Pokémon could not move against how often it could have been so: full paralysis,
//   the second turn asleep, a freeze that holds, a confused Pokémon hitting itself. `other` holds the rolls the log
//   marks one by one: the hits of a two-to-five-hit move, a Quick Claw, a Focus Band, a Protect after a Protect.
//   Both go by lines a log has only since 2027-01-01 (`cant`, `roll`): an older log counts none.

// A Mega Evolution is the Pokémon it came from.
const plain = (species) => String(species ?? '').replace(/-Mega.*$/, '');
// One Pokémon under two names: a team sheet says Indeedee where the battle says Indeedee-F.
const same = (a, b) => a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`);
const SIDES = ['you', 'opp'], SLOTS = ['left', 'right'];
export const BROUGHT = 4; // how many of its six a side brings to a doubles game
const CRIT_RATE = [1 / 24, 1 / 8, 1 / 2, 1]; // by how far a move's ratio is raised
const SPREAD = new Set(['allAdjacentFoes', 'allAdjacent']);
const round = (n) => Math.round(n * 10) / 10;

// A catalog's list of moves as the lookup gameStats takes: name -> the move.
export function moveFacts(list) {
  const byName = new Map(list.map((m) => [m.name, m]));
  return (name) => byName.get(name);
}

// ---------- the chances ----------
// What a move was expected to do, by the rules of the main games as Pokémon Showdown's simulator has them
// (smogon/pokemon-showdown: sim/battle-actions.ts hitStepAccuracy, getDamage and secondaries, data/abilities.ts,
// data/items.ts, data/moves.ts; its Pokémon Champions rules, data/mods/champions, change none of them; read
// 2027-01-01). Showdown is other players' reading of the game, not the game. The critical-hit stages are also
// PokéCal's (src/engine/critical.js). A Pokémon here is what boardsOf gives: { ability, canBe, item, types, stages,
// status, base }, `ability` and `item` null where the log does not say, and undefined where there is no board.

const idOf = (name) => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clamp6 = (n) => Math.max(-6, Math.min(6, n || 0));
const BREAKERS = ['moldbreaker', 'teravolt', 'turboblaze']; // their moves go through the target's ability
const has = (mon, ...ids) => !!mon?.ability && ids.includes(mon.ability);
const holds = (mon, ...ids) => !!mon?.item && ids.includes(idOf(mon.item));
// Not known, and it can be one of these: the plain figure may be wrong.
const mayBe = (mon, inGame, ...ids) => (mon ? mon.ability == null && mon.canBe.some((a) => ids.includes(a)) : ids.some(inGame));
const mayHold = (mon, inGame, ...ids) => (!mon || mon.item == null) && ids.some(inGame);
// Several changes to one accuracy, in 4096ths, chained and rounded as the games do.
const modified = (value, mods) => Math.trunc((value * mods.reduce((chain, m) => (chain * m + 2048) >> 12, 4096) + 2047) / 4096);

const RAIN_SURE = new Set(['thunder', 'hurricane', 'bleakwindstorm', 'wildboltstorm', 'sandsearstorm']);
const SUN_HALF = new Set(['thunder', 'hurricane']);
const LOCKS_ON = new Set(['lockon', 'mindreader']);
// Damage that is a set amount is never a critical hit; the catalog marks some (`damage`, `ohko`), not these.
const SET_DAMAGE = new Set(['superfang', 'naturesmadness', 'ruination', 'counter', 'mirrorcoat', 'metalburst', 'comeuppance', 'endeavor', 'finalgambit', 'psywave']);
// The moves behind which their user cannot be missed, because it cannot be hit; and those that take it out of reach.
const shields = (data) => !!data?.stallingMove && data.target === 'self' && data.id !== 'endure';
const goesAway = (data) => !!data?.flags?.charge && data.condition?.duration === 2;

// The chance that a move hits one target: { p, open }, `open` when an ability or item that is not known could change it.
function hitChance(data, user, target, field, inGame, { locked = false, after = false } = {}) {
  const breaks = has(user, ...BREAKERS) || !!data.ignoreAbility, foe = (...ids) => !breaks && has(target, ...ids);
  const weather = field.weather ?? '', status = data.category === 'Status', physical = data.category === 'Physical';
  if (locked || has(user, 'noguard') || has(target, 'noguard')) return { p: 1, open: false };
  if ((data.id === 'toxic' && user?.types.includes('Poison')) || (weather === 'rain' && RAIN_SURE.has(data.id)) || (weather === 'snow' && data.id === 'blizzard')) return { p: 1, open: false };
  const guard = mayBe(user, inGame, 'noguard') || mayBe(target, inGame, 'noguard');
  // A one-hit knock-out move: 30% between Pokémon of one level (Sheer Cold 20% from a Pokémon that is no Ice type), whatever else is on.
  if (data.ohko) return { p: (data.ohko === 'Ice' && user && !user.types.includes('Ice') ? 20 : 30) / 100, open: guard };
  let acc = weather === 'sun' && SUN_HALF.has(data.id) ? 50 : data.accuracy;
  if (status && foe('wonderskin')) acc = 50;
  const mods = [];
  if (field.gravity) mods.push(6840);
  if (has(user, 'compoundeyes')) mods.push(5325);
  if (has(user, 'victorystar')) mods.push(4506);
  if (physical && has(user, 'hustle')) mods.push(3277);
  if (holds(user, 'widelens')) mods.push(4505);
  if (after && holds(user, 'zoomlens')) mods.push(4915);
  if ((weather === 'sand' && foe('sandveil')) || (weather === 'snow' && foe('snowcloak'))) mods.push(3277);
  if (holds(target, 'brightpowder', 'laxincense')) mods.push(3686);
  acc = modified(acc, mods);
  const own = foe('unaware') ? 0 : clamp6(user?.stages.accuracy);
  const blind = data.ignoreEvasion || has(user, 'keeneye', 'illuminate', 'mindseye', 'unaware');
  const theirs = clamp6(target?.stages.evasion), boost = clamp6(own - (blind ? 0 : theirs));
  acc = Math.trunc(boost > 0 ? acc * (3 + boost) / 3 : boost < 0 ? acc * 3 / (3 - boost) : acc);
  const open = guard || mayBe(user, inGame, 'compoundeyes', 'victorystar', ...(physical ? ['hustle'] : []), ...(theirs && !blind ? ['keeneye', 'illuminate', 'mindseye', 'unaware'] : []))
    || mayHold(user, inGame, 'widelens', 'zoomlens') || mayHold(target, inGame, 'brightpowder', 'laxincense')
    // Whether a Pokémon is confused is not in the log, so Tangled Feet is never counted, only named as a doubt.
    || has(target, 'tangledfeet') || mayBe(target, inGame, 'tangledfeet', ...(weather === 'sand' ? ['sandveil'] : []), ...(weather === 'snow' ? ['snowcloak'] : []), ...(status ? ['wonderskin'] : []), ...(own ? ['unaware'] : []))
    || (!breaks && mayBe(user, inGame, ...BREAKERS) && has(target, 'sandveil', 'snowcloak', 'wonderskin', 'unaware'));
  return { p: Math.min(1, acc / 100), open };
}

// The chance that one hit of a move is a critical hit: { p, open }. `raised`: the stages a Focus Energy or a Dragon Cheer gave its user.
function critChance(data, user, target, inGame, raised = 0) {
  if (!data) return { p: CRIT_RATE[0], open: true };
  if (data.category === 'Status' || data.damage != null || data.ohko || SET_DAMAGE.has(data.id)) return { p: 0, open: false };
  const breaks = has(user, ...BREAKERS) || !!data.ignoreAbility;
  if (!breaks && has(target, 'battlearmor', 'shellarmor')) return { p: 0, open: mayBe(user, inGame, ...BREAKERS) };
  const armor = mayBe(target, inGame, 'battlearmor', 'shellarmor'), poisoned = ['poison', 'toxic'].includes(target?.status);
  if (data.willCrit || (poisoned && has(user, 'merciless'))) return { p: 1, open: armor };
  const bound = { leek: ['farfetchd', 'sirfetchd'], luckypunch: ['chansey'] }; // the items of one species
  const own = Object.keys(bound).filter((item) => !user || bound[item].includes(user.base));
  const stage = (data.critRatio ?? 1) - 1 + raised + (has(user, 'superluck') ? 1 : 0) + (holds(user, 'scopelens', 'razorclaw') ? 1 : 0) + (user && holds(user, ...own) ? 2 : 0);
  const open = armor || mayBe(user, inGame, 'superluck', ...(poisoned || !target ? ['merciless'] : [])) || mayHold(user, inGame, 'scopelens', 'razorclaw', ...own);
  return { p: CRIT_RATE[Math.min(3, Math.max(0, stage))], open };
}

// A move's side effects that are a matter of luck and that the log can show: [{ chance, self, boosts | status |
// flinch }], with `open` on the list when its user's ability, not known, could change them. `status` is a list, or
// 'any' for an effect the catalog does not name. Confusion's start leaves no line in the log, so it is no chance here.
// A flinch is one (a `cant` line shows it); a King's Rock, a Razor Fang or Stench gives a damaging move with no flinch
// of its own one in ten. Sheer Force takes every one away; Serene Grace doubles the chance, and one that is sure then
// is no matter of luck. Poison Touch poisons the target of a contact move three times in ten, Sheer Force or not.
const PICKS_ONE = { direclaw: ['slp', 'psn', 'par'], triattack: ['par', 'brn', 'frz'] }; // one of three, each as likely
const flinches = (s) => s.volatileStatus === 'flinch';
function chancesOf(data, user, inGame = () => true) {
  const own = data?.secondaries ?? (data?.secondary ? [data.secondary] : []);
  const added = data && data.category !== 'Status' && !own.some(flinches) && (holds(user, 'kingsrock', 'razorfang') || has(user, 'stench')) ? [{ chance: 10, volatileStatus: 'flinch' }] : [];
  const list = has(user, 'sheerforce') ? [] : [...own, ...added].flatMap((s) => {
    const chance = typeof s.chance === 'number' ? s.chance * (has(user, 'serenegrace') ? 2 : 1) : 100;
    if (chance >= 100) return [];
    if (s.boosts) return [{ chance: chance / 100, self: false, boosts: s.boosts }];
    if (s.self?.boosts) return [{ chance: chance / 100, self: true, boosts: s.self.boosts }];
    if (s.status) return [{ chance: chance / 100, self: false, status: [s.status] }];
    if (flinches(s)) return [{ chance: chance / 100, self: false, flinch: true }];
    return s.volatileStatus || s.self ? [] : [{ chance: chance / 100, self: false, status: PICKS_ONE[data.id] ?? 'any' }];
  });
  list.open = list.length > 0 && mayBe(user, inGame, 'sheerforce', 'serenegrace');
  if (touches(data, user) && has(user, 'poisontouch')) list.push({ chance: 0.3, self: false, status: ['psn'] });
  return list;
}
// A flinch that is sure (Fake Out): no luck, and no other move's flinch can be told from it.
const sureFlinch = (data) => (data?.secondaries ?? (data?.secondary ? [data.secondary] : [])).some((s) => flinches(s) && !(s.chance < 100));
// Whether a move touches its target as its user uses it.
const touches = (data, user) => !!data?.flags?.contact && !has(user, 'longreach') && !holds(user, 'protectivepads') && !(data.flags.punch && holds(user, 'punchingglove'));
// The abilities that answer a contact move by chance, each with the statuses it can give its attacker and how often
// (Effect Spore: sleep 11%, paralysis 10%, poison 9%). Cute Charm and Cursed Body are not here: infatuation and a
// disabled move leave no line in the log.
const CONTACT = { static: [['par', 0.3]], flamebody: [['brn', 0.3]], poisonpoint: [['psn', 0.3]], effectspore: [['slp', 0.11], ['par', 0.1], ['psn', 0.09]] };
// What the game rolls for a Pokémon that may not get to move, by Pokémon Showdown's rules for Pokémon Champions
// (data/mods/champions/conditions.ts, read 2027-01-01; the main games have 1 in 4, one to three turns and 1 in 5):
// full paralysis 1 in 8; sleep lasts one turn (1 in 3) or two, so only the second turn is a roll; a freeze thaws
// 1 time in 4 on each of two turns and for sure on the third. A confused Pokémon hits itself 33 times in 100.
const PARALYSED = 1 / 8, SLEEPS_ON = 2 / 3, STAYS_FROZEN = 3 / 4, HITS_ITSELF = 0.33;
// A move that hits two to five times: 35%, 35%, 15%, 15% (3.1 hits); with Loaded Dice four or five, as likely.
const HITS_MOST = 5, HITS_EXPECTED = 3.1, HITS_LOADED = 4.5;
const QUICK_CLAW = 0.2, FOCUS_BAND = 0.1;

// What keeps a status off a Pokémon whatever the move: its type, its ability, the weather, the terrain under it.
const TYPE_SAFE = { brn: ['Fire'], par: ['Electric'], psn: ['Poison', 'Steel'], tox: ['Poison', 'Steel'], frz: ['Ice'] };
const ABILITY_SAFE = { brn: ['waterveil', 'waterbubble', 'thermalexchange'], par: ['limber'], psn: ['immunity', 'pastelveil'], tox: ['immunity', 'pastelveil'], frz: ['magmaarmor'], slp: ['insomnia', 'vitalspirit', 'sweetveil'] };
const ALL_SAFE = ['purifyingsalt', 'comatose'];
const STAT_SAFE = { atk: ['hypercutter'], def: ['bigpecks'], accuracy: ['keeneye', 'illuminate', 'mindseye'] };
const DROP_SAFE = ['clearbody', 'whitesmoke', 'fullmetalbody'];

// How much of a side effect's chance is left against one target: { share (0: it cannot come), open }.
function effectShare(c, data, user, target, field, inGame, { ability = false } = {}) {
  if (c.self) return { share: Object.entries(c.boosts).every(([k, v]) => clamp6(user?.stages[k]) === (v < 0 ? -6 : 6)) ? 0 : 1, open: false };
  const breaks = has(user, ...BREAKERS) || !!data.ignoreAbility, foe = (...ids) => !breaks && has(target, ...ids);
  // A contact ability is no side effect of a move: nothing of the target's set keeps it off but what keeps the status off.
  if (!ability && (holds(target, 'covertcloak') || foe('shielddust'))) return { share: 0, open: false };
  let open = !ability && (mayBe(target, inGame, 'shielddust') || mayHold(target, inGame, 'covertcloak'));
  if (c.flinch) return foe('innerfocus') ? { share: 0, open: false } : { share: 1, open: open || mayBe(target, inGame, 'innerfocus') };
  if (c.boosts) {
    const entries = Object.entries(c.boosts);
    if (entries.every(([k, v]) => clamp6(target?.stages[k]) === (v < 0 ? -6 : 6))) return { share: 0, open: false };
    // An ability that keeps stats from being lowered keeps a drop off.
    const safe = entries.every(([, v]) => v < 0) ? [...DROP_SAFE, ...(entries.length === 1 ? STAT_SAFE[entries[0][0]] ?? [] : [])] : [];
    return foe(...safe) ? { share: 0, open: false } : { share: 1, open: open || mayBe(target, inGame, ...safe) };
  }
  if (c.status === 'any') return { share: 1, open };
  const weather = field.weather ?? '', grounded = !!field.gravity || !(target?.types.includes('Flying') || has(target, 'levitate') || holds(target, 'airballoon'));
  const left = c.status.filter((s) => {
    if (s === 'frz' && weather === 'sun') return false;
    if (grounded && target && (field.terrain === 'misty' || (field.terrain === 'electric' && s === 'slp'))) return false;
    if ((TYPE_SAFE[s] ?? []).some((type) => target?.types.includes(type))) {
      // Corrosion poisons a Poison or a Steel type too.
      const corrodes = ['psn', 'tox'].includes(s);
      if (!(corrodes && has(user, 'corrosion'))) { open ||= corrodes && mayBe(user, inGame, 'corrosion'); return false; }
    }
    const safe = [...ALL_SAFE, ...(ABILITY_SAFE[s] ?? []), ...(weather === 'sun' ? ['leafguard'] : [])];
    open ||= mayBe(target, inGame, ...safe);
    return !foe(...safe);
  });
  // Statuses of unlike chances (Effect Spore): what is left of the whole.
  const all = (list) => list.reduce((n, s) => n + (c.weights?.[s] ?? 1), 0);
  return { share: all(left) / all(c.status), open };
}

// Which abilities and items are in Pokémon Champions, by the catalogs' own mark: what a Pokémon whose set is not
// known could have. Takes PokéCal's lists of abilities and of items.
export function inGameOf(...catalogs) {
  const legal = new Set(catalogs.flat().filter((x) => x.champions?.legal).map((x) => x.id ?? idOf(x.name)));
  return (id) => legal.has(id);
}

// What the game loop (battle-loop.mjs Battle, not yet played) knows at each move of a log: the field, who stands
// where, and of each Pokémon on the field its types, stat stages, status, and its ability and item where they are
// known: your set from the team sheet or paste, theirs from a line that showed it or an open sheet, a Mega's own
// ability and its stone. Plays the battle. Returns the lookup gameStats takes: a `move` line of `log` -> its board.
export function boardsOf(battle, log, { inGame = () => true } = {}) {
  const boards = new Map();
  const monOf = (board, side, species) => {
    const { know } = battle, entry = know.entryOf(species), ref = battle.ref(side, species);
    if (!entry) return undefined;
    const given = know.setAbility?.(side, species, true);
    const stands = !battle.abilityUnknown.has(ref);
    const ability = know.isMega(entry) ? battle.abilityOn(side, species) : given ? (stands ? idOf(given) : null) : battle.abilityStands(side, species) ? battle.abilityOn(side, species) || null : null;
    // A Pokémon that Mega Evolves in this log holds its stone all along: no item that changes a chance.
    const item = know.isMega(entry) || battle.megaOf.has(ref) ? 'Mega Stone' : battle.itemOn(side, species);
    return { ability, canBe: (entry.abilities ?? []).map(idOf).filter(inGame), item, types: entry.types ?? [], stages: board.stages.get(ref) ?? {}, status: board.statuses.get(ref) ?? '', base: idOf(entry.baseSpecies ?? entry.name) };
  };
  battle.play({
    moved: (m) => {
      const mons = new Map(), places = new Map();
      for (const [place, species] of [...m.board.active, [`${m.side}.${m.slot}`, m.species]]) {
        const side = place.split('.')[0], key = `${side}:${plain(species)}`, seen = mons.has(key) ? mons.get(key) : monOf(m.board, side, species);
        if (!seen) continue;
        mons.set(key, seen);
        places.set(place, key);
      }
      boards.set(log[m.at], { field: m.board.field ?? {}, mons, places, inGame });
    },
  });
  return (e) => boards.get(e);
}

const LUCK = ['n', 'of', 'expected', 'unknown'];
export const LUCK_KINDS = ['crits', 'missed', 'effects', 'cant', 'other'];
const newLuck = () => Object.fromEntries(LUCK_KINDS.map((kind) => [kind, Object.fromEntries(LUCK.map((k) => [k, 0]))]));
function addLuck(to, from) {
  for (const kind of Object.keys(to)) for (const k of LUCK) to[kind][k] += from[kind]?.[k] ?? 0;
  return to;
}

// One game's events (without its `match` line, as splitGames gives them) as numbers by side:
// { turns, sides: { you, opp } }, a side being { kos, fainted, left, dealt, taken, luck, pokemon }, its luck
// { crits, missed, effects, cant, other } each { n, of, expected }, and a Pokémon { species, lead, turns, dealt, taken, kos,
// fainted, crits, missed, effects (with its flinches and contact abilities), moves: [{ move, status, used, missed, crits, hits, read, damage, kos }] }.
// `read` is how many of a move's hits had their damage read. `moveOf` gives a move of PokéCal's catalog by name.
// `seen` gives the board a `move` line met (boardsOf); without it every chance is the move's own. A kind of luck's
// `unknown` is how many of its `of` were worked out with an ability or an item in doubt.
export function gameStats(events, moveOf = () => undefined, seen = () => undefined) {
  const sides = { you: { luck: newLuck(), pokemon: [] }, opp: { luck: newLuck(), pokemon: [] } };
  const mon = (side, species) => {
    const name = plain(species), list = sides[side].pokemon;
    let m = list.find((x) => x.species === name);
    if (!m) list.push(m = { species: name, lead: false, turns: 0, dealt: 0, taken: 0, kos: 0, fainted: false, crits: 0, missed: 0, effects: 0, moves: [] });
    return m;
  };
  const maxHp = new Map(); // side:species -> the maximum a choose screen showed
  for (const e of events) {
    if (e.type !== 'turn') continue;
    for (const side of SIDES) for (const slot of SLOTS) { const a = e.active?.[side]?.[slot]; if (a?.species && a.hp?.max) maxHp.set(`${side}:${plain(a.species)}`, a.hp.max); }
  }
  const lost = (e) => {
    if (typeof e.from !== 'number' || typeof e.to !== 'number' || e.to >= e.from) return null;
    if (e.unit !== 'hp') return e.from - e.to;
    const max = maxHp.get(`${e.side}:${plain(e.species)}`);
    return max ? 100 * (e.from - e.to) / max : null;
  };

  let uses = []; // the moves of the turn so far
  let lastLoss = new Map(); // side:species -> the move credited with its last HP loss of the turn, or null
  const status = new Map(); // side:species -> the status the last choose screen showed
  let seenTurn = false;
  let live = {}; // the weather, terrain and Gravity that a `field` line of this turn started or ended
  let turnsSeen = 0;
  const raised = new Map(); // side:species -> the critical-hit stages a Focus Energy or a Dragon Cheer gave it, until it leaves
  const locked = new Map(); // side:species -> { on, until }: whom its Lock-On was used on, and the last turn that holds for
  const away = new Set(); // side:species of each Pokémon out of reach (in the air, under ground) until it moves again
  const leaves = (key) => { raised.delete(key); locked.delete(key); away.delete(key); stalls.delete(key); };
  // Flinches are read from `cant` lines: a log with none was written before them, and its flinch chances are unknowable.
  const flinchesRead = events.some((e) => e.type === 'cant');
  let acted = new Set(); // side:species of each Pokémon that went this turn, or could not
  let contacts = []; // the turn's hits on a known contact ability: { side, holder, attacker, c, ... }
  let gone = new Set(); // side:species of each Pokémon that fainted this turn
  let confused = new Set(); // side:species the game just called confused: the HP line that may follow is its own hit
  const known = new Map(); // side:species -> the Pokémon as the last board showed it
  let inGameNow = () => true; // what is in the game, as the last board said
  const asleep = new Map(); // side:species -> { n: turns the game said it slept, at: the turn of the last, rest }
  const frozen = new Map(); // side:species -> the turns the game said it stayed frozen
  const stalls = new Map(); // side:species -> { turn, streak: its Protect-like moves in a row that worked, before: those before the last }
  // The two items that work by chance, on whom: known from the set, or from a line of this log, whenever it comes.
  const carried = (item) => new Set(events.filter((e) => e.species && ((e.type === 'reveal' && e.item === item) || (e.type === 'roll' && e.what === 'item' && e.item === item))).map((e) => `${e.side}:${plain(e.species)}`));
  const claws = carried('Quick Claw'), bands = carried('Focus Band');
  const carries = (set, key, id) => set.has(key) || holds(known.get(key), id);
  const rolled = (side, kind, p, came, open = false) => { const x = sides[side].luck[kind]; x.of += 1; x.expected += p; x.unknown += open ? 1 : 0; x.n += came ? 1 : 0; };
  // A Pokémon goes to act, by a move or by not moving: its Quick Claw had one chance in five this turn.
  const acts = (side, key) => { if (!acted.has(key) && carries(claws, key, 'quickclaw')) rolled(side, 'other', QUICK_CLAW, false); acted.add(key); };

  const creditOf = (e) => {
    const place = `${e.side}.${e.slot}`;
    return uses.findLast((u) => u.damaging && u.e.targets?.includes(place) && !u.e.missed?.includes(place))
      ?? uses.findLast((u) => u.damaging && u.side !== e.side) ?? null;
  };
  // The turn's moves are over: what each was expected to do, and did.
  const settle = () => {
    for (const u of uses) {
      const luck = sides[u.side].luck, data = u.data;
      if (u.miss) for (const k of LUCK) luck.missed[k] += u.miss[k];
      luck.crits.of += u.hitLines;
      luck.crits.expected += u.crit.expected;
      luck.crits.unknown += u.crit.unknown;
      luck.crits.n += u.critLines;
      u.chances.forEach((c, i) => {
        const came = u.came.get(i) ?? new Set();
        const tries = c.self ? (u.hit.size || came.size ? ['self'] : []) : [...u.hit.keys()].filter((who) => came.has(who) || !(u.hit.get(who).fainted || (c.status && u.hit.get(who).hadStatus)
          // A flinch shows only on a Pokémon that had yet to move, and not under a sure flinch, sleep or a freeze.
          || (c.flinch && (!flinchesRead || u.hit.get(who).moved || u.hit.get(who).hidden))));
        for (const who of tries) {
          const x = effectShare(c, data, u.user, u.board?.mons.get(who), u.field, u.inGame);
          // One that cannot come is no chance, unless the log says it came.
          if (!x.share && !came.has(who)) continue;
          luck.effects.of += 1;
          luck.effects.expected += c.chance * x.share;
          luck.effects.unknown += x.open || u.chances.open ? 1 : 0;
          if (came.has(who)) { luck.effects.n += 1; u.mon.effects += 1; }
        }
      });
    }
    for (const u of uses) {
      // A move that hits two to five times, its count read, and not cut short by a knock-out. Skill Link is no roll.
      if (u.hits == null || !Array.isArray(u.data?.multihit) || String(u.data.multihit) !== '2,5' || has(u.user, 'skilllink')) continue;
      if (u.hits < HITS_MOST && [...u.hit.values()].some((x) => x.fainted)) continue;
      const x = sides[u.side].luck.other;
      x.of += HITS_MOST; x.n += Math.min(HITS_MOST, u.hits); x.expected += holds(u.user, 'loadeddice') ? HITS_LOADED : HITS_EXPECTED;
      x.unknown += mayBe(u.user, u.inGame, 'skilllink') || mayHold(u.user, u.inGame, 'loadeddice') ? 1 : 0;
    }
    for (const c of contacts) {
      // The attacker must be there to show a status, and have had none.
      if (!c.came && (c.hadStatus || gone.has(c.attacker))) continue;
      const x = effectShare(c, {}, c.holderMon, c.attackerMon, c.field, c.inGame, { ability: true });
      if (!x.share && !c.came) continue;
      rolled(c.side, 'effects', c.chance * x.share, c.came, x.open || !!c.doubt);
      if (c.came) c.holder.effects += 1;
    }
    uses = [];
    contacts = [];
    lastLoss = new Map();
  };
  const cameTo = (u, i, who) => { if (!u.came.has(i)) u.came.set(i, new Set()); u.came.get(i).add(who); };

  for (const e of events) {
    if (e.type === 'lead' && e.species) mon(e.side, e.species).lead = true;
    if (e.type === 'switch' && e.in) mon(e.side, e.in);
    if (e.type === 'switch') for (const name of [e.in, e.out]) if (name) leaves(`${e.side}:${plain(name)}`);
    if (e.type === 'switch' && e.in && seenTurn) acted.add(`${e.side}:${plain(e.in)}`); // it came in this turn: it does not move, so it cannot flinch
    if (e.type === 'field' && ['weather', 'terrain', 'gravity'].includes(e.what)) live[e.what] = e.on ? e.value ?? true : '';
    if (e.type === 'turn') {
      for (const side of SIDES) for (const slot of SLOTS) {
        const a = e.active?.[side]?.[slot];
        if (!a?.species) continue;
        const key = `${side}:${plain(a.species)}`, m = mon(side, a.species);
        // A status it did not have at the last choose screen: the side effect of a hit it took this turn.
        if (a.status && a.status !== status.get(key)) {
          let told = false;
          for (const u of uses) {
            const i = u.side === side || !u.hit.has(key) ? -1 : u.chances.findIndex((c, n) => !c.self && c.status && (c.status === 'any' || c.status.includes(a.status)) && !u.came.get(n)?.has(key));
            if (i >= 0) { cameTo(u, i, key); told = true; break; }
          }
          // Or what an ability it touched gave it.
          const touched = told ? null : contacts.find((c) => c.attacker === key && !c.came && c.status.includes(a.status === 'tox' ? 'psn' : a.status));
          if (touched) touched.came = true;
        }
        status.set(key, a.status ?? null);
        if (a.status !== 'slp') asleep.delete(key); else if (!asleep.has(key)) asleep.set(key, { n: 0, at: null, rest: false });
        if (a.status !== 'frz') frozen.delete(key); else if (!frozen.has(key)) frozen.set(key, 0);
        m.turns += 1;
        if (!seenTurn) m.lead = true;
      }
      settle();
      seenTurn = true;
      live = {};
      turnsSeen += 1;
      acted = new Set(); gone = new Set(); confused = new Set();
    }
    if (e.type === 'move' && e.species) {
      const m = mon(e.side, e.species), data = moveOf(e.move);
      let rec = m.moves.find((x) => x.move === e.move);
      if (!rec) m.moves.push(rec = { move: e.move, status: data?.category === 'Status', used: 0, missed: 0, crits: 0, hits: 0, read: 0, damage: 0, kos: 0 });
      rec.used += 1;
      const key = `${e.side}:${m.species}`, board = seen(e), user = board?.mons.get(key), inGame = board?.inGame ?? (() => true);
      for (const [k, x] of board?.mons ?? []) known.set(k, x);
      inGameNow = inGame;
      // It moved: what could have kept it from moving did not.
      acts(e.side, key);
      if (status.get(key) === 'par') rolled(e.side, 'cant', PARALYSED, false);
      const sleep = asleep.get(key);
      // Sleep Talk and Snore are used asleep, after the game said so: no waking.
      if (sleep && !(data?.sleepUsable && sleep.at === turnsSeen)) {
        const bird = has(user, 'earlybird');
        if (!sleep.rest && sleep.n === (bird ? 0 : 1)) rolled(e.side, 'cant', SLEEPS_ON, false, mayBe(user, inGame, 'earlybird'));
        asleep.delete(key);
      }
      if (data?.id === 'rest') asleep.set(key, { n: 0, at: null, rest: true });
      if (frozen.has(key)) {
        // A move that thaws its user is no roll, and neither is the third turn.
        if (!data?.flags?.defrost && frozen.get(key) < 2) rolled(e.side, 'cant', STAYS_FROZEN, false);
        frozen.delete(key);
      }
      // A Protect-like move straight after one that worked is a roll, once a `roll` line says how it went.
      if (data?.stallingMove) {
        const last = stalls.get(key), streak = last?.turn === turnsSeen - 1 ? last.streak : last?.turn === turnsSeen ? last.before : 0;
        stalls.set(key, { turn: turnsSeen, streak: streak + 1, before: streak });
      } else stalls.delete(key);
      const field = { ...board?.field, ...live };
      // Cloud Nine on the field: the weather does nothing.
      if ([...board?.mons.values() ?? []].some((x) => has(x, 'cloudnine', 'airlock'))) field.weather = '';
      const keyAt = (place) => board?.places.get(place);
      // A target behind its Protect, or out of reach, cannot be missed: it is no chance, and no miss.
      const out = (place) => { const k = keyAt(place); return !!k && (away.has(k) || uses.some((x) => x.key === k && shields(x.data))); };
      const aims = (SPREAD.has(data?.target) ? e.targets ?? [] : (e.targets ?? []).slice(0, 1)), open = (aims.length ? aims : [null]).filter((place) => !out(place));
      const missed = !!e.missed && (e.missed.length ? e.missed.some((place) => !out(place)) : open.length > 0);
      if (missed) { rec.missed += 1; m.missed += 1; }
      let miss = null;
      if ((typeof data?.accuracy === 'number' && open.length) || missed) {
        const hold = locked.get(key);
        const each = typeof data?.accuracy === 'number' ? open.map((place) => hitChance(data, user, board?.mons.get(keyAt(place)), field, inGame,
          { locked: !!hold && !!keyAt(place) && hold.on === keyAt(place) && turnsSeen <= hold.until, after: !!place && uses.some((x) => x.key === keyAt(place)) })) : [];
        miss = { n: missed ? 1 : 0, of: 1, expected: 1 - each.reduce((p, x) => p * x.p, 1), unknown: each.some((x) => x.open) ? 1 : 0 };
      }
      // It goes up or under, out of reach until it moves again; the move after that is the strike.
      if (!away.delete(key) && goesAway(data)) away.add(key);
      uses.push({ e, side: e.side, key, mon: m, rec, data, board, field, user, inGame, miss, raised: raised.get(key) ?? 0, damaging: data?.category !== 'Status', chances: chancesOf(data, user, inGame), hit: new Map(), came: new Map(), hitLines: 0, critLines: 0, crit: { expected: 0, unknown: 0 } });
      // What the move leaves for later ones: a Lock-On holds for its user's next move, this turn or the next.
      if (LOCKS_ON.has(data?.id) && keyAt(e.targets?.[0])) locked.set(key, { on: keyAt(e.targets[0]), until: turnsSeen + 1 }); else locked.delete(key);
      if (data?.id === 'focusenergy' && !raised.has(key)) raised.set(key, 2);
      if (data?.id === 'dragoncheer') {
        const ally = keyAt(e.targets?.[0]) ?? [...board?.mons.keys() ?? []].find((k) => k !== key && k.startsWith(`${e.side}:`));
        if (ally && !raised.has(ally)) raised.set(ally, board.mons.get(ally)?.types.includes('Dragon') ? 2 : 1);
      }
    }
    if (e.type === 'hp' && e.species) {
      const key = `${e.side}:${plain(e.species)}`, amount = lost(e), down = amount != null || e.to === 0;
      if (amount != null) mon(e.side, e.species).taken += amount;
      const hit = e.cause === 'move' && e.effect !== 'immune' && !(typeof e.from === 'number' && typeof e.to === 'number' && e.to >= e.from);
      const u = hit || (e.cause === 'unknown' && down) ? creditOf(e) : null;
      if (u && u.side !== e.side && amount != null) { u.mon.dealt += amount; u.rec.damage += amount; }
      if (u && hit) {
        u.rec.hits += 1; u.hitLines += 1;
        away.delete(u.key); // it struck at once (a Power Herb): it never was out of reach
        if (amount != null) u.rec.read += 1;
        if (e.crit) { u.rec.crits += 1; u.mon.crits += 1; u.critLines += 1; }
        const c = critChance(u.data, u.user, u.board?.mons.get(key), u.inGame, u.raised);
        u.crit.expected += c.p; u.crit.unknown += c.open ? 1 : 0;
        u.hit.set(key, { fainted: e.to === 0, hadStatus: !!status.get(key), moved: acted.has(key) });
        // A Fire move thaws what it hits.
        if (u.data?.type === 'Fire' || u.data?.thawsTarget) frozen.delete(key);
        const holderMon = u.board?.mons.get(key), answers = Object.keys(CONTACT).find((id) => has(holderMon, id));
        if (answers && u.side !== e.side && touches(u.data, u.user)) {
          // Spores do nothing to a Grass type, or through Overcoat or Safety Goggles.
          const spores = answers === 'effectspore', safe = spores && (u.user?.types.includes('Grass') || has(u.user, 'overcoat') || holds(u.user, 'safetygoggles'));
          if (!safe) contacts.push({ side: e.side, holder: mon(e.side, e.species), holderMon, attacker: u.key, attackerMon: u.user, field: u.field, inGame: u.inGame, hadStatus: !!status.get(u.key), came: false,
            self: false, status: CONTACT[answers].map(([st]) => st), weights: Object.fromEntries(CONTACT[answers]), chance: CONTACT[answers].reduce((n, [, p]) => n + p, 0),
            ...(spores && (mayBe(u.user, u.inGame, 'overcoat') || mayHold(u.user, u.inGame, 'safetygoggles')) ? { doubt: true } : {}) });
        }
      }
      // A confused Pokémon hit itself: the roll the game just showed came.
      if (e.cause === 'confusion' && confused.delete(key)) sides[e.side].luck.cant.n += 1;
      if (down) lastLoss.set(key, u);
    }
    if (e.type === 'faint' && e.species) {
      const key = `${e.side}:${plain(e.species)}`, m = mon(e.side, e.species);
      leaves(key); gone.add(key); asleep.delete(key); frozen.delete(key);
      if (m.fainted) continue;
      m.fainted = true;
      const u = lastLoss.has(key) ? lastLoss.get(key) : creditOf(e);
      // A hit took it down with a Focus Band on: its one chance in ten did not come.
      if (u && u.side !== e.side && carries(bands, key, 'focusband')) rolled(e.side, 'other', FOCUS_BAND, false);
      if (u && u.side !== e.side) { u.mon.kos += 1; u.rec.kos += 1; }
      if (u?.hit.has(key)) u.hit.get(key).fainted = true;
    }
    if (e.type === 'stat' && e.species && e.stages && uses.length) {
      // A stat change belongs to the move before it: the side effect of that move when it is one it can have.
      const u = uses.at(-1), key = `${e.side}:${plain(e.species)}`, own = e.side === u.side && plain(e.species) === u.mon.species;
      u.chances.forEach((c, i) => {
        if (!c.boosts || c.self !== own || !Object.entries(c.boosts).some(([k, v]) => Math.sign(e.stages[k] ?? 0) === Math.sign(v))) return;
        if (!c.self && !u.hit.has(key)) u.hit.set(key, { fainted: false, hadStatus: !!status.get(key) });
        cameTo(u, i, c.self ? 'self' : key);
      });
    }
    if (e.type === 'cant' && e.species) {
      const key = `${e.side}:${plain(e.species)}`, m = known.get(key);
      mon(e.side, e.species);
      if (e.reason === 'flinch') {
        // The side effect of a move that hit it this turn; under a sure flinch (Fake Out) no other can be told.
        const from = uses.filter((u) => u.key !== key && (u.hit.has(key) || u.e.targets?.includes(`${e.side}.${e.slot}`)));
        const sure = from.some((u) => sureFlinch(u.data));
        const u = sure ? null : from.find((x) => x.chances.some((c, i) => c.flinch && !x.came.get(i)?.has(key)) && !x.hit.get(key)?.moved);
        if (u) {
          if (!u.hit.has(key)) u.hit.set(key, { fainted: false, hadStatus: !!status.get(key), moved: false });
          cameTo(u, u.chances.findIndex((c, i) => c.flinch && !u.came.get(i)?.has(key)), key);
        }
        if (sure) for (const x of uses) if (x.hit.has(key)) x.hit.get(key).hidden = true;
      }
      // Asleep or frozen, the game never gets to say it flinched.
      if (e.reason === 'slp' || e.reason === 'frz') for (const x of uses) if (x.hit.has(key)) x.hit.get(key).hidden = true;
      if (e.reason === 'par') rolled(e.side, 'cant', PARALYSED, true);
      if (e.reason === 'slp') {
        const sleep = asleep.get(key) ?? { n: 0, at: null, rest: false };
        if (!sleep.rest && sleep.n === (has(m, 'earlybird') ? 0 : 1)) rolled(e.side, 'cant', SLEEPS_ON, true, !!m && mayBe(m, inGameNow, 'earlybird'));
        asleep.set(key, { ...sleep, n: sleep.n + 1, at: turnsSeen });
      }
      if (e.reason === 'frz') {
        const n = frozen.get(key) ?? 0;
        if (n < 2) rolled(e.side, 'cant', STAYS_FROZEN, true);
        frozen.set(key, n + 1);
      }
      acts(e.side, key);
    }
    if (e.type === 'roll' && e.species) {
      const key = `${e.side}:${plain(e.species)}`;
      if (e.what === 'confusion') { rolled(e.side, 'cant', HITS_ITSELF, false); confused.add(key); }
      if (e.what === 'hits' && typeof e.n === 'number') { const u = uses.findLast((x) => x.key === key); if (u) u.hits = e.n; }
      if (e.what === 'item' && e.item === 'Quick Claw') sides[e.side].luck.other.n += 1;
      if (e.what === 'item' && e.item === 'Focus Band') rolled(e.side, 'other', FOCUS_BAND, true);
      if (e.what === 'protect') {
        const run = stalls.get(key);
        if (run?.turn === turnsSeen && run.before > 0) rolled(e.side, 'other', Math.max(1 / 729, 1 / 3 ** run.before), !e.failed);
        if (e.failed) stalls.delete(key);
      }
    }
  }
  settle();

  for (const side of SIDES) {
    const s = sides[side];
    for (const m of s.pokemon) { m.dealt = round(m.dealt); m.taken = round(m.taken); for (const r of m.moves) r.damage = round(r.damage); }
    s.fainted = s.pokemon.filter((m) => m.fainted).length;
    s.left = Math.max(0, BROUGHT - s.fainted);
    s.dealt = round(s.pokemon.reduce((n, m) => n + m.dealt, 0));
    s.taken = round(s.pokemon.reduce((n, m) => n + m.taken, 0));
  }
  for (const side of SIDES) sides[side].kos = sides[side === 'you' ? 'opp' : 'you'].fainted;
  return { turns: events.filter((e) => e.type === 'turn').length, sides };
}

// 'good' or 'bad' where a count is a whole event or more away from what was expected, else ''. More is the lucky
// way for critical hits and side effects; for missed moves, fewer is. No miss at all is never marked lucky: a log
// written before moves were marked as missed has none either, and cannot be told from a lucky one.
// `marked`: the count comes from lines a log has only since they were written (`cant`, `roll`); none counted says nothing.
export function luckTone(n, expected, moreIsLucky = true, marked = false) {
  if (Math.abs(n - expected) < 1 || ((!moreIsLucky || marked) && n === 0)) return '';
  return (n > expected) === moreIsLucky ? 'good' : 'bad';
}

// The rows of the list of battles (gameRows) that are games, each with its numbers (`stats`, as the server gives
// them: import id -> one gameStats a game). A game the numbers do not cover is left out.
export const withStats = (rows, stats) => rows.flatMap((r) => (r.plain || !stats?.[r.id]?.[r.game] ? [] : [{ ...r, stats: stats[r.id][r.game] }]));
// One game of them, by its import and its place in it; null when there is none.
export const battleOf = (games, id, game) => games.find((g) => g.id === id && g.game === game) ?? null;

const pctOf = (won, lost) => (won + lost ? Math.round(100 * won / (won + lost)) : null);
function record(games) {
  const won = games.filter((g) => g.result === 'won').length, lost = games.filter((g) => g.result === 'lost').length;
  return { games: games.length, won, lost, other: games.length - won - lost, wonPct: pctOf(won, lost) };
}
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const byName = (a, b) => a.species.localeCompare(b.species);

// Your Pokémon over some games: how often each was picked, and what it did in them.
function yourPokemon(games) {
  const all = [];
  for (const g of games) {
    for (const m of g.stats.sides.you.pokemon) {
      let p = all.find((x) => same(x.species, m.species));
      if (!p) all.push(p = { species: m.species, played: games.map(() => null), picked: 0, led: 0, won: 0, lost: 0, other: 0, dealtSum: 0, takenSum: 0, turnsSum: 0, kos: 0, fainted: 0, crits: 0, missed: 0, effects: 0, moves: [] });
      p.picked += 1;
      p.played[games.indexOf(g)] = g.result;
      p.led += m.lead ? 1 : 0;
      p[g.result === 'won' ? 'won' : g.result === 'lost' ? 'lost' : 'other'] += 1;
      p.dealtSum += m.dealt; p.takenSum += m.taken; p.turnsSum += m.turns;
      p.kos += m.kos; p.fainted += m.fainted ? 1 : 0; p.crits += m.crits; p.missed += m.missed; p.effects += m.effects;
      for (const r of m.moves) {
        let mv = p.moves.find((x) => x.move === r.move);
        if (!mv) p.moves.push(mv = { species: p.species, move: r.move, status: r.status, used: 0, missed: 0, crits: 0, read: 0, damage: 0, kos: 0 });
        for (const k of ['used', 'missed', 'crits', 'read', 'damage', 'kos']) mv[k] += r[k];
      }
    }
  }
  return all;
}

// Page 1, every game: { games, won, lost, other, wonPct, kos: { you, opp }, dealtPerGame, turnsPerGame,
// luck: { you, opp }, teams, leaders }. A team is { key, name, six, games, won, lost, other, wonPct, kos, last };
// the games whose team was not read are one more, last, with key '' and no name. The leaders are your Pokémon, three
// each: { kos, damage (a game it was picked in), picked }, each { species, n }.
export function allTotals(games) {
  const teams = new Map();
  for (const g of games) {
    const key = g.you.teamKey ?? '';
    if (!teams.has(key)) teams.set(key, { key, name: key ? g.you.team.slice(0, 2).map(plain).join(' ') : null, six: key ? g.you.team.map(plain) : [], of: [] });
    teams.get(key).of.push(g);
  }
  const kos = (list) => ({ you: sum(list, (g) => g.stats.sides.you.kos), opp: sum(list, (g) => g.stats.sides.opp.kos) });
  const mons = yourPokemon(games), top = (list) => list.slice(0, 3);
  return {
    ...record(games), kos: kos(games),
    dealtPerGame: games.length ? Math.round(sum(games, (g) => g.stats.sides.you.dealt) / games.length) : null,
    turnsPerGame: games.length ? round(sum(games, (g) => g.stats.turns) / games.length) : null,
    luck: { you: games.reduce((l, g) => addLuck(l, g.stats.sides.you.luck), newLuck()), opp: games.reduce((l, g) => addLuck(l, g.stats.sides.opp.luck), newLuck()) },
    teams: [...teams.values()].map(({ of, ...team }) => ({ ...team, ...record(of), kos: kos(of), last: of.map((g) => String(g.at ?? '')).sort().at(-1) }))
      .sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || b.games - a.games || String(b.last).localeCompare(String(a.last))),
    leaders: {
      kos: top(mons.filter((m) => m.kos).sort((a, b) => b.kos - a.kos || byName(a, b)).map((m) => ({ species: m.species, n: m.kos }))),
      damage: top(mons.map((m) => ({ species: m.species, n: Math.round(m.dealtSum / m.picked), games: m.picked })).filter((m) => m.n).sort((a, b) => b.n - a.n || byName(a, b))),
      picked: top(mons.sort((a, b) => b.picked - a.picked || byName(a, b)).map((m) => ({ species: m.species, n: m.picked }))),
    },
  };
}

// Page 2, the games of one team (or those with no team read): { games, won, lost, other, wonPct, pokemon, moves, rows }.
// A Pokémon: { species, played (a result for each game as given, null where it was not picked), picked, led, won,
// lost, other, dealt, taken, turns (each a game it was picked in; null when it never was), kos, fainted (games it
// fainted in), crits, missed, effects }, most picked first, then the rest of the six. A move: { species, move, status, used, missed, crits, perHit (null with no hit read), kos }. A row is
// a game, newest first: { id, game, result, opp, at, turns, picked, dealt, kos, fainted }.
export function teamTotals(games) {
  const mons = yourPokemon(games);
  for (const name of games[0]?.you.team ?? []) if (!mons.some((m) => same(m.species, plain(name)))) mons.push({ species: plain(name), played: games.map(() => null), picked: 0, led: 0, won: 0, lost: 0, other: 0, kos: 0, fainted: 0, crits: 0, missed: 0, effects: 0, moves: [] });
  mons.sort((a, b) => b.picked - a.picked || byName(a, b));
  const per = (m, total) => (m.picked ? round(total / m.picked) : null);
  return {
    ...record(games),
    pokemon: mons.map(({ moves, dealtSum, takenSum, turnsSum, ...m }) => ({ ...m, dealt: per(m, dealtSum), taken: per(m, takenSum), turns: per(m, turnsSum) })),
    moves: mons.flatMap((m) => [...m.moves].sort((a, b) => b.used - a.used || a.move.localeCompare(b.move))
      .map(({ read, damage, ...mv }) => ({ ...mv, perHit: read ? Math.round(damage / read) : null }))),
    rows: games.map((g) => ({ id: g.id, game: g.game, result: g.result, opp: g.opp.player, at: g.at, turns: g.stats.turns,
      picked: g.you.six.filter((m) => m.picked).map((m) => m.species), dealt: Math.round(g.stats.sides.you.dealt), kos: g.stats.sides.you.kos, fainted: g.stats.sides.you.fainted })),
  };
}
