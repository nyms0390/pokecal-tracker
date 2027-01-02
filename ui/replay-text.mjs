// The words the Battle page shows for a step and for a Pokémon's HP, in the page's language (ui/i18n.mjs). Kept apart from
// the model (ui/replay-model.mjs), which gives structure and no wording. Pure, so the page and the tests share it.
import { getLocale, listOf, nameOf, t } from './i18n.mjs';
import { disguisedName } from './replay-model.mjs';

const REF = /^(you|opp)\.(left|right)$/;
export const hpText = (hp) => (hp == null ? '—' : hp.pct != null ? `${hp.pct}%` : hp.max != null ? `${hp.cur} / ${hp.max}` : `${hp.cur}`);
const mon = (species) => nameOf('pokemon', species);
const who = (e, species = e.species) => (e.side === 'opp' ? t('Opposing {name}', { name: mon(species) }) : mon(species));
const STAT_LABEL = { atk: 'Atk', def: 'Def', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed', accuracy: 'accuracy', evasion: 'evasion' };
const STATUS_NAME = { slp: 'sleep', brn: 'burn', par: 'paralysis', frz: 'freeze', psn: 'poison', tox: 'bad poison' };
const CAUSE = { weather: 'weather', terrain: 'terrain', item: 'item', ability: 'ability', status: 'status', hazard: 'hazard', recoil: 'recoil', heal: 'healing', confusion: 'confusion', 'leech-seed': 'Leech Seed', bound: 'binding', curse: 'curse' };

// What changed the HP: the status, the item or ability by name, or the kind of cause.
function causeText(e) {
  if (e.cause === 'status' && STATUS_NAME[e.status]) return t(STATUS_NAME[e.status]);
  const named = e.cause !== 'status' && typeof e[e.cause] === 'string' ? e[e.cause] : null;
  if (named) return e.cause === 'item' || e.cause === 'ability' ? nameOf(e.cause, named) : t(named);
  return t(CAUSE[e.cause] ?? e.cause);
}

// One line for a step, such as "Opposing Whimsicott used Tailwind". Names come from the field after the step.
export function stepText({ event: e, state }) {
  const name = (ref) => { const [side, slot] = ref.split('.'); const m = state.active[side]?.[slot]; return m ? mon(m.species) : ref; };
  switch (e.type) {
    case 'turn': return t('Turn {n}', { n: e.n });
    case 'move': {
      const targets = (Array.isArray(e.targets) ? e.targets : []).filter((x) => typeof x === 'string' && REF.test(x));
      return `${t('{who} used {move}', { who: who(e), move: nameOf('move', e.move) })}${targets.length ? ` → ${listOf(targets.map(name))}` : ''}`;
    }
    case 'hp': {
      const unit = e.unit === 'pct' ? '%' : '';
      const val = (v) => (v == null ? t('not read') : `${v}${unit}`);
      const why = e.cause && e.cause !== 'move' ? t(' ({why})', { why: causeText(e) }) : '';
      const fx = e.effect === 'super' ? t(', super effective') : e.effect === 'resisted' ? t(', resisted') : e.effect === 'immune' ? t(', no effect') : '';
      const change = e.from == null && e.to == null ? t('HP changed, not read') : `${val(e.from)} → ${val(e.to)}`;
      return `${who(e)} ${change}${why}${fx}${e.crit ? t(', critical hit') : ''}`;
    }
    case 'faint': return t('{who} fainted', { who: who(e) });
    case 'lead': return t(e.side === 'opp' ? 'Opposing sent out {name}' : 'sent out {name}', { name: mon(e.species) });
    case 'switch': return e.out ? `${who(e, e.out)} → ${mon(e.in)}` : t(e.side === 'opp' ? 'Opposing sent out {name}' : 'sent out {name}', { name: mon(e.in) });
    case 'mega': return t('{who} Mega Evolved into {form}', { who: who(e), form: mon(e.form) });
    case 'reveal': return t('{who}: {what} revealed', { who: who(e), what: e.item != null ? nameOf('item', e.item) : nameOf('ability', e.ability) });
    case 'stat': return `${who(e)} ${listOf(Object.entries(e.stages ?? {}).map(([k, v]) => `${t(STAT_LABEL[k] ?? k)} ${v > 0 ? '+' : ''}${v}`))}`;
    case 'end': return t(e.draw ? 'Draw' : e.winner === 'you' ? 'You won' : e.winner === 'opp' ? 'You lost' : e.forfeit ? 'A side forfeited' : 'Game over');
    case 'field': return fieldWords(e);
    case 'cant': return t(CANT[e.reason]?.[0] ?? '{who} could not move', { who: who(e) });
    case 'roll': return rollWords(e, who(e));
    default: return e.type;
  }
}

// A Pokémon that could not move (`cant`), by its reason: the whole line, and the words after the name in the step list.
const CANT = { flinch: ['{who} flinched', 'flinched'], par: ["{who} is paralysed and can't move", "is paralysed and can't move"], slp: ['{who} is fast asleep', 'is fast asleep'], frz: ['{who} is frozen solid', 'is frozen solid'] };
// A roll the game showed (`roll`): the whole line when `who` is given, else the words after the name.
function rollWords(e, who) {
  const say = (line, words, params = {}) => (who ? t(line, { who, ...params }) : t(words, params));
  if (e.what === 'confusion') return say('{who} is confused', 'is confused');
  if (e.what === 'hits') return say('{who} hit {n} times', 'hit {n} times', { n: e.n ?? '?' });
  if (e.what === 'item') return say("{who}'s {what} worked", '{what} worked', { what: nameOf('item', e.item ?? '') });
  if (e.what === 'protect') return e.failed ? say('{who} failed to protect itself', 'failed to protect itself') : say('{who} protected itself', 'protected itself');
  return who ? `${who} ${e.what ?? e.type}` : e.what ?? e.type;
}

// A condition of the field or of a side by name: the weather, the terrain, the move that set up anything else.
const WEATHER = { rain: 'Rain', sun: 'Harsh sunlight', sand: 'Sandstorm', snow: 'Snow' };
const TERRAIN = { grassy: 'Grassy Terrain', electric: 'Electric Terrain', psychic: 'Psychic Terrain', misty: 'Misty Terrain' };
export function conditionName({ what, value }) {
  if (what === 'weather') return t(WEATHER[value] ?? value);
  if (what === 'terrain') return t(TERRAIN[value] ?? value);
  if (what === 'trickRoom') return t('Trick Room');
  if (what === 'gravity') return nameOf('move', 'Gravity');
  if (what === 'tailwind') return nameOf('move', 'Tailwind');
  return nameOf('move', value);
}
// The turns a condition still has, counting the one shown: "3 turns left", "3+ turns left" when it may last longer
// (who set it may hold the item that lengthens it). Nothing when the log does not say since when it is on.
export function turnsLeft({ left, more }) {
  if (left == null) return '';
  return t(more ? (left === 1 ? '{n}+ turn left' : '{n}+ turns left') : left === 1 ? '{n} turn left' : '{n} turns left', { n: left });
}
// A `field` line in words: what started or ended. Whose side it is on is told by the row's mark.
const fieldWords = (e) => t(e.on ? '{what} started' : '{what} ended', { what: conditionName(e) });

// The HP line of a Pokémon on the field or on the bench. A change that was not read keeps the last value and says so.
export const hpLabel = (m) => (m.hpUnread ? t('{hp} → not read', { hp: hpText(m.hp) }) : m.hp == null ? t('HP not read') : m.hp.pct == null && m.hp.max == null ? `${m.hp.cur} HP` : hpText(m.hp));

// An HP change as what was lost or won and what is left: "−176" and "1 left". `loss` says whether HP went down.
export function hpChange(e) {
  const unit = e.unit === 'pct' ? '%' : '';
  if (e.to == null) return { change: t('HP not read'), left: null, loss: false };
  if (e.from == null) return { change: t('to {hp}', { hp: `${e.to}${unit}` }), left: null, loss: e.to === 0 };
  const d = e.to - e.from;
  // Only a move that left HP as it was did "no damage"; Leftovers at full HP changed nothing.
  if (!d) return { change: t(e.cause && e.cause !== 'move' ? 'no change' : 'no damage'), left: null, loss: false };
  return { change: `${d < 0 ? '−' : '+'}${Math.abs(d)}${unit}`, left: e.to > 0 ? t('{hp} left', { hp: `${e.to}${unit}` }) : null, loss: d < 0 };
}
const EFFECT = { super: 'super effective', resisted: 'resisted', immune: 'no effect' };
// Everything an HP step says after the Pokémon's name: the change, what caused it when that was no move, how well it hit.
function hpWords(e) {
  const { change, left } = hpChange(e);
  // A hit that did nothing says so once: "no effect", not "no damage" beside it.
  return [e.from === e.to && e.effect === 'immune' ? null : left ? t('{change} ({left})', { change, left }) : change, e.cause && e.cause !== 'move' ? causeText(e) : null, EFFECT[e.effect] ? t(EFFECT[e.effect]) : null, e.crit ? t('critical hit') : null].filter(Boolean).join(' · ');
}

// The step list of the Battle page: one row a step. A move, a switch and a Mega Evolution are actions; what follows an
// action in its turn stands under it. `who` is the Pokémon the row is about (the side is told by a mark, not a word)
// and `text` the rest of the line.
function rowOf({ event: e, state }) {
  const name = (ref) => { const [side, slot] = ref.split('.'); const m = state.active[side]?.[slot]; return m ? mon(m.species) : ref; };
  // `as`: a disguised Zoroark's line, the tag for the Pokémon the game showed.
  const row = (kind, who, text) => ({ kind, side: e.side === 'you' || e.side === 'opp' ? e.side : null, who, text, as: who && disguisedName(e) === (e.type === 'switch' ? e.in : e.species) ? shownAsText(e.shownAs) : null });
  switch (e.type) {
    case 'turn': return row('turn', null, t('Turn {n}', { n: e.n }));
    case 'end': return row('end', null, stepText({ event: e, state }));
    case 'move': {
      const targets = (Array.isArray(e.targets) ? e.targets : []).filter((x) => typeof x === 'string' && REF.test(x));
      return row('action', mon(e.species), targets.length ? t('used {move} on {target}', { move: nameOf('move', e.move), target: listOf(targets.map(name)) }) : t('used {move}', { move: nameOf('move', e.move) }));
    }
    case 'lead': return row('action', mon(e.species), t('came in'));
    case 'switch': return row('action', mon(e.in), e.out ? t('came in for {name}', { name: mon(e.out) }) : t('came in'));
    case 'mega': return row('action', mon(e.species), t('Mega Evolved into {form}', { form: mon(e.form) }));
    case 'hp': return row('result', mon(e.species), hpWords(e));
    case 'faint': return row('result', mon(e.species), t('fainted'));
    case 'reveal': return e.ability === 'Illusion' && e.item == null ? row('result', mon(e.species), t('lost its illusion')) : row('result', mon(e.species), e.item != null ? t('holds {what}', { what: nameOf('item', e.item) }) : t('has {what}', { what: nameOf('ability', e.ability) }));
    case 'stat': return row('result', mon(e.species), listOf(Object.entries(e.stages ?? {}).map(([k, v]) => `${t(STAT_LABEL_SHORT[k] ?? k)} ${v > 0 ? '+' : ''}${v}`)));
    case 'field': return row('result', null, fieldWords(e));
    // Not moving, and what the game says before a Pokémon's own move, is that Pokémon's turn; the rest follows a move.
    case 'cant': return row('action', mon(e.species), t(CANT[e.reason]?.[1] ?? 'could not move'));
    case 'roll': return row(e.what === 'confusion' || (e.what === 'item' && e.item === 'Quick Claw') ? 'action' : 'result', mon(e.species), rollWords(e));
    default: return row('result', e.species ? mon(e.species) : null, e.type);
  }
}
const STAT_LABEL_SHORT = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', accuracy: 'Acc', evasion: 'Eva' };
// The tag on a disguised Zoroark: "as Kingambit".
export const shownAsText = (name) => t('as {name}', { name: mon(name) });
export function stepRows(steps) {
  let turnIndex = null, acted = false;
  return steps.map((step) => {
    if (step.turnIndex !== turnIndex) { turnIndex = step.turnIndex; acted = false; }
    const row = rowOf(step);
    if (row.kind === 'turn' || row.kind === 'end') acted = false;
    const under = row.kind === 'result' && acted;
    if (row.kind === 'action') acted = true;
    return { step, under, ...row };
  });
}

// The step list by turn, so that a turn can be folded to one line: its heading (none for what stands before the first
// choose screen), the rows under it, and what the folded line still tells: the Pokémon that fainted in it, and a
// Zoroark whose disguise broke in it.
export function turnGroups(rows) {
  const groups = [];
  for (const row of rows) {
    let g = groups.at(-1);
    if (!g || g.turnIndex !== row.step.turnIndex) groups.push(g = { turnIndex: row.step.turnIndex, head: null, rows: [], fainted: [], broke: [] });
    if (row.kind === 'turn' && !g.head && !g.rows.length) { g.head = row; continue; }
    g.rows.push(row);
    if (row.step.event.type === 'faint') g.fainted.push({ side: row.side, who: row.who });
    if (row.step.event.type === 'reveal' && row.step.event.ability === 'Illusion') g.broke.push({ side: row.side, who: row.who });
  }
  return groups;
}
// Which turns are open: the one shown, and whatever a person opened or folded by hand (`chosen`: turn index -> open).
// `held`: a turn that is open whatever was chosen and can't be folded, the one a correction's form stands in.
export const turnIsOpen = (chosen, turnIndex, shown, held = null) => turnIndex === held || (chosen.get(turnIndex) ?? turnIndex === shown);
export const turnToggled = (chosen, turnIndex, shown, held = null) => (turnIndex === held ? chosen : new Map(chosen).set(turnIndex, !turnIsOpen(chosen, turnIndex, shown)));
// Coming to another turn opens it and folds the one left; what was chosen for other turns stays.
export function turnsAfterMove(chosen, from, to) {
  if (from === to) return chosen;
  const next = new Map(chosen);
  next.delete(from); next.delete(to);
  return next;
}

// The line above the field for the step shown. Damage from a move names the move and who used it; any other step
// reads as its row does.
export function eventLine(step) {
  const { event: e, focus, state } = step;
  const row = rowOf(step);
  if (e.type !== 'hp') return { what: [row.who, row.text].filter(Boolean).join(getLocale() === 'en' ? ' ' : ''), result: null, loss: false, ...(row.as ? { who: row.who, as: row.as, text: row.text } : {}) };
  const { loss } = hpChange(e);
  const [side, slot] = (focus.actor ?? '').split('.');
  // No hit is told where the parser only worked out that a move should have reached this Pokémon and no HP was read.
  const actor = focus.move && !(e.src === 'inferred' && e.to == null) ? state.active[side]?.[slot] : null;
  if (!actor) return { what: row.who, result: row.text, loss };
  return { what: t('{who}’s {move} hit {target}', { who: mon(actor.species), move: nameOf('move', focus.move), target: row.who }), result: row.text, loss };
}
