// Totals: one game's numbers by side (ui/totals-model.mjs), what the three Totals pages add up from them, and the
// server's route that gives them.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../ui/server.mjs';
import { parseLines, summarize } from '../ui/sessions.mjs';
import { gameRows } from '../ui/games-model.mjs';
import { allTotals, battleOf, gameStats, luckTone, moveFacts, teamTotals, withStats } from '../ui/totals-model.mjs';




const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = (name, file = 'turn-log.jsonl') => readFileSync(join(root, 'fixtures', name, file), 'utf8');

// ---------- one game's numbers ----------
// The moves as the pinned PokéCal lists them: accuracy, category, chance of a side effect.
const moveOf = moveFacts(JSON.parse(readFileSync(join(root, 'node_modules/pokecal/public/mcp-catalogs/moves.json'), 'utf8')));
const active = (you, opp) => ({ you: { left: you[0], right: you[1] }, opp: { left: opp[0], right: opp[1] } });
const pct = (species, n, status) => ({ species, hp: { pct: n }, ...(status ? { status } : {}) });
const pts = (species, cur, max, status) => ({ species, hp: { cur, max }, ...(status ? { status } : {}) });
const move = (place, species, name, targets, more = {}) => ({ type: 'move', side: place.split('.')[0], slot: place.split('.')[1], species, move: name, targets, ...more });
const hp = (place, species, from, to, more = {}) => ({ type: 'hp', side: place.split('.')[0], slot: place.split('.')[1], species, from, to, unit: 'pct', cause: 'move', ...more });
const faint = (place, species) => ({ type: 'faint', side: place.split('.')[0], slot: place.split('.')[1], species });

// Three turns: your Milotic (HP read in points) and Latios against Incineroar, Sneasler and, sent in for Incineroar, Basculegion.
const GAME = [
  { type: 'turn', n: 1, t: 10, active: active([pts('Milotic', 200, 200), pct('Latios', 100)], [pct('Incineroar', 100), pct('Sneasler', 100)]) },
  move('you.left', 'Milotic', 'Muddy Water', ['opp.left', 'opp.right'], { missed: ['opp.right'] }),
  hp('opp.left', 'Incineroar', 100, 60, { crit: true }),
  { type: 'stat', side: 'opp', slot: 'left', species: 'Incineroar', stages: { accuracy: -1 } },
  move('opp.left', 'Incineroar', 'Fake Out', ['you.right']),
  hp('you.right', 'Latios', 100, 90),
  move('opp.right', 'Sneasler', 'Close Combat', ['you.left']),
  hp('you.left', 'Milotic', 200, 100, { unit: 'hp' }),
  { type: 'stat', side: 'opp', slot: 'right', species: 'Sneasler', stages: { def: -1, spd: -1 } },
  move('you.right', 'Latios-Mega', 'Draco Meteor', ['opp.left']),
  hp('opp.left', 'Incineroar', 60, 0),
  faint('opp.left', 'Incineroar'),
  { type: 'switch', side: 'opp', slot: 'left', out: null, in: 'Basculegion' },
  { type: 'turn', n: 2, t: 60, active: active([pts('Milotic', 100, 200), pct('Latios-Mega', 90)], [pct('Basculegion', 100), pct('Sneasler', 100)]) },
  move('opp.left', 'Basculegion', 'Protect', []),
  move('opp.right', 'Sneasler', 'Dire Claw', ['you.left']),
  hp('you.left', 'Milotic', 100, 40, { unit: 'hp' }),
  move('you.left', 'Milotic', 'Scald', ['opp.right']),
  hp('opp.right', 'Sneasler', 100, null),
  // What the next choose screen shows and no message explained.
  hp('you.right', 'Latios-Mega', 90, 50, { cause: 'unknown' }),
  { type: 'turn', n: 3, t: 120, active: active([pts('Milotic', 40, 200, 'psn'), pct('Latios-Mega', 50)], [pct('Basculegion', 100), pct('Sneasler', 70)]) },
  hp('you.left', 'Milotic', 40, 20, { unit: 'hp', cause: 'status', status: 'psn' }),
  { type: 'end', winner: 'you' },
];
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`);
const monOf = (side, species) => side.pokemon.find((m) => m.species === species);
const moveRow = (mon, name) => mon.moves.find((m) => m.move === name);

test('damage is in % of HP, credited to the move that dealt it, and taken only where HP was read', () => {
  const { turns, sides: { you, opp } } = gameStats(GAME, moveOf);
  assert.equal(turns, 3);
  // Milotic: 40% to Incineroar; it took 100 of 200 HP, 60 of 200 and 20 of 200 to poison.
  assert.deepEqual([monOf(you, 'Milotic').dealt, monOf(you, 'Milotic').taken], [40, 90]);
  // A Mega Evolution is the Pokémon it came from. The HP nobody explained goes to their last damaging move before it,
  // which is not Protect.
  assert.deepEqual([monOf(you, 'Latios').dealt, monOf(you, 'Latios').taken, monOf(you, 'Latios-Mega')], [60, 50, undefined]);
  assert.deepEqual([monOf(opp, 'Sneasler').dealt, monOf(opp, 'Incineroar').dealt, monOf(opp, 'Basculegion').dealt], [120, 10, 0]);
  assert.deepEqual([moveRow(monOf(opp, 'Sneasler'), 'Dire Claw').damage, moveRow(monOf(opp, 'Sneasler'), 'Close Combat').damage], [70, 50]);
  // A hit whose HP was not read is a hit with no damage: Sneasler took nothing that was read.
  assert.deepEqual([monOf(opp, 'Sneasler').taken, moveRow(monOf(you, 'Milotic'), 'Scald').hits, moveRow(monOf(you, 'Milotic'), 'Scald').read], [0, 1, 0]);
  // A side's damage adds up over every Pokémon it hit, so it can pass 100%. Poison is taken, and dealt by nobody.
  assert.deepEqual([you.dealt, you.taken, opp.dealt, opp.taken], [100, 140, 130, 100]);
});

test('knock-outs, who fainted, who led and turns on the field go by side and Pokémon', () => {
  const { sides: { you, opp } } = gameStats(GAME, moveOf);
  assert.deepEqual([you.kos, you.fainted, you.left, opp.kos, opp.fainted, opp.left], [1, 0, 4, 0, 1, 3]);
  assert.deepEqual([monOf(you, 'Latios').kos, moveRow(monOf(you, 'Latios'), 'Draco Meteor').kos, monOf(you, 'Milotic').kos], [1, 1, 0]);
  assert.deepEqual(opp.pokemon.map((m) => [m.species, m.lead, m.turns, m.fainted]), [['Incineroar', true, 1, true], ['Sneasler', true, 3, false], ['Basculegion', false, 2, false]]);
  assert.deepEqual(monOf(opp, 'Basculegion').moves.map((m) => [m.move, m.used, m.status]), [['Protect', 1, true]]);
  // A Pokémon that fainted to something that is no move (poison, recoil) is nobody's knock-out.
  const own = gameStats([GAME[0], move('opp.left', 'Incineroar', 'Flare Blitz', ['you.left']), hp('you.left', 'Milotic', 200, 90, { unit: 'hp' }), hp('opp.left', 'Incineroar', 10, 0, { cause: 'recoil' }), faint('opp.left', 'Incineroar')], moveOf).sides;
  assert.deepEqual([own.you.kos, own.you.pokemon.map((m) => m.kos), own.opp.fainted], [1, [0, 0], 1]);
});

test('luck: critical hits, missed moves and side effects against what the moves\' own chances give', () => {
  const { sides: { you, opp } } = gameStats(GAME, moveOf);
  // Three hits of yours (Muddy Water on one, Draco Meteor, Scald), one of them critical; 1 in 24 each is expected.
  assert.deepEqual([you.luck.crits.n, you.luck.crits.of], [1, 3]);
  near(you.luck.crits.expected, 3 / 24);
  // Muddy Water (85%) at two targets, Draco Meteor (90%), Scald (100%): one missed.
  assert.deepEqual([you.luck.missed.n, you.luck.missed.of], [1, 3]);
  near(you.luck.missed.expected, (1 - 0.85 ** 2) + 0.1);
  // Muddy Water's 30% on the one it hit, which came, and Scald's 30% burn, which is not known to have.
  assert.deepEqual([you.luck.effects.n, you.luck.effects.of], [1, 2]);
  near(you.luck.effects.expected, 0.6);
  assert.deepEqual([monOf(you, 'Milotic').crits, monOf(you, 'Milotic').missed, monOf(you, 'Milotic').effects, monOf(you, 'Latios').crits], [1, 1, 1, 0]);
  // Theirs: Fake Out's flinch is certain and Close Combat's drops are its own, so only Dire Claw's 30% is a chance;
  // the poison the next choose screen shows is it. The HP nobody explained is no hit.
  assert.deepEqual([opp.luck.crits.n, opp.luck.crits.of, opp.luck.missed.n, opp.luck.missed.of, opp.luck.missed.expected], [0, 3, 0, 3, 0]);
  assert.deepEqual([opp.luck.effects.n, opp.luck.effects.of, monOf(opp, 'Sneasler').effects], [1, 1, 1]);
  near(opp.luck.effects.expected, 0.3);
  // A move with a high critical-hit ratio is expected to land one in 8, and one that always does, every time.
  const crits = (name) => gameStats([GAME[0], move('you.left', 'Milotic', name, ['opp.left']), hp('opp.left', 'Incineroar', 100, 60)], moveOf).sides.you.luck.crits.expected;
  near(crits('Stone Edge'), 1 / 8);
  near(crits('Flower Trick'), 1);
  // A side effect that cannot show is no chance: the target fainted, or already had a status.
  const burned = gameStats([{ ...GAME[0], active: active([pts('Milotic', 200, 200), pct('Latios', 100)], [pct('Incineroar', 100, 'par'), pct('Sneasler', 100)]) },
    move('you.left', 'Milotic', 'Scald', ['opp.left']), hp('opp.left', 'Incineroar', 100, 60), move('you.right', 'Latios', 'Scald', ['opp.right']), hp('opp.right', 'Sneasler', 30, 0), faint('opp.right', 'Sneasler')], moveOf).sides.you.luck.effects;
  assert.deepEqual([burned.n, burned.of, burned.expected], [0, 0, 0]);
  // With no list of moves nothing is expected, and what the log says is still counted.
  const bare = gameStats(GAME).sides.you.luck;
  assert.deepEqual([bare.crits.n, bare.missed.n, bare.missed.of, bare.missed.expected, bare.effects.of], [1, 1, 1, 0, 0]);
});

test('a figure is marked only when it is a whole event away from what was expected', () => {
  assert.equal(luckTone(2, 0.4), 'good');
  assert.equal(luckTone(0, 0.3), '');
  assert.equal(luckTone(0, 2.4), 'bad');
  // Fewer missed moves than expected is the lucky way round.
  assert.equal(luckTone(3, 1.2, false), 'bad');
  assert.equal(luckTone(1, 2.5, false), 'good');
  // No miss at all is what a log from before misses were marked shows too: not called luck.
  assert.equal(luckTone(0, 6.7, false), '');
});

// ---------- the pages' numbers ----------
const log = (id, created, games) => ({ id, title: id, state: 'done', created, source: { kind: 'live' }, games });
const SIX = ['Latios', 'Metagross', 'Volcarona', 'Rillaboom', 'Annihilape', 'Milotic'];
// The game above as the list of battles has it, and as many more as needed with other results.
const listed = (start, winner, opp, team = SIX) => ({ ...summarize([{ type: 'match', players: { you: 'nyms', opp }, yourTeam: team.join('\n\n') }, ...GAME.slice(0, -1), { type: 'end', winner }])[0], start });
const played = () => {
  const logs = [log('a', '2026-12-27T13:00:00.000Z', [listed(60, 'you', 'syuu'), listed(1500, 'opp', 'Xablau'), listed(2700, null, 'Vitesse')]), log('b', '2026-12-25T10:00:00.000Z', [listed(30, 'you', 'Liam', [])])];
  const stats = Object.fromEntries(logs.map((l) => [l.id, l.games.map(() => gameStats(GAME, moveOf))]));
  return withStats(gameRows(logs), stats);
};

test('all teams: the headline numbers, the luck of both sides, each team and the leaders', () => {
  const all = allTotals(played());
  assert.deepEqual([all.games, all.won, all.lost, all.other, all.wonPct], [4, 2, 1, 1, 67]);
  assert.deepEqual([all.kos, all.dealtPerGame, all.turnsPerGame], [{ you: 4, opp: 0 }, 100, 3]);
  assert.deepEqual([all.luck.you.crits.n, all.luck.you.crits.of, all.luck.opp.effects.n, all.luck.opp.effects.of], [4, 12, 4, 4]);
  near(all.luck.you.missed.expected, 4 * ((1 - 0.85 ** 2) + 0.1));
  // A team is its six; the games whose team was not read stand together, last.
  assert.deepEqual(all.teams.map((x) => [x.key, x.name, x.games, x.won, x.lost, x.other, x.wonPct, x.kos, x.last]), [
    ['Annihilape|Latios|Metagross|Milotic|Rillaboom|Volcarona', 'Latios Metagross', 3, 1, 1, 1, 50, { you: 3, opp: 0 }, '2026-12-27T13:45:00.000Z'],
    ['', null, 1, 1, 0, 0, 100, { you: 1, opp: 0 }, '2026-12-25T10:00:30.000Z']]);
  assert.deepEqual(all.teams[0].six, SIX);
  assert.deepEqual(all.leaders.kos, [{ species: 'Latios', n: 4 }]);
  assert.deepEqual(all.leaders.damage, [{ species: 'Latios', n: 60, games: 4 }, { species: 'Milotic', n: 40, games: 4 }]);
  assert.deepEqual(all.leaders.picked, [{ species: 'Latios', n: 4 }, { species: 'Milotic', n: 4 }]);
  assert.deepEqual(allTotals([]).wonPct, null);
});

test('one team: each of its six, its moves and its games', () => {
  const games = played();
  const team = teamTotals(games.filter((g) => g.you.teamKey));
  assert.deepEqual([team.games, team.won, team.lost, team.other, team.wonPct], [3, 1, 1, 1, 50]);
  // The two that were picked first, then the rest of the six, which never played.
  assert.deepEqual(team.pokemon.map((m) => [m.species, m.picked, m.led, m.won, m.lost, m.other]), [
    ['Latios', 3, 3, 1, 1, 1], ['Milotic', 3, 3, 1, 1, 1], ['Annihilape', 0, 0, 0, 0, 0], ['Metagross', 0, 0, 0, 0, 0], ['Rillaboom', 0, 0, 0, 0, 0], ['Volcarona', 0, 0, 0, 0, 0]]);
  const milotic = team.pokemon[1];
  // Damage and turns are a game's, over the games it was picked in; knock-outs and faints are counted.
  assert.deepEqual([milotic.dealt, milotic.taken, milotic.turns, milotic.kos, milotic.fainted, milotic.crits, milotic.missed, milotic.effects], [40, 90, 3, 0, 0, 3, 3, 3]);
  // Game by game, newest first as given: whether it was picked, and how that game went.
  assert.deepEqual([milotic.played, team.pokemon[2].played, team.pokemon[2].dealt], [['none', 'lost', 'won'], [null, null, null], null]);
  assert.deepEqual(team.moves.map((m) => [m.species, m.move, m.used, m.missed, m.crits, m.perHit, m.kos, m.status]), [
    ['Latios', 'Draco Meteor', 3, 0, 0, 60, 3, false], ['Milotic', 'Muddy Water', 3, 3, 3, 40, 0, false], ['Milotic', 'Scald', 3, 0, 0, null, 0, false]]);
  assert.deepEqual(team.rows.map((r) => [r.id, r.game, r.result, r.opp, r.turns, r.picked, r.dealt, r.kos, r.fainted]), [
    ['a', 2, 'none', 'Vitesse', 3, ['Milotic', 'Latios'], 100, 1, 0], ['a', 1, 'lost', 'Xablau', 3, ['Milotic', 'Latios'], 100, 1, 0], ['a', 0, 'won', 'syuu', 3, ['Milotic', 'Latios'], 100, 1, 0]]);
  // The games with no team read are a team of their own kind: only who played is known.
  assert.deepEqual(teamTotals(games.filter((g) => !g.you.teamKey)).pokemon.map((m) => [m.species, m.picked]), [['Latios', 1], ['Milotic', 1]]);
  assert.deepEqual([battleOf(games, 'a', 1).opp.player, battleOf(games, 'a', 7), battleOf(games, 'zz', 0)], ['Xablau', null, null]);
});

test('a game the numbers do not cover is left out, and so is a row that is no game', () => {
  const logs = [log('a', '2026-12-27T13:00:00.000Z', [listed(60, 'you', 'syuu')]), { id: 'live', state: 'live', created: '2026-12-28T10:00:00.000Z', source: { kind: 'live' }, games: [] }];
  assert.deepEqual(withStats(gameRows(logs), {}).length, 0);
  assert.deepEqual(withStats(gameRows(logs), { a: [gameStats(GAME, moveOf)] }).map((g) => [g.id, g.game, g.stats.turns]), [['a', 0, 3]]);
});

// ---------- the server ----------
let server, base, dir;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tracker-totals-'));
  server = createApp({ sessionsDir: dir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await new Promise((r) => server.close(r)); rmSync(dir, { recursive: true, force: true }); });
const add = async (name) => (await (await fetch(`${base}/api/import/file?name=turn-log.jsonl`, { method: 'POST', body: fixture(name) })).json()).id;

test('the server gives every game of every battle its numbers, with the chances from PokéCal\'s moves', async () => {
  assert.deepEqual(await (await fetch(`${base}/api/totals`)).json(), {});
  const ladder = await add('ipad-ladder-1'), broadcast = await add('floette-window2');
  const totals = await (await fetch(`${base}/api/totals`)).json();
  const logs = await (await fetch(`${base}/api/logs`)).json();
  // A game of the list has its numbers at the same place: a capture of three games has three.
  assert.deepEqual(Object.fromEntries(logs.map((l) => [l.id, l.games.length])), { [ladder]: 1, [broadcast]: 3 });
  assert.deepEqual(Object.fromEntries(Object.entries(totals).map(([id, games]) => [id, games.length])), { [ladder]: 1, [broadcast]: 3 });
  const [{ turns, sides: { you, opp } }] = totals[ladder];
  // The iPad game: five turns; your Golisopod knocked out three of their four, and two of yours fainted.
  assert.deepEqual([turns, logs.find((l) => l.id === ladder).games[0].turns], [5, 5]);
  assert.deepEqual([you.kos, you.fainted, you.left, opp.left, monOf(you, 'Golisopod').kos], [4, 2, 2, 0, 3]);
  // Their Muddy Water is 85% at two targets with a 30% side effect in PokéCal's list, and it lowered accuracy once.
  assert.deepEqual([opp.luck.effects.n, opp.luck.effects.of, opp.luck.crits.n], [1, 1, 3]);
  near(opp.luck.effects.expected, 0.3);
  near(opp.luck.missed.expected, 1 - 0.85 ** 2);
  // The chances go by the board the game loop has at each move: your Basculegion moved with the accuracy that Muddy
  // Water lowered (100 × 3/4), and its Last Respects into Sneasler's Protect was no move that could miss.
  near(you.luck.missed.expected, 0.25);
  assert.deepEqual([you.luck.missed.of, you.luck.crits.unknown, opp.luck.effects.unknown], [6, 0, 0]);
  // The rows of the list and the numbers go together.
  const games = withStats(gameRows(logs), totals);
  assert.equal(games.length, 4);
  assert.equal(allTotals(games).games, 4);
  // A correction changes the numbers with the log.
  const full = await (await fetch(`${base}/api/logs/${ladder}`)).json();
  const at = full.events.findIndex((e) => e.type === 'faint' && e.side === 'opp');
  const edited = await fetch(`${base}/api/logs/${ladder}/edit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rev: full.rev, op: 'delete', index: at }) });
  assert.equal(edited.status, 200, await edited.clone().text());
  assert.equal((await (await fetch(`${base}/api/totals`)).json())[ladder][0].sides.you.kos, 3);
});

test('Totals is a page of the app, and a tab on the other two', async () => {
  for (const file of ['totals.html', 'totals.js', 'totals-model.mjs']) assert.equal((await fetch(`${base}/${file}`)).status, 200, file);
  for (const page of ['index.html', 'replay.html', 'totals.html']) {
    const nav = (await (await fetch(`${base}/${page}`)).text()).match(/<nav class="page-nav"[^]*?<\/nav>/)[0];
    assert.deepEqual([...nav.matchAll(/<a ([^>]*)>([^<]+)</g)].map((m) => `${m[2]}${m[1].includes('aria-current="page"') ? '*' : ''}`),
      ['Import', 'Battles', 'Totals'].map((name) => `${name}${{ 'index.html': 'Import', 'replay.html': 'Battles', 'totals.html': 'Totals' }[page] === name ? '*' : ''}`), page);
    assert.ok(nav.includes('href="./totals.html"'), page);
  }
});
