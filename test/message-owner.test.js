// Whose a reading is: a message read once more while it leaves the box is that message, not a new one, and a miss
// line belongs to the last move only where that move can be the one that missed. Built readings, through the parser.
// The acceptance cases of the turn solver (docs/design.md, "Turn solver"), from a game of 2027-01-02.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const line = (text, x = 0.17) => [{ text, conf: 1, x, y: 0.42 }];

// A battle as ocr.jsonl lines (the player's view: your HP is "cur/max", the opponent's a percentage).
// say(t, message, x) is one sample; shown(t, message, samples) is the message standing in the box, a sample each 0.25 s.
function battle(start, leads, theirs) {
  const rows = [];
  const add = (t, choose, regions) => rows.push({ t, choose, regions });
  const b = {
    choose(t, mons) {
      const regions = Object.fromEntries(Object.entries(mons).flatMap(([slot, [name, hp]]) => [[slot, line(name)], [`${slot}_hp`, line(hp)]]));
      add(t, true, regions); add(t + 0.25, true, regions);
    },
    say(t, msg, x) { add(t, false, { msg: line(msg, x) }); },
    shown(t, msg, samples = 6) { for (let i = 0; i < samples; i++) b.say(t + i / 4, msg); },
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
  b.say(1, theirs);
  b.say(4, leads);
  b.choose(10, start);
  return b;
}
const faints = (log) => log.filter((e) => e.type === 'faint').map((e) => [e.side, e.species]);
const moves = (log) => log.filter((e) => e.type === 'move').map((e) => [e.move, e.targets, e.missed]);

// ---------- a message that leaves the box ----------
const MIRROR = { you_left: ['巨金怪', '187/187'], you_right: ['熾焰咆哮虎', '170/170'], opp_left: ['巨金怪', '100%'], opp_right: ['烈咬陸鯊', '100%'] };
const mirror = () => {
  const b = battle(MIRROR, '上吧！巨金怪和熾焰咆哮虎！', '訓練家派出了巨金怪和烈咬陸鯊！');
  b.shown(20, '熾焰咆哮虎使出了閃焰衝鋒！');
  b.plate(22, 'opp_left', '巨金怪', '100%', '40%', '0%', '0%');
  b.shown(23, '對手的巨金怪倒下了！');
  return b;
};

test('the end of a message, read once as it leaves the box, is not a second message', () => {
  const b = mirror();
  b.say(24.5, '金怪倒下了！', 0.32); // the last sample: its start already out of the box
  const log = b.log();
  assert.deepEqual(faints(log), [['opp', 'Metagross']]);
  assert.deepEqual(log.filter((e) => e.side === 'you' && e.species === 'Metagross' && e.type !== 'lead'), [], 'nothing happened to your own');
});

test('the end of any message is left out, whatever it says', () => {
  const b = battle(MIRROR, '上吧！巨金怪和熾焰咆哮虎！', '訓練家派出了巨金怪和烈咬陸鯊！');
  b.shown(20, '對手的烈咬陸鯊使出了劍舞！');
  b.shown(22, '對手的烈咬陸鯊的攻擊大幅提高了！');
  b.say(23.5, '烈咬陸鯊的攻擊大幅提高了！', 0.32);
  b.say(23.5 + 0.2, '攻擊大幅提高了！', 0.55); // caught twice on its way out, further right each time
  const boosts = b.log().filter((e) => e.type === 'boost' || e.type === 'stat' || /攻擊大幅提高了/.test(e.raw ?? ''));
  assert.deepEqual(boosts.map((e) => [e.side, e.raw]), [['opp', '對手的烈咬陸鯊的攻擊大幅提高了！']]);
});

test('a second message that ends like the first is read when it stands in the box like any message', () => {
  // Your own Metagross faints right after the opponent's: its line is the end of theirs, shown whole at the usual place.
  const b = mirror();
  b.shown(24.5, '巨金怪倒下了！');
  assert.deepEqual(faints(b.log()), [['opp', 'Metagross'], ['you', 'Metagross']]);
  // Also when the first was caught leaving in between.
  const c = mirror();
  c.say(24.5, '金怪倒下了！', 0.32);
  c.shown(24.75, '巨金怪倒下了！');
  assert.deepEqual(faints(c.log()), [['opp', 'Metagross'], ['you', 'Metagross']]);
});

// ---------- a miss line and the move before it ----------
const APES = { you_left: ['棄世猴', '198/198'], you_right: ['美納斯', '201/201'], opp_left: ['米立龍', '100%'], opp_right: ['烈咬陸鯊', '100%'] };
const apes = () => battle(APES, '上吧！棄世猴和美納斯！', '訓練家派出了米立龍和烈咬陸鯊！');

test('a miss that names the partner of a Pokémon whose move hit a foe is not a miss of that move', () => {
  // The opponent's spread move was not read: it hit Annihilape and missed Milotic, after Rage Fist had hit.
  const b = apes();
  b.shown(20, '棄世猴使出了憤怒之拳！');
  b.plate(21.5, 'opp_left', '米立龍', '100%', '98%', '62%', '62%', '62%');
  b.shown(23, '沒有擊中美納斯！', 2);
  b.plate(24.5, 'you_left', '棄世猴', '198/198', '167/198', '138/198', '138/198', '138/198');
  b.choose(40, { ...APES, you_left: ['棄世猴', '138/198'], opp_left: ['米立龍', '62%'] });
  const log = b.log();
  assert.deepEqual(moves(log), [['Rage Fist', ['opp.left'], undefined]]);
  assert.ok(log.every((e) => !('missed' in e)), 'no move of the log missed');
  assert.deepEqual(log.filter((e) => e.type === 'hp' && e.species === 'Tatsugiri').map((e) => [e.from, e.to, e.cause]), [[100, 62, 'move']]);
});

test('the same when the foe is named by a result line after the miss line', () => {
  const b = apes();
  b.shown(20, '棄世猴使出了憤怒之拳！');
  b.shown(22, '沒有擊中美納斯！', 2);
  b.shown(23, '對對手的米立龍效果絕佳！', 3);
  b.choose(40, { ...APES, opp_left: ['米立龍', '30%'] });
  assert.deepEqual(moves(b.log()), [['Rage Fist', ['opp.left'], undefined]]);
});

test('a miss that names the partner is the move’s own when the move hit nothing else and no foe is left to move', () => {
  // Both foes have moved, so no move of theirs can have gone unread: the miss is Rage Fist's, aimed at the partner.
  const b = apes();
  b.shown(14, '對手的米立龍使出了守住！', 3);
  b.shown(17, '對手的烈咬陸鯊使出了劍舞！', 3);
  b.shown(20, '棄世猴使出了憤怒之拳！');
  b.shown(22, '沒有擊中美納斯！', 2);
  b.choose(40, APES);
  assert.deepEqual(moves(b.log()).at(-1), ['Rage Fist', ['you.right'], ['you.right']]);
});

test('the same miss is an unread move of a foe while one of them has yet to move', () => {
  const b = apes();
  b.shown(20, '棄世猴使出了憤怒之拳！');
  b.shown(22, '沒有擊中美納斯！', 2);
  b.choose(40, APES);
  assert.deepEqual(moves(b.log()), [['Rage Fist', [], undefined]]);
});

test('a move that hits all around can miss the partner after it hit a foe', () => {
  const b = battle({ ...APES, you_left: ['烈咬陸鯊', '183/183'] }, '上吧！烈咬陸鯊和美納斯！', '訓練家派出了米立龍和烈咬陸鯊！');
  b.shown(20, '烈咬陸鯊使出了地震！');
  b.shown(22, '對對手的烈咬陸鯊效果絕佳！', 3);
  b.shown(23, '沒有擊中美納斯！', 2);
  b.choose(40, { ...APES, you_left: ['烈咬陸鯊', '183/183'], opp_left: ['米立龍', '70%'], opp_right: ['烈咬陸鯊', '30%'] });
  const [[move, targets, missed]] = moves(b.log());
  assert.deepEqual([move, [...targets].sort(), missed], ['Earthquake', ['opp.left', 'opp.right', 'you.right'], ['you.right']]);
});
