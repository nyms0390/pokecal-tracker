// The turn solver (turn-solver.mjs): which move each result of a turn belongs to. First asked directly, with moves
// and results made up by hand; then through the parser, with built readings of a battle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COST, explain } from '../turn-solver.mjs';

// ---------- the solver alone ----------
const attack = (t, side, slot, kind = 'normal') => ({ t, side, slot, kind, damaging: true });
const FREE = { you: 2, opp: 2 }, NONE = { you: 0, opp: 0 };
const moveOf = (given) => given.map((g) => (g.move != null ? g.move : g.unseen ? 'unseen' : null));

test('a result goes to the move whose line stands before it', () => {
  const moves = [attack(20, 'you', 'left'), attack(24, 'opp', 'left')];
  const evidence = [{ t: 22, kind: 'hit', place: 'opp.right' }, { t: 26, kind: 'hit', place: 'you.left' }];
  assert.deepEqual(moveOf(explain({ moves, free: FREE, evidence })), [0, 1]);
});

test('a move for one target has one: a second Pokémon named after it was hit by a move nobody read', () => {
  const moves = [attack(20, 'you', 'left')];
  const evidence = [{ t: 22, kind: 'hit', place: 'opp.left' }, { t: 25, kind: 'hit', place: 'opp.right' }];
  assert.deepEqual(moveOf(explain({ moves, free: FREE, evidence })), [0, 'unseen']);
  // With nobody left who could have moved unread, nothing explains the second line.
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence })), [0, null]);
});

test('a move that hits everyone around takes every Pokémon it can reach, and never its user', () => {
  const moves = [attack(20, 'you', 'left', 'allAdjacent')];
  const evidence = [{ t: 22, kind: 'hit', place: 'opp.left' }, { t: 23, kind: 'miss', place: 'you.right' }, { t: 24, kind: 'drop', place: 'you.left' }];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence })), [0, 0, null]);
});

test('a status move does no damage: a hit after its line belongs to the attack before it, read late', () => {
  const moves = [attack(20, 'you', 'left'), { t: 22, side: 'you', slot: 'right', kind: 'self', damaging: false }];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence: [{ t: 24, kind: 'hit', place: 'opp.left' }] })), [0]);
});

test('a miss on the partner is an unread move of the other side while one of them has yet to move', () => {
  const moves = [attack(20, 'you', 'left')], evidence = [{ t: 22, kind: 'miss', place: 'you.right' }];
  assert.deepEqual(moveOf(explain({ moves, free: { you: 1, opp: 1 }, evidence })), ['unseen']);
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence })), [0]);
  assert.ok(COST.UNSEEN_MOVE < COST.OWN_SIDE && COST.OWN_SIDE < COST.UNEXPLAINED_LINE);
});

test('one hit is one HP drop: a second drop on the same Pokémon is not the same move’s', () => {
  const moves = [attack(20, 'you', 'left')];
  const evidence = [{ t: 21, kind: 'hit', place: 'opp.left', paired: true }, { t: 25, kind: 'drop', place: 'opp.left' }];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence })), [0, null]);
});

test('a drop long after a move’s line is not that move’s', () => {
  const moves = [attack(20, 'you', 'left')];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence: [{ t: 27, kind: 'drop', place: 'opp.left' }] })), [0]);
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence: [{ t: 31, kind: 'drop', place: 'opp.left' }] })), [null]);
});

test('where two moves explain a drop equally well, neither is said to have done it', () => {
  const moves = [attack(20, 'opp', 'left'), attack(24, 'opp', 'right')];
  const evidence = [{ t: null, from: 10, until: Infinity, kind: 'drop', place: 'you.left' }];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence })), [null]);
  // A line that settles one of them settles the other too.
  const more = [{ t: 26, kind: 'hit', place: 'you.right' }, ...evidence];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence: more })), [1, 0]);
});

test('a critical hit that names nobody is of the move before it', () => {
  const moves = [attack(20, 'you', 'left'), attack(24, 'you', 'right')];
  const evidence = [{ t: 22, kind: 'hit', place: 'opp.left' }, { t: 25, kind: 'drop', place: 'opp.right' }, { t: 26, kind: 'crit', place: null }];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence })), [0, 1, 1]);
});

test('a flinch is told when its Pokémon would have moved: it belongs to an attack earlier in the turn', () => {
  const moves = [attack(20, 'you', 'left'), { t: 23, side: 'you', slot: 'right', kind: 'self', damaging: false }];
  assert.deepEqual(moveOf(explain({ moves, free: NONE, evidence: [{ t: 25, kind: 'flinch', place: 'opp.right' }] })), [0]);
});

// ---------- through the parser ----------
const root = fileURLToPath(new URL('../', import.meta.url));
const line = (text) => [{ text, conf: 1, x: 0.17, y: 0.42 }];
// A battle as ocr.jsonl lines (the player's view: your HP is "cur/max", the opponent's a percentage).
function battle() {
  const rows = [];
  const add = (t, choose, regions) => rows.push({ t, choose, regions });
  const b = {
    choose(t, mons) {
      const regions = Object.fromEntries(Object.entries(mons).flatMap(([slot, [name, hp]]) => [[slot, line(name)], [`${slot}_hp`, line(hp)]]));
      add(t, true, regions); add(t + 0.25, true, regions);
    },
    say(t, msg, samples = 3) { for (let i = 0; i < samples; i++) add(t + i / 4, false, { msg: line(msg) }); },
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
const moves = (log) => log.filter((e) => e.type === 'move').map((e) => [e.move, [...e.targets].sort(), e.missed]);
const hits = (log) => log.filter((e) => e.type === 'hp').map((e) => [e.species, e.cause, e.effect ?? null, Boolean(e.crit)]);

test('a move that hits both foes and misses one of them: both are its targets, one is missed and takes no hit', () => {
  const b = battle();
  b.say(20, '對手的烈咬陸鯊使出了岩崩！');
  b.plate(21.5, 'you_left', '皮可西', '202/202', '180/202', '150/202', '150/202', '150/202');
  b.say(23, '沒有擊中熾焰咆哮虎！');
  b.choose(40, { ...START, you_left: ['皮可西', '150/202'] });
  const log = b.log();
  assert.deepEqual(moves(log), [['Rock Slide', ['you.left', 'you.right'], ['you.right']]]);
  assert.deepEqual(hits(log), [['Clefable', 'move', null, false]]);
});

test('a critical hit after the second of two moves is of that move, not of the hit before it', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.say(22, '對對手的風妖精效果絕佳！');
  b.say(23.5, '皮可西使出了月亮之力！');
  b.plate(24.5, 'opp_right', '烈咬陸鯊', '100%', '70%', '30%', '30%', '30%');
  b.say(25.75, '擊中了要害！');
  b.choose(40, { ...START, opp_left: ['風妖精', '40%'], opp_right: ['烈咬陸鯊', '30%'] });
  const log = b.log();
  assert.deepEqual(moves(log), [['Flare Blitz', ['opp.left'], undefined], ['Moonblast', ['opp.right'], undefined]]);
  assert.deepEqual(hits(log), [['Whimsicott', 'move', 'super', false], ['Garchomp', 'move', null, true]]);
});

test('a result line read after the line of a move that cannot have done it belongs to the move before', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.say(22, '皮可西使出了冥想！');
  b.say(24, '對對手的風妖精效果絕佳！');
  b.choose(40, { ...START, opp_left: ['風妖精', '40%'] });
  assert.deepEqual(moves(b.log()), [['Flare Blitz', ['opp.left'], undefined], ['Calm Mind', [], undefined]]);
});

test('two moves in a row by different Pokémon each keep their own result', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.plate(21, 'opp_left', '風妖精', '100%', '70%', '40%', '40%', '40%');
  b.say(22, '對手的烈咬陸鯊使出了尖石攻擊！');
  b.say(24, '對熾焰咆哮虎效果絕佳！');
  b.choose(40, { ...START, you_right: ['熾焰咆哮虎', '60/170'], opp_left: ['風妖精', '40%'] });
  const log = b.log();
  assert.deepEqual(moves(log), [['Flare Blitz', ['opp.left'], undefined], ['Stone Edge', ['you.right'], undefined]]);
  assert.deepEqual(hits(log), [['Whimsicott', 'move', null, false], ['Incineroar', 'move', 'super', false]]);
});

test('a second Pokémon named after a one-target move is not added to it, and no move line is made up for it', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.say(22, '對對手的風妖精效果絕佳！');
  b.say(26, '對對手的烈咬陸鯊效果絕佳！'); // Clefable's move, its line not read
  b.choose(40, { ...START, opp_left: ['風妖精', '40%'], opp_right: ['烈咬陸鯊', '50%'] });
  const log = b.log();
  assert.deepEqual(moves(log), [['Flare Blitz', ['opp.left'], undefined]]);
  assert.deepEqual(hits(log).map(([species]) => species), ['Whimsicott', 'Garchomp']);
});

test('a Pokémon that flinched was the target of the attack before', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了擊掌奇襲！');
  b.say(23, '對手的烈咬陸鯊畏縮了，無法使出招式！');
  b.choose(40, START);
  assert.deepEqual(moves(b.log()), [['Fake Out', ['opp.right'], undefined]]);
});

test('a faint line read again cut short, seconds later, is no second faint', () => {
  const b = battle();
  b.say(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.say(22, '對手的風妖精倒下了！', 4);
  b.say(26.5, '對手的風妖精倒', 1);
  const faints = b.log().filter((e) => e.type === 'faint');
  assert.deepEqual(faints.map((e) => [e.side, e.species]), [['opp', 'Whimsicott']]);
});
