// Who stands where, solved a turn at a time: the lines that were read, the screen that closes the turn and the HP
// plates are explained by one chain of events the game allows, and what nobody read is assumed where the chain needs
// it (docs/design.md, "Turn solver"). Built readings, through the parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Places } from '../game-state.mjs';
import { COST, settle } from '../turn-solver.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const line = (text) => [{ text, conf: 1, x: 0, y: 0 }];

// A battle as ocr.jsonl lines (the player's view: your HP is "cur/max", the opponent's a percentage).
function battle() {
  const rows = [];
  const add = (t, choose, regions) => rows.push({ t, choose, regions });
  const b = {
    choose(t, mons) {
      const regions = Object.fromEntries(Object.entries(mons).flatMap(([slot, [name, hp]]) => [[slot, line(name)], [`${slot}_hp`, line(hp)]]));
      add(t, true, regions); add(t + 0.25, true, regions);
    },
    say(t, msg) { add(t, false, { msg: line(msg) }); },
    plate(t, slot, name, ...hps) { hps.forEach((hp, i) => add(t + i / 4, false, { [slot]: line(name), [`${slot}_hp`]: line(hp) })); },
    log() {
      const dir = mkdtempSync(join(tmpdir(), 'pokecal-tracker-'));
      try {
        const input = join(dir, 'ocr.jsonl'), out = join(dir, 'turn-log.jsonl');
        const all = [{ profile: 'player-zh' }, ...rows.sort((x, y) => x.t - y.t).map((r, i) => ({ frame: `s${i}`, i, ...r }))];
        writeFileSync(input, all.map((r) => JSON.stringify(r)).join('\n') + '\n');
        execFileSync(process.execPath, ['parse.mjs', input, out], { cwd: root, stdio: 'pipe' });
        return readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
  b.say(1, '訓練家派出了風妖精和烈咬陸鯊！');
  b.say(4, '上吧！皮可西和熾焰咆哮虎！');
  b.choose(10, START);
  return b;
}
const START = { you_left: ['皮可西', '202/202'], you_right: ['熾焰咆哮虎', '170/170'], opp_left: ['風妖精', '100%'], opp_right: ['烈咬陸鯊', '100%'] };
// The changes of place in a log, in order: ['faint', side, slot, species, src] and [side, slot, out, in].
const changes = (log) => log.filter((e) => e.type === 'switch' || e.type === 'faint')
  .map((e) => (e.type === 'faint' ? ['faint', e.side, e.slot, e.species, e.src] : [e.side, e.slot, e.out, e.in]));

test('a faint whose line was never read: its HP had reached 0 and it is gone at the next screen', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.plate(22, 'opp_right', '烈咬陸鯊', '100%', '40%', '0%', '0%');
  const { opp_right: gone, ...rest } = START;
  b.choose(40, rest);
  const log = b.log();
  assert.deepEqual(changes(log), [['faint', 'opp', 'right', 'Garchomp', 'inferred']]);
  const faint = log.find((e) => e.type === 'faint');
  assert.ok(faint.t > 20 && faint.t < 40, 'in the turn it happened in');
});

test('the last turn of a game, with no screen after it: a Pokémon read at 0 HP fainted', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.plate(22, 'opp_right', '烈咬陸鯊', '100%', '40%', '0%', '0%');
  assert.deepEqual(changes(b.log()), [['faint', 'opp', 'right', 'Garchomp', 'inferred']]);
  const once = battle(); // a number seen once is one passing by
  once.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  once.plate(22, 'opp_right', '烈咬陸鯊', '100%', '40%', '0%');
  assert.deepEqual(changes(once.log()), []);
});

test('a switch whose lines were never read, its screen missed too, is no faint: the Pokémon is seen again later', () => {
  const b = battle();
  b.say(18, '對手的烈咬陸鯊使出了地震！'); // the turn is over, and the screen after it was not read
  b.say(30, '上吧！巨沼怪！'); // no call-back read; the next turn has begun
  b.say(34, '對手的烈咬陸鯊使出了地震！');
  b.choose(40, { ...START, you_left: ['巨沼怪', '120/207'] });
  b.say(46, '巨沼怪，回來！'); b.say(48, '上吧！皮可西！');
  b.choose(60, START);
  assert.deepEqual(changes(b.log()), [['you', 'left', 'Clefable', 'Swampert'], ['you', 'left', 'Swampert', 'Clefable']]);
});

test('a switch of which nothing was read, on a side whose partner moved: the newcomer acts in the next turn', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.say(24, '對手的烈咬陸鯊使出了地震！');
  b.choose(40, { ...START, opp_left: ['大狃拉', '100%'] });
  b.say(50, '對手的大狃拉使出了近身戰！');
  b.choose(60, { ...START, opp_left: ['大狃拉', '100%'] });
  const log = b.log();
  assert.deepEqual(changes(log), [['opp', 'left', 'Whimsicott', 'Sneasler']]);
  assert.ok(log.find((e) => e.type === 'switch').t < 20, 'a switch comes before the moves of its turn');
  assert.equal(log.find((e) => e.move === 'Close Combat').slot, 'left');
});

test('a pivot move whose way back was not read, and the send-out neither', () => {
  const b = battle();
  b.say(18, '熾焰咆哮虎使出了急速折返！');
  b.say(24, '對手的烈咬陸鯊使出了地震！');
  b.choose(40, { ...START, you_right: ['賽富豪', '100/162'] });
  b.choose(60, { ...START, you_right: ['熾焰咆哮虎', '170/170'] });
  const log = b.log();
  assert.deepEqual(changes(log).slice(0, 1), [['you', 'right', 'Incineroar', 'Gholdengo']]);
  const sw = log.find((e) => e.type === 'switch');
  assert.ok(sw.t > 18 && sw.t < 24, 'after the move that takes its user back, before the next line');
});

test('a Pokémon replaced after a faint while the other side also switched', () => {
  const b = battle();
  b.say(16, '訓練家換下了風妖精！'); b.say(18, '訓練家派出了大狃拉！');
  b.say(22, '對手的烈咬陸鯊使出了地震！');
  b.say(26, '皮可西倒下了！');
  b.say(32, '上吧！巨沼怪！');
  b.choose(40, { you_left: ['巨沼怪', '207/207'], you_right: ['熾焰咆哮虎', '90/170'], opp_left: ['大狃拉', '100%'], opp_right: ['烈咬陸鯊', '100%'] });
  assert.deepEqual(changes(b.log()), [['opp', 'left', 'Whimsicott', 'Sneasler'], ['faint', 'you', 'left', 'Clefable', 'ocr'], ['you', 'left', null, 'Swampert']]);
  const unread = battle(); // the same, with the other side's two lines not read
  unread.say(22, '對手的烈咬陸鯊使出了地震！');
  unread.say(26, '皮可西倒下了！');
  unread.say(32, '上吧！巨沼怪！');
  unread.choose(40, { you_left: ['巨沼怪', '207/207'], you_right: ['熾焰咆哮虎', '90/170'], opp_left: ['大狃拉', '100%'], opp_right: ['烈咬陸鯊', '100%'] });
  unread.choose(60, { you_left: ['巨沼怪', '207/207'], you_right: ['熾焰咆哮虎', '90/170'], opp_left: ['風妖精', '100%'], opp_right: ['烈咬陸鯊', '100%'] });
  assert.deepEqual(changes(unread.log()).slice(0, 3).sort(), [['opp', 'left', 'Whimsicott', 'Sneasler'], ['faint', 'you', 'left', 'Clefable', 'ocr'], ['you', 'left', null, 'Swampert']].sort());
});

test('a double knock-out: one faint line read, the other only on the plate, the two come in where the screen has them', () => {
  const b = battle();
  b.say(20, '對手的烈咬陸鯊使出了地震！');
  b.plate(22, 'you_right', '熾焰咆哮虎', '170/170', '60/170', '0/170', '0/170');
  b.say(24, '皮可西倒下了！');
  b.say(30, '上吧！巨沼怪！'); b.say(33, '上吧！賽富豪！');
  b.choose(40, { ...START, you_left: ['賽富豪', '162/162'], you_right: ['巨沼怪', '207/207'] });
  const got = changes(b.log());
  assert.deepEqual(got.filter((x) => x[0] === 'faint').sort(), [['faint', 'you', 'left', 'Clefable', 'ocr'], ['faint', 'you', 'right', 'Incineroar', 'inferred']]);
  assert.deepEqual(got.filter((x) => x[0] !== 'faint'), [['you', 'right', null, 'Swampert'], ['you', 'left', null, 'Gholdengo']]);
});

test('a weather set on entry is its setter\'s, however long the message took', () => {
  const b = battle();
  b.say(16, '訓練家換下了風妖精！'); b.say(18, '訓練家派出了大嘴鷗！');
  b.say(27, '開始下雨了！'); // the pop-up was not read
  b.choose(40, { ...START, opp_left: ['大嘴鷗', '100%'] });
  const log = b.log();
  assert.deepEqual(log.filter((e) => e.type === 'reveal').map((e) => [e.side, e.species, e.ability, e.conf]), [['opp', 'Pelipper', 'Drizzle', 'likely']]);
});

// ---------- the solver alone ----------
// One side's turn: A and B stand left and right; C and D are on the bench.
const side = (more = {}) => new Places({ left: 'A', right: 'B' }, { team: ['A', 'B'], ...more });
const said = (t, kind, name, more = {}) => ({ t, kind, name, takesBack: false, dragged: false, ...more });
const turnOf = (lines, end, more = {}) => ({ places: side(more.places), lines, moves: lines.filter((l) => l.kind === 'move').map((l) => l.t),
  faints: lines.filter((l) => l.kind === 'faint').map((l) => l.t), end, zero: more.zero ?? [] });
const steps = (found) => found.steps.map((x) => [x.kind, x.name, x.slot, x.line == null ? 'assumed' : 'read']);

test('the game\'s rules for a side\'s two places', () => {
  const p = side();
  assert.equal(p.enter('A').length, 0, 'who stands there does not come in');
  assert.equal(p.enter('C').length, 0, 'nobody comes into a place that is taken');
  const [{ to: fell }] = p.faint('A');
  assert.deepEqual(fell.board(), { left: null, right: 'B' });
  assert.equal(fell.move('A').length, 0, 'a Pokémon that fainted does not move');
  assert.equal(fell.enter('A').length, 0, 'nor come in again');
  const [{ to: filled, slot }] = fell.enter('C');
  assert.equal(slot, 'left');
  assert.equal(filled.move('B').length, 0, 'a place a faint emptied is filled when the turn\'s moves are over');
  assert.equal(filled.newTurn()[0].to.move('B').length, 1);
  const [{ to: left }] = p.leave('A');
  assert.equal(left.enter('A').length, 0, 'a Pokémon does not come in for itself');
  assert.equal(left.fits({ left: null, right: 'B' }), false, 'a place left alive is filled before the next screen');
  assert.equal(p.leave('A')[0].to.enter('C')[0].to.move('C').length, 0, 'a Pokémon that came in this turn does not move in it');
  assert.equal(side({ seenLater: ['A'] }).faint('A').length, 0, 'who is seen later did not faint');
  assert.equal(p.fits(null, ['A']), false, 'who was read at 0 HP has fainted');
});

test('what nobody read is assumed where the screen needs it, each at its cost', () => {
  const gone = settle(turnOf([said(20, 'move', 'B')], { left: null, right: 'B' }));
  assert.deepEqual([steps(gone), gone.cost], [[['faint', 'A', 'left', 'assumed']], COST.UNSEEN_FAINT]);
  const changed = settle(turnOf([said(20, 'move', 'B')], { left: 'C', right: 'B' }));
  assert.deepEqual([steps(changed), changed.cost], [[['out', 'A', 'left', 'assumed'], ['in', 'C', 'left', 'assumed']], COST.UNSEEN_OUT + COST.UNSEEN_IN]);
  const still = settle(turnOf([said(20, 'move', 'B')], { left: 'A', right: 'B' }));
  assert.deepEqual([steps(still), still.cost], [[], 0]);
  const zero = settle(turnOf([said(20, 'move', 'B')], null, { zero: ['A'] }));
  assert.deepEqual(steps(zero), [['faint', 'A', 'left', 'assumed']]);
});

test('a send-out after the turn\'s moves replaces a Pokémon that fainted, unless that one is seen later', () => {
  const lines = [said(20, 'move', 'B'), said(30, 'in', 'C')], end = { left: 'C', right: 'B' };
  assert.deepEqual(steps(settle(turnOf(lines, end))), [['faint', 'A', 'left', 'assumed'], ['in', 'C', 'left', 'read']]);
  const later = settle(turnOf(lines, end, { places: { seenLater: ['A'] } }));
  assert.deepEqual(steps(later).filter((x) => x[0] !== 'screen'), [['out', 'A', 'left', 'assumed'], ['in', 'C', 'left', 'read']]);
  assert.ok(steps(later).some((x) => x[0] === 'screen'), 'a choose screen was missed between the moves and the switch');
  assert.equal(later.cost, COST.UNSEEN_OUT + COST.MISSED_SCREEN);
});

test('a move that takes its user back is its way out', () => {
  const found = settle(turnOf([said(20, 'move', 'A', { takesBack: true }), said(24, 'in', 'C')], null));
  assert.deepEqual([steps(found), found.cost], [[['out', 'A', 'left', 'read'], ['in', 'C', 'left', 'read']], 0]);
});

test('two that come in after two faints stand where the screen shows them; with no screen their places stay open', () => {
  const lines = [said(20, 'faint', 'A'), said(21, 'faint', 'B'), said(24, 'in', 'C'), said(26, 'in', 'D')];
  const shown = settle(turnOf(lines, { left: 'D', right: 'C' }));
  assert.deepEqual(steps(shown).slice(2), [['in', 'C', 'right', 'read'], ['in', 'D', 'left', 'read']]);
  assert.equal(shown.open, false);
  const unseen = settle(turnOf(lines, null));
  assert.deepEqual(steps(unseen).slice(2), [['in', 'C', null, 'read'], ['in', 'D', null, 'read']]);
  assert.equal(unseen.open, true);
});

test('a line the game does not allow is left unexplained: a Pokémon that fainted does not move', () => {
  const found = settle(turnOf([said(20, 'faint', 'A'), said(24, 'move', 'A')], null));
  assert.equal(found.cost, COST.UNEXPLAINED_LINE);
  assert.equal(found.steps.filter((x) => x.kind === 'skip').length, 1);
});

test('a plate that names another Pokémon for one screen is doubted when the turn after speaks against it', () => {
  const turn = turnOf([said(20, 'move', 'B')], { left: 'C', right: 'B' });
  const after = { lines: [said(50, 'move', 'A')], moves: [50], faints: [], end: { left: 'A', right: 'B' }, zero: [] };
  const found = settle(turn, after);
  assert.deepEqual([steps(found), found.doubted], [[], ['left']]);
  const acts = { lines: [said(50, 'move', 'C')], moves: [50], faints: [], end: { left: 'C', right: 'B' }, zero: [] };
  assert.deepEqual(settle(turn, acts).doubted, [], 'the newcomer acts: the plate was right');
});
