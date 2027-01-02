// Corrections to a turn log, made from the Replay page: change a step, delete it, add one, start a new game
// at a step, or join a game with the one before it. Pure functions with no Node or browser dependencies: the
// server applies them and the page builds its forms from FIELDS.
//
// The turn-log format (docs/design.md) does not change. A step that was changed or added carries
// `src: "manual"` and `conf: "sure"`, which the format already has for values a person entered.
//
//   applyEdit(events, edit) -> { events, at }     a new array; `at` is the index of the step to show afterwards
//   edit = { op: 'update', index, fields } | { op: 'delete', index } | { op: 'insert', index, event }
//        | { op: 'split', index } | { op: 'join', index }
// `index` counts every line of the log, `match` lines included.

export class EditError extends Error {}

const SIDES = ['you', 'opp'];
const SLOTS = ['left', 'right'];
const REFS = SIDES.flatMap((side) => SLOTS.map((slot) => `${side}.${slot}`));
const STATS = ['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion'];
const STATUSES = ['slp', 'brn', 'par', 'frz', 'psn', 'tox'];
const CAUSES = ['move', 'weather', 'terrain', 'item', 'ability', 'status', 'hazard', 'recoil', 'heal', 'confusion', 'leech-seed', 'bound', 'curse'];

// What a `field` line may name, by what it is about; Tailwind and screens stand on one side.
const CONDITIONS = { weather: ['rain', 'sun', 'sand', 'snow'], terrain: ['grassy', 'electric', 'psychic', 'misty'], trickRoom: null, gravity: null, tailwind: null, screen: ['Reflect', 'Light Screen', 'Aurora Veil'] };
const SIDED = ['tailwind', 'screen'];

const side = { key: 'side', label: 'Side', kind: 'choice', options: SIDES, required: true };
const slot = { key: 'slot', label: 'Slot', kind: 'choice', options: SLOTS, required: true };
const species = { key: 'species', label: 'Pokémon', kind: 'species', required: true };

// The fields a person can change on each type of step, in the order the form shows them.
// kind: choice (one of options), species / text (a name), number, flag (true or absent), targets, stages, lineup.
export const FIELDS = {
  lead: [side, slot, species],
  turn: [{ key: 'n', label: 'Turn', kind: 'number', min: 1, integer: true, required: true }, { key: 'active', label: 'Line-up', kind: 'lineup', required: true }],
  move: [side, slot, species, { key: 'move', label: 'Move', kind: 'text', required: true }, { key: 'targets', label: 'Targets', kind: 'targets' }],
  hp: [side, slot, species,
    { key: 'unit', label: 'Unit', kind: 'choice', options: ['pct', 'hp'], required: true },
    { key: 'from', label: 'From', kind: 'number', min: 0, nullable: true },
    { key: 'to', label: 'To', kind: 'number', min: 0, nullable: true },
    { key: 'cause', label: 'Cause', kind: 'choice', options: CAUSES },
    { key: 'effect', label: 'Effect', kind: 'choice', options: ['super', 'resisted', 'immune'] },
    { key: 'crit', label: 'Critical hit', kind: 'flag' }],
  faint: [side, slot, species],
  switch: [side, slot, { key: 'out', label: 'Out', kind: 'species' }, { key: 'in', label: 'In', kind: 'species', required: true }],
  mega: [side, slot, species, { key: 'form', label: 'Mega form', kind: 'species', required: true }],
  reveal: [side, species, { key: 'item', label: 'Item', kind: 'text' }, { key: 'ability', label: 'Ability', kind: 'text' }],
  stat: [side, slot, species, { key: 'stages', label: 'Stat changes', kind: 'stages' }],
  cant: [side, slot, species, { key: 'reason', label: 'Reason', kind: 'choice', options: ['flinch', 'par', 'slp', 'frz'], required: true }],
  roll: [side, slot, species, { key: 'what', label: 'What was rolled', kind: 'choice', options: ['confusion', 'hits', 'item', 'protect'], required: true },
    { key: 'n', label: 'Hits', kind: 'number', min: 1, integer: true },
    { key: 'item', label: 'Item', kind: 'text' },
    { key: 'failed', label: 'Failed', kind: 'flag' }],
  field: [{ key: 'what', label: 'Condition', kind: 'choice', options: Object.keys(CONDITIONS), required: true },
    { key: 'value', label: 'Which one', kind: 'choice', options: Object.values(CONDITIONS).flatMap((x) => x ?? []) },
    { key: 'side', label: 'Side', kind: 'choice', options: SIDES },
    { key: 'on', label: 'Starts (off: ends)', kind: 'flag' }],
  end: [{ key: 'winner', label: 'Winner', kind: 'choice', options: SIDES, nullable: true }, { key: 'forfeit', label: 'Forfeit', kind: 'flag' }, { key: 'draw', label: 'Draw', kind: 'flag' }],
};
export const STEP_TYPES = Object.keys(FIELDS);
export const STEP_NAME = { lead: 'Lead sent out', turn: 'Choose screen', move: 'Move', hp: 'HP change', field: 'Weather or field', faint: 'Faint', switch: 'Switch', mega: 'Mega Evolution', reveal: 'Item or ability', stat: 'Stat change', cant: 'Could not move', roll: 'Roll of chance', end: 'Game end' };
export { SIDES, SLOTS, REFS, STATS, STATUSES };

const baseOf = (name) => String(name ?? '').trim().replace(/-Mega(-[XYZ])?$/, '');
const bad = (field, why) => new EditError(`${field.label}: ${why}`);
const isEmpty = (v) => v == null || v === '' || (typeof v === 'string' && !v.trim());

function checkNumber(field, v, max) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(field, 'needs a number.');
  if (field.integer && !Number.isInteger(v)) throw bad(field, 'needs a whole number.');
  if (v < (field.min ?? -Infinity) || v > (max ?? Infinity)) throw bad(field, max != null ? `needs a number from ${field.min ?? 0} to ${max}.` : `needs a number of ${field.min} or more.`);
}

// HP on a choose screen: { pct } or { cur, max }, as the format has it.
function checkHp(field, hp) {
  const ok = hp && typeof hp === 'object' && (
    (Object.keys(hp).length === 1 && typeof hp.pct === 'number' && hp.pct >= 0 && hp.pct <= 100)
    || (Object.keys(hp).length === 2 && Number.isFinite(hp.cur) && Number.isFinite(hp.max) && hp.cur >= 0 && hp.max > 0 && hp.cur <= hp.max));
  if (!ok) throw bad(field, 'HP needs a percentage from 0 to 100, or current and maximum points.');
}

// Checks one field's value against its kind and returns the value to store (undefined removes the field).
function fieldValue(field, v, event) {
  if (field.kind === 'flag') {
    if (v != null && typeof v !== 'boolean') throw bad(field, 'is either on or off.');
    return v ? true : undefined;
  }
  if (isEmpty(v)) {
    if (field.nullable) return null;
    if (field.required) throw bad(field, 'cannot be empty.');
    return undefined;
  }
  switch (field.kind) {
    case 'choice':
      if (!field.options.includes(v)) throw bad(field, `needs one of ${field.options.join(', ')}.`);
      return v;
    case 'species': case 'text':
      if (typeof v !== 'string' || v.length > 60) throw bad(field, 'needs a name.');
      return v.trim();
    case 'number':
      checkNumber(field, v, field.key !== 'n' && event.unit === 'pct' ? 100 : null);
      return v;
    case 'targets':
      if (!Array.isArray(v) || v.some((t) => !REFS.includes(t)) || new Set(v).size !== v.length) throw bad(field, `needs any of ${REFS.join(', ')}.`);
      return v;
    case 'stages':
      if (typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length || Object.entries(v).some(([k, n]) => !STATS.includes(k) || !Number.isInteger(n) || n === 0 || Math.abs(n) > 6)) throw bad(field, 'needs stages from -6 to +6 for Atk, Def, SpA, SpD, Spe, accuracy or evasion.');
      return v;
    case 'lineup': {
      if (typeof v !== 'object' || Array.isArray(v)) throw bad(field, 'needs both sides.');
      const out = {};
      for (const s of SIDES) {
        for (const x of SLOTS) {
          const mon = v[s]?.[x];
          if (mon == null) continue;
          if (typeof mon !== 'object' || typeof mon.species !== 'string' || !mon.species.trim() || mon.species.length > 60) throw bad(field, `${s} ${x} needs a Pokémon name.`);
          if (mon.hp != null) checkHp(field, mon.hp);
          if (mon.status != null && !STATUSES.includes(mon.status)) throw bad(field, `${s} ${x} has a status the log does not know.`);
          if (mon.mega != null && typeof mon.mega !== 'boolean') throw bad(field, `${s} ${x}: Mega is either on or off.`);
          // Anything else the log holds for a Pokémon stays with it, whichever slot it is in now. The Mega
          // flag does too when the correction does not say (the page always says).
          const kept = SLOTS.map((y) => event.active?.[s]?.[y]).find((old) => old && baseOf(old.species) === baseOf(mon.species)) ?? {};
          const next = { ...kept, species: mon.species.trim() };
          for (const k of ['hp', 'status']) { if (mon[k] != null) next[k] = mon[k]; else delete next[k]; }
          if (mon.mega === true) next.mega = true; else if (mon.mega === false) delete next.mega;
          (out[s] ??= {})[x] = next;
        }
      }
      if (!Object.keys(out).length) throw bad(field, 'needs at least one Pokémon on the field.');
      return out;
    }
    default: throw new EditError(`Unknown kind of field: ${field.kind}.`);
  }
}

// Applies `fields` to a step of one type and checks the result as a whole. Only the fields given are touched:
// a value the forms have no choice for (a cause outside the list, a missing slot) stays as the reader wrote it.
function withFields(event, fields, { adding = false } = {}) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields) || (!adding && !Object.keys(fields).length)) throw new EditError('Nothing was changed.');
  const spec = FIELDS[event.type];
  if (!spec) throw new EditError(`A "${event.type}" line cannot be changed here.`);
  for (const key of Object.keys(fields)) if (!spec.some((f) => f.key === key)) throw new EditError(`A ${STEP_NAME[event.type].toLowerCase()} step has no "${key}" to change.`);
  const next = { ...event };
  // The unit decides what From and To may hold, so it is settled first.
  const ordered = [...spec].sort((a, b) => (b.key === 'unit') - (a.key === 'unit'));
  for (const field of ordered) {
    const given = field.key in fields;
    if (!given && !(field.required && !(field.key in next))) continue;
    const value = fieldValue(field, given ? fields[field.key] : undefined, next);
    if (value === undefined) delete next[field.key]; else next[field.key] = value;
  }
  if (next.type === 'hp') for (const key of ['from', 'to']) if (typeof next[key] === 'number') checkNumber(spec.find((f) => f.key === key), next[key], next.unit === 'pct' ? 100 : null);
  if (next.type === 'reveal' && !next.item === !next.ability) throw new EditError('Item or ability: give one of the two.');
  if (next.type === 'field') {
    // The line holds what its condition has and nothing else: a weather has no side, Trick Room no name.
    const values = CONDITIONS[next.what];
    if (values && !values.includes(next.value)) throw bad(spec.find((f) => f.key === 'value'), `needs one of ${values.join(', ')}.`);
    if (!values) delete next.value;
    if (SIDED.includes(next.what) && !SIDES.includes(next.side)) throw bad(spec.find((f) => f.key === 'side'), `needs one of ${SIDES.join(', ')}.`);
    if (!SIDED.includes(next.what)) delete next.side;
    next.on = next.on === true;
    // Who set it and since when no longer follow from a line that was changed.
    delete next.by;
    delete next.late;
  }
  // Its Pokémon corrected, whom the game showed in its place no longer follows from the line.
  if (['species', 'in', 'out'].some((k) => next[k] !== event[k])) delete next.shownAs;
  return { ...next, src: 'manual', conf: 'sure' };
}

// Numbers the games 1, 2, 3 when the log holds more than one; a log with a single game has no number.
function renumber(events) {
  const many = events.filter((e) => e.type === 'match').length > 1;
  let n = 0;
  return events.map((e) => {
    if (e.type !== 'match') return e;
    n += 1;
    const { game, ...rest } = e;
    if (!many) return 'game' in e ? rest : e;
    return game === n ? e : { ...e, game: n };
  });
}

export function applyEdit(events, edit) {
  const { op, index } = edit ?? {};
  if (!['update', 'delete', 'insert', 'split', 'join'].includes(op)) throw new EditError(`Unknown kind of correction: ${String(op)}.`);
  const target = Number.isInteger(index) ? events[index] : undefined;
  if (!target) throw new EditError('There is no step at that place in the log any more.');
  const isStart = target.type === 'match';

  if (op === 'update') {
    if (isStart) throw new EditError('The line that starts a game cannot be changed here.');
    return { events: events.map((e, i) => (i === index ? withFields(e, edit.fields) : e)), at: index };
  }
  if (op === 'delete') {
    if (isStart) throw new EditError('The line that starts a game cannot be deleted. Use "Join with previous game" instead.');
    const out = events.filter((_, i) => i !== index);
    // Show the step before; at the start of a game, the step that took its place, so the page stays in that game.
    const stay = out[index - 1]?.type === 'match' && out[index] && out[index].type !== 'match';
    return { events: out, at: stay ? index : Math.max(0, index - 1) };
  }
  if (op === 'insert') {
    const type = edit.event?.type;
    if (type === 'match') throw new EditError('A game is not added as a step. Use "Start a new game here" instead.');
    if (!FIELDS[type]) throw new EditError(`A step of type "${String(type)}" cannot be added.`);
    const { type: _type, ...fields } = edit.event;
    const base = { type, raw: '' };
    if (typeof target.t === 'number') base.t = target.t;
    const made = withFields(base, fields, { adding: true });
    return { events: [...events.slice(0, index + 1), made, ...events.slice(index + 1)], at: index + 1 };
  }

  // The line that starts the game `index` is in, if the log has one for it.
  let start = index;
  while (start >= 0 && events[start].type !== 'match') start -= 1;
  if (op === 'split') {
    if (isStart || index === start + 1) throw new EditError('A game already starts here.');
    const from = events[start] ?? {};
    const made = { type: 'match', schema: from.schema ?? 1 };
    for (const k of ['source', 'language', 'profile', 'video', 'players', 'nicknames', 'yourTeam', 'oppPreview', 'oppSheet']) if (k in from) made[k] = from[k];
    Object.assign(made, { ...(typeof target.t === 'number' ? { t: target.t } : {}), src: 'manual', conf: 'sure', raw: '' });
    return { events: renumber([...events.slice(0, index), made, ...events.slice(index)]), at: index + 1 };
  }
  // join
  if (start <= 0) throw new EditError('This is the first game, so there is no game before it to join with.');
  return { events: renumber(events.filter((_, i) => i !== start)), at: index - 1 };
}
