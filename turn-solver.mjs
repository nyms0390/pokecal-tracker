// The turn solver: of everything that can have happened in one turn, the one account the game allows that explains
// what was seen best. A turn is the stretch between two choose screens. Its evidence is collected first and judged
// together, so that no line is decided by the line before it alone.
//
// What is decided here is which move each result belongs to. A result is a line that follows a move (how well it
// worked, a critical hit, a miss, a Pokémon that protected itself, a knock-out with no line of its own) or an HP
// drop read off a plate that no line explains. Each is given to
//   - a move whose line was read, or
//   - a move nobody read: one by a Pokémon of the other side that has not moved this turn. It is not written to the
//     turn log. It is only there so that what it explains is not pinned on a move that cannot have done it, or
//   - nothing.
// The game model (game-state.mjs) says what an account may hold; COST says what each thing it leaves unexplained or
// has to assume is worth. The cheapest account wins. Where two cheapest accounts give a result to different moves,
// it is given to none: nothing is claimed that the evidence does not settle.
//
// Nothing here knows a language, a template or a reader. Nothing here names a situation: every rule is one of the
// game's (what a move can be aimed at, one target for a one-target move, one drop for each hit, a result after its
// move's line) and every preference is a number in COST.
import { canTarget, SINGLE_TARGET } from './game-state.mjs';

// What an account pays for, all of it. The numbers only matter against each other.
export const COST = {
  // A move nobody read, by a Pokémon that had yet to move. The reader misses a line now and then, so this is the
  // cheapest thing to assume.
  UNSEEN_MOVE: 4,
  // Each result given to a move nobody read: where a move that was read explains a result as well, it does.
  UNSEEN_RESULT: 1,
  // A result given to a move across an earlier result that nothing explains, for each such result: a move's
  // results stand together after its line, so of two that cannot both be its own, the first is.
  ACROSS: 1,
  // An HP drop on a plate that no move and no line explains. Dearer than a move nobody read with that one result:
  // a number does not run down by itself.
  UNEXPLAINED_DROP: 6,
  // A result given to a move although the line of a later move stood between them, for each such line. The game
  // prints a move's results before the next move's line, so this is a result that was read late: rarer than a
  // line not read at all, and still likelier than a result that belongs to no move.
  LATE: 7,
  // A move for one target aimed at its user's own partner. The game allows it and players rarely do it, so a
  // move nobody read and a drop nothing explains are both likelier.
  OWN_SIDE: 7,
  // A result line that no move explains. The dearest: the game printed it about some move.
  UNEXPLAINED_LINE: 8,
  // Not a cost but a count: a message is read at most this many times as what is left of it while it leaves the
  // box (the reader looks four or five times a second, and a message is gone in under half a second). A text that
  // is the end of the message before it and was read more often stood there, and is a message of its own.
  LEAVING_READS: 2,

  // ----- who stands where (places) -----
  // A call-back whose line nobody read, before the turn's first move. With the send-out that follows it, the
  // cheapest way for a Pokémon to be gone: both lines stand for a moment as the turn begins.
  UNSEEN_OUT: 3,
  // A send-out whose line nobody read.
  UNSEEN_IN: 3,
  // A faint whose line nobody read. Dearer than a call-back: a faint is told by a drop to nothing and a line
  // that stands longer. With its send-out still cheaper than a Pokémon that left alive in the middle of a turn.
  UNSEEN_FAINT: 4,
  // A Pokémon that left alive after the turn's first move, by a line nobody read: a move that takes its user
  // back, an item. Such a turn prints a move line, a way back and a send-out, and all of them were missed.
  UNSEEN_BACK: 6,
  // Partners that changed places with no line read: it is a move of one of them, whose line was missed too.
  UNSEEN_SWAP: 6,
  // A choose screen that was not read, so that two turns look like one. Together with a faint nobody read it is
  // still likelier than a Pokémon that left alive mid-turn and a partner made to move twice.
  MISSED_SCREEN: 5,
  // A Pokémon's second move in one turn: only another Pokémon's move makes it do that.
  SECOND_MOVE: 6,
  // A plate of the next choose screen that is not believed: a name read there that nobody stands under, or a
  // place read as empty where somebody stands. A plate is only doubted on what the screen after it shows, and
  // then a name read wrong once is likelier than a call-back and a send-out both missed in two turns running,
  // and less likely than their being missed once.
  PLATE_MISREAD: 5,
  PLATE_EMPTY: 6,
  // A line about something else that names a Pokémon which is not on the field then: its name was read wrong, or
  // the line was read late. (A call-back, send-out, faint or move that cannot happen is a line nothing explains.)
  OFF_FIELD: 5,
};
// A plate's number starts to run down within this many seconds of the line of the move that does it.
export const DROP_WINDOW_S = 8;
// The accounts kept while the evidence is gone through in order. A turn has a handful of moves and results, so this
// is every account in practice.
const WIDTH = 400;

const sideOf = (place) => place.split('.')[0];
const at = (place) => { const [side, slot] = place.split('.'); return { side, slot }; };

// turn: {
//   moves: [{ t, side, slot, kind, damaging, hits?: [place] }]   the move lines read, in order. `kind`: the catalog's
//           target kind as it is now (undefined: a move the catalog does not know). `hits`: the places where a hit
//           of it is already written and its HP drop accounted for.
//   free: { you, opp }   how many Pokémon of each side could still have moved without their line being read
//   evidence: [{ t, kind, place, immune?, paired?, from?, until? }]   in order. kind: 'hit' (a line that says how a
//           hit went, or a knock-out), 'crit', 'miss', 'protected', 'flinch', 'drop' (an HP drop with no line).
//           place: "side.slot" of the Pokémon it names (null: a critical hit that names nobody). paired: its HP
//           drop is one the plates showed. A drop between two choose screens with no time has t: null and the
//           stretch `from`..`until` it happened in. A flinch is told when its Pokémon would have moved, so it
//           follows its move at any distance. }
// -> one entry for each piece of evidence: { move: index into moves } | { unseen: the side that moved } | {} (nothing
//    explains it, or the cheapest accounts do not agree).
export function explain({ moves, free, evidence }) {
  const damage = (e) => e.kind === 'crit' || e.kind === 'drop' || e.kind === 'flinch' || (e.kind === 'hit' && !e.immune);
  const anytime = (e) => e.t == null || e.kind === 'flinch';
  // The moves read before a result: how many lines stood between each and the result.
  const gap = (e) => (anytime(e) ? 'any' : moves.filter((m) => m.t <= e.t).length);
  const choices = evidence.map((e) => {
    const out = [{ cost: e.kind === 'drop' ? COST.UNEXPLAINED_DROP : COST.UNEXPLAINED_LINE }];
    moves.forEach((m, i) => {
      if (e.t == null ? m.t < e.from || m.t >= e.until : m.t > e.t) return;
      if (e.kind === 'drop' && e.t != null && e.t - m.t > DROP_WINDOW_S) return;
      if (damage(e) && !m.damaging) return;
      const own = e.place === `${m.side}.${m.slot}`;
      // A miss line can name the Pokémon whose move missed: it says nothing of a target then.
      if (own ? e.kind !== 'miss' : e.place != null && !canTarget(m.kind, m, at(e.place))) return;
      const late = anytime(e) ? 0 : moves.filter((o) => o.t > m.t && o.t <= e.t).length;
      const partner = !own && e.place != null && SINGLE_TARGET.has(m.kind) && sideOf(e.place) === m.side;
      out.push({ move: i, own, cost: late * COST.LATE + (partner ? COST.OWN_SIDE : 0) });
    });
    // A move nobody read: by the other side than the Pokémon named, after the move lines read so far.
    if (e.place != null) out.push({ unseen: sideOf(e.place) === 'you' ? 'opp' : 'you', gap: gap(e) });
    else out.push({ unseen: null, gap: gap(e) });
    return out;
  });

  // An account so far: what each piece of evidence was given to, and its cost.
  let accounts = [{ given: [], cost: 0 }];
  const targetsOf = (given, i) => given.flatMap((c, j) => (c.move === i && !c.own && evidence[j].place != null ? [evidence[j].place] : []));
  const unseenOf = (given) => new Set(given.filter((c) => c.unseen).map((c) => `${c.unseen}|${c.gap}`));
  for (const [j, e] of evidence.entries()) {
    const next = [];
    for (const a of accounts) {
      for (const c of choices[j]) {
        let cost = a.cost + (c.cost ?? 0);
        if (c.move != null && !c.own && e.place != null) {
          const m = moves[c.move], had = targetsOf(a.given, c.move);
          // A move for one target has one.
          if (SINGLE_TARGET.has(m.kind) && had.some((p) => p !== e.place)) continue;
          // One hit of a move on one Pokémon is one HP drop.
          const dropped = (m.hits ?? []).includes(e.place) || a.given.some((o, k) => o.move === c.move && evidence[k].place === e.place && (evidence[k].kind === 'drop' || evidence[k].paired));
          if (dropped && (e.kind === 'drop' || e.paired)) continue;
        }
        // A move's results come before the line of the next move, read or not: once a move nobody read has a
        // result, the move read before it has had all of its own.
        if (c.move != null && !anytime(e) && a.given.some((o, k) => 'unseen' in o && !anytime(evidence[k]) && o.gap === gap(e) && moves.filter((x) => x.t <= e.t).at(-1) === moves[c.move])) continue;
        if (c.move != null && !anytime(e)) cost += COST.ACROSS * a.given.filter((o, k) => o.move == null && !('unseen' in o) && !anytime(evidence[k]) && evidence[k].t > moves[c.move].t).length;
        if ('unseen' in c) {
          cost += COST.UNSEEN_RESULT;
          const seen = unseenOf(a.given);
          if (c.unseen == null) {
            // A critical hit that names nobody can only join a move nobody read that something else speaks for.
            for (const k of [...seen].filter((x) => x.endsWith(`|${c.gap}`))) next.push({ given: [...a.given, { unseen: k.split('|')[0], gap: c.gap }], cost });
            continue;
          } else if (!seen.has(`${c.unseen}|${c.gap}`)) {
            // What has no time of its own joins a move nobody read that is there already.
            if (c.gap === 'any' && [...seen].some((k) => k.startsWith(`${c.unseen}|`))) { next.push({ given: [...a.given, { ...c, gap: [...seen].find((k) => k.startsWith(`${c.unseen}|`)).split('|')[1] }], cost }); continue; }
            if ([...seen].filter((k) => k.startsWith(`${c.unseen}|`)).length >= (free[c.unseen] ?? 0)) continue;
            cost += COST.UNSEEN_MOVE;
          }
        }
        next.push({ given: [...a.given, c], cost });
      }
    }
    accounts = next.sort((x, y) => x.cost - y.cost).slice(0, WIDTH);
  }
  const best = accounts.filter((a) => a.cost === accounts[0].cost);
  const key = (c) => (c.move != null ? `m${c.move}${c.own ? 'o' : ''}` : 'unseen' in c ? `u${c.unseen}|${c.gap}` : '');
  return evidence.map((_, j) => {
    const c = best[0].given[j];
    if (!best.every((a) => key(a.given[j]) === key(c))) return {};
    return c.move != null ? { move: c.move, own: c.own } : 'unseen' in c ? { unseen: `${c.unseen}|${c.gap}` } : {};
  });
}


// ---------- who stands where ----------
// The other thing a turn's account settles: how a side's two places got from the choose screen before the turn to
// the one after it. The lines that were read say part of it (a call-back, a send-out, a faint, a move made from a
// place, partners changing places); the rest is assumed, each assumption at its cost: a faint, a call-back or a
// send-out whose line nobody read, a choose screen that was missed, a plate that was read wrong. What can follow
// what is the game model's (game-state.mjs, Places); the cheapest chain the game allows wins.
//
// turn: {
//   places: Places            the side as the turn begins (game-state.mjs)
//   lines: [{ t, kind, name, takesBack?, dragged? }]   the side's lines, in order, each naming one Pokémon.
//           kind: 'out' (called back, or went back by a move or an item), 'in' (sent out; `dragged`: dragged out),
//           'faint', 'move' (`takesBack`: the move takes its user back), 'swap' (partners change places; no name),
//           'unmask' (it is shown to be the Pokémon that stood there under another's name),
//           'on' (any other line that names it: it is on the field then)
//   moves: [t]                when a move line of either side was read
//   faints: [t]               when a faint line of either side was read
//   end: { left, right } | null   the next choose screen: a name, null (read as empty), undefined (not read);
//           null: no screen follows, and the chain may end anywhere
//   zero: [name]              who was read at 0 HP during the turn
// }
// -> { cost, steps, places, open } | null (no chain found). steps, in order:
//      { kind: 'in' | 'out' | 'faint' | 'swap' | 'screen' | 'skip', name, slot, line: index | null (assumed),
//        at: the index of the line it stands before (lines.length: after the last), called?, left? }
//    `left` on an 'in': what emptied its place { how: 'exit' | 'faint' | 'drag' | 'unknown', name, by: the step }.
//    `open`: a step the cheapest chains do not agree on has `open: true` and no place (slot null).
const MOST_ASSUMED = 6, MOST_CHAINS = 6000;
function chain({ places, lines, moves = [], faints = [], end = null, zero = [] }) {
  // When something was done that is only done once a turn's moves have begun: a move, a faint.
  const acted = [...moves, ...faints];
  const n = lines.length;
  // Who can have come in unread: whom the next screen shows, and whoever acts.
  const comers = [...new Set([...Object.values(end ?? {}), ...lines.filter((l) => l.kind !== 'in').map((l) => l.name)].filter((x) => typeof x === 'string'))];
  let queue = [{ i: 0, p: places, cost: 0, tie: 0, steps: [], since: -Infinity, assumed: 0, overAt: null }];
  const seen = new Set(), found = [];
  let tried = 0;
  while (queue.length && tried++ < MOST_CHAINS) {
    let b = 0;
    for (let k = 1; k < queue.length; k++) if (queue[k].cost < queue[b].cost || (queue[k].cost === queue[b].cost && queue[k].tie < queue[b].tie)) b = k;
    const st = queue.splice(b, 1)[0];
    if (found.length && st.cost > found[0].cost) break;
    const key = `${st.i}|${st.since}|${st.p.key()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const line = lines[st.i], now = line?.t ?? Infinity, before = lines[st.i - 1]?.t ?? -Infinity;
    // Moves were made since the turn began, as far as the line before this moment says (what nobody read can have
    // happened right after it); moves follow a place filled after a faint.
    const moving = acted.some((t) => t > st.since && t <= before);
    const late = st.p.over && moves.some((t) => t > st.overAt);
    if (st.i === n && !late && st.p.fits(end, zero)) { found.push(st); continue; }
    const go = (out, cost, step, more = {}) => queue.push({ ...st, p: out.to, cost: st.cost + cost, steps: step ? [...st.steps, step] : st.steps, ...more });
    // A step that empties a place is kept with the place, for the send-out that fills it.
    const emptied = (out, step) => { out.to.at[out.slot] = { ...out.to.at[out.slot], by: step }; return out; };
    const assume = (out, cost, step, tie, more = {}) => go(out, cost, step, { assumed: st.assumed + 1, tie: st.tie + tie * (st.i + 1), ...more });
    const unread = { line: null, at: st.i };
    // ----- what nobody read -----
    if (st.assumed < MOST_ASSUMED) {
      for (const slot of ['left', 'right']) {
        const who = st.p.who(slot);
        if (typeof who === 'string') {
          const faint = { kind: 'faint', name: who, slot, ...unread };
          for (const out of st.p.faint(who)) assume(emptied(out, faint), COST.UNSEEN_FAINT, faint, -1);
          // Called back (before the turn's first move), or gone back alive after it.
          for (const called of [true, false]) {
            if (called ? moving : !acted.some((t) => t > st.since && t < now)) continue;
            const gone = { kind: 'out', name: who, slot, called, ...unread };
            for (const out of st.p.leave(who, null, { called })) assume(emptied(out, gone), called ? COST.UNSEEN_OUT : COST.UNSEEN_BACK, gone, called ? 1 : -1);
          }
        } else if (who === null) {
          // A place is filled at once: after a call-back nobody read, before any move.
          if (st.p.at[slot].by?.called && moving) continue;
          for (const name of comers) for (const out of st.p.enter(name)) if (out.slot === slot) assume(out, COST.UNSEEN_IN, { kind: 'in', name, slot, left: out.left, ...unread }, out.left.how === 'exit' ? 1 : -1, out.to.over && !st.p.over ? { overAt: now - 1e-6 } : {});
        }
      }
      for (const mover of ['left', 'right'].map((slot) => st.p.who(slot)).filter((x) => typeof x === 'string')) for (const out of st.p.swap(mover)) assume(out, COST.UNSEEN_SWAP, { kind: 'swap', name: mover, slot: null, ...unread }, -1);
      if (st.p.over || st.p.moved.size || st.p.came.size) for (const out of st.p.newTurn()) assume(out, COST.MISSED_SCREEN, { kind: 'screen', name: null, slot: null, ...unread }, -1, { since: before, overAt: null });
    }
    if (!line) continue;
    // ----- the line -----
    const next = { i: st.i + 1 }, read = { line: st.i, at: st.i };
    go({ to: st.p }, line.kind === 'on' ? COST.OFF_FIELD : COST.UNEXPLAINED_LINE, { kind: 'skip', name: line.name, slot: null, ...read }, next);
    if (line.kind === 'on') for (const out of st.p.here(line.name)) go(out, 0, null, next);
    else if (line.kind === 'unmask') for (const out of [...st.p.here(line.name), ...st.p.unmask(line.name)]) go(out, 0, null, next);
    else if (line.kind === 'swap') for (const out of st.p.swap()) go(out, 0, { kind: 'swap', name: null, slot: null, ...read }, next);
    else if (line.kind === 'move') {
      for (const out of st.p.move(line.name)) {
        const cost = out.again ? COST.SECOND_MOVE : 0;
        go(out, cost, null, next);
        const step = { kind: 'out', name: line.name, slot: out.slot, ...read };
        if (line.takesBack) for (const back of out.to.leave(line.name)) go(emptied(back, step), cost, step, next);
      }
    } else if (line.kind === 'out') {
      // The way back of a move that took its user back is told twice: by the move and by this line.
      if (['left', 'right'].some((slot) => st.p.who(slot) === null && st.p.at[slot].how === 'exit' && st.p.at[slot].name === line.name)) go({ to: st.p }, 0, null, next);
      else for (const out of st.p.leave(line.name)) { const step = { kind: 'out', name: line.name, slot: out.slot, ...read }; go(emptied(out, step), 0, step, next); }
    } else if (line.kind === 'faint') {
      for (const out of st.p.faint(line.name)) { const step = { kind: 'faint', name: line.name, slot: out.slot, ...read }; go(emptied(out, step), 0, step, next); }
    } else if (line.kind === 'in') {
      const begun = acted.some((t) => t > st.since && t < line.t);
      for (const out of line.dragged ? st.p.drag(line.name) : st.p.enter(line.name)) if (!(out.left.by?.called && out.left.by.line == null && begun)) go(out, 0, { kind: 'in', name: line.name, slot: out.slot, left: out.left, ...read }, { ...next, ...(out.to.over && !st.p.over ? { overAt: line.t } : {}) });
    }
  }
  if (!found.length) return null;
  // What the cheapest chains agree on. A step they do not agree on is left open.
  const [best, ...rest] = found;
  const same = (a, b) => a.kind === b.kind && a.name === b.name && a.slot === b.slot && a.line === b.line && a.left?.how === b.left?.how && a.left?.name === b.left?.name;
  const steps = best.steps.map((x) => (rest.every((o) => o.steps.some((y) => same(x, y))) ? x : { ...x, slot: null, left: null, open: true }));
  const board = best.p.board();
  for (const slot of ['left', 'right']) if (rest.some((o) => o.p.who(slot) !== board[slot])) board[slot] = undefined;
  return { cost: best.cost, steps, places: best.p, board, open: steps.some((x) => x.open) };
}

// The chain of one turn, with the next choose screen's plates weighed too: a plate can be read wrong, so each is
// either believed or not, at its cost. What a plate is worth shows in the turn after it, so where that turn is
// known (`after`: its lines, moves, end and zero) its own cheapest chain is counted in.
// -> chain()'s answer, with `doubted`: the places of the next screen that are not believed.
export function settle(turn, after = null) {
  const SLOTS = ['left', 'right'];
  const ways = (end) => {
    if (!end) return [{ end: null, cost: 0, doubted: [] }];
    const read = SLOTS.filter((slot) => end[slot] !== undefined), out = [];
    for (let mask = 0; mask < 1 << read.length; mask++) {
      const doubted = read.filter((_, k) => mask >> k & 1);
      out.push({ end: Object.fromEntries(SLOTS.map((slot) => [slot, doubted.includes(slot) ? undefined : end[slot]])), doubted, cost: doubted.reduce((c, slot) => c + (end[slot] === null ? COST.PLATE_EMPTY : COST.PLATE_MISREAD), 0) });
    }
    return out;
  };
  let best = null;
  for (const way of ways(turn.end)) {
    // With no screen after the next one nothing speaks against a plate: it is doubted only if no chain ends at it.
    if (way.doubted.length && !after?.end && best) continue;
    const found = chain({ ...turn, end: way.end });
    if (!found) continue;
    let cost = found.cost + way.cost;
    if (after) {
      // The next turn begins with what this chain leaves, under the names the believed plates give.
      const p = found.places.newTurn()[0].to;
      for (const slot of SLOTS) {
        const shown = way.end?.[slot], who = shown !== undefined ? shown : found.board[slot];
        if (who !== p.who(slot)) p.at[slot] = { who, how: who === null ? 'faint' : null, name: null, by: null };
      }
      p.seenLater = new Set(after.seenLater ?? []);
      const then = ways(after.end).map((w) => { const c = chain({ ...after, places: p, end: w.end }); return c ? c.cost + w.cost : Infinity; });
      const least = Math.min(...then);
      if (Number.isFinite(least)) cost += least;
    }
    if (!best || cost < best.total || (cost === best.total && way.doubted.length < best.doubted.length)) best = { ...found, total: cost, doubted: way.doubted };
  }
  // No chain at all with a Pokémon read at 0 HP: that reading is the thing not to believe.
  return best ?? (turn.zero?.length ? settle({ ...turn, zero: [] }, after) : null);
}
