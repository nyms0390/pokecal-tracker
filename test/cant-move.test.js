// The lines of the turn log for a Pokémon that could not move (`cant`) and for a roll the game showed (`roll`),
// docs/design.md: a fixture's reading, as it is and with messages added, through the parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = (name, file = 'turn-log.jsonl') => readFileSync(join(root, 'fixtures', name, file), 'utf8');

// A fixture's reading with lines changed, through the parser.
function parsed(name, change = (rows) => rows) {
  const rows = change(fixture(name, 'ocr.jsonl').trim().split('\n').map((l) => JSON.parse(l)));
  rows.sort((a, b) => (a.profile ? -1 : b.profile ? 1 : a.t - b.t));
  const dir = mkdtempSync(join(tmpdir(), 'pokecal-cant-'));
  try {
    writeFileSync(join(dir, 'ocr.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    execFileSync(process.execPath, ['parse.mjs', join(dir, 'ocr.jsonl'), join(dir, 'turn-log.jsonl')], { cwd: root, stdio: 'pipe' });
    return readFileSync(join(dir, 'turn-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const said = (t, text) => ({ t, frame: `x${t}`, i: 0, regions: { msg: [{ text, conf: 1, x: 0.1, y: 0.85 }] } });
const lines = (log, type) => log.filter((e) => e.type === type).map(({ t, side, slot, species, reason, what, n, item, failed }) => ({ t, side, slot, species, ...(reason ? { reason } : {}), ...(what ? { what } : {}), ...(n ? { n } : {}), ...(item ? { item } : {}), ...(failed ? { failed } : {}) }));
const noVideo = ({ video, ...e }) => e;
const plainLog = (name) => fixture(name).trim().split('\n').map((l) => noVideo(JSON.parse(l)));

test('a flinch the game showed is a line of the log, in both languages', () => {
  // live-2, game 2: "八爪武師畏縮了，無法使出招式！" after the opponent's Fake Out.
  assert.deepEqual(lines(parsed('live-2'), 'cant'), [{ t: 981.27, side: 'you', slot: 'left', species: 'Grapploct', reason: 'flinch' }]);
  // The broadcast: "The opposing Glimmora flinched and couldn't move!" after Rillaboom's Fake Out.
  const en = parsed('floette-window2');
  assert.deepEqual(lines(en, 'cant'), [{ t: 206.5, side: 'opp', slot: 'right', species: 'Glimmora', reason: 'flinch' }]);
  const line = en.find((e) => e.type === 'cant');
  assert.deepEqual([line.src, line.conf, line.raw], ['ocr', 'sure', "The opposing Glimmora flinched and couldn't move!"]);
});

test('paralysis, sleep and a freeze that kept a Pokémon from moving are lines too', () => {
  // live-2 after the opponent's Head Smash at 991.77 s; 八爪武師 (Grapploct) stands on your left.
  for (const [text, reason] of [['八爪武師因身體麻痺而無法行動！', 'par'], ['八爪武師正在呼呼大睡。', 'slp'], ['八爪武師因凍住了而無法行動！', 'frz']]) {
    const zh = parsed('live-2', (rows) => [...rows, said(993.1, text)]);
    assert.deepEqual(lines(zh, 'cant').filter((e) => e.t === 993.1), [{ t: 993.1, side: 'you', slot: 'left', species: 'Grapploct', reason }], text);
  }
  // The broadcast, in place of the hit of Fake Out at 191.25 s. "It can't move!" is the second half of the same message.
  for (const [text, reason] of [['The opposing Glimmora is paralyzed!', 'par'], ['The opposing Glimmora is fast asleep.', 'slp'], ['The opposing Glimmora is frozen solid!', 'frz']]) {
    const en = parsed('floette-window2', (rows) => [...rows.filter((r) => r.t !== 191.25), said(191.25, text), said(192, "It can't move!")]);
    assert.deepEqual(lines(en, 'cant').filter((e) => e.t < 200), [{ t: 191.25, side: 'opp', slot: 'right', species: 'Glimmora', reason }], text);
  }
  // A message that a status begins is no such line.
  const starts = parsed('floette-window2', (rows) => [...rows.filter((r) => r.t !== 191.25), said(191.25, 'The opposing Glimmora is paralyzed, so it may be unable to move!')]);
  assert.deepEqual(lines(starts, 'cant').filter((e) => e.t < 200), []);
});

test('the same message read twice is one line', () => {
  const zh = parsed('live-2', (rows) => [...rows, said(993.1, '八爪武師因身體麻痺而無法行動！'), said(994.3, '八爪武師因身體麻痺而無法行動')]);
  assert.equal(lines(zh, 'cant').filter((e) => e.reason === 'par').length, 1);
});

test('a confused Pokémon about to move is a roll line; hitting itself stays an HP line', () => {
  const zh = parsed('live-2', (rows) => [...rows, said(993.1, '八爪武師正在混亂中！'), said(994.6, '不知所以地攻擊了自己！')]);
  assert.deepEqual(lines(zh, 'roll'), [{ t: 993.1, side: 'you', slot: 'left', species: 'Grapploct', what: 'confusion' }]);
  assert.deepEqual(zh.filter((e) => e.type === 'hp' && e.cause === 'confusion').map((e) => [e.t, e.species]), [[994.6, 'Grapploct']]);
  const en = parsed('floette-window2', (rows) => [...rows.filter((r) => r.t !== 191.25), said(191.25, 'The opposing Glimmora is confused!')]);
  assert.deepEqual(lines(en, 'roll').filter((e) => e.t < 200), [{ t: 191.25, side: 'opp', slot: 'right', species: 'Glimmora', what: 'confusion' }]);
  // Becoming confused is not a roll.
  const starts = parsed('floette-window2', (rows) => [...rows.filter((r) => r.t !== 191.25), said(191.25, 'The opposing Glimmora became confused!')]);
  assert.deepEqual(lines(starts, 'roll').filter((e) => e.t < 200), []);
});

test('a hit count, a Quick Claw and a Focus Band are roll lines each time the game says so', () => {
  // The hit count belongs to the move before it: the opponent's Head Smash here, whatever the move.
  const zh = parsed('live-2', (rows) => [...rows, said(993.1, '擊中了３次！'), said(995, '八爪武師用了先制之爪後，行動變快了！'), said(997, '八爪武師用了先制之爪後，行動變快了！')]);
  assert.deepEqual(lines(zh, 'roll'), [
    { t: 993.1, side: 'opp', slot: 'right', species: 'Arcanine-Hisui', what: 'hits', n: 3 },
    { t: 995, side: 'you', slot: 'left', species: 'Grapploct', what: 'item', item: 'Quick Claw' },
  ], 'the second reading, two seconds on, is the same message');
  assert.equal(zh.filter((e) => e.type === 'reveal' && e.item === 'Quick Claw').length, 1);
  const en = parsed('floette-window2', (rows) => [...rows.filter((r) => r.t !== 191.25), said(191.25, 'The Pokémon was hit 2 times!'), said(193, 'The opposing Glimmora hung on using its Focus Band!')]);
  assert.deepEqual(lines(en, 'roll').filter((e) => e.t < 200), [
    { t: 191.25, side: 'you', slot: 'right', species: 'Rillaboom', what: 'hits', n: 2 },
    { t: 193, side: 'opp', slot: 'right', species: 'Glimmora', what: 'item', item: 'Focus Band' },
  ]);
  // A Focus Sash is no roll.
  const sash = parsed('floette-window2', (rows) => [...rows.filter((r) => r.t !== 191.25), said(191.25, 'The opposing Glimmora hung on using its Focus Sash!')]);
  assert.deepEqual(lines(sash, 'roll').filter((e) => e.t < 200), []);
});

test('a Protect in the turn after one says whether it worked; a first one says nothing', () => {
  // The broadcast, game 3: Whimsicott's Protect in turn 1 (1012.25 s), turn 2 from 1031.5 s.
  assert.deepEqual(lines(parsed('floette-window2'), 'roll'), [], 'no Protect of the fixture follows another');
  const again = (...after) => lines(parsed('floette-window2', (rows) => [...rows.filter((r) => !(r.t >= 1036 && r.t <= 1046)), said(1040, 'The opposing Whimsicott used Protect!'), ...after]), 'roll').filter((e) => e.t >= 1040 && e.t < 1046);
  assert.deepEqual(again(said(1042, 'But it failed!')), [{ t: 1042, side: 'opp', slot: 'left', species: 'Whimsicott', what: 'protect', failed: true }]);
  assert.deepEqual(again(said(1042, 'The opposing Whimsicott protected itself!'), said(1045, 'The opposing Whimsicott protected itself!')),
    [{ t: 1042, side: 'opp', slot: 'left', species: 'Whimsicott', what: 'protect' }]);
  assert.deepEqual(again(), [], 'neither message read: nothing is said');
});

test('nothing else of the fixtures\' logs changes', () => {
  for (const name of ['live-1', 'live-2', 'ipad-ladder-1', 'floette-window2']) {
    const now = parsed(name).map(noVideo).filter((e) => e.type !== 'cant' && e.type !== 'roll');
    assert.deepEqual(now, plainLog(name).filter((e) => e.type !== 'cant' && e.type !== 'roll'), name);
  }
});
