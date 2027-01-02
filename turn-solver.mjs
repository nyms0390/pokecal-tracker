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
