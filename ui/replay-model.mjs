// Rebuilds a battle from a turn log (docs/design.md "Turn log format") so it can be replayed step by step.
// Pure functions with no Node or browser dependencies: the Replay page and the tests import the same file.
//
//   splitGames(events)  -> [{ match, events, first }]    one entry per `match` event; `first` is the line of
//                                                        the game's first event in the whole log
//   isPlaying(events), liveVersion(games)               of a capture still running: whether its newest game goes on, and
//                                                        what stays the same until a turn of it has ended
//   buildReplay(events) -> { match, steps, turns: [{ index, n }], result } for ONE game's events
//   gameSummary(replay) -> { result, turns, seen: { you: [{ species, fainted }], opp: […] } }
//
// A step is one turn-log event plus the state of the field after it:
//   { index, turn, turnIndex, event, focus, state }            turnIndex counts `turn` events (0 = before the first), so a
//                                                             turn number that repeats in one game stays two turns
//   state.active[side][slot] = { species, shownAs (a disguised Zoroark: the Pokémon the game shows), hp, hpUnread, status, fainted, mega, stages, item, ability } or null
//   state.bench[side]        = [{ species, fainted, hp, hpUnread }]   Pokémon seen on that side that are not on the field
//   state.conditions        = { field: [c…], you: [c…], opp: [c…] }   what is on: the whole field's (weather, terrain, Trick Room,
//                             Gravity) and each side's (screens, Tailwind). c = { what, value, left, more, fresh }: `left` the
//                             turns it still has counting this one (null when the log does not say since when), `more`
//                             when it may last longer (who set it may hold the item that lengthens it), `fresh` at the step
//                             it started
//   focus = { actor: 'opp.right' | null, targets: ['you.left', …], move, effect, crit }   what to highlight
// The model holds no wording: ui/replay-text.mjs turns a step into words.
//
// What the log does not hold stays unknown instead of being guessed: an `hp` event whose `to` is null leaves
// the last known value in place and sets hpUnread until the next reading (usually the next choose screen).

const SIDES = ['you', 'opp'];
const SLOTS = ['left', 'right'];
const clone = (x) => JSON.parse(JSON.stringify(x));
const baseOf = (species) => String(species ?? '').replace(/-Mega(-[XYZ])?$/, '');

export const isPlaying = (events) => !events.some((e) => e.type === 'end');
export function liveVersion(games) {
  const events = games.at(-1)?.events ?? [], turns = events.filter((e) => e.type === 'turn').length;
  return `${games.length} ${turns && isPlaying(events) ? `turn ${turns}` : events.length}`;
}

export function splitGames(events) {
  const games = [];
  events.forEach((e, i) => {
    if (e.type === 'match') games.push({ match: e, events: [], first: i + 1 });
    else if (games.length) games.at(-1).events.push(e);
    else games.push({ match: null, events: [e], first: i }); // a log with no match line: keep its events as one game
  });
  return games;
}

const REF = /^(you|opp)\.(left|right)$/;

// How many turns a condition lasts counting the turn it starts in, and the held item that makes it 8.
const LASTS = { weather: 5, terrain: 5, trickRoom: 5, gravity: 5, screen: 5, tailwind: 4 };
const LONG = 8;
const LENGTHENS = { rain: 'Damp Rock', sun: 'Heat Rock', sand: 'Smooth Rock', snow: 'Icy Rock', terrain: 'Terrain Extender', screen: 'Light Clay' };
// The items a team paste names, by species: "Nickname (Species) (M) @ Item".
function heldIn(paste) {
  const held = new Map();
  for (const line of String(paste ?? '').split('\n')) {
    const m = line.match(/^(.+?)\s*@\s*(.+?)\s*$/);
    if (!m) continue;
    const head = m[1].replace(/\s*\((?:M|F)\)\s*$/, ''), inner = head.match(/\(([^()]+)\)\s*$/);
    held.set(baseOf((inner ? inner[1] : head).trim()), m[2]);
  }
  return held;
}

// One record per Pokémon per side, keyed by base species, for the whole game. The field is two slots that
// point at records and the bench is every record that has been on the field and is not in a slot now, so a
// Pokémon cannot be shown twice and what is known about it (HP, unread flag, status, item, ability, Mega
// form) stays with it while it is off the field.
// Whom a line's `shownAs` is about: the Pokémon it names, and on a switch the Zoroark of the two (the one coming in,
// or the one leaving still disguised).
const isZoroark = (name) => /^Zoroark\b/.test(String(name ?? ''));
export function disguisedName(e) {
  if (!e?.shownAs) return null;
  if (e.type !== 'switch') return e.species ?? null;
  return isZoroark(e.in) ? e.in : isZoroark(e.out) ? e.out : null;
}
const newRecord = (species) => ({ species, shownAs: null, hp: null, hpUnread: false, status: null, fainted: false, mega: /-Mega/.test(species), stages: {}, item: null, ability: null, seen: false });

export function buildReplay(events, match = null) {
  const fresh = !match?.partial; // in a game seen from its start, a Pokémon's first appearance is at full HP
  const roster = { you: new Map(), opp: new Map() }; // base species -> record
  const slots = { you: { left: null, right: null }, opp: { left: null, right: null } }; // -> base species
  let turn = 0, field = {};
  // Since when each condition is on and who set it, from the log's `field` lines: 'weather', 'tailwind.you',
  // 'screen.opp.Reflect' -> { turn, by, value, at, loose }. A condition a choose screen names without such a line has
  // none. `loose`: it started after the turn's last move and no move set it (an ability of a Pokémon sent in for a
  // fainted one), so its first turn may be the next one and the count is a least.
  let since = {};
  let lastMoveAt = -1; // the step of the last move
  // What a person corrected by hand stands over the following choose screens, which hold what the reader kept:
  // key -> the hand-made line, until the reader's next line about the same condition, or until it has run out.
  const byHand = {};
  const sheet = { you: heldIn(match?.yourTeam), opp: heldIn(match?.oppSheet) };
  const keyOf = (e) => [e.what, ...(e.what === 'tailwind' || e.what === 'screen' ? [e.side] : []), ...(e.what === 'screen' ? [e.value] : [])].join('.');
  // The turns a condition still has, counting this one, from its start: { left, more }. Left is null once it has
  // outlasted what it can be counted for: the log does not say why it is still on (the lengthening item, or an end and
  // a new start that were not read), so nothing is made up.
  const remaining = (what, value, s) => {
    const passed = Math.max(1, turn) - s.turn, item = LENGTHENS[value] ?? LENGTHENS[what];
    // What the setter holds: shown in battle or on a team sheet. One that Mega Evolved holds its stone.
    const r = s.by ? roster[s.by.side]?.get(baseOf(s.by.species)) : null;
    const holds = s.by ? r?.item ?? sheet[s.by.side]?.get(baseOf(s.by.species)) ?? (r?.mega ? 'Mega Stone' : null) : null;
    const left = (item && holds === item ? LONG : LASTS[what]) - passed;
    return left > 0 ? { left, more: !!s.loose || (!!item && !holds) } : { left: null, more: false };
  };
  const condition = (what, value, side, at) => {
    const key = keyOf({ what, value, side }), s = since[key], out = { what, value: value ?? null, left: null, more: false, fresh: at === key };
    // What the game's own counter said on the choose screen stands, until the condition is set anew.
    if (what === 'weather' && field.weatherTurns != null) return { ...out, left: field.weatherTurns };
    if (what === 'trickRoom' && field.trickRoomTurns != null) return { ...out, left: field.trickRoomTurns };
    return s ? { ...out, ...remaining(what, value, s) } : out;
  };
  const conditions = (at) => ({
    field: [field.weather ? condition('weather', field.weather, null, at) : null, field.terrain ? condition('terrain', field.terrain, null, at) : null,
      field.trickRoom ? condition('trickRoom', null, null, at) : null, field.gravity ? condition('gravity', null, null, at) : null].filter(Boolean),
    ...Object.fromEntries(SIDES.map((side) => [side, [...(field.screens?.[side] ?? []).map((x) => condition('screen', x, side, at)), field.tailwind?.[side] ? condition('tailwind', null, side, at) : null].filter(Boolean)])),
  });
  // Sets one condition on or off in the field. False for a line that names none the model knows.
  const put = (e, on) => {
    field = clone(field);
    if (e.what === 'weather' && e.value) { delete field.weatherTurns; if (on) field.weather = e.value; else delete field.weather; }
    else if (e.what === 'terrain' && e.value) { if (on) field.terrain = e.value; else delete field.terrain; }
    else if (e.what === 'trickRoom' || e.what === 'gravity') { if (e.what === 'trickRoom') delete field.trickRoomTurns; if (on) field[e.what] = true; else delete field[e.what]; }
    else if (e.what === 'tailwind' && SIDES.includes(e.side)) { field.tailwind = { ...field.tailwind, [e.side]: on }; if (!on) delete field.tailwind[e.side]; }
    else if (e.what === 'screen' && SIDES.includes(e.side) && e.value) {
      const set = new Set(field.screens?.[e.side] ?? []);
      if (on) set.add(e.value); else set.delete(e.value);
      field.screens = { ...field.screens, [e.side]: [...set] };
    } else return false;
    return true;
  };
  // A `field` line: one condition starts or ends, during a turn.
  const applyField = (e, at) => {
    const key = keyOf(e), on = !!e.on;
    if (!put(e, on)) return null;
    if (on && !e.late) since[key] = { turn: Math.max(1, turn), set: turn, by: e.by ?? null, value: e.value ?? null, at, loose: false }; else delete since[key];
    if (e.src === 'manual') byHand[key] = e; else delete byHand[key];
    return on ? key : null;
  };
  // A choose screen says what is on. What a person set by hand stands over it; what it no longer names, or names as
  // another, has no start any more.
  const afterTurnLine = (turnBefore) => {
    // Only weather and terrain are set by abilities.
    for (const [key, s] of Object.entries(since)) if (turnBefore > 0 && s.set === turnBefore && /^(weather|terrain)$/.test(key) && !s.by?.move && lastMoveAt < s.at) s.loose = true;
    for (const [key, e] of Object.entries(byHand)) {
      if (e.on && !(since[key] && remaining(e.what, e.value, since[key]).left)) { delete byHand[key]; delete since[key]; continue; }
      put(e, !!e.on);
    }
    const on = new Set([field.weather && 'weather', field.terrain && 'terrain', field.trickRoom && 'trickRoom', field.gravity && 'gravity',
      ...SIDES.flatMap((side) => [field.tailwind?.[side] && `tailwind.${side}`, ...(field.screens?.[side] ?? []).map((x) => `screen.${side}.${x}`)])].filter(Boolean));
    since = Object.fromEntries(Object.entries(since).filter(([key, s]) => on.has(key) && (key !== 'weather' || s.value === field.weather) && (key !== 'terrain' || s.value === field.terrain)));
  };
  const steps = [];
  const turns = [{ index: 0, n: 0 }]; // one entry per `turn` event, plus the stretch before the first one
  let lastMove = null; // the move whose damage the following hp events belong to
  let result = null;

  const record = (side, species) => {
    const key = baseOf(species);
    if (!roster[side].has(key)) roster[side].set(key, newRecord(species));
    return roster[side].get(key);
  };
  const at = (side, slot) => (slots[side][slot] ? roster[side].get(slots[side][slot]) : null);
  const slotHolding = (side, species) => SLOTS.find((x) => slots[side][x] === baseOf(species)) ?? null;
  const vacate = (side, slot) => { const r = at(side, slot); if (r) r.stages = {}; slots[side][slot] = null; };
  // Puts a Pokémon in a slot. One already on the field moves there (keeping its stages); one coming from
  // off the field replaces whoever stood there.
  const place = (side, slot, species) => {
    const r = record(side, species);
    const from = slotHolding(side, species);
    if (from === slot) return r;
    if (slots[side][slot]) vacate(side, slot);
    if (from) slots[side][from] = null; else r.stages = {};
    slots[side][slot] = baseOf(species);
    r.seen = true;
    return r;
  };
  // HP is a percentage for the opponent, and for your side too on sources that show it that way.
  const inPct = (side) => side === 'opp' || SLOTS.some((x) => at(side, x)?.hp?.pct != null);
  // A Pokémon entering from off the field, as a switch (or an event the reader's switch was missed for) says.
  const enter = (side, slot, species, { firstAtFull = false } = {}) => {
    const known = roster[side].get(baseOf(species));
    const first = !known?.seen;
    const pct = inPct(side);
    const r = place(side, slot, species);
    if (first && firstAtFull && fresh && pct && r.hp == null) r.hp = { pct: 100 };
    // The model had it fainted, the log sends it out: the log wins, and its HP is unknown again.
    if (r.fainted) Object.assign(r, { fainted: false, hp: null, hpUnread: false, status: null });
    return r;
  };
  // The slot of the Pokémon an event is about. The log wins over the model: when the event names a slot that
  // holds another Pokémon (a switch the reader missed), the named Pokémon is put there. With no usable slot
  // and the Pokémon not on the field, the event changes nothing.
  const slotOf = (e) => {
    if (!SIDES.includes(e.side)) return null;
    const named = SLOTS.includes(e.slot) ? e.slot : null;
    if (!e.species) return named;
    if (named && slots[e.side][named] === baseOf(e.species)) return named;
    const found = slotHolding(e.side, e.species);
    if (found) return found;
    if (!named) return null;
    enter(e.side, named, e.species);
    return named;
  };
  // What a choose screen shows is read fresh: it replaces HP and status, and names who is on the field.
  const applyTurn = (e) => {
    for (const side of SIDES) {
      const shown = SLOTS.map((slot) => [slot, e.active?.[side]?.[slot]]).filter(([, m]) => m?.species);
      const staying = new Set(shown.map(([, m]) => baseOf(m.species)));
      for (const slot of SLOTS) if (slots[side][slot] && !staying.has(slots[side][slot])) vacate(side, slot);
      // Clear first, then place, so two Pokémon that swapped slots don't push each other off the field.
      const wasActive = new Set(SLOTS.map((x) => slots[side][x]).filter(Boolean));
      for (const slot of SLOTS) slots[side][slot] = null;
      for (const [slot, m] of shown) {
        const r = record(side, m.species);
        if (!wasActive.has(baseOf(m.species))) r.stages = {};
        // A choose screen names the base species with mega: true; keep the form the Mega Evolution gave.
        if (/-Mega/.test(m.species)) r.species = m.species;
        else if (!m.mega) r.species = m.species;
        r.shownAs = m.shownAs ?? null;
        Object.assign(r, { hp: m.hp ?? null, hpUnread: false, status: m.status ?? null, fainted: false, mega: !!m.mega || /-Mega/.test(r.species), seen: true });
        slots[side][slot] = baseOf(m.species);
      }
    }
  };
  const view = (r) => { const { seen, ...mon } = r; return clone(mon); };
  const snapshot = (startedHere) => ({
    turn,
    field: clone(field),
    conditions: conditions(startedHere),
    active: Object.fromEntries(SIDES.map((side) => [side, Object.fromEntries(SLOTS.map((slot) => [slot, at(side, slot) ? view(at(side, slot)) : null]))])),
    bench: Object.fromEntries(SIDES.map((side) => [side, [...roster[side].entries()]
      .filter(([key, r]) => r.seen && !SLOTS.some((x) => slots[side][x] === key))
      .map(([, r]) => ({ species: r.species, fainted: r.fainted, hp: clone(r.hp), hpUnread: r.hpUnread }))])),
  });

  // Events before the first choose screen (leads, Intimidate) need someone on the field. In a game seen from
  // its start that is the turn 1 line-up; a game that starts mid-recording shows only what its events name.
  const firstTurn = events.find((e) => e.type === 'turn');
  if (firstTurn && fresh) applyTurn(firstTurn);

  for (const e of events) {
    let focus = { actor: null, targets: [], move: null, effect: null, crit: false };
    let started = null; // the condition this step started
    // A Zoroark shown as another Pokémon (`shownAs` on the lines of that stay): its record says so until the
    // disguise breaks or it leaves.
    const disguise = () => {
      if (!SIDES.includes(e.side)) return;
      const name = e.type === 'switch' ? e.in : e.species;
      if (e.type === 'switch' && e.out && roster[e.side].has(baseOf(e.out))) roster[e.side].get(baseOf(e.out)).shownAs = null;
      if (!name || !roster[e.side].has(baseOf(name))) return;
      const r = roster[e.side].get(baseOf(name));
      if (e.type === 'reveal' && e.ability === 'Illusion') r.shownAs = null;
      else if (e.type !== 'reveal') r.shownAs = disguisedName(e) === name ? e.shownAs : null;
    };
    const slot = ['move', 'hp', 'faint', 'mega', 'stat', 'cant', 'roll'].includes(e.type) ? slotOf(e) : null;
    const mon = slot ? at(e.side, slot) : null;
    const ref = slot ? `${e.side}.${slot}` : null;

    if (e.type === 'turn') {
      const turnBefore = turn;
      turn = e.n;
      field = e.field ?? {};
      afterTurnLine(turnBefore);
      turns.push({ index: turns.length, n: e.n });
      applyTurn(e);
      lastMove = null;
    } else if (e.type === 'move') {
      const targets = (Array.isArray(e.targets) ? e.targets : []).filter((t) => typeof t === 'string' && REF.test(t));
      lastMove = { actor: ref, move: e.move, targets };
      lastMoveAt = steps.length;
      focus = { ...focus, actor: ref, targets, move: e.move };
    } else if (e.type === 'hp') {
      if (mon) {
        const set = (v) => (e.unit === 'pct' ? { pct: v } : { cur: v, max: mon.hp?.max ?? null });
        if (e.to != null) { mon.hp = set(e.to); mon.hpUnread = false; }
        else { if (e.from != null) mon.hp = set(e.from); mon.hpUnread = true; }
        if (e.status) mon.status = e.status;
      }
      const byMove = e.cause === 'move' && lastMove;
      focus = { actor: byMove ? lastMove.actor : null, targets: ref ? [ref] : [], move: byMove ? lastMove.move : null, effect: e.effect ?? null, crit: !!e.crit };
    } else if (e.type === 'faint') {
      if (mon) { mon.fainted = true; mon.hpUnread = false; mon.hp = mon.hp?.max != null ? { cur: 0, max: mon.hp.max } : mon.hp?.cur != null ? { cur: 0, max: null } : { pct: 0 }; }
      focus = { ...focus, targets: ref ? [ref] : [] };
    } else if (e.type === 'lead') {
      if (SIDES.includes(e.side) && SLOTS.includes(e.slot) && e.species) {
        if (!slotHolding(e.side, e.species)) enter(e.side, e.slot, e.species, { firstAtFull: true });
        focus = { ...focus, targets: [`${e.side}.${slotHolding(e.side, e.species)}`] };
      }
    } else if (e.type === 'switch') {
      lastMove = null; // what is hurt after a switch was not hit by the move before it
      if (SIDES.includes(e.side) && e.in) {
        const already = slotHolding(e.side, e.in);
        // Where it enters: where the leaving Pokémon stands, else the named slot, else an empty or fainted slot.
        const s = already ?? (e.out ? slotHolding(e.side, e.out) : null) ?? (SLOTS.includes(e.slot) ? e.slot : null)
          ?? SLOTS.find((x) => !slots[e.side][x]) ?? SLOTS.find((x) => at(e.side, x).fainted) ?? null;
        // Already on the field (the reader saw the same send-out twice): nothing to change.
        if (s && !already) enter(e.side, s, e.in, { firstAtFull: true });
        // Still standing in its slot as fainted and sent out again: it is back, with its HP not known.
        else if (already && at(e.side, already).fainted) Object.assign(at(e.side, already), { fainted: false, hp: null, hpUnread: false, status: null });
        if (s) focus = { ...focus, targets: [`${e.side}.${s}`] };
      }
    } else if (e.type === 'mega') {
      if (mon) { mon.species = e.form ?? mon.species; mon.mega = true; }
      focus = { ...focus, targets: ref ? [ref] : [] };
    } else if (e.type === 'reveal') {
      if (SIDES.includes(e.side) && e.species) {
        const r = record(e.side, e.species); // known about it even before it has been on the field
        if (e.item) r.item = e.item;
        if (e.ability) r.ability = e.ability;
        const s = slotHolding(e.side, e.species);
        if (s) focus = { ...focus, targets: [`${e.side}.${s}`] };
      }
    } else if (e.type === 'cant' || e.type === 'roll') {
      focus = { ...focus, targets: ref ? [ref] : [] };
    } else if (e.type === 'stat') {
      if (mon) for (const [k, v] of Object.entries(e.stages ?? {})) mon.stages[k] = Math.max(-6, Math.min(6, (mon.stages[k] ?? 0) + v));
      focus = { ...focus, targets: ref ? [ref] : [] };
    } else if (e.type === 'field') {
      started = applyField(e, steps.length);
      const s = e.by && SIDES.includes(e.by.side) ? slotHolding(e.by.side, e.by.species) : null;
      if (s) focus = { ...focus, actor: `${e.by.side}.${s}` };
    } else if (e.type === 'end') {
      result = { winner: e.winner ?? null, forfeit: !!e.forfeit, draw: !!e.draw };
    }
    if (e.type !== 'turn') disguise();
    const state = snapshot(started);
    steps.push({ index: steps.length, turn, turnIndex: turns.length - 1, event: e, focus, state });
  }
  // The stretch before the first choose screen only counts as a turn when something happened in it.
  const used = new Set(steps.map((s) => s.turnIndex));
  return { match, steps, turns: turns.filter((t) => used.has(t.index)), result };
}

// What a game came to, for the line above the field: its result, how many turns it took, and the Pokémon each side
// showed, in the order they first appeared, each as it stood at the end.
export function gameSummary(replay) {
  const order = { you: [], opp: [] }, last = { you: new Map(), opp: new Map() };
  for (const { state } of replay.steps) {
    for (const side of SIDES) {
      for (const m of [...SLOTS.map((slot) => state.active[side][slot]), ...state.bench[side]]) {
        if (!m) continue;
        const key = baseOf(m.species);
        if (!last[side].has(key)) order[side].push(key);
        last[side].set(key, { species: m.species, fainted: !!m.fainted });
      }
    }
  }
  return { result: replay.result, turns: Math.max(0, ...replay.turns.map((t) => t.n)), seen: Object.fromEntries(SIDES.map((side) => [side, order[side].map((key) => last[side].get(key))])) };
}

export { baseOf };
