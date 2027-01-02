// The editor the Replay page shows in place of a step: change it, delete it, add a step after it, start a
// new game at it, or join its game with the one before. The forms come from FIELDS in ui/log-edit.mjs, the
// same list the server checks a correction against.
import { englishOf, nameOf, t, told } from './i18n.mjs';
import { el, clock } from './shared.js';
import { FIELDS, STEP_TYPES, STEP_NAME, SIDES, SLOTS, REFS, STATS, STATUSES } from './log-edit.mjs';

const OPTION_LABEL = { you: 'Yours', opp: 'Theirs', left: 'Left', right: 'Right', pct: '%', hp: 'Points', super: 'Super effective', resisted: 'Resisted', immune: 'No effect',
  trickRoom: 'Trick Room', gravity: 'Gravity', tailwind: 'Tailwind', screen: 'Screen', rain: 'Rain', sun: 'Harsh sunlight', sand: 'Sandstorm', snow: 'Snow', grassy: 'Grassy Terrain', electric: 'Electric Terrain', psychic: 'Psychic Terrain', misty: 'Misty Terrain', Reflect: 'Reflect', 'Light Screen': 'Light Screen', 'Aurora Veil': 'Aurora Veil',
  move: 'Move', weather: 'Weather', terrain: 'Terrain', item: 'Item', ability: 'Ability', status: 'Status', hazard: 'Hazard', recoil: 'Recoil', heal: 'Healing', confusion: 'Confusion', 'leech-seed': 'Leech Seed', bound: 'Binding', curse: 'Curse',
  flinch: 'Flinched', par: 'Paralysed', slp: 'Asleep', frz: 'Frozen', hits: 'Hit count', protect: 'Protect after a Protect' };
const STAT_LABEL = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva' };
const STATUS_LABEL = { slp: 'Asleep', brn: 'Burned', par: 'Paralysed', frz: 'Frozen', psn: 'Poisoned', tox: 'Badly poisoned' };
const PLACE = { 'you.left': 'Your left', 'you.right': 'Your right', 'opp.left': 'Their left', 'opp.right': 'Their right' };

const label = (text) => t(text, null, 'edit');
const labelled = (text, control, className = 'field') => el('label', { className }, el('span', { textContent: label(text) }), control);
// What a text field holds a name of, by its key.
const NAME_KIND = { move: 'move', item: 'item', ability: 'ability' };
const select = (options, value, labels = {}, blank) => {
  const s = el('select', {}, ...(blank != null ? [el('option', { value: '', textContent: label(blank) })] : []), ...options.map((o) => el('option', { value: o, textContent: label(labels[o] ?? OPTION_LABEL[o] ?? o) })));
  s.value = value ?? '';
  return s;
};
const text = (value, list) => { const i = el('input', { type: 'text', value: value ?? '', autocomplete: 'off' }); if (list) i.setAttribute('list', list); return i; };
const nameBox = (kind, value) => { const i = text(value && nameOf(kind, value), kind === 'pokemon' ? 'pokemon-names' : null); i.dataset.names = kind; return i; };
const number = (value) => el('input', { type: 'number', value: value ?? '', step: 'any', inputMode: 'decimal' });
const numberOf = (input) => (input.value.trim() === '' ? null : Number(input.value));

// HP on a choose screen as one box: "82%" or "120/202".
const hpToText = (hp) => (hp == null ? '' : hp.pct != null ? `${hp.pct}%` : `${hp.cur}/${hp.max}`);
function hpFromText(raw) {
  const s = raw.trim();
  if (!s) return null;
  const pct = s.match(/^(\d+(?:\.\d+)?)\s*%$/), points = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (pct) return { pct: Number(pct[1]) };
  if (points) return { cur: Number(points[1]), max: Number(points[2]) };
  return { pct: NaN }; // the server refuses it and says what HP may hold
}

// One field of FIELDS as a control. Returns { node, read() }, where read() gives the value to send.
function control(field, event, state) {
  const value = event[field.key];
  switch (field.kind) {
    case 'choice': {
      // A value the list does not have (the reader's own, or none at all) is offered as it is, so opening
      // the form never changes it.
      const options = value != null && !field.options.includes(value) ? [...field.options, value] : field.options;
      const s = select(options, value, {}, !field.required ? (field.nullable ? 'Not seen' : 'None') : value == null ? 'Not known' : null);
      return { node: labelled(field.label, s), read: () => s.value || null };
    }
    case 'species': case 'text': {
      // Shown and typed in the page's language, saved in English like the rest of the log; an English name works too.
      const kind = field.kind === 'species' ? 'pokemon' : NAME_KIND[field.key];
      const i = nameBox(kind, value);
      return { node: labelled(field.label, i), read: () => englishOf(kind, i.value) };
    }
    case 'number': {
      const i = number(value);
      if (field.nullable) i.placeholder = t('not read');
      return { node: labelled(field.label, i), read: () => numberOf(i) };
    }
    case 'flag': {
      const i = el('input', { type: 'checkbox', checked: !!value });
      return { node: el('label', { className: 'check' }, i, el('span', { textContent: label(field.label) })), read: () => i.checked };
    }
    case 'targets': {
      const boxes = REFS.map((ref) => {
        const [side, slot] = ref.split('.');
        const name = state?.active?.[side]?.[slot]?.species;
        const i = el('input', { type: 'checkbox', checked: (value ?? []).includes(ref) });
        return { ref, i, node: el('label', { className: 'check' }, i, el('span', { textContent: name ? t('{place} ({name})', { place: label(PLACE[ref]), name: nameOf('pokemon', name) }) : label(PLACE[ref]) })) };
      });
      return { node: el('fieldset', { className: 'wide' }, el('legend', { textContent: label(field.label) }), ...boxes.map((b) => b.node)), read: () => boxes.filter((b) => b.i.checked).map((b) => b.ref) };
    }
    case 'stages': {
      const inputs = STATS.map((k) => { const i = number(value?.[k]); i.step = '1'; i.min = '-6'; i.max = '6'; i.placeholder = '0'; return { k, i }; });
      return {
        node: el('fieldset', { className: 'wide stages' }, el('legend', { textContent: label(field.label) }), ...inputs.map(({ k, i }) => labelled(STAT_LABEL[k], i))),
        read: () => Object.fromEntries(inputs.map(({ k, i }) => [k, numberOf(i)]).filter(([, n]) => n)),
      };
    }
    case 'lineup': {
      const rows = SIDES.flatMap((side) => SLOTS.map((slot) => {
        const mon = value?.[side]?.[slot];
        const name = nameBox('pokemon', mon?.species), hp = text(hpToText(mon?.hp)), status = select(STATUSES, mon?.status, STATUS_LABEL, 'No status');
        const mega = el('input', { type: 'checkbox', checked: !!mon?.mega });
        hp.placeholder = t('82% or 120/202');
        return { side, slot, name, hp, status, mega, node: el('div', { className: 'lineup-row' }, el('span', { className: 'lineup-head' }, el('span', { className: 'meta', textContent: label(PLACE[`${side}.${slot}`]) }), el('label', { className: 'check' }, mega, el('span', { textContent: label('Mega') }))), labelled('Pokémon', name, 'field quiet'), labelled('HP', hp, 'field quiet'), labelled('Status', status, 'field quiet')) };
      }));
      return {
        node: el('fieldset', { className: 'wide' }, el('legend', { textContent: label(field.label) }), ...rows.map((r) => r.node)),
        read: () => {
          const out = {};
          for (const r of rows) if (r.name.value.trim()) (out[r.side] ??= {})[r.slot] = { species: englishOf('pokemon', r.name.value), hp: hpFromText(r.hp.value), status: r.status.value || null, mega: r.mega.checked };
          return out;
        },
      };
    }
    default: return { node: el('span'), read: () => undefined };
  }
}

// The form for one type of step. read() gives every field; changed() only those that differ from how the form
// opened, so saving never rewrites a value the person did not touch.
// `was`: what draft() gave of the same form in the other language, to go on with: each box as it was filled in, also what
// can't be saved yet, with only the names in the language of the page now.
function form(type, event, state, was) {
  const controls = FIELDS[type].map((field) => ({ field, ...control(field, event, state) }));
  const read = () => Object.fromEntries(controls.map((c) => [c.field.key, c.read()]));
  const opened = was?.opened ?? read();
  const changed = () => Object.fromEntries(Object.entries(read()).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(opened[k])));
  const node = el('div', { className: 'editor-grid' }, ...controls.map((c) => c.node));
  const boxes = [...node.querySelectorAll('input, select')];
  was?.boxes.forEach((v, n) => {
    const b = boxes[n];
    if (b.type === 'checkbox') b.checked = v; else b.value = b.dataset.names ? nameOf(b.dataset.names, v) : v;
  });
  const draft = () => ({ opened, boxes: boxes.map((b) => (b.type === 'checkbox' ? b.checked : b.dataset.names ? englishOf(b.dataset.names, b.value) : b.value)) });
  return { node, read, changed, draft };
}

// The field of a replay step in the shape a choose screen has in the log.
function lineupOf(state) {
  const out = {};
  for (const side of SIDES) {
    for (const slot of SLOTS) {
      const mon = state.active?.[side]?.[slot];
      if (!mon || mon.fainted) continue;
      const base = mon.species.replace(/-Mega(-[XYZ])?$/, '');
      (out[side] ??= {})[slot] = { species: base, ...(mon.mega ? { mega: true } : {}), ...(mon.hp && (mon.hp.pct != null || mon.hp.max != null) ? { hp: mon.hp } : {}), ...(mon.status ? { status: mon.status } : {}) };
    }
  }
  return out;
}

// A sensible start for a step added after `event`: the same Pokémon, so most boxes are already right.
function blank(type, event, state) {
  const base = { type };
  for (const k of ['side', 'slot', 'species']) if (typeof event[k] === 'string' && FIELDS[type].some((f) => f.key === k)) base[k] = event[k];
  if (type === 'hp') Object.assign(base, { unit: event.unit ?? 'pct', cause: 'move' });
  if (type === 'field') { delete base.side; Object.assign(base, { what: 'weather', on: true }); }
  // A new choose screen starts as the next turn with the field as it stands after this step.
  if (type === 'turn') Object.assign(base, { n: (state.turn ?? 0) + 1, active: lineupOf(state) });
  return base;
}

// A name still in Chinese, which the log can't hold: englishOf (ui/i18n.mjs) did not know it.
const chineseIn = (fields = {}) => [
  ...['species', 'move', 'item', 'ability', 'in', 'out', 'form'].map((k) => fields[k]),
  ...Object.values(fields.active ?? {}).flatMap((side) => Object.values(side).map((mon) => mon.species)),
].find((name) => /[\u3400-\u9fff]/.test(name ?? ''));

// editor({ step, index, canJoin, send, close, draft }) -> the card.
//   draft  what card.draft() gave: the card opens as it was left
//   step   the replay step being corrected (its event and the field after it)
//   index  the step's line in the whole log
//   send   (edit) => Promise; rejects with the server's reason
//   close  leaves edit mode
export function editor({ step, index, canJoin, send, close, draft = null }) {
  const event = step.event;
  const card = el('div', { className: 'editor' });
  const problem = el('p', { className: 'status-line', hidden: true });
  problem.setAttribute('role', 'alert');
  let refused = null; // why the last try was not saved, in English
  const refuse = (why) => { refused = why; problem.textContent = why ? told(why) : ''; problem.hidden = !why; };
  const run = async (edit) => {
    const unknown = chineseIn(edit.fields ?? edit.event);
    refuse(unknown ? `No English name is known for ${unknown}. Pick it from the list, or type it in English.` : null);
    if (unknown) return;
    for (const b of card.querySelectorAll('button')) b.disabled = true;
    try { await send({ ...edit, index }); } catch (e) {
      refuse(e.message);
      for (const b of card.querySelectorAll('button')) b.disabled = false;
    }
  };
  const button = (label, onClick, className = '') => { const b = el('button', { type: 'button', textContent: label, className }); b.addEventListener('click', onClick); return b; };
  const link = (label, onClick) => { const b = button(label, onClick, 'link'); return b; };

  function showChange(was) {
    const f = form(event.type, event, step.state, was);
    card.draft = () => ({ ...f.draft(), refused });
    card.replaceChildren(
      el('h4', { textContent: `${clock(event.t) || t('No time')} · ${label(STEP_NAME[event.type] ?? event.type)}` }),
      f.node, problem,
      el('div', { className: 'editor-actions' },
        button(t('Save'), () => run({ op: 'update', fields: f.changed() }), 'primary'),
        button(t('Cancel'), close),
        button(t('Delete'), () => { if (confirm(t('Delete this step from the turn log?'))) run({ op: 'delete' }); }, 'danger-text')),
      el('div', { className: 'editor-links' },
        link(t('Add a step after'), () => showAdd()),
        link(t('Start a new game here'), () => { if (confirm(t('Start a new game at this step? Everything from here on moves to the new game.'))) run({ op: 'split' }); }),
        canJoin ? link(t('Join with previous game'), () => { if (confirm(t('Join this game with the one before it?'))) run({ op: 'join' }); }) : null));
  }

  function showAdd(was) {
    const kind = select(STEP_TYPES.filter((x) => x !== 'turn').concat('turn'), was?.adding ?? 'hp', STEP_NAME);
    const holder = el('div');
    let f;
    const draw = (was) => { f = form(kind.value, blank(kind.value, event, step.state), step.state, was); holder.replaceChildren(f.node); };
    kind.addEventListener('change', () => draw());
    draw(was);
    card.draft = () => ({ ...f.draft(), adding: kind.value, refused });
    card.replaceChildren(
      el('h4', { textContent: t('New step after {time}', { time: clock(event.t) || t('this one') }) }),
      labelled('Kind of step', kind), holder, problem,
      el('div', { className: 'editor-actions' },
        button(t('Add'), () => run({ op: 'insert', event: { type: kind.value, ...f.read() } }), 'primary'),
        button(t('Back'), () => showChange())));
  }

  if (draft?.adding) showAdd(draft); else showChange(draft);
  refuse(draft?.refused ?? null);
  return card;
}
