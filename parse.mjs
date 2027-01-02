// OCR JSON lines (ocr.swift / fasttrack.swift) -> turn log JSON lines (docs/battle-tracker.md "Turn log format").
// Usage: node parse.mjs <ocr.jsonl> <turn-log.jsonl> [--repo <PokéCal checkout, default: the pinned node_modules/pokecal>] [--video <name>] [--profile <name|path>] [--team <Showdown paste>] [--teams <teams-seen.jsonl>] [--team-out <team.json>]
// --team: a header "Nickname (Species) @ Item" names one of the player's own Pokémon (see "nicknames" below).
// The source profile (profiles/*.json) comes from --profile, else fasttrack's header line, else ipad-zh.
// It sets the message language (zh-TW or en templates) and how own HP reads (hp or pct).
// No dependencies. Code only: regex templates + catalog fuzzy matching.
import { creditDisguise } from './disguise.mjs';
import { GameState, hpShareOf, SETTERS, SETTING_ABILITIES, SETTING_MOVES, SPREAD_TARGET, TEAM_SIZE } from './game-state.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { loadLexicon, match, levenshtein, megaForm, speciesName, battleForm, sameInBattle } from './lexicon.mjs';
import { alike, messageSightings, popupSightings, SAME_GAP_S } from './sightings.mjs';
import { COST, explain } from './turn-solver.mjs';
import * as zh from './templates.mjs';
import * as en from './templates-en.mjs';
import { assignSheets, sheetPaste, sheetsFromReads } from './team-sheet.mjs';
import { lastVisit, MENU_VISIT, otherTeam, teamCards, teamPaste, teamsFromReads } from './own-team.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const [inPath, outPath] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const repo = opt('--repo', undefined);
const lex = loadLexicon(repo);
// A battle saved from the app or the website holds its turn log (lines with a type), its reading and the teams seen
// between two readers (lines with an "at"), which stand in for --teams.
const allRows = readFileSync(inPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), seenBetween = (r) => r.at != null && r.t == null;
const rows = allRows.filter((r) => typeof r.type !== 'string' && !seenBetween(r));
const allFrames = rows.filter((r) => r.regions);
const live = !!rows[0]?.live; // from a capture, which may still be running
const profileArg = opt('--profile', rows.find((r) => r.profile)?.profile ?? 'ipad-zh');
const profile = JSON.parse(readFileSync(profileArg.endsWith('.json') ? profileArg : new URL(`./profiles/${profileArg}.json`, import.meta.url), 'utf8'));
const EN = profile.language === 'en';
const { END_KINDS } = zh;
const { TEMPLATES, STAT_NAMES, STAT_AMOUNTS } = EN ? en : zh;
const bannerRegions = (profile.banners ?? [{ name: 'ability' }]).map((b) => b.name);
// Own HP as cur/max (iPad, own side) or % (broadcast: both sides).
const pctSide = (side) => side === 'opp' || profile.ownHp === 'pct';
const unitOf = (side) => (pctSide(side) ? 'pct' : 'hp');

const CJK = /[㐀-鿿]/g;
const cjkCount = (s) => (s.match(CJK) ?? []).length;
const letters = (s) => (s.match(/[A-Za-z]/g) ?? []).length;
const lines = (f, region) => f.regions[region] ?? [];
const text = (f, region) => lines(f, region).map((l) => l.text).join('');

// ---------- HP as read ----------
// Every question the parser asks of an HP box is answered here: whether a screen shows a battle, where a game starts,
// what a turn's plate says and what a plate showed during the turn. The "/" or "%" is often misread, as a digit or a
// letter, or lost.
const CLEAR_HP = /^(\d{1,3})\s*\/\s*(\d{2,3})$/; // HP in points read with its "/"
// A number with its "/" or "%": HP beyond doubt.
const hpMarked = (raw) => /\d\s*[/%％]/.test(raw);
// What may be HP with its mark misread or lost: two digits, at most one letter. Proof of nothing by itself.
const hpLike = (raw) => (raw.match(/\d/g) ?? []).length >= 2 && (raw.match(/\p{L}/gu) ?? []).length <= 1;
// HP in points that is full, its "/" read, read as a digit or lost ("177/177", "1777177", "1777 177", "177177") -> the
// maximum. Not a number below what any Pokémon has: "1111" is no 11 of 11.
// In this game a Pokémon's HP is its base HP, 75 and its stat points, so base HP and 75 at the least.
const MIN_MAX_HP = 75 + Math.min(...lex.allPokemon.map((q) => q.baseStats?.hp ?? Infinity));
function fullOwnHp(raw) {
  const max = fullPair(raw);
  return max >= MIN_MAX_HP ? max : null;
}
function fullPair(raw) {
  const clear = raw.match(CLEAR_HP);
  if (clear && clear[1] !== clear[2]) return null; // "77/177" is hurt, "133/13" cut off: neither is full
  const groups = raw.split(/[^0-9]+/).filter(Boolean), digits = groups.join('');
  if (groups.length === 2 && groups[1].endsWith(groups[0]) && groups[1].length <= groups[0].length + 1) return +groups[0];
  if (groups.length === 2 && groups[0].slice(0, -1) === groups[1] && groups[1].length >= 2) return +groups[1];
  const k = (digits.length - 1) / 2;
  if (groups.length !== 2 && digits.length >= 5 && Number.isInteger(k) && digits.slice(0, k) === digits.slice(k + 1)) return +digits.slice(k + 1);
  const half = digits.length / 2; // the "/" lost: "207207"
  if (groups.length === 1 && half >= 2 && digits.slice(0, half) === digits.slice(half)) return +digits.slice(half);
  return null;
}
// HP in points of a Pokémon whose maximum is known -> { cur, max }; of one whose maximum is not, only a full one.
function ownHp(raw, max) {
  if (!max) {
    const full = fullOwnHp(raw);
    return full == null ? null : { cur: full, max: full };
  }
  const groups = raw.split(/[^0-9]+/).filter(Boolean), digits = groups.join(''), M = String(max);
  if (groups.length === 2 && groups[1].endsWith(M) && +groups[0] <= max) return { cur: +groups[0], max };
  // The "/" and the maximum's first digit read as one letter: "171n77" is 171 of 177, not 17.
  if (groups.length === 2 && groups[1] === M.slice(1) && digits.length > M.length && +groups[0] <= max) return { cur: +groups[0], max };
  if (!digits.endsWith(M)) return null;
  let rest = digits.slice(0, -M.length);
  if (!rest) return null;
  if (+rest > max || rest.length > M.length) rest = rest.slice(0, -1); // drop the separator read as a digit
  return rest && +rest <= max ? { cur: +rest, max } : null;
}
// HP as a percentage. "00" is no reading: it is 100 with its 1 lost. `marked`: only a number with its "%", and none
// with a zero before it (a plate during a turn, where other things pass by and a number is seen half drawn).
function parsePct(raw, { marked = false } = {}) {
  const m = raw.match(marked ? /(\d+)\s*[%％]/ : /(\d+)/);
  if (!m || /^00+$/.test(m[1]) || (marked && /^0\d/.test(m[1]))) return null;
  let v = +m[1];
  if (v > 100 && m[1].startsWith('7')) v = +('1' + m[1].slice(1)); // 1 read as 7
  return v >= 0 && v <= 100 ? v : null;
}
// The choose frames of screens whose plates show a battle: HP with its "/" or "%", an own HP that is a full one, or
// what may be HP beside a Pokémon's name or icon. A menu taken for the choose screen rarely has any of these, though a
// number can stand where the HP would.
const RUN_GAP_S = 2; // choose samples closer than this show one screen; its plates are read from the second on
function framesWithPlates(chooseFrames) {
  const some = (f, isHp, fits) => Object.keys(f.regions).some((k) => /^(you|opp)_/.test(k) && k.endsWith('_hp') === isHp && lines(f, k).some((l) => fits(l.text, k.split('_')[0])));
  const shown = (f) => some(f, true, hpMarked) || some(f, true, (t, side) => !pctSide(side) && fullOwnHp(t) != null)
    || (some(f, true, hpLike) && (Object.keys(f.icons ?? {}).some((k) => /^(you|opp)_/.test(k)) || some(f, false, (t) => match(lex.pokemon, t))));
  const read = chooseFrames.filter(shown).map((f) => f.t);
  return chooseFrames.filter((f) => read.some((t) => t >= f.t && t - f.t <= RUN_GAP_S));
}
// English send-out lines add a trainer title: "Floette the Champion-Tiered", "Incineroar the Great Friend".
// "Attack, Defense and Speed" / "攻擊、防禦" / "攻擊防禦" (no separator) -> the stat names.
const statParts = (stats) => (EN ? stats.split(/\s*,\s*(?:and\s+)?|\s+and\s+/) : stats.match(/攻擊|防禦|特攻|特防|速度|命中率|閃避率/g) ?? []);
const SIMPLIFIED = Object.fromEntries([...'对對击擊御禦复復没沒护護摆擺势勢万萬众眾瞩矚开開变變强強时時战戰胜勝雾霧缭繚绕繞传傳觉覺动動体體让讓换換级級进進伤傷态態来來脚腳电電龙龍灵靈风風闪閃无無训訓练練将將黄黃'].reduce((a, c, i, all) => (i % 2 ? a : [...a, [c, all[i + 1]]]), []));
const SCREEN_NAMES = { 反射壁: 'Reflect', 光牆: 'Light Screen', 極光幕: 'Aurora Veil' };
// Berries that give HP back. The others (one that weakens a hit, Lum) change no HP of their own.
const HEALING_BERRY = /^(?:Sitrus|Oran|Figy|Wiki|Mago|Aguav|Iapapa) Berry$/;
const PIVOTS = new Set(['U-turn', 'Volt Switch', 'Flip Turn', 'Parting Shot', 'Teleport', 'Baton Pass', 'Shed Tail', 'Chilly Reception']);
// zh-TW send-out/win lines may show a generic title instead of the player's name: never take it as the name.
// A player's name has at most this many letters: longer text in the name box is a video's overlay (stream chat).
const NAME_MAX = 12;
const GENERIC_PLAYER = /^(?:訓練家|對手|寶可夢訓練家|Trainer|Opponent)$/;
// Catalog move data (target type, category) by English name. What a target type can reach is the game model's
// (game-state.mjs: SINGLE_TARGET, SPREAD_TARGET, NO_TARGET, canTarget).
const MOVE_DATA = new Map(lex.moves.entries.map((m) => [m.name, m]));
const stripTitle = (s) => s.replace(/\s+the\s+[A-Z][\w’'-]*(?:\s+[A-Z][\w’'-]*)*\s*$/, '').trim();
// "對手的X" / "the opposing X" -> the other side's X; anything else is the player's own.
const nameSide = (who) => {
  if (who.startsWith('對手的')) return { side: 'opp', name: who.slice(3) };
  if (/^the opposing /i.test(who)) return { side: 'opp', name: stripTitle(who.replace(/^the opposing /i, '')) };
  return { side: 'you', name: EN ? stripTitle(who) : who };
};

// ---------- pop-ups ----------
// A pop-up (an ability, an item) stays up for a second or two and is read several times, as it slides in, stands and
// goes. Each showing is one sighting (sightings.mjs), dated from its first read. Its reads come in the order to try
// them: the sighting's candidates, what most reads say first, of those the longer (the pop-up further in). A pop-up
// has two lines: a read of fewer is none.
function showings(frames, region) {
  const readings = frames.filter((f) => lines(f, region).length >= 2).map((f) => ({ t: f.t, frame: f.frame, f, lines: lines(f, region).map((l) => ({ ...l, text: l.text.trim() })) }));
  return popupSightings(readings).map((s) => ({ t: s.t0, fs: s.texts.map((c) => s.reads[c.first].f) }));
}

// ---------- nicknames ----------
// Battle text and HP plates show a Pokémon's nickname, and a nickname says nothing about the species. The one
// message that states it is the Mega Evolution line, which ends with the form's name ("戰鬥暴龍歐卡超級進化成了
// 超級班基拉斯！"). A name there that is not the form's own species is a nickname for it: side -> nickname -> species.
function megaNicknames(sentences) {
  const found = { you: {}, opp: {} };
  for (const s of sentences) {
    const g = TEMPLATES.filter((tp) => tp.kind === 'mega').map((tp) => s.text.match(tp.re)?.groups).find(Boolean);
    if (!g?.form) continue;
    // Forms with two Megas end in a letter (超級噴火龍X): the species is the part before it.
    const form = match(lex.pokemon, g.form.trim().replace(/\s*[XYＸＹ]$/, ''));
    if (!form || form.conf === 'unsure') continue;
    const { side, name } = nameSide(g.who);
    if (!name.trim() || match(lex.pokemon, name)?.name === form.name) continue;
    found[side][name.trim()] = form.name;
  }
  return found;
}
// The team as a Showdown paste (--team): a header "Nickname (Species) (M) @ Item" names one of the player's own.
function teamNicknames(paste) {
  const found = {};
  for (const block of paste.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const header = block.trim().split('\n')[0].replace(/@.*$/, '').replace(/\((?:M|F)\)\s*$/, '').trim();
    const named = /^(.+)\(([^()]+)\)\s*$/.exec(header);
    const sp = named && match(lex.pokemon, named[2].trim());
    if (sp?.dist !== 0 || !named[1].trim()) continue;
    // The log names a Pokémon as the game's text does, by its base species (Floette for a paste's Floette-Eternal).
    const base = match(lex.pokemon, lex.allPokemon.find((q) => q.name === sp.name)?.baseSpecies ?? '');
    const species = base?.dist === 0 ? base.name : sp.name;
    // "Floette (Floette-Eternal)" repeats the species: that is its name, not a nickname.
    const own = match(lex.pokemon, named[1].trim());
    if (own?.dist === 0 && [species, sp.name].includes(own.name)) continue;
    found[named[1].trim()] = species;
  }
  return found;
}
// A nickname is matched as written, spaces aside. A near miss is not taken for it: nicknames are free text, so
// one a glyph away can be another Pokémon (Sparkle and Sparkly), and a misread one stays in the log as read.
// The recogniser gives some glyphs in their Simplified form on one screen and not on another (黄金, 黃金).
const nickKey = (text) => String(text ?? '').replace(/\s+/g, '').replace(/./gu, (c) => SIMPLIFIED[c] ?? c);
function nicknameOf(table, text) {
  const t = nickKey(text);
  const nick = t && Object.keys(table).find((n) => nickKey(n) === t);
  return nick ? { nick, species: table[nick] } : null;
}

// ---------- icons ----------
// A reader with the icon matcher adds `icons` to a line: the Pokémon each HP plate's icon (and each team select
// icon) shows, { opp_left: { species, shiny, score, margin, alike? }, … }. The picture states the species whatever
// the name beside it says, so a name on a plate that is not its icon's species is a nickname for it.
const pokemonEntry = (name) => lex.allPokemon.find((p) => p.name === name);
const baseOf = (name) => pokemonEntry(name)?.baseSpecies ?? name;
const isSpecies = (name) => speciesName(lex, name);
// The name the log uses for an icon's Pokémon: the one the game's text gives it, which is the base species for a
// Mega and for a form (Basculegion for Basculegion-F, Floette for Floette-Eternal), as for a team paste. An icon
// that could be several Pokémon (`alike`) names none.
function iconSpecies(ic) {
  const e = ic?.species && !ic.alike?.length ? pokemonEntry(ic.species) : null;
  if (!e) return null;
  const base = match(lex.pokemon, e.baseSpecies ?? '');
  return base?.dist === 0 ? base.name : e.name;
}
// The names the battle text gives Pokémon, either side ("X使出了…", "對手的X…", "上吧！X！").
function saidNames(sentences) {
  const said = new Set();
  for (const s of sentences) {
    const tp = TEMPLATES.find((x) => x.re.test(s.text));
    const g = tp?.re.exec(s.text).groups;
    for (const who of [g?.who, g?.who2]) for (const part of (who ?? '').split(EN ? /\s+and\s+/ : '和')) {
      const k = nickKey(nameSide(part).name);
      if (k) said.add(k);
      // A send-out can put a title before the name ("不怕人的黃金玄魚排").
      if (!EN && /^(?:leads|sendout)/.test(tp?.kind) && k.includes('的')) said.add(k.slice(k.lastIndexOf('的') + 1));
    }
  }
  return said;
}
// Your own Pokémon whose name says no species and whose picture was not recognised either: a text its plate shows on
// two samples or more, that the battle text also calls a Pokémon by, and that is like no species' name. It goes by that
// name in the log (as its moves do), so its place on the field, its HP and its switches are kept.
function unnamed(frames, said, nicknames) {
  const seen = new Map();
  for (const f of frames) for (const slot of ['left', 'right']) {
    for (const k of new Set(lines(f, `you_${slot}`).map((l) => nickKey(l.text)))) {
      if (k.length >= 2 && said.has(k) && !match(lex.pokemon, k) && !nicknameOf(nicknames.you, k)) seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  }
  return [...seen].filter(([, n]) => n >= 2).map(([k]) => k);
}
// side -> nickname -> species, from the plates of these frames. A nickname is only needed to read the battle text,
// and anything can lie over a plate (a video caption, a level, a misread name). So a text on a plate counts when
// the battle text calls a Pokémon by exactly that name (`said`) and the plate's icon shows the same Pokémon on
// (nearly) every sample with that text. Not taken from icons: the icon's own species name, misread or not, and a
// text that is exactly another species' name (one wrong icon would rename a correctly read Pokémon; a Mega line or
// the team paste can still say so).
function iconNicknames(frames, said) {
  const found = { you: {}, opp: {} };
  for (const side of ['you', 'opp']) {
    const votes = new Map(); // text -> species -> samples
    for (const f of frames) for (const slot of ['left', 'right']) {
      const sp = iconSpecies(f.icons?.[`${side}_${slot}`]);
      if (!sp) continue;
      for (const name of new Set(lines(f, `${side}_${slot}`).map((l) => l.text.trim()))) {
        if (!said.has(nickKey(name))) continue;
        const own = match(lex.pokemon, name, { prefer: [sp] });
        if (own && (own.dist === 0 || baseOf(own.name) === baseOf(sp))) continue;
        const v = votes.get(name) ?? new Map();
        votes.set(name, v.set(sp, (v.get(sp) ?? 0) + 1));
      }
    }
    for (const [name, v] of votes) {
      const [sp, n] = [...v].sort((a, b) => b[1] - a[1])[0];
      if (n >= [...v.values()].reduce((a, b) => a + b, 0) * 0.8) found[side][name] = sp;
    }
  }
  return found;
}
// The opponent's six from the team select icons, in screen order: each slot is what most samples show, twice at least.
function iconPreview(frames) {
  const out = [];
  for (let i = 1; i <= 6; i++) {
    const c = new Map();
    for (const f of frames) { const sp = iconSpecies(f.icons?.[`preview_opp_${i}`]); if (sp) c.set(sp, (c.get(sp) ?? 0) + 1); }
    const best = [...c].sort((a, b) => b[1] - a[1])[0];
    if (best?.[1] >= 2) out.push(best[0]);
  }
  return out;
}

function parseGame(frames, game, { sentencesOnly = false, nicknames = { you: {}, opp: {} } } = {}) {
  // ---------- 1. team preview: own names + items, player names ----------
  const preview = { you: [], players: {} };
  {
    const pf = frames.filter((f) => lines(f, 'preview_own').filter((l) => cjkCount(l.text) >= 2).length >= 8);
    // Each slot is a species line then an item line (pick numbers 1–4 show as lone digits).
    // Vote per slot across all preview frames.
    const slots = new Map(); // species -> Map(item -> count)
    const order = [];
    for (const f of pf) {
      const ls = lines(f, 'preview_own').filter((l) => !/^\s*\d\s*$/.test(l.text));
      for (let i = 0; i < ls.length - 1; i++) {
        const sp = match(lex.pokemon, ls[i].text);
        if (!sp || sp.dist > 1) continue;
        const im = match(lex.items, ls[i + 1].text);
        if (!slots.has(sp.name)) { slots.set(sp.name, new Map()); order.push(sp.name); }
        const k = im?.name ?? '';
        slots.get(sp.name).set(k, (slots.get(sp.name).get(k) ?? 0) + 1);
        if (im) i++;
      }
    }
    for (const sp of order) {
      const item = [...slots.get(sp)].sort((x, y) => y[1] - x[1])[0][0] || null;
      preview.you.push({ species: sp, item, raw: `${sp}: ${[...slots.get(sp)].map(([k, n]) => `${k || '?'}×${n}`).join(', ')}` });
    }
    const last = pf.at(-1);
    if (last) {
      preview.players.you = mode(pf.map((f) => text(f, 'preview_name').trim()).filter((n) => n && [...n].length <= NAME_MAX));
      preview.t = pf[0].t;
    }
  }

  // ---------- 2. message sentences with dedupe ----------
  // A frame's message = message-region lines with real text, joined; sentences end with ！ or 。
  // (English: lines joined with spaces, sentences end with ! or .)
  // What scenery reads as, never a line of a message. 一 is how a stroke of the scene comes out ("一一").
  const JUNK = /^[•·@©®0-9:：\s\-—一|()（）]+$/;
  // The filters below drop text too short to be a message. A known nickname is kept whatever its length: the box
  // can show it alone on its first line ("蟲" / "擺出了防守的架勢！"), and a call-out can be little else ("上吧！Bug！").
  const nickKeys = [...Object.keys(nicknames.you), ...Object.keys(nicknames.opp)].map(nickKey);
  // The box can break a line right after the name's comma ("蛙，" / "回來！").
  const isNickname = (text) => nickKeys.includes(nickKey(text).replace(/[，,、]+$/, ''));
  const hasNickname = (text) => nickKeys.some((k) => nickKey(text).includes(k));
  // One row of the box holds one line. Two read at one place (a line caught while it is drawn can split in two) are
  // one row: the surer read is the line.
  const rows = (ls) => ls.filter((l) => !ls.some((o) => o !== l && Math.abs(o.x - l.x) < 0.05 && Math.abs(o.y - l.y) < 0.1 && (o.conf > l.conf || (o.conf === l.conf && ls.indexOf(o) < ls.indexOf(l)))));
  // The other player's name is the second row of a result ("成功戰勝了" / "5678！"), and a name can be anything.
  const RESULT = /^(?:成功[戰战][勝胜]了|[輸敗]給了)$/;
  const endsResult = (l, before) => !EN && before != null && RESULT.test(before.text.replace(/\s+/g, '')) && /\S\s*[！!]\s*$/.test(l.text);
  const frameLines = (f) => rows(lines(f, 'msg'))
    .filter((l, i, all) => endsResult(l, all[i - 1]) || (!JUNK.test(l.text) && (cjkCount(l.text) >= 2 || /[A-Za-z]{3,}/.test(l.text) || isNickname(l.text))))
    .map((l) => ({ ...l, text: EN ? spaceFix(l.text.replace(/\s+/g, ' ').trim()) : toTraditional(l.text.replace(/\s+/g, '')) }));
  // The recogniser can return Simplified forms of the template keywords: map those characters only.
  const toTraditional = (t) => t.replace(/复制/g, '複製').replace(/./gu, (c) => SIMPLIFIED[c] ?? c);
  // OCR drops spaces in tight kerning: "Kingambit'sAttack rose!", "Aerodactyl usedTailwind!", "Attackrose!".
  const spaceFix = (t) => t
    .replace(/(['’‘`]s)(?=[A-Z])/g, '$1 ')
    .replace(/\b(used|sent out|withdrew)(?=[A-Z])/g, '$1 ')
    .replace(/\b(Attack|Defense|Sp\. ?Atk|Sp\. ?Def|Speed)(?=rose|fell|harshly|severely|won|was)/g, '$1 ');
  // keep "Sp. Atk" from ending a sentence. In zh-TW nothing comes before a call-out or "對手的": what is read there is
  // scenery ("一上吧！", "XMMM上吧！").
  const joinLines = (ls) => (EN ? ls.join(' ').replace(/\bSp\.\s*(Atk|Def)/g, 'Sp.$1') : ls.join('').replace(/^(?:一|[^㐀-鿿！。])+(?=上吧|去吧|對手的)/, ''));
  const END = EN ? /[!.…]$/ : /[！。!…]$/;
  // "上吧！X！" / "去吧！X！" / "Go! X!" are one message: glue the call-out to the name after it.
  const splitSentences = (s, t) => (s.match(EN ? /(?:[^!.]|\.(?=[A-Za-z]))+[!.]/g : /[^！。!…]+[！。!…]+/g) ?? []).map((p) => p.trim()).reduce((acc, part) => {
    if (acc.length && /^(?:上吧|去吧|就決定是你了|Go)[！!]$/.test(acc.at(-1))) acc[acc.length - 1] += (EN ? ' ' : '') + part;
    // "上吧！X！" with "Y！" on the box's second line: your two leads. Later in the game it is one send-out and a text not read.
    else if (t < firstChoose && acc.length && /^(?:上吧|去吧)[！!][^！!]+[！!]$/.test(acc.at(-1)) && !TEMPLATES.some((tp) => tp.re.test(part))) acc[acc.length - 1] += part;
    else acc.push(part);
    return acc;
  }, []);
  const isChoose = (f) => {
    if (typeof f.choose === 'boolean') return f.choose; // fasttrack.swift: detected from pixels, move list not OCRed
    const moveHits = lines(f, 'moves').filter((l) => cjkCount(l.text) >= 2 && match(lex.moves, l.text.replace(/^[^㐀-鿿]+/, ''))?.dist <= 1).length;
    return moveHits >= 3;
  };
  // The choose screens that show a battle: a menu before it can be taken for one.
  const battleScreens = framesWithPlates(frames.filter(isChoose));
  const firstChoose = battleScreens[0]?.t ?? Infinity;
  const norm = (s) => s.replace(/[！。!，,\s]/g, '');
  const near = (a, b) => {
    const A = norm(a), B = norm(b);
    if (!A || !B) return false;
    if (A.startsWith(B) || B.startsWith(A)) return true;
    return levenshtein(A, B) <= Math.max(1, Math.floor(Math.min(A.length, B.length) * 0.2));
  };
  // A text without its marks.
  const bare = (s) => s.replace(/[^\p{L}\p{N}]/gu, '');

  const aMessage = (r) => TEMPLATES.some((tp) => tp.re.test(r));
  // The evidence: each message as it stood in the box, with every read of it (sightings.mjs).
  const sightings = messageSightings(frames.map((f) => ({ t: f.t, frame: f.frame, f, lines: frameLines(f) })).filter((r) => r.lines.length), { joiner: EN ? ' ' : '' });
  // The messages of each sighting: which of its candidate texts are messages, and which are one message read
  // several ways. Nothing here knows the game's state: where a message was read in more than one way, the first
  // way that can happen is taken when its turn comes (`unfit`, in the loop over the lines).
  const tailOf = (msg) => msg.match(EN ? /(?:[^!.…]|\.(?=[A-Za-z]))+$/ : /[^！。!…]+$/)?.[0].trim();
  const tooShort = (s) => (EN ? letters(s) < 6 : cjkCount(s) < 3) && !hasNickname(s);
  // `cut` is what is left of `whole` as it goes: as much of its end. The box's edge can go through its first glyph.
  const leftOf = (whole, cut) => {
    const W = [...bare(whole)], C = [...bare(cut)];
    return C.length > 1 && C.length < W.length && W.slice(1 - C.length).join('') === C.slice(1).join('');
  };
  const sentences = []; // {text, t, last, frame, alts: the ways it was read, the likeliest first, partial?, rawRead?}
  for (const sighting of sightings) {
    // The candidates that stand for themselves, heaviest first. A lighter one is a read of a heavier one when it is
    // that text but for a slip or a mark, its start (typed that far, or its end not read), or what is left of it
    // as it goes. What is left is read no more than LEAVING_READS times: a text read more often stood there.
    const stand = [];
    const cands = sighting.texts.map((c) => {
      const text = joinLines([c.text]), first = sighting.reads[c.first], last = sighting.reads.findLast((r) => r.text === c.text);
      const parts = splitSentences(text, first.t);
      return { c, text, n: c.reads, t: first.t, frame: first.frame, last: last.t, parts, slips: [], whole: !tailOf(text), said: parts.filter(aMessage).length / (parts.length || 1) };
    });
    // Heaviest first; of two read as often, the one that is whole, then the one that is more the game's messages.
    for (const mine of cands.sort((x, y) => y.n - x.n || y.whole - x.whole || y.said - x.said || y.c.weight - x.c.weight)) {
      const { c, text } = mine;
      const slip = stand.find((k) => alike(bare(k.text), bare(text)));
      const typed = slip ? null : stand.find((k) => norm(k.text).startsWith(norm(text)));
      const left = slip || typed || c.reads > COST.LEAVING_READS ? null : stand.find((k) => leftOf(k.text, text));
      const of = slip ?? typed ?? left;
      if (!of) { stand.push(mine); continue; }
      // Of two texts of which one is the end of the other, the longer is the message when it begins with one. Where
      // it does not and the shorter does, the shorter is the message, read once with scenery before it.
      if (left && !aMessage(of.parts[0] ?? of.text) && aMessage(mine.parts[0] ?? text)) {
        stand[stand.indexOf(of)] = Object.assign(mine, { last: Math.max(of.last, mine.last) });
        continue;
      }
      of.last = Math.max(of.last, mine.last);
      // A slip that splits into as many sentences gives each of them once more, in its own words. Any other dates
      // the text it is a read of, but for one still being typed: a text says what it says once it is whole.
      if (slip && mine.parts.length === of.parts.length && !tailOf(text) === !tailOf(of.text)) of.slips.push(mine);
      else if (!typed) of.t = Math.min(of.t, mine.t);
    }
    // Every sentence those gave, and every text one ended with before its closing mark (`open`).
    const given = new Map(), open = new Map();
    const add = (to, text, k, n) => {
      const c = to.get(text) ?? { text, n: 0, t: k.t, frame: k.frame, last: k.last };
      c.n += n; c.t = Math.min(c.t, k.t); c.last = Math.max(c.last, k.last);
      to.set(text, c);
    };
    for (const k of stand) {
      for (const one of [k, ...k.slips]) one.parts.forEach((part) => { if (!tooShort(part)) add(given, part, one, one.n); });
      const rest = tailOf(k.text);
      if (rest && !tooShort(rest)) add(open, rest, k, k.n);
    }
    // One message is read several ways: with a slip, half typed, or as what is left of it while it goes (no more
    // than LEAVING_READS times: a text read more often stood there, and is a message of its own).
    const messages = [];
    const joins = (m, c) => { m.t = Math.min(m.t, c.t); m.last = Math.max(m.last, c.last); if (c.t < m.first.t) m.first = c; };
    for (const c of [...given.values()].sort((x, y) => y.n - x.n || norm(y.text).length - norm(x.text).length || x.t - y.t)) {
      const same = messages.find((m) => m.alts.some((a) => near(a.text, c.text)));
      const of = same ? null : c.n <= COST.LEAVING_READS ? messages.find((m) => m.alts.some((a) => leftOf(a.text, c.text) || leftOf(c.text, a.text))) : null;
      if (same) { same.alts.push(c); joins(same, c); }
      else if (of) joins(of, c);
      else messages.push({ t: c.t, last: c.last, first: c, alts: [c] });
    }
    // A message read only without its final ！ (read while the last glyph typed, or OCR dropped it, e.g.
    // "紅蓮鎧騎的防禦、特防降低了", or "對手的仆斬將軍倒" for 倒下了！): where no read of this sighting has it whole,
    // it is that message when it matches a template once completed. Marked `partial` (its events are at most "likely").
    for (const c of open.values()) {
      if (messages.some((m) => m.alts.some((a) => near(a.text, c.text)))) continue;
      const cands = EN ? [`${c.text}!`] : [`${c.text}！`, c.text.replace(/倒(?:下了?)?$/, '倒下了！')];
      const text = cands.find((x) => TEMPLATES.some((tp) => tp.resolves && tp.re.test(x)));
      if (!text) continue;
      const same = messages.find((m) => m.partial && m.alts.some((a) => near(a.text, text)));
      if (same) { same.alts.push({ ...c, text }); joins(same, c); }
      else messages.push({ t: c.t, last: c.last, first: c, alts: [{ ...c, text }], partial: true, rawRead: c.text });
    }
    for (const m of messages.sort((x, y) => x.t - y.t)) {
      // The ways it was read, the likeliest first: a read that is a message of the game goes before one that is
      // none, however often the reader made the same slip; then the one read most often, then the more complete.
      const alts = m.alts.sort((x, y) => aMessage(y.text) - aMessage(x.text) || y.n - x.n || norm(y.text).length - norm(x.text).length);
      sentences.push({ text: alts[0].text, t: m.t, last: m.last, frame: m.first.frame, alts: alts.map((a) => a.text), ...(m.partial ? { partial: true, rawRead: m.rawRead } : {}) });
    }
  }
  sentences.sort((a, b) => a.t - b.t);
  for (const s of sentences) {
    // Scenery at the start of the line can be read as one more glyph ("二開始下雨了！"). A line that is no message of the
    // game is the one it holds without that glyph, if that one is all fixed text: with a name in it, what is left of a
    // garbled line would name a Pokémon.
    if (!EN && !aMessage(s.text)) {
      const rest = [...s.text].slice(1).join('');
      const tp = TEMPLATES.find((x) => x.re.test(rest));
      if (tp && !tp.re.exec(rest).groups) s.text = rest;
    }
  }

  if (sentencesOnly) return { sentences };

  // ---------- 3. choose screens -> turns ----------
  const chooseFrames = frames.filter(isChoose);
  // A new turn starts at the first choose frame after at least one battle message since the last choose frame.
  const turns = [];
  {
    // Turn 1 comes after the leads are sent out: a choose-like screen before that (team select) isn't a turn.
    // A send-out after the first screen that shows the battle is a switch, in a game whose leads lines were not read.
    const sendOut = sentences.find((s) => s.t < firstChoose && (/派出了/.test(s.text) || TEMPLATES.some((tp) => ['leads', 'sendout-you', 'sendout-opp'].includes(tp.kind) && tp.re.test(s.text))));
    // With no battle text read before it, a screen counts only once its plates are read: a capture is usually
    // started in the menus, and one of those can look like the choose screen too.
    const isBattle = (s) => TEMPLATES.some((tp) => tp.re.test(s.text) && tp.resolves);
    const firstBattle = Math.min(sendOut?.t ?? Infinity, sentences.find(isBattle)?.t ?? Infinity);
    const withPlates = new Set(battleScreens);
    let lastChoose = -Infinity;
    for (const f of chooseFrames) {
      if (!game?.partial && sendOut && f.t < sendOut.t) continue;
      if (f.t < firstBattle && !withPlates.has(f)) continue;
      const msgsBetween = sentences.filter((s) => s.t > lastChoose && s.t < f.t && isBattle(s));
      if (!turns.length || msgsBetween.length) turns.push({ n: turns.length + 1, t: f.t, frames: [] });
      turns.at(-1).frames.push(f);
      lastChoose = f.t;
    }
  }

  // ---------- known species so far (for fuzzy preference) ----------
  const known = { you: preview.you.map((p) => p.species), opp: [] };
  // Every name read from the screen goes through here. A known nickname is its species even when the nickname
  // is another species' name: the Mega line or the team said what it is.
  const usedNicknames = { you: {}, opp: {} };
  const resolve = (side, text, prefer = known[side]) => {
    return byNickname(side, text) ?? match(lex.pokemon, text, { prefer });
  };
  const byNickname = (side, text) => {
    const n = nicknameOf(nicknames[side], text);
    if (!n && side === 'you' && nicknames.unnamed?.includes(nickKey(text))) return { name: nickKey(text), dist: 0, conf: 'unsure', unnamed: true };
    if (!n) return null;
    usedNicknames[side][n.nick] = n.species;
    return { name: n.species, dist: 0, conf: 'sure' };
  };
  // A plate holds the name of a Pokémon in the battle, so a bad read of it is measured against the side's known few,
  // not the whole catalog: the one it is nearest to, when that is at most three letters in five off and every other
  // known name is clearly further (by a letter, or two for a name of four letters or more).
  const amongKnown = (side, raw) => {
    const read = (EN ? raw.replace(/[^A-Za-z.'’ -]/g, '').trim().toLowerCase() : raw.replace(/[^㐀-鿿]/g, '').replace(/./gu, (c) => SIMPLIFIED[c] ?? c));
    if ([...read].length < 2) return null;
    const by = new Map(); // species -> its nearest spelling's distance
    for (const k of lex.pokemon.keys) if (known[side].includes(k.name)) by.set(k.name, Math.min(by.get(k.name) ?? Infinity, levenshtein(read, k.key)));
    const [best, next] = [...by].sort((x, y) => x[1] - y[1]);
    const n = [...read].length;
    if (!best || best[1] > Math.floor(n * 0.6) || (next && next[1] - best[1] < Math.max(1, Math.ceil(n * 0.3)))) return null;
    return { name: best[0], dist: best[1], conf: 'likely', raw };
  };
  const ownMax = {}; // species -> max HP
  const hurtOnly = new Set(); // species whose max HP is known only from reads below it

  // Two reads with a clear "/" that agree give the maximum, also of a Pokémon never seen at full HP (hit as it came
  // in, or a capture started mid-battle). Such a maximum may be one misread seen twice: later reads replace it.
  function learnOwnMax(species, raws) {
    if (ownMax[species] && !hurtOnly.has(species)) return;
    const pairs = raws.map((raw) => raw.match(CLEAR_HP)).filter((m) => m && +m[1] <= +m[2] && +m[2] >= MIN_MAX_HP);
    const max = mode(pairs.map((m) => m[2])), agree = pairs.filter((m) => m[2] === max);
    if (agree.length >= 2) {
      ownMax[species] = +max;
      if (agree.some((m) => m[1] === max)) hurtOnly.delete(species); else hurtOnly.add(species);
      return;
    }
    const full = raws.map(fullOwnHp).filter((v) => v != null).at(-1);
    if (full != null) { ownMax[species] = full; hurtOnly.delete(species); }
  }
  function plateSpecies(f, side, slot) {
    // A nickname can be any text (Latin on a zh-TW screen, one glyph), so it is looked up before the filters
    // that keep only what a species name can be.
    for (const l of lines(f, `${side}_${slot}`)) {
      const n = byNickname(side, l.text);
      if (n) return { ...n, raw: l.text };
    }
    const ls = lines(f, `${side}_${slot}`).filter((l) => (EN ? letters(l.text) >= 3 : cjkCount(l.text) >= 2));
    let read = null;
    for (const l of ls) {
      const m = resolve(side, EN ? l.text.replace(/[^A-Za-z.'’ -]/g, '').trim() : l.text.replace(/[^㐀-鿿]/g, ''));
      if (m) { read = { ...m, raw: l.text }; break; }
    }
    // A name read badly (a soft picture: 西狮海王 for 西獅海壬) is still one of the few this side has shown.
    if (!read || read.conf === 'unsure') read = ls.map((l) => amongKnown(side, l.text)).find(Boolean) ?? read;
    // The plate's icon settles what the text leaves open: no name read, or one that only resembles a species.
    const ic = iconSpecies(f.icons?.[`${side}_${slot}`]);
    if (ic && (!read || (read.dist > 0 && baseOf(read.name) !== baseOf(ic)))) return { name: ic, dist: 0, conf: 'sure', raw: `icon ${f.icons[`${side}_${slot}`].species}` };
    return read;
  }

  function turnSnapshot(turn) {
    const active = { you: {}, opp: {} };
    const raws = [];
    for (const side of ['you', 'opp']) {
      for (const slot of ['left', 'right']) {
        const votes = new Map();
        const hps = [];
        for (const f of turn.frames) {
          const sp = plateSpecies(f, side, slot);
          if (sp) votes.set(sp.name, (votes.get(sp.name) ?? 0) + (sp.dist === 0 ? 2 : 1));
          const raw = lines(f, `${side}_${slot}_hp`).sort((a, b) => a.x - b.x).map((l) => l.text).join(' ');
          if (raw) hps.push(raw);
          if (sp) raws.push(`${side}.${slot}: ${sp.raw} ${raw}`);
        }
        const species = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (!species) continue;
        if (!known[side].includes(species)) known[side].push(species);
        let hp = null;
        if (!pctSide(side)) {
          learnOwnMax(species, hps);
          const reads = hps.map((raw) => ownHp(raw, ownMax[species])).filter(Boolean);
          hp = mode(reads.map((r) => `${r.cur}/${r.max}`));
          hp = hp ? { cur: +hp.split('/')[0], max: +hp.split('/')[1] } : null;
        } else {
          const v = mode(hps.map(parsePct).filter((x) => x != null));
          hp = v != null ? { pct: v } : null;
        }
        active[side][slot] = { species, ...(hp ? { hp } : {}) };
      }
    }
    return { active, raw: [...new Set(raws)].slice(0, 8).join(' | ') };
  }
  // The leads as they are sent out, one `lead` a slot, so that a game starts there and not at its first choose screen. Your line names the left one first, the opponent's the right one (they face you). Once
  // that screen is read (`first`) its plates say who stands where, and who a name was that the line left open.
  function leadSteps(first) {
    for (const { side, base, sent } of leadLines) {
      if (first && base.t >= turns[0].t) continue; // two sent out at once later in the game
      const order = side === 'opp' ? ['right', 'left'] : ['left', 'right'];
      const plates = Object.entries(first?.[side] ?? {});
      const slots = sent.map((sp) => (sp && plates.find(([, a]) => a.species === sp.name)?.[0]) ?? null);
      sent.forEach((sp, i) => {
        // A name that was not read is taken from the plate of the slot left over. One that was read stands, also when the
        // plates do not have it: it left at once, or the first choose screen read was not turn 1's.
        const slot = slots[i] ?? order.find((x) => !slots.includes(x) && (x === order[i] || slots[1 - i])) ?? order[i];
        const there = !sp ? first?.[side]?.[slot] : null;
        const name = there?.species ?? sp?.name;
        if (name) emit({ ...base, type: 'lead', conf: there ? 'likely' : conf(sp), side, slot, species: name });
      });
    }
  }
  function mode(xs) {
    const c = new Map();
    for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  // The weather label of a turn's choose screens. `said`: the weather the messages gave so far.
  function fieldAt(turn, said) {
    const reads = turn.frames.flatMap((f) => {
      const t = text(f, 'field');
      const w = t.match(/(下雨|大晴天|日照|沙暴|下雪|冰雹)/);
      const n = t.match(/(\d)\s*\/\s*(\d)/);
      return w ? [{ weather: { 下雨: 'rain', 大晴天: 'sun', 日照: 'sun', 沙暴: 'sand', 下雪: 'snow', 冰雹: 'snow' }[w[1]], weatherTurns: n ? +n[1] : undefined, raw: t }] : [];
    });
    // Prefer a read with the turn counter: the banner may still be fading in on the first choose frame.
    const counted = reads.filter((r) => r.weatherTurns != null), from = counted.length ? counted : reads;
    // The label is read on every choose screen of the turn, and one read can take 雪 for 雨: most reads say which
    // weather it is, and when they are even, the one the messages gave.
    const count = (w) => from.filter((r) => r.weather === w).length;
    const most = Math.max(0, ...from.map((r) => count(r.weather)));
    const top = from.filter((r) => count(r.weather) === most);
    return top.find((r) => r.weather === said) ?? top[0] ?? {};
  }

  // ---------- 4. events ----------
  const events = [];
  // An event is written, and while the lines are read the state takes it. A turn, a stat change and a field line are
  // applied where they are written instead: the state is told more than the line says, or not all of it.
  let reading = true;
  const emit = (e) => {
    events.push(e);
    if (reading && !['turn', 'stat', 'field'].includes(e.type)) state.apply(e);
  };
  const conf = (...ms) => (ms.some((m) => !m || m.conf === 'unsure') ? 'unsure' : ms.some((m) => m.conf === 'likely') ? 'likely' : 'sure');

  const base0 = (s) => s?.replace(/-Mega.*/, '') ?? null;
  // The game as it stands while the lines are read: the game model (game-state.mjs), which the review's loop runs on
  // too. Every event is applied to it as it is written (emit), and what the messages say that the turn log has no
  // line for (a status, partners changing places, a field message read twice) is told to it where it is read. Who
  // stands where, stat stages, statuses, Mega forms and the field the messages told are read back from it.
  const state = new GameState({ idOf: base0, isSpecies, moveOf: (name) => MOVE_DATA.get(name), fullHp: (sp) => ownMax[base0(sp)] });
  const told = state.told;
  // The board: who stands in each place of a side, under the name without its Mega form.
  const placesOf = (side) => Object.fromEntries(Object.entries(state.activeOn(side)).map(([slot, name]) => [slot, base0(name)]));
  const slotOf = (side, species) => state.slotOf(side, species);
  // Whether anything was ever written of a side's places. It is not the same as somebody standing there: a faint
  // before the first choose screen counts.
  const onBoard = { you: false, opp: false };
  const boardAt = { you: {}, opp: {} }, begunAt = { you: false, opp: false }; // the board as the turn began (before turn 1: empty)
  const places = new Map(), settledFor = new Set(); // what settlePlaces found for a line; the turns and sides it has done
  // "side:slot" -> { name: a Pokémon one screen showed there and the next did not, was: who stood there before }.
  // Like `unexplained` it is right only because the turns are settled in order: placesUntold settles each turn at
  // the latest when its next choose screen comes up.
  const doubted = new Map();
  const unexplained = new Map(); // "side:t of the next choose screen" -> the changes of place no line told
  const stoneOf = {}; // "side:species" -> Mega Stone, from the line before the Mega Evolution
  // With that line missed, the letter of the form the plate's icon shows most ("Lucario-Mega-Z" -> " Z").
  const iconStone = (side, sp) => {
    const form = iconForm(frames, side, sp, true);
    return form ? form.replace(/^.*-Mega-?/, ' ') : null;
  };
  const curName = (side, sp) => state.nameNow(side, sp);
  // The name at `t`, for what is written once the whole game is known: a Pokémon is its Mega only from its Mega Evolution on.
  const nameAt = (side, sp, t) => state.nameAt(side, sp, t);
  // The weather, terrain, Trick Room, Gravity, Tailwinds and screens the messages told of are the state's (`told`);
  // the field banner wins over its weather when it shows one. So are the stat stages (reset as a Pokémon comes in, for
  // White Herb) and the statuses.
  let lastMove = null; // not the state's: it is not reset when a turn begins
  const named = []; // {t, kind: 'protected' | 'miss' | 'flinch', side, slot, species}: the lines that name a move's target and log no event
  let lastItemBanner = null; // {side, species, item, t}
  let lastSwitchIn = null;
  // A `field` line: a condition of the field or of one side starts or ends, at the message that says so, with who set
  // it where a move or an ability just before names them (the turns it has left depend on what they hold).
  // `late`: it was already on when it was first seen, so nothing says since when.
  // What sets each of them is the game model's table (SETTING_MOVES, SETTING_ABILITIES).
  function setBy(t, what, value) {
    const moves = what === 'screen' ? [value] : SETTING_MOVES[value ?? what] ?? [];
    if (lastMove && t - lastMove.t <= 12 && moves.includes(lastMove.move) && lastMove.species) return { side: lastMove.side, species: lastMove.species, move: lastMove.move };
    const abilities = SETTING_ABILITIES[value] ?? [];
    for (let i = events.length - 1; i >= 0 && t - events[i].t <= 8; i--) {
      const e = events[i];
      const name = e.type === 'mega' ? e.form : e.type === 'switch' ? e.in : e.type === 'lead' ? e.species : null;
      if (e.type === 'reveal' && abilities.includes(e.ability)) return { side: e.side, species: e.species, ability: e.ability };
      const ability = name ? lex.allPokemon.find((p) => p.name === name)?.abilities?.find((a) => abilities.includes(a)) : null;
      if (ability && (e.side === 'you' || e.side === 'opp')) return { side: e.side, species: name, ability };
    }
    return null;
  }
  // A message that says a condition starts is one start, also when the log has it as on already (its end was not
  // read): the turns it has left count from here. The same message read twice within a few seconds is one.
  const lastStart = {};
  function fieldLine(base, what, on, { value, side, late } = {}) {
    const key = `${what}|${value ?? ''}|${side ?? ''}`;
    if (on && lastStart[key] != null && base.t - lastStart[key] <= 10) return;
    if (on) lastStart[key] = base.t; else delete lastStart[key];
    const by = on && !late ? setBy(base.t, what, value) : null;
    emit({ ...base, type: 'field', conf: 'sure', what, ...(value ? { value } : {}), ...(side ? { side } : {}), on, ...(by ? { by } : {}), ...(late ? { late: true } : {}) });
  }
  // The state hears of a start or an end whether or not a line was written for it (fieldLine).
  const hear = (what, on, { value, side } = {}) => state.apply({ type: 'field', what, value, side, on });
  // An ability that sets a weather or a terrain shows its pop-up when it does. So where the message that follows the
  // pop-up was not read, the pop-up says that it is on.
  function setUntold(ability, t, raw) {
    const value = Object.keys(SETTING_ABILITIES).find((v) => SETTING_ABILITIES[v].includes(ability));
    if (!value) return;
    const { what } = SETTERS[value];
    if (sentences.some((s) => Math.abs(s.t - t) <= 10 && TEMPLATES.some((tp) => tp.kind === what && tp[what] === value && tp.re.test(s.text)))) return;
    fieldLine({ t, src: 'ocr', raw }, what, true, { value });
    hear(what, true, { value });
    events.at(-1).conf = 'likely';
  }
  let lastConfused = null; // {side, species, t}: "X is confused!" comes just before a self-hit

  const lastT = frames.at(-1).t;
  const timeline = [
    ...sentences.map((s) => ({ kind: 'msg', t: s.t, s })),
    ...turns.map((tu) => ({ kind: 'turn', t: tu.t, tu })),
    ...bannerRegions.flatMap((region) => showings(frames, region).map(({ t, fs }) => ({ kind: 'ability', t, fs, region }))),
    ...winScreens(frames).map((t) => ({ kind: 'result', t })),
  ].sort((a, b) => a.t - b.t || (a.kind === 'turn' ? -1 : 1));

  const playerNames = { you: preview.players.you };
  let ended = false, forfeitAt = null;
  // Player names: own from preview, opponent learned from 派出/換下 with a non-own name.
  const species = (side, raw) => resolve(side, EN ? stripTitle(raw) : raw);
  // A zh-TW send-out can put the Pokémon's title before its name, with 的 or without: "不怕人的黃金玄魚排", "帕底亞冠軍
  // 烈咬陸鯊". The name is then the longest end of the text that is a known nickname or a species' name as written, or
  // what stands after the last 的. Not so where a plate of that side shows the whole text: it is a nickname then ("我愛噴火龍").
  const plateTexts = { you: new Set(), opp: new Set() };
  for (const f of frames) for (const side of ['you', 'opp']) for (const slot of ['left', 'right']) for (const l of lines(f, `${side}_${slot}`)) plateTexts[side].add(nickKey(l.text));
  const onPlate = (side, raw) => {
    const k = nickKey(raw);
    return [...plateTexts[side]].some((p) => levenshtein(p, k) <= Math.floor(k.length / 4));
  };
  const sentOut = (side, raw) => {
    const whole = species(side, raw);
    if (EN || whole?.dist === 0 || onPlate(side, raw)) return whole;
    const glyphs = [...raw];
    const ends = glyphs.map((_, i) => glyphs.slice(i).join('')).slice(1).filter((x) => [...x].length >= 2);
    for (const end of ends) {
      const sp = species(side, end);
      if (sp?.dist === 0) return sp;
    }
    return (raw.includes('的') ? species(side, raw.slice(raw.lastIndexOf('的') + 1)) : null) ?? whole;
  };
  // A move the catalog match leaves open is looked for among the moves this Pokémon can learn: a two-glyph name with one
  // glyph misread ("順国") says little by itself. Two that fit equally well settle nothing.
  const moveOf = (sp, raw) => {
    const mv = match(lex.moves, raw);
    const pool = !mv && sp && new Set(lex.allPokemon.filter((p) => baseOf(p.name) === baseOf(sp)).flatMap((p) => p.moves ?? []));
    if (!pool?.size) return mv;
    const text = raw.replace(/\s+/g, ''), best = new Map();
    for (const k of lex.moves.keys) {
      if (!pool.has(k.entry.id)) continue;
      const d = levenshtein(text, k.key);
      if (d <= Math.floor([...k.key].length / 2)) best.set(k.name, Math.min(d, best.get(k.name) ?? Infinity));
    }
    const low = Math.min(...best.values()), fits = [...best].filter(([, d]) => d === low);
    return fits.length === 1 ? { name: fits[0][0], dist: low, conf: 'unsure' } : null;
  };
  // Helpers for the message cases below.
  const teamSide = (team) => (/^(?:your|我方|己方)/i.test(team) ? 'you' : 'opp');
  const monOf = (who) => {
    const { side, name } = nameSide(who);
    const sp = species(side, name);
    return { side, name, sp, slot: sp ? slotOf(side, sp.name) : null, label: sp ? curName(side, sp.name) : name, key: sp ? `${side}:${sp.name}` : null };
  };
  const revealItem = (base, m, raw) => {
    const im = raw ? match(lex.items, raw) : null;
    if (!m.sp || !im) return null;
    const key = `${m.side}:${m.sp.name}:${im.name}`;
    if (!seenItemReveal.has(key)) {
      seenItemReveal.add(key);
      emit({ ...base, type: 'reveal', conf: conf(m.sp, im), side: m.side, species: m.sp.name, item: im.name });
    }
    return im.name;
  };
  const revealAbility = (base, m, name) => {
    const am = name ? match(lex.abilities, name) : null;
    if (!m.sp || !am) return;
    const key = `${m.side}:${m.sp.name}:${am.name}`;
    if (seenAbilityReveal.has(key)) return;
    seenAbilityReveal.add(key);
    emit({ ...base, type: 'reveal', conf: conf(m.sp, am), side: m.side, species: m.sp.name, ability: am.name });
  };
  const hpEvent = (base, m, cause, extra = {}) => emit({ ...base, type: 'hp', conf: conf(m.sp), side: m.side, slot: m.slot, species: m.label,
    from: null, to: null, unit: unitOf(m.side), cause, ...extra });
  const STATUS_OF_DAMAGE = { poisoning: 'psn', poison: 'psn', burn: 'brn', 中毒: 'psn', 毒: 'psn', 燒傷: 'brn', 灼傷: 'brn' };

  // Why a text cannot be a message of the game now: it fits no template, or it names a Pokémon or a move that
  // nothing knows, or the game model says its event cannot happen ([]: nothing speaks against it).
  const unfit = (text) => {
    const tp = TEMPLATES.find((x) => x.re.test(text)), g = tp?.re.exec(text).groups ?? {};
    if (!tp) return ['no message'];
    if (!['move', 'faint', 'mega'].includes(tp.kind)) return [];
    const { side, name } = nameSide(g.who), sp = species(side, name);
    if (!sp) return ['no such Pokémon'];
    const e = { type: tp.kind, side, slot: slotOf(side, sp.name), species: curName(side, sp.name) };
    return [...(tp.kind === 'move' && !moveOf(sp.name, g.move) ? ['no such move'] : []), ...state.illegal(e)];
  };
  const unknown = (text) => unfit(text).some((why) => why.startsWith('no such'));
  // What a text is about: its kind and the Pokémon it names.
  const subject = (text) => { const tp = TEMPLATES.find((x) => x.re.test(text)); return tp ? `${tp.kind}|${tp.re.exec(text).groups?.who ?? ''}` : null; };
  const leadLines = []; // { side, base, sent: the two Pokémon in the line's order }, the first line of each side
  const seenItemReveal = new Set();
  const seenAbilityReveal = new Set();
  emitMatch();

  for (const ev of timeline) {
    if (ev.kind === 'result') {
      // After a forfeit nothing on screen says whose it was: the end written after the loop stands.
      if (ended || forfeitAt) continue;
      ended = true;
      const winner = standing();
      emit({ t: ev.t, src: 'ocr', raw: 'WIN!', type: 'end', conf: winner ? 'likely' : 'unsure', winner });
      continue;
    }
    if (ev.kind === 'turn') {
      // The result screen after a win/lose message can match the choose-screen signature (empty plates).
      if (events.some((e) => e.type === 'end')) continue;
      const snap = turnSnapshot(ev.tu);
      const field = fieldAt(ev.tu, told.weather);
      placesUntold(ev.t);
      // The board the state is given: the plates that were read, and in a place whose plate was not read whoever
      // stood there before (the state alone would leave that place empty).
      const stands = { you: {}, opp: {} };
      for (const side of ['you', 'opp']) {
        for (const slot of ['left', 'right']) {
          const a = snap.active[side][slot];
          if (!a) {
            const stays = base0(state.whoAt(side, slot)), status = stays && state.statusOf(side, stays);
            if (stays) stands[side][slot] = { species: stays, ...(status ? { status } : {}) };
            continue;
          }
          onBoard[side] = true;
          if (state.megaFormOf(side, a.species)) a.mega = true;
          const st = state.statusOf(side, a.species);
          if (st) a.status = st;
          stands[side][slot] = a;
        }
      }
      ev.tu.snapshot = snap;
      ev.tu.taken = true;
      const { tailwind, screens } = told, roomTurns = state.trickRoomTurns(ev.tu.n);
      const trickRoom = roomTurns ? { trickRoom: true, trickRoomTurns: roomTurns } : {};
      const turn = { type: 'turn', n: ev.tu.n, t: ev.t, src: 'ocr', conf: 'likely', raw: `${field.raw ?? ''} | ${snap.raw}`,
        field: { ...(field.weather ? { weather: field.weather, weatherTurns: field.weatherTurns } : told.weather ? { weather: told.weather } : {}), ...(told.terrain ? { terrain: told.terrain } : {}), ...trickRoom, ...(told.gravity ? { gravity: true } : {}),
          ...(tailwind.you || tailwind.opp ? { tailwind: Object.fromEntries(Object.entries(tailwind).filter(([, v]) => v)) } : {}),
          ...(screens.you.size || screens.opp.size ? { screens: Object.fromEntries(['you', 'opp'].filter((x) => screens[x].size).map((x) => [x, [...screens[x]]])) } : {}) },
        active: snap.active };
      emit(turn);
      state.apply({ ...turn, active: stands });
      for (const side of ['you', 'opp']) { boardAt[side] = placesOf(side); begunAt[side] = onBoard[side]; }
      continue;
    }
    if (ev.kind === 'ability') {
      // The first of the showing's reads that names a Pokémon and what it has.
      for (const f of ev.fs) if (EN ? handleBannerEn({ ...ev, f }) : handleBanner({ ...ev, f })) break;
      continue;
    }
    // message
    const s = ev.s;
    // Of the ways it was read, the first that can happen now. A text that was completed from a cut read and
    // cannot happen is no message.
    const can = s.alts.find((text) => !unfit(text).length);
    if (can) s.text = can;
    // It names a move or a Pokémon that nothing knows, and the message next to it, which stood within the time
    // one text can stand, says the same of the same Pokémon in words that are known: the two are one message.
    const again = !can && unknown(s.text) && [sentences[sentences.indexOf(s) - 1], sentences[sentences.indexOf(s) + 1]]
      .some((o) => o && Math.max(o.t - s.last, s.t - o.last) <= SAME_GAP_S && subject(o.text) === subject(s.text) && !o.alts.every(unknown));
    if (!can && (s.partial || again)) { s.kind = 'none'; continue; }
    let handled = false;
    const before = events.length;
    for (const tp of TEMPLATES) {
      const m = s.text.match(tp.re);
      if (!m) continue;
      handled = true;
      s.kind = tp.kind;
      const base = { t: s.t, src: 'ocr', raw: s.rawRead ?? s.text };
      const g = m.groups ?? {};
      switch (tp.kind) {
        case 'move': {
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          const mv = moveOf(sp?.name, g.move);
          const spName = sp ? curName(side, sp.name) : name;
          lastMove = { ...base, type: 'move', conf: conf(sp, mv), side, slot: sp ? slotOf(side, sp.name) : null, species: spName, move: mv?.name ?? g.move, targets: [],
            // Its target type now: Expanding Force hits both foes in Psychic Terrain.
            tgt: state.reach(MOVE_DATA.get(mv?.name)) };
          emit(lastMove);
          cameInUnread(side, s, base); // a pivot move whose way back and send-out were not read
          break;
        }
        case 'faint': {
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          const slot = sp ? slotOf(side, sp.name) : null;
          // A KO with no effect message still means the last move hit it: log the drop to 0.
          if (sp && lastMove && !events.some((e) => e.t >= lastMove.t && e.type === 'hp' && e.side === side && base0(e.species) === sp.name && e.cause === 'move')) {
            emit({ ...base, type: 'hp', conf: 'likely', side, slot, species: curName(side, sp.name), from: null, to: 0, unit: unitOf(side), cause: 'move', ev: 'hit' });
          }
          emit({ ...base, type: 'faint', conf: conf(sp), side, slot, species: sp ? curName(side, sp.name) : name });
          if (sp) onBoard[side] = true;
          break;
        }
        case 'withdraw-you':
        case 'withdraw-opp':
        case 'return-you': {
          cameInUnread(tp.kind === 'withdraw-opp' ? 'opp' : 'you', s, base);
          break;
        }
        case 'sendout-you':
        case 'sendout-opp':
        case 'drag-out': {
          // "X was dragged out!" (Roar, Dragon Tail, Red Card): the side is in the name.
          const side = tp.kind === 'drag-out' ? nameSide(g.who).side : tp.kind === 'sendout-opp' ? 'opp' : 'you';
          if (side === 'opp' && g.player && !playerNames.opp && !GENERIC_PLAYER.test(g.player)) playerNames.opp = g.player;
          const pl = placeOf(side, s);
          if (!pl?.sp) break;
          const { sp, out, slot } = pl;
          if (pl.fainted) faintUnread(side, slot, pl.fainted, s);
          if (!slot && !onBoard[side]) break; // leads, before the first choose screen
          emit({ ...base, type: 'switch', conf: conf(sp, out ? { conf: out.conf } : { conf: slot ? 'likely' : 'unsure' }), side, slot,
            out: out ? curName(side, out.species) : null, in: curName(side, sp.name) });
          if (slot) onBoard[side] = true;
          lastSwitchIn = { side, species: sp.name, t: s.t };
          break;
        }
        case 'leads': {
          // Lead send-outs come before the first choose screen: the plates set the board. Here the names are learned, and
          // the line is kept for the leads' own steps (leadSteps).
          const side = g.player !== undefined ? 'opp' : 'you'; // "派出了A和B！" with the trainer's name lost is still the opponent
          if (g.player && !playerNames.opp && !GENERIC_PLAYER.test(g.player)) playerNames.opp = g.player;
          const sent = [g.who, g.who2].map((w) => sentOut(side, stripTitle(w)));
          for (const sp of sent) if (sp && !known[side].includes(sp.name)) known[side].push(sp.name);
          if (!leadLines.some((l) => l.side === side)) leadLines.push({ side, base, sent });
          break;
        }
        case 'item-reveal': // "X's Occa Berry lessened the damage it took!"
        case 'mega-trigger': {
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          // "…和<trainer>的全一環產生了反應": the trainer of that side. Battle text beats the team-preview name box.
          if (!EN && tp.kind === 'mega-trigger' && g.player && !GENERIC_PLAYER.test(g.player.trim())) {
            if (side === 'you') playerNames.you = g.player.trim();
            else if (side === 'opp') playerNames.opp ??= g.player.trim();
          }
          // The Y of a Mega Stone ("噴火龍進化石Y") is read as 丫, which is as near to X.
          const im = match(lex.items, g.item.replace(/丫$/, 'Y'));
          if (sp && im) {
            if (tp.kind === 'mega-trigger') stoneOf[`${side}:${sp.name}`] = { name: im.name, letter: /[XYZＸＹＺ乙]$/i.test(g.item.replace(/丫$/, 'Y')) };
            const key = `${side}:${sp.name}:${im.name}`;
            if (!seenItemReveal.has(key)) {
              seenItemReveal.add(key);
              emit({ ...base, type: 'reveal', conf: conf(sp, im), side, species: sp.name, item: im.name });
            }
          }
          break;
        }
        case 'mega': {
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          if (!sp) break;
          // A stone whose letter was lost looks like the one without, or like the nearest: the icon goes before it.
          const stone = stoneOf[`${side}:${sp.name}`];
          const form = megaForm(lex, sp.name, stone?.letter ? stone.name : iconStone(side, sp.name));
          emit({ ...base, type: 'mega', conf: conf(sp), side, slot: slotOf(side, sp.name), species: sp.name, form });
          break;
        }
        case 'effect': {
          // "對A和B效果不好。" covers both targets of a spread move.
          const { side, name } = nameSide(g.who);
          for (const one of name.split(EN ? /\s*,\s*|\s+and\s+/ : '和')) {
            const sp = species(side, one);
            const slot = sp ? slotOf(side, sp.name) : null;
            emit({ ...base, type: 'hp', conf: conf(sp), side, slot, species: sp ? curName(side, sp.name) : one, from: null, to: null,
              unit: unitOf(side), cause: 'move', effect: tp.effect, ev: 'hit' });
          }
          break;
        }
        case 'crit': {
          // "擊中了X的要害！" names the target (spread moves); bare "擊中了要害！" means the move's only target. Which
          // hit it was a critical one of is settled with the rest of the turn (attribute).
          let side = null, sp = null;
          if (g.who) { const ns = nameSide(g.who); side = ns.side; sp = species(side, ns.name); }
          const slot = sp ? slotOf(side, sp.name) : null;
          emit({ ...base, type: 'hp', conf: sp ? conf(sp) : 'unsure', side, slot, species: sp ? curName(side, sp.name) : null, from: null, to: null,
            unit: side ? unitOf(side) : null, cause: 'move', crit: true, ev: 'crit' });
          break;
        }
        case 'life-orb': {
          // zh-TW only: Life Orb's self-damage line names no item, but nothing else uses it.
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          emit({ ...base, type: 'hp', conf: conf(sp), side, slot: sp ? slotOf(side, sp.name) : null, species: sp ? curName(side, sp.name) : name,
            from: null, to: null, unit: unitOf(side), cause: 'item', item: 'Life Orb' });
          if (sp) {
            const key = `${side}:${sp.name}:Life Orb`;
            if (!seenItemReveal.has(key)) {
              seenItemReveal.add(key);
              emit({ ...base, type: 'reveal', conf: 'likely', side, species: sp.name, item: 'Life Orb' });
            }
          }
          break;
        }
        case 'recoil': {
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          // Life Orb shows its banner just before the recoil line: an item cause with a known size (max/10).
          const lo = sp && lastItemBanner?.item === 'Life Orb' && lastItemBanner.side === side && lastItemBanner.species === sp.name && s.t - lastItemBanner.t < 4;
          emit({ ...base, type: 'hp', conf: conf(sp), side, slot: sp ? slotOf(side, sp.name) : null, species: sp ? curName(side, sp.name) : name,
            from: null, to: null, unit: unitOf(side), cause: lo ? 'item' : 'recoil', ...(lo ? { item: 'Life Orb' } : {}) });
          break;
        }
        case 'heal': {
          const m = monOf(g.who);
          // "X restored a little HP using its Leftovers!": an item heal of a known size.
          const item = g.item ? revealItem(base, m, g.item) : null;
          hpEvent(base, m, item ? 'item' : told.terrain === 'grassy' ? 'terrain' : 'heal', item ? { item } : {});
          break;
        }
        case 'protected': {
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          if (sp) named.push({ t: s.t, kind: 'protected', side, slot: slotOf(side, sp.name), species: sp.name });
          if (tp.ability) revealAbility(base, monOf(g.who), tp.ability);
          break;
        }
        case 'stat': {
          if (tp.heightened) break; // Protosynthesis / Quark Drive: a 1.3x or 1.5x boost, not a stage
          // "The opposing Glimmora and the opposing Whimsicott's Attack fell!" (Intimidate on both): one event each.
          const many = g.who.split(EN ? /\s+and\s+/ : '和');
          if (many.length > 1) {
            for (const who of many) {
              const ns = nameSide(who), sp1 = species(ns.side, ns.name);
              const amount = STAT_AMOUNTS.find(([re]) => re.test(g.change))?.[1];
              const stages = Object.fromEntries(statParts(g.stats).map((p) => [STAT_NAMES[p.trim()], amount]).filter(([k]) => k && amount));
              if (sp1 && Object.keys(stages).length) emitStat({ ...base, type: 'stat', conf: conf(sp1), side: ns.side, slot: slotOf(ns.side, sp1.name), species: curName(ns.side, sp1.name), stages });
            }
            break;
          }
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          const amount = STAT_AMOUNTS.find(([re]) => re.test(g.change))?.[1];
          const st = {};
          for (const part of statParts(g.stats)) {
            const k = STAT_NAMES[part.trim()];
            if (k && amount) st[k] = amount;
          }
          if (!Object.keys(st).length) break;
          // Shell Smash etc. print two lines: merge into the previous stat event for the same mon at the same moment.
          const prev = events.at(-1);
          if (prev?.type === 'stat' && prev.species === (sp ? curName(side, sp.name) : name) && s.t - prev.t < 4) {
            Object.assign(prev.stages, st);
            if (sp) state.apply({ type: 'stat', side, species: sp.name, stages: st });
            prev.raw += ` ${s.text}`;
          } else {
            emitStat({ ...base, type: 'stat', conf: conf(sp), side, slot: sp ? slotOf(side, sp.name) : null, species: sp ? curName(side, sp.name) : name, stages: st });
          }
          break;
        }
        case 'item-restore': {
          // White Herb: reveal the item and undo the lowered stages (Intimidate −1 Atk -> +1 Atk).
          const { side, name } = nameSide(g.who);
          const sp = species(side, name);
          const im = match(lex.items, g.item);
          if (!sp) break;
          if (im && !seenItemReveal.has(`${side}:${sp.name}:${im.name}`)) {
            seenItemReveal.add(`${side}:${sp.name}:${im.name}`);
            emit({ ...base, type: 'reveal', conf: conf(sp, im), side, species: sp.name, item: im.name });
          }
          const back = Object.fromEntries(Object.entries(state.stagesChanged(side, sp.name)).filter(([, v]) => v < 0).map(([k, v]) => [k, -v]));
          if (Object.keys(back).length) emitStat({ ...base, type: 'stat', conf: conf(sp, im), side, slot: slotOf(side, sp.name), species: curName(side, sp.name), stages: back });
          break;
        }
        case 'terrain-end':
          if (told.terrain) fieldLine(base, 'terrain', false, { value: told.terrain });
          hear('terrain', false);
          break;
        case 'trick-room':
          fieldLine(base, 'trickRoom', true);
          hear('trickRoom', true);
          break;
        case 'trick-room-end':
          if (told.trickRoomUntil != null) fieldLine(base, 'trickRoom', false);
          hear('trickRoom', false);
          break;
        case 'gravity':
          fieldLine(base, 'gravity', true);
          hear('gravity', true);
          break;
        case 'gravity-end':
          if (told.gravity) fieldLine(base, 'gravity', false);
          hear('gravity', false);
          break;
        case 'weather':
          // A line that says the weather goes on names one that was already there.
          if (told.weather !== tp.weather || tp.resolves === false) fieldLine(base, 'weather', true, { value: tp.weather, late: tp.resolves !== false });
          hear('weather', true, { value: tp.weather });
          break;
        case 'weather-end':
          if (told.weather) fieldLine(base, 'weather', false, { value: told.weather });
          hear('weather', false);
          break;
        case 'terrain': {
          fieldLine(base, 'terrain', true, { value: tp.terrain });
          hear('terrain', true, { value: tp.terrain });
          // Surge abilities announce terrain right after a switch-in; reveal the ability then.
          if (lastSwitchIn && s.t - lastSwitchIn.t < 5) {
            const ab = lex.allPokemon.find((p) => p.name === lastSwitchIn.species)?.abilities?.find((a) => /Surge/.test(a) && a.toLowerCase().startsWith(tp.terrain));
            const key = `${lastSwitchIn.side}:${lastSwitchIn.species}:${ab}`;
            if (ab && !seenAbilityReveal.has(key)) {
              seenAbilityReveal.add(key);
              emit({ ...base, type: 'reveal', conf: 'likely', side: lastSwitchIn.side, species: lastSwitchIn.species, ability: ab });
            }
          }
          break;
        }
        case 'win':
        case 'lose':
          // "成功戰勝了<opponent>！": the opponent's name, unless it is the generic title.
          if (g.player && !GENERIC_PLAYER.test(g.player.trim())) playerNames.opp ??= g.player.trim();
          if (ended) break;
          ended = true;
          emit({ ...base, type: 'end', conf: 'likely', winner: tp.kind === 'win' ? 'you' : 'opp', ...(forfeitAt != null ? { forfeit: true } : {}) });
          break;
        case 'lost':
          if (ended) break;
          ended = true;
          emit({ ...base, type: 'end', conf: 'likely', winner: playerNames.opp && levenshtein(g.player, playerNames.opp) <= 1 ? 'you' : 'opp', ...(forfeitAt != null ? { forfeit: true } : {}) });
          break;
        case 'forfeit':
          // The win/lose line that follows carries the result; an end without one is written after the loop.
          forfeitAt ??= { ...base };
          break;
        case 'return':
        case 'item-switch': {
          // "X went back to <trainer>!" (U-turn…) or "X is switched out with the Eject Button!": a send-out follows.
          const m = monOf(g.who);
          if (g.item) revealItem(base, m, g.item);
          cameInUnread(m.side, s, base);
          break;
        }
        case 'status-damage': {
          const m = monOf(g.who);
          const st = STATUS_OF_DAMAGE[g.status] === 'psn' && m.sp && state.statusOf(m.side, m.sp.name) === 'tox' ? 'tox' : STATUS_OF_DAMAGE[g.status] ?? null;
          if (m.sp && st) state.apply({ type: 'status', side: m.side, species: m.sp.name, status: st });
          hpEvent(base, m, 'status', st ? { status: st } : {});
          break;
        }
        case 'weather-damage': {
          if (!told.weather) {
            fieldLine(base, 'weather', true, { value: tp.weather, late: true });
            hear('weather', true, { value: tp.weather });
          }
          hpEvent(base, monOf(g.who), 'weather', { weather: tp.weather });
          break;
        }
        case 'hazard-damage':
          hpEvent(base, monOf(g.who), 'hazard', { hazard: tp.hazard });
          break;
        case 'item-damage': {
          const m = monOf(g.who);
          // Rocky Helmet belongs to the Pokémon that was hit (who2); Sticky Barb and Life Orb to the one hurt.
          const item = g.who2 ? revealItem(base, monOf(g.who2), g.item) : revealItem(base, m, g.item);
          hpEvent(base, m, 'item', { item: item ?? g.item });
          break;
        }
        case 'volatile-damage':
          hpEvent(base, monOf(g.who), tp.cause);
          break;
        case 'flinch': {
          // It was hit earlier in the turn by a move that can make its target flinch.
          const m = monOf(g.who);
          if (m.sp) named.push({ t: s.t, kind: 'flinch', side: m.side, slot: m.slot, species: m.sp.name });
          break;
        }
        case 'confused':
          lastConfused = { who: g.who, t: s.t };
          break;
        case 'confusion-damage':
          if (lastConfused && s.t - lastConfused.t < 8) hpEvent(base, monOf(lastConfused.who), 'confusion');
          break;
        case 'crash-damage':
          hpEvent(base, monOf(g.who), 'recoil');
          break;
        case 'ability-damage':
          hpEvent(base, monOf(g.who), 'ability');
          break;
        case 'miss': {
          // A move missed the Pokémon it names: no damage, as behind Protect. Which move is settled with the rest of
          // the turn (attribute).
          const m = monOf(g.who);
          if (m.sp) named.push({ t: s.t, kind: 'miss', side: m.side, slot: m.slot, species: m.sp.name });
          break;
        }
        case 'item-endure':
        case 'item':
        case 'item-end':
        case 'item-remove':
        case 'item-steal':
          // Focus Sash, Air Balloon, berries eaten, Red Card, Custap Berry, Knock Off's target, Thief's victim.
          revealItem(base, monOf(g.who), g.item);
          break;
        case 'item-ability': {
          const m = monOf(g.who);
          revealItem(base, m, g.item);
          revealAbility(base, m, g.ability);
          break;
        }
        case 'frisk': {
          revealAbility(base, monOf(g.who), 'Frisk');
          revealItem(base, monOf(g.who2), g.item);
          break;
        }
        case 'ability':
        case 'ability-end':
          revealAbility(base, monOf(g.who), tp.ability ?? g.ability);
          break;
        case 'item-stat': {
          // "The Weakness Policy sharply raised Venusaur's Attack!"
          const m = monOf(g.who);
          revealItem(base, m, g.item);
          const amount = STAT_AMOUNTS.find(([re]) => re.test(g.change))?.[1];
          const st = Object.fromEntries(statParts(g.stats).map((p) => [STAT_NAMES[p.trim()], amount]).filter(([k]) => k && amount));
          if (Object.keys(st).length) emitStat({ ...base, type: 'stat', conf: conf(m.sp), side: m.side, slot: m.slot, species: m.label, stages: st });
          break;
        }
        case 'stat-max': {
          // Belly Drum / Anger Point: Attack to +6.
          const m = monOf(g.who);
          const up = 6 - (m.sp ? state.stagesOf(m.side, m.sp.name).atk ?? 0 : 0);
          if (m.sp && up > 0) emitStat({ ...base, type: 'stat', conf: conf(m.sp), side: m.side, slot: m.slot, species: m.label, stages: { atk: up } });
          break;
        }
        case 'stat-clear': {
          // Haze clears every Pokémon on the field; Clear Smog only its target.
          const keys = g.who ? [monOf(g.who).key].filter(Boolean) : state.staged();
          for (const key of keys) {
            const [side, sp] = key.split(/:(.*)/);
            const back = Object.fromEntries(Object.entries(state.stagesChanged(side, sp)).filter(([, v]) => v).map(([k, v]) => [k, -v]));
            if (Object.keys(back).length) emitStat({ ...base, type: 'stat', conf: 'likely', side, slot: slotOf(side, sp), species: curName(side, sp), stages: back });
          }
          break;
        }
        case 'status':
        case 'cant-move':
        case 'status-end': {
          if (!g.who || !tp.status) break;
          const m = monOf(g.who);
          if (g.item) revealItem(base, m, g.item);
          if (!m.key) break;
          state.apply({ type: 'status', side: m.side, species: m.sp.name, status: tp.kind === 'status-end' ? null : tp.status });
          break;
        }
        case 'tailwind': {
          const side = teamSide(g.team);
          fieldLine(base, 'tailwind', true, { side });
          hear('tailwind', true, { side });
          break;
        }
        case 'tailwind-end': {
          const side = teamSide(g.team);
          if (told.tailwind[side]) fieldLine(base, 'tailwind', false, { side });
          hear('tailwind', false, { side });
          break;
        }
        case 'screen': {
          const side = teamSide(g.team), value = SCREEN_NAMES[g.screen] ?? g.screen;
          fieldLine(base, 'screen', true, { value, side });
          hear('screen', true, { value, side });
          break;
        }
        case 'screen-end': {
          const side = teamSide(g.team), value = SCREEN_NAMES[g.screen] ?? g.screen;
          if (told.screens[side].has(value)) fieldLine(base, 'screen', false, { value, side });
          hear('screen', false, { value, side });
          break;
        }
        case 'screen-break': {
          const side = teamSide(g.team);
          for (const value of [...told.screens[side]]) {
            fieldLine(base, 'screen', false, { value, side });
            hear('screen', false, { value, side });
          }
          break;
        }
        case 'ally-switch': {
          const m = monOf(g.who);
          if (m.side !== 'you' && m.side !== 'opp') break;
          state.apply({ type: 'swap', side: m.side });
          onBoard[m.side] = true;
          break;
        }
        case 'won':
          if (ended) break;
          ended = true;
          emit({ ...base, type: 'end', conf: 'likely', winner: playerNames.opp && levenshtein(g.player, playerNames.opp) <= 1 ? 'opp' : 'you', ...(forfeitAt != null ? { forfeit: true } : {}) });
          break;
        case 'draw':
          if (ended) break;
          ended = true;
          emit({ ...base, type: 'end', conf: 'likely', winner: null, draw: true });
          break;
        default:
          break;
      }
      break;
    }
    if (!handled) s.unmatched = true;
    // A read completed from a truncated line: at most "likely".
    if (s.partial) for (const e of events.slice(before)) if (e.conf === 'sure') e.conf = 'likely';
  }

  // Who won, for a win screen that names nobody: the side that still has a Pokémon when the other has none left, as
  // four of its own fainted or its last ones did and nothing replaced them. null when that does not single out a side.
  function standing() {
    const out = (side) => new Set(events.filter((e) => e.type === 'faint' && e.side === side).map((e) => base0(e.species))).size >= TEAM_SIZE
      || (events.some((e) => e.type === 'faint' && e.side === side) && !state.whoAt(side, 'left') && !state.whoAt(side, 'right'));
    const you = out('you'), opp = out('opp');
    return you === opp ? null : you ? 'opp' : 'you';
  }

  // English banners: "Incineroar's" over "Intimidate" (or an item). The banner's side is its position.
  // Each pop-up handler says whether the read was one it could use.
  function handleBanner(ev) {
    const ls = lines(ev.f, ev.region);
    const side = ev.region.endsWith('_opp') ? 'opp' : 'you'; // the opponent's stands on the other edge of the screen
    // The same banner shows items: "X使用了 / 文柚果！"
    const user = ls.find((l) => /使用了?$/.test(l.text.trim()));
    if (user) return handleItemBanner(ev, ls, user);
    const who = ls.find((l) => /的$/.test(l.text.trim()));
    const ab = ls.find((l) => l !== who && cjkCount(l.text) >= 2);
    if (!who || !ab) return false;
    const sp = species(side, who.text.trim().replace(/的$/, ''));
    const am = match(lex.abilities, ab.text);
    if (!sp || !am) return false;
    const key = `${side}:${sp.name}:${am.name}`;
    const raw = ls.map((l) => l.text).join(' / ');
    if (!seenAbilityReveal.has(key)) emit({ type: 'reveal', t: ev.t, src: 'ocr', conf: conf(sp, am), raw, side, species: sp.name, ability: am.name });
    seenAbilityReveal.add(key);
    setUntold(am.name, ev.t, raw); // it shows again each time the Pokémon comes in
    return true;
  }

  function handleBannerEn(ev) {
    const ls = lines(ev.f, ev.region);
    const raw = ls.map((l) => l.text).join(' / ');
    const whoLine = ls.find((l) => /['’‘`]s\s*$/.test(l.text.trim()));
    const rest = ls.filter((l) => l !== whoLine && letters(l.text) >= 3).map((l) => l.text.trim()).join(' ');
    if (!whoLine || !rest) return false;
    const side = ev.region.endsWith('_opp') ? 'opp' : 'you';
    const sp = species(side, whoLine.text.trim().replace(/['’‘`]s\s*$/, ''));
    const am = match(lex.abilities, rest), im = match(lex.items, rest);
    if (!sp || (!am && !im)) return false;
    const asItem = im && (!am || im.dist < am.dist);
    const key = `${side}:${sp.name}:${asItem ? im.name : am.name}`;
    const base = { t: ev.t, src: 'ocr', conf: conf(sp, asItem ? im : am), raw }, seen = asItem ? seenItemReveal : seenAbilityReveal;
    if (seen.has(key)) {
      if (!asItem) setUntold(am.name, ev.t, raw);
      return true;
    }
    seen.add(key);
    emit({ type: 'reveal', ...base, side, species: sp.name, ...(asItem ? { item: im.name } : { ability: am.name }) });
    if (asItem && HEALING_BERRY.test(im.name)) emit({ type: 'hp', ...base, side, slot: slotOf(side, sp.name), species: curName(side, sp.name), from: null, to: null, unit: unitOf(side), cause: 'item', item: im.name });
    if (!asItem) setUntold(am.name, ev.t, raw);
    return true;
  }

  function handleItemBanner(ev, ls, user) {
    const raw = ls.map((l) => l.text).join(' / ');
    const itemLine = ls.find((l) => l !== user && cjkCount(l.text) >= 2);
    if (!itemLine) return false;
    const opposing = ev.region.endsWith('_opp') || /^對手的/.test(user.text);
    const sp = resolve(opposing ? 'opp' : 'you', user.text.trim().replace(/^對手的/, '').replace(/使用了?$/, ''), [...known.you, ...known.opp]);
    const im = match(lex.items, itemLine.text.replace(/[！!。\s]/g, ''));
    if (!sp || !im) return false;
    const side = opposing || (!known.you.includes(sp.name) && known.opp.includes(sp.name)) ? 'opp' : 'you';
    // The banner stays up for a few samples: one activation per mon and item within 3 s.
    if (lastItemBanner && lastItemBanner.side === side && lastItemBanner.species === sp.name && lastItemBanner.item === im.name && ev.t - lastItemBanner.t < 3) return true;
    lastItemBanner = { side, species: sp.name, item: im.name, t: ev.t };
    const key = `${side}:${sp.name}:${im.name}`;
    const base = { t: ev.t, src: 'ocr', conf: conf(sp, im), raw };
    if (!seenItemReveal.has(key)) {
      seenItemReveal.add(key);
      emit({ type: 'reveal', ...base, side, species: sp.name, item: im.name });
    }
    if (HEALING_BERRY.test(im.name) || im.name === 'Leftovers') emit({ type: 'hp', ...base, side, slot: slotOf(side, sp.name), species: curName(side, sp.name), from: null, to: null, unit: unitOf(side), cause: 'item', item: im.name });
    // Rocky Helmet hurts the attacker that made contact: the last move's user, from the other side.
    if (im.name === 'Rocky Helmet' && lastMove && lastMove.side !== side && ev.t - lastMove.t < 8 && lastMove.slot) {
      emit({ type: 'hp', ...base, side: lastMove.side, slot: lastMove.slot, species: lastMove.species, from: null, to: null, unit: unitOf(lastMove.side), cause: 'item', item: 'Rocky Helmet' });
    }
    return true;
  }

  function emitStat(e) {
    if (base0(e.species)) state.apply(e);
    emit(e);
  }

  // ---------- places ----------
  // Who stands where changes during a turn through lines that can each be missed or misread: a call-back, a pivot's or
  // an item's way back, a faint, a send-out, a Pokémon dragged out. One pass over the lines of one side in one turn
  // settles every change of place, and nothing else does (see settlePlaces). -> line -> { sp, slot, out, fainted, cameIn }
  function placeOf(side, s) {
    // The turns as the loop took them: a screen after the end of the game is none.
    const t0 = turns.findLast((tu) => tu.taken && tu.t <= s.t)?.t ?? -Infinity, next = ended ? null : turns.find((tu) => tu.t > s.t) ?? null;
    if (!settledFor.has(`${side}:${t0}`)) {
      settledFor.add(`${side}:${t0}`);
      settlePlaces(side, sentences.filter((x) => x.t >= t0 && x.t < (next?.t ?? Infinity)), next, t0);
    }
    return places.get(s) ?? null;
  }
  // A line that bears on the places of `side`: its kind, and `name()`, the Pokémon it names as that reads when asked
  // (null: not made out). A name is read when the pass comes to its line, as the rest of the parser reads it: by then
  // the Pokémon sent out before it are known.
  function placeLine(side, s) {
    const tp = TEMPLATES.find((q) => q.re.test(s.text)), g = tp?.re.exec(s.text).groups ?? {};
    const mine = (who) => (nameSide(who).side === side ? nameSide(who).name : null);
    const said = (kind, who, more = {}) => (who == null ? null : { s, kind, name: () => species(side, who), ...more });
    switch (tp?.kind) {
      case 'withdraw-you':
      case 'withdraw-opp':
        return (tp.kind === 'withdraw-opp' ? 'opp' : 'you') === side ? said('out', g.who) : null;
      case 'return-you':
        return side === 'you' ? said('out', g.who, { itself: true }) : null;
      case 'return':
      case 'item-switch':
        return said('out', mine(g.who), { itself: true });
      case 'sendout-you':
      case 'sendout-opp':
        return (tp.kind === 'sendout-opp' ? 'opp' : 'you') === side ? { s, kind: 'in', name: () => sentOut(side, g.who) } : null;
      case 'drag-out':
        return said('in', mine(g.who), { dragged: true });
      case 'faint':
        return said('faint', mine(g.who));
      case 'move':
        return said('move', mine(g.who), { pivots: (sp) => PIVOTS.has(moveOf(sp.name, g.move)?.name) });
      case 'ally-switch':
        return mine(g.who) == null ? null : { s, kind: 'swap', name: () => null };
      default:
        return null;
    }
  }
  // The board first: where a next choose screen follows, its plates are the fact and the lines say how the board got
  // there. A send-out stands where that screen shows it. A way out with no send-out read is closed by whoever that
  // screen shows in its place, or by a Pokémon that acts without having been sent out. What the lines leave untold is
  // written from the two boards (`unexplained`). The last turn has no such screen and goes by the lines alone; so do
  // the lines before the first choose screen of a whole game, which are the leads.
  function settlePlaces(side, said, next, t0) {
    const ls = said.map((s) => placeLine(side, s)).filter(Boolean);
    const b = { ...boardAt[side] }; // who stands where, as the lines go by
    const end = next && (begunAt[side] || game?.partial) ? (next.snapshot ??= turnSnapshot(next)).active[side] : null;
    const endOf = (slot) => end?.[slot]?.species ?? null;
    const slotIn = (name) => Object.entries(b).find(([, x]) => x === name)?.[0] ?? null;
    const other = (slot) => (slot === 'left' ? 'right' : 'left');
    const swapsAfter = (i) => ls.slice(i + 1).filter((x) => x.kind === 'swap').length % 2 === 1;
    const endSlot = (name, i) => { const x = ['left', 'right'].find((q) => endOf(q) === name) ?? null; return x && swapsAfter(i) ? other(x) : x; };
    const meet = (name) => { if (!known[side].includes(name)) known[side].push(name); };
    const open = []; // ways out no send-out has closed yet: { l, slot, species, conf }
    const freed = []; // the places of the fainted, in order
    // Partners change places: so do the ways out and the freed places.
    const swap = () => { [b.left, b.right] = [b.right, b.left]; for (const x of open) x.slot &&= other(x.slot); freed.splice(0, freed.length, ...freed.map((x) => x && other(x))); };
    const close = (o, came) => { places.get(o.l.s).cameIn = came; b[o.slot] = came; open.splice(open.indexOf(o), 1); meet(came); };
    const comesFor = (o) => { const came = o.slot && endOf(o.slot); return came && came !== o.species && !Object.values(b).includes(came) ? came : null; };
    // Whether the turn goes on after `t`: a move by a Pokémon that has not moved yet. One that moves a second time
    // shows the next turn has begun, its choose screen missed.
    const moves = said.map((x) => ({ t: x.t, tp: TEMPLATES.find((q) => q.re.test(x.text)), text: x.text })).filter((x) => x.tp?.kind === 'move').map((x) => ({ t: x.t, who: x.tp.re.exec(x.text).groups.who }));
    const movesAfter = (t) => { const first = moves.find((x) => x.t > t); return Boolean(first) && !moves.some((x) => x.t < t && x.who === first.who); };
    // A send-out into a full side with nothing before it, in the last turn: of the two, the one that still moves stayed.
    const stayedOut = (i, came) => {
      if (end || !b.left || !b.right || [b.left, b.right].includes(came)) return null;
      const moved = new Set(ls.slice(i + 1).filter((x) => x.kind === 'move').map((x) => x.name()?.name));
      if (moved.has(b.left) === moved.has(b.right)) return null;
      const slot = moved.has(b.left) ? 'right' : 'left';
      return { species: b[slot], slot, conf: 'unsure' };
    };
    ls.forEach((line, i) => {
      const l = { ...line, sp: line.name() };
      if (l.kind === 'swap') { swap(); return; }
      if (!l.sp) return; // a name not made out says nothing
      // A Pokémon the lines have not put on the board acts: it came in for the one way out still open.
      if (l.kind !== 'in' && end && !slotIn(l.sp.name) && open.length === 1 && open[0].slot && !ls.some((x) => x.kind === 'in' && x.name()?.name === l.sp.name)) close(open[0], l.sp.name);
      if (l.kind === 'move' || l.kind === 'out') {
        // A way out: a call-back, a way back, a pivot move. A pivot move that was blocked or missed stays open and
        // closes on nobody: the next screen shows its user in its place.
        const slot = slotIn(l.sp.name);
        if (l.kind === 'move' && !l.pivots(l.sp)) return;
        if (open.some((o) => o.species === l.sp.name)) return; // the way back of a pivot move already taken
        places.set(l.s, { sp: l.sp, slot, cameIn: null });
        open.push({ l, slot, species: l.sp.name, conf: l.sp.conf });
      } else if (l.kind === 'faint') {
        const slot = slotIn(l.sp.name), o = open.find((x) => x.species === l.sp.name);
        freed.push(slot);
        if (slot) b[slot] = null;
        if (o) open.splice(open.indexOf(o), 1);
      } else {
        meet(l.sp.name);
        // It went out earlier this turn and comes back: who took its place in between was not read.
        const own = open.find((x) => x.species === l.sp.name);
        if (own && comesFor(own)) close(own, comesFor(own));
        else if (own) { open.splice(open.indexOf(own), 1); if (own.slot) { b[own.slot] = null; freed.push(own.slot); } }
        // Where the next screen shows it, if it can have come in there; else as the lines say: for the last way out, or
        // into the first place a faint left.
        let slot = slotIn(l.sp.name) ? null : endSlot(l.sp.name, i);
        // Not on the next screen: send-outs come in the order of the ways out, past those a Pokémon no line names has
        // closed already (the next screen shows it there).
        const named = (name) => ls.some((x) => x.kind === 'in' && x.name()?.name === name);
        const taken = (x) => { const came = comesFor(x); return Boolean(came) && !named(came); };
        const o = open.find((x) => x.slot === slot) ?? (slot || l.dragged ? null : open.find((x) => !taken(x)) ?? open.at(-1)) ?? null;
        if (!slot && !l.dragged) slot = o?.slot ?? freed.shift() ?? null;
        else if (freed.includes(slot)) freed.splice(freed.indexOf(slot), 1);
        // The one who stands there is shown in the other place next: the two changed places, by a line not read.
        if (slot && !o && b[slot] && b[slot] !== l.sp.name && endSlot(b[slot], i) === other(slot)) {
          swap();
          if (freed.includes(slot)) freed.splice(freed.indexOf(slot), 1);
        }
        const stayed = !slot && !o && !l.dragged ? stayedOut(i, l.sp.name) : null;
        if (stayed) slot = stayed.slot;
        // It stands where another stood that no line took away. Dragged out, or with the turn going on after it, it
        // came in for that one; a send-out when the turn is over replaces one that fainted.
        const stood = !o && !stayed && slot && b[slot] && b[slot] !== l.sp.name ? b[slot] : null;
        const switched = stood && (l.dragged || movesAfter(l.s.t));
        const out = o ? { species: o.species, slot: o.slot, conf: o.conf } : stayed ?? (switched ? { species: stood, slot, conf: 'likely' } : null);
        places.set(l.s, { sp: l.sp, slot, out, fainted: stood && !switched ? stood : null });
        if (o) open.splice(open.indexOf(o), 1);
        if (slot) b[slot] = l.sp.name;
      }
    });
    if (!end || !begunAt[side]) return; // before the first screen there is no board to compare
    // What the lines left open, from the next screen.
    for (const o of [...open]) if (comesFor(o)) close(o, comesFor(o));
    const laterScreens = turns.filter((tu) => tu.t > next.t).map((tu) => (tu.snapshot ??= turnSnapshot(tu)).active[side]);
    const back = (name) => laterScreens.some((a) => Object.values(a).some((q) => q?.species === name));
    // A plate can go unread for one screen, or be read as another Pokémon: a place counts as empty only if no HP was
    // read there either, and a Pokémon no line named counts as come in only if the screen after shows it too.
    const empty = (slot) => !next.frames.some((f) => lines(f, `${side}_${slot}_hp`).length);
    const nextTurn = laterScreens.length ? sentences.filter((x) => x.t >= next.t && x.t < turns.find((tu) => tu.t > next.t).t) : [];
    const stays = (slot, name) => !laterScreens.length || Object.values(laterScreens[0]).some((q) => q?.species === name)
      || nextTurn.some((x) => placeLine(side, x)?.name()?.name === name);
    const untold = [];
    for (const slot of ['left', 'right']) {
      const key = `${side}:${slot}`, doubt = doubted.get(key);
      doubted.delete(key);
      // The one that showed for one screen only was never there: the change, if any, is from who stood there before.
      const came = endOf(slot), stood = doubt && b[slot] === doubt.name ? doubt.was : b[slot] ?? null;
      if (stood === came || (came && Object.values(b).includes(came)) || (stood && Object.values(end).some((q) => q?.species === stood))) continue;
      // Gone with no line: fainted if nobody took its place, or if it moved this turn and stands on no later screen.
      if (came && !stays(slot, came)) { doubted.set(key, { name: came, was: stood }); continue; }
      if (!came && (!stood || !empty(slot) || back(stood))) continue;
      const fainted = Boolean(stood) && (!came || (ls.some((x) => x.kind === 'move' && x.name()?.name === stood) && !back(stood)));
      // A switch nobody read was made when the turn began; what follows a faint comes when the turn is over.
      untold.push({ slot, out: stood, in: came, fainted, t: stood && !fainted && Number.isFinite(t0) ? +(t0 + 0.02).toFixed(2) : null });
      b[slot] = came;
    }
    if (untold.length) unexplained.set(`${side}:${next.t}`, untold);
  }
  // The changes of place before the choose screen at `t` that no line told (see settlePlaces).
  function placesUntold(t) {
    for (const side of ['you', 'opp']) {
      placeOf(side, { t: t - 0.001 });
      for (const x of unexplained.get(`${side}:${t}`) ?? []) {
        const at = (dt) => ({ t: +(t - dt).toFixed(2), src: 'inferred', raw: 'choose-screen diff' }), where = { conf: 'unsure', side, slot: x.slot };
        if (x.fainted) { emit({ ...at(0.03), type: 'faint', ...where, species: curName(side, x.out) }); onBoard[side] = true; }
        // The one that came in is put on the board by the choose screen's plates, which are read next: the state is
        // told it came in, and not where.
        if (x.in) {
          const e = { ...at(0.02), ...(x.t != null ? { t: x.t } : {}), type: 'switch', ...where, out: x.out && !x.fainted ? curName(side, x.out) : null, in: curName(side, x.in) };
          events.push(e);
          state.apply({ ...e, slot: null });
        }
      }
    }
  }
  // A Pokémon went out and the line that names the next one was not read (see settlePlaces).
  function cameInUnread(side, s, base) {
    const pl = placeOf(side, s);
    if (!pl?.cameIn) return;
    emit({ ...base, t: +(s.t + 0.01).toFixed(2), src: 'inferred', type: 'switch', conf: 'likely', side, slot: pl.slot, out: curName(side, pl.sp.name), in: curName(side, pl.cameIn) });
    onBoard[side] = true;
    lastSwitchIn = { side, species: pl.cameIn, t: s.t };
  }
  // A Pokémon fainted and its line was missed: the send-out `s` takes its place (see settlePlaces).
  function faintUnread(side, slot, sp, s) {
    const base = { t: +(s.t - 0.01).toFixed(2), src: 'inferred', conf: 'likely', raw: `not on the next choose screen; ${s.text}` };
    if (lastMove && !events.some((e) => e.t >= lastMove.t && e.type === 'hp' && e.side === side && base0(e.species) === sp && e.cause === 'move')) {
      emit({ ...base, type: 'hp', side, slot, species: curName(side, sp), from: null, to: 0, unit: unitOf(side), cause: 'move', ev: 'hit' });
    }
    emit({ ...base, type: 'faint', side, slot, species: curName(side, sp) });
    onBoard[side] = true;
  }

  // Plates that came up during a turn (readers with `hpDuringTurn`): "side:species" -> its settled values in order,
  // [{ v, t0: when the number left the value before, t, path: the values it passed on its way, turn }]. The plate goes
  // by its name, not its place: the game can show a lone plate in the other slot. A value is settled when two samples
  // in a row show it and the number then does not run on the same way; a number seen once is one passing by, or, where
  // the number turned round, possibly the low between a hit and a heal (`turn`).
  const settled = {};
  {
    const reads = {};
    for (const f of frames) {
      if (isChoose(f)) continue;
      for (const side of ['you', 'opp']) for (const slot of ['left', 'right']) {
        const raw = text(f, `${side}_${slot}_hp`);
        const pct = pctSide(side) ? parsePct(raw, { marked: true }) : null;
        const sp = (pct != null || (raw && !pctSide(side))) && plateSpecies(f, side, slot);
        if (sp && (sp.conf !== 'unsure' || sp.unnamed)) (reads[`${side}:${sp.name}`] ??= []).push({ t: f.t, raw, v: pct });
      }
    }
    // HP in points is read against the Pokémon's maximum. One that no choose screen showed gives it here.
    for (const [k, rs] of Object.entries(reads)) {
      const [side, sp] = k.split(':');
      if (pctSide(side)) continue;
      if (!ownMax[sp]) learnOwnMax(sp, rs.map((r) => r.raw));
      for (const r of rs) r.v = ownHp(r.raw, ownMax[sp])?.cur ?? null;
      reads[k] = rs.filter((r) => r.v != null);
    }
    for (const [k, rs] of Object.entries(reads)) {
      const runs = []; // the same number on samples in a row
      for (const r of rs) {
        const last = runs.at(-1);
        if (last && last.v === r.v && r.t - last.t <= 1) { last.t = r.t; last.n++; } else runs.push({ v: r.v, t0: r.t, t: r.t, n: 1 });
      }
      settled[k] = [];
      let path = [], from = null; // the values passed since the last settled one, and when they began
      runs.forEach((r, i) => {
        const before = runs[i - 1], after = runs[i + 1];
        if (!before || r.t0 - before.t > 1) { path = []; from = null; }
        const close = before && after && r.t0 - before.t <= 0.5 && after.t0 - r.t <= 0.5;
        const on = close ? Math.sign(after.v - r.v) * Math.sign(r.v - before.v) : 0; // 1: runs on, -1: turns round
        const passing = r.n < 2 || (r.n === 2 && on > 0);
        if (passing && !(on < 0 && path.length)) { from ??= r.t0; path.push(r.v); return; }
        settled[k].push({ v: r.v, t0: from ?? r.t0, t: r.t, path, turn: passing });
        path = []; from = null;
      });
    }
  }
  dropDigitSlips();
  // A number can settle with a digit too many or too few ("138/206" for 38, "10%" for 100%): the reader reads the same
  // picture the same way each time. HP does not come back to the very number it left without a heal or a stay on the
  // bench, so where a Pokémon's numbers go to one that differs by that digit and back, once or more, the one they start
  // and end with is its HP and the other was never there. One that was seen running to its number did change.
  function dropDigitSlips() {
    const slip = (a, b) => {
      const [short, long] = [String(a), String(b)].sort((x, y) => x.length - y.length);
      return a > 0 && b > 0 && long.length === short.length + 1 && [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
    };
    const seen = {}; // "side:species" -> its numbers, those of the choose screens too
    for (const [k, list] of Object.entries(settled)) seen[k] = list.map((s) => ({ v: s.v, t0: s.t0, t: s.t, s }));
    for (const tu of turns) for (const side of ['you', 'opp']) for (const a of Object.values(tu.snapshot?.active[side] ?? {})) {
      if (a.hp) (seen[`${side}:${a.species}`] ??= []).push({ v: a.hp.pct ?? a.hp.cur, t0: tu.t, t: tu.frames.at(-1).t, a });
    }
    for (const [k, list] of Object.entries(seen)) {
      const [side, sp] = k.split(':');
      const runs = []; // the same number read again and again
      for (const x of list.sort((p, q) => p.t0 - q.t0)) {
        const last = runs.at(-1);
        if (last?.v === x.v) { last.of.push(x); last.t = Math.max(last.t, x.t); } else runs.push({ v: x.v, t0: x.t0, t: x.t, of: [x] });
      }
      // What comes before the first number is full HP.
      const full = game?.partial ? null : pctSide(side) ? 100 : ownMax[sp];
      if (full != null && runs[0] && runs[0].v !== full) runs.unshift({ v: full, t0: runs[0].t0, t: runs[0].t0, of: [] });
      const mine = events.filter((e) => e.side === side && [e.species, e.out, e.in].some((n) => n && base0(n) === sp));
      const real = (low, high, back) => high.of[0]?.s?.path.length || back.of[0]?.s?.path.length
        || mine.some((e) => (e.type === 'hp' && isHeal(e) && e.t >= low.t - 4 && e.t <= high.t0 + 4)
          || (e.type === 'move' && MOVE_DATA.get(e.move)?.flags?.heal && e.t >= low.t - 12 && e.t <= high.t0)
          || (e.type === 'switch' && e.t >= low.t0 && e.t <= high.t0));
      for (let from = 0, to; from < runs.length; from = Math.max(to, from + 1)) {
        to = from + 1;
        if (!runs[to] || !slip(runs[from].v, runs[to].v)) continue;
        while (runs[to + 1]?.v === runs[to - 1].v) to++;
        if (runs[to].v !== runs[from].v) continue; // it ends with the other number: nothing says which one was misread
        const v = runs[from].v;
        for (let i = from + 1; i < to; i += 2) {
          const r = runs[i], [low, high] = r.v < v ? [r, runs[i + 1]] : [runs[i - 1], r];
          if (real(low, high, runs[i + 1])) continue;
          for (const { s, a } of r.of) {
            if (s) settled[k].splice(settled[k].indexOf(s), 1);
            else a.hp = pctSide(side) ? { pct: v } : { ...a.hp, cur: v };
          }
        }
      }
    }
  }
  function isHeal(e) { return ['heal', 'terrain'].includes(e.cause) || (e.cause === 'item' && /Berry|Leftovers/.test(e.item ?? '')); }
  // The changes among a Pokémon's settled values from `t0` to `t1`, starting at `start`: { from, to, up, t }. A number seen
  // rising to a value below the last one known (or falling to one above it) was not read after the change before:
  // that one is listed too, with its end unknown (`to: null`).
  function stepsOf(k, start, t0, t1, mine) {
    const steps = [];
    let v = start;
    const lineNear = (up, t) => mine.some((e) => isHeal(e) === up && Math.abs(e.t - t) <= 4);
    for (const s of settled[k] ?? []) {
      if (s.t0 < t0 || s.t0 >= t1) continue;
      if (v === 0 && s.v === 0) continue; // a plate at 0% misread for one sample as it goes away
      if (s.turn && !lineNear(s.v < s.path[0], s.t)) continue; // a misread digit turns round as well: the line decides
      const ups = s.path.map((x, i) => Math.sign((s.path[i + 1] ?? s.v) - x));
      const way = ups.length && ups.every((u) => u === ups[0]) ? ups[0] : 0;
      const missed = v != null && way && way !== Math.sign(s.v - v) && (s.path.length > 1 || lineNear(way > 0, s.t0));
      if (missed) steps.push({ from: v, to: null, up: way < 0, t: s.t0 }, { from: null, to: s.v, up: way > 0, t: s.t0 });
      else if (s.v !== v) steps.push({ from: v, to: s.v, up: v == null ? null : s.v > v, t: s.t0 });
      v = s.v;
    }
    return steps;
  }
  // Pairs a Pokémon's HP changes with its HP events, both in order: an event takes the change that starts nearest to
  // when its own would (a move's number runs down before its result line, other lines come as it moves) and goes the
  // right way. Returns event -> change; what has no partner is left out.
  function pairSteps(mine, steps) {
    const REACH = 8;
    const cost = (e, s) => {
      if (e.effect === 'immune' || (s.up != null && s.up !== isHeal(e))) return Infinity;
      if (s.to == null) return e.t <= s.t + 2 ? REACH / 2 : Infinity;
      if (e.to != null && e.to !== s.to) return Infinity;
      const due = e.cause !== 'move' ? e.t : e.src === 'inferred' ? e.t + 2 : e.t - 2;
      const d = Math.abs(s.t - due);
      return d <= REACH ? d : Infinity;
    };
    const best = Array.from({ length: mine.length + 1 }, () => Array(steps.length + 1).fill(0));
    for (let i = mine.length - 1; i >= 0; i--) for (let j = steps.length - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], 2 * REACH - cost(mine[i], steps[j]) + best[i + 1][j + 1]);
    }
    const pairs = new Map();
    for (let i = 0, j = 0; i < mine.length && j < steps.length;) {
      if (best[i][j] === best[i + 1][j]) i++;
      else if (best[i][j] === best[i][j + 1]) j++;
      else pairs.set(mine[i++], steps[j++]);
    }
    return pairs;
  }

  // HP from/to. Without readings during a turn, each mon's HP is known at turn start
  // (or when it switches in: last known value, 100% for a fresh opponent) and at the next choose screen
  // (or 0 when it faints). Fixed-size changes are inverted (Grassy Terrain and Leftovers +1/16, Sitrus Berry
  // +1/4, Life Orb −1/10, Rocky Helmet −1/6, immune 0), so a turn with one unknown hit is solved exactly;
  // with more unknown hits only the ends are filled.
  const lastKnown = {}; // "side:species" -> value
  // The size of a change the game model's table has a row for (game-state.mjs: END_OF_TURN and the rows beside it):
  // in HP the row's share of the full HP, rounded down; in % the number given here, and none where the rounding is
  // not known (`pct` left out: null).
  const sized = (side, max, id, pct) => {
    const share = hpShareOf(id), by = !pctSide(side) ? (max ? Math.floor(max / Math.round(1 / Math.abs(share))) : null) : pct;
    return share > 0 ? by : -by || null;
  };
  const deltaOf = (e, side, max) => {
    if (e.effect === 'immune') return 0;
    if (e.cause === 'terrain') return sized(side, max, 'grassy-terrain', 6);
    // End-of-turn chip of a known size in HP: sandstorm, burn, poison (bad poison grows: unknown).
    // In % the rounding is unknown (1/8 shows as 12 or 13), as for Rocky Helmet.
    if (e.cause === 'weather' && e.weather === 'sand') return sized(side, max, 'sandstorm');
    if (e.cause === 'status' && e.status === 'brn') return sized(side, max, 'burn');
    if (e.cause === 'status' && e.status === 'psn') return sized(side, max, 'poison');
    if (e.cause !== 'item') return null;
    if (/Sitrus/.test(e.item ?? 'Sitrus')) return sized(side, max, 'sitrus-berry', 25);
    if (e.item === 'Leftovers') return sized(side, max, 'leftovers', 6);
    if (e.item === 'Life Orb') return sized(side, max, 'life-orb', 10);
    if (e.item === 'Rocky Helmet') return sized(side, max, 'rocky-helmet'); // % rounding unknown
    return null;
  };
  // Fills from/to of a Pokémon's HP events in a row, given its value before the first and after the last (null: unknown).
  function solve(mine, m, start, end) {
    const deltas = mine.map((e) => deltaOf(e, m.side, m.max));
    const unknown = deltas.filter((d) => d == null).length;
    if (start != null) mine[0].from = start;
    if (end != null) mine.at(-1).to = end;
    if (unknown >= 1) {
      // Walk forward from the start to the first unknown and backward from the end to the last one;
      // with one unknown that solves the whole chain.
      const j = deltas.findIndex((d) => d == null), k = deltas.findLastIndex((d) => d == null);
      if (start != null) {
        let v = start;
        for (let q = 0; q < j; q++) { mine[q].from = v; v = Math.max(0, Math.min(m.max ?? 100, v + deltas[q])); mine[q].to = v; }
        mine[j].from = v;
      }
      if (end != null) {
        let w = end;
        for (let q = mine.length - 1; q > k; q--) { mine[q].to = w; w -= deltas[q]; mine[q].from = w; }
        mine[k].to = w;
      }
      if (unknown === 1 && start != null && end != null) for (const e of mine) e.conf = e.conf === 'unsure' ? 'unsure' : 'likely';
    }
  }
  // Every line is read: what is written from here on fills in a finished game, and the state is not told of it.
  reading = false;
  const first = turns[0]?.snapshot?.active;
  leadSteps(first);
  // Events before the first choose screen (Intimidate, White Herb) get their slot from its plates.
  if (first) for (const e of events) if (e.t < turns[0].t && e.slot === null && e.side && e.species) e.slot = Object.entries(first[e.side]).find(([, a]) => a.species === base0(e.species))?.[0] ?? null;
  // ---------- whose result it was ----------
  // The moves and the results of the stretch from t0 to t1 (a turn, or what was said before the first), handed to
  // the turn solver (turn-solver.mjs), and what it finds written back: each move's targets and the places it
  // missed, the lines about one hit made one event, a critical hit that names nobody given its Pokémon.
  // `starts`: how many Pokémon each side had on the field as the stretch began. `drops`: the HP drops no line
  // explains, { key, t, place, species } (between two choose screens, with no time: t null, from, until).
  // -> key of a drop -> the move that did it.
  function attribute(t0, t1, starts, drops = [], inTurn = null) {
    const within = (e) => e.t >= t0 && e.t < t1, placeOf = (e) => (e.side && e.slot ? `${e.side}.${e.slot}` : null);
    const moves = events.filter((e) => e.type === 'move' && within(e)).sort((x, y) => x.t - y.t);
    const lines = events.filter((e) => e.type === 'hp' && e.ev && within(e) && (placeOf(e) || (e.ev === 'crit' && !e.side)));
    const evidence = [
      ...lines.map((e) => ({ t: e.t, kind: e.ev, place: placeOf(e), immune: e.effect === 'immune', paired: Boolean(e.paired), species: e.species, e })),
      ...named.filter((x) => within(x) && x.slot).map((x) => ({ t: x.t, kind: x.kind, place: `${x.side}.${x.slot}` })),
      ...drops.map((d) => ({ ...d, kind: 'drop' })),
    ].sort((x, y) => (x.t ?? Infinity) - (y.t ?? Infinity));
    // Those of a side that could have moved with their line not read: the ones it began with, less those that
    // moved or were taken out.
    const free = Object.fromEntries(['you', 'opp'].map((side) => {
      const busy = new Set([...moves.filter((m) => m.side === side).map((m) => base0(m.species)), ...events.filter((e) => e.type === 'switch' && e.side === side && e.out && within(e)).map((e) => base0(e.out))]);
      return [side, Math.max(0, starts[side] - busy.size)];
    }));
    const given = explain({ free, evidence, moves: moves.map((m) => ({ t: m.t, side: m.side, slot: m.slot, kind: m.tgt,
      damaging: MOVE_DATA.get(m.move)?.category !== 'Status', hits: events.filter((e) => e.of === m && e.paired).map(placeOf) })) });
    evidence.forEach((x, j) => Object.assign(x, { by: given[j].move != null ? moves[given[j].move] : given[j].unseen ?? null, own: Boolean(given[j].own) }));
    for (const m of moves) {
      const mine = evidence.filter((x) => x.by === m && !x.own && x.place);
      m.targets = [...new Set([...mine.filter((x) => x.kind !== 'drop').map((x) => x.place), ...m.spread ?? [], ...mine.filter((x) => x.kind === 'drop').map((x) => x.place)])];
      // The move's line says it missed, and whom when the message names a target of it ([] when it names the user).
      delete m.missed;
      const misses = evidence.filter((x) => x.by === m && x.kind === 'miss');
      if (misses.length) m.missed = [...new Set(misses.filter((x) => !x.own).map((x) => x.place))];
    }
    // A critical hit that names nobody is the one hit its move made: the Pokémon another line names, or the one
    // whose HP dropped.
    for (const x of evidence.filter((q) => q.e && q.by && !q.place)) {
      const hit = evidence.filter((q) => q.by === x.by && q.place && (q.kind === 'crit' || q.kind === 'drop' || (q.kind === 'hit' && !q.immune)));
      if (new Set(hit.map((q) => q.place)).size !== 1) continue;
      const [side, slot] = hit[0].place.split('.');
      Object.assign(x.e, { side, slot, species: hit[0].species, unit: unitOf(side), conf: 'likely' });
      x.place = hit[0].place;
    }
    // The lines about one hit, of one move on one Pokémon, are one event: the first, with what the others say.
    const hits = new Map();
    for (const x of evidence) if (x.e && x.by && x.place) hits.set(x.by, (hits.get(x.by) ?? new Map()).set(x.place, [...hits.get(x.by)?.get(x.place) ?? [], x.e]));
    for (const places of hits.values()) for (const [first, ...more] of places.values()) {
      for (const e of more) {
        if (e.crit) first.crit = true;
        if (e.effect) first.effect ??= e.effect;
        if (e.to === 0) first.to = 0;
        for (const list of [events, inTurn ?? []]) if (list.includes(e)) list.splice(list.indexOf(e), 1);
      }
    }
    return new Map(evidence.filter((x) => x.kind === 'drop' && typeof x.by === 'object' && x.by).map((x) => [x.key, x.by]));
  }

  // What was said before the first choose screen has no turn: its results go by the lines alone.
  attribute(-Infinity, turns[0]?.t ?? Infinity, { you: 2, opp: 2 });
  for (let i = 0; i < turns.length; i++) {
    const a = turns[i].snapshot?.active, b = turns[i + 1]?.snapshot?.active;
    const tEnd = turns[i + 1]?.t ?? Infinity;
    if (!a) { attribute(turns[i].t, tEnd, { you: 2, opp: 2 }); continue; }
    const tOver = Math.min(tEnd, events.find((e) => e.type === 'end')?.t ?? Infinity);
    const inTurn = events.filter((e) => e.t >= turns[i].t && e.t < tEnd);
    const mons = [];
    for (const side of ['you', 'opp']) for (const slot of ['left', 'right']) {
      const s = a[side][slot];
      if (s?.hp) mons.push({ side, species: s.species, start: pctSide(side) ? s.hp.pct : s.hp.cur, max: s.hp.max, t0: turns[i].t, slot });
    }
    for (const e of inTurn.filter((e) => e.type === 'switch' && e.in)) {
      const sp = base0(e.in);
      mons.push({ side: e.side, species: sp, max: ownMax[sp], t0: e.t, slot: e.slot, cameIn: true });
    }
    // Spread moves print nothing on a neutral hit: each mon in range (foes; for Earthquake-like moves the ally
    // too) with no result, protect or faint line for it before the next move took an unlogged hit.
    const turnMoves = inTurn.filter((e) => e.type === 'move');
    turnMoves.forEach((mv, mi) => {
      const md = MOVE_DATA.get(mv.move);
      if (!md || md.category === 'Status' || !SPREAD_TARGET.has(mv.tgt) || !mv.slot) return;
      const tNext = turnMoves[mi + 1]?.t ?? tEnd;
      for (const m of mons) {
        if (!m.slot || m.t0 > mv.t || (m.side === mv.side && (mv.tgt === 'allAdjacentFoes' || m.slot === mv.slot))) continue;
        const isMe = (e) => e.side === m.side && base0(e.species) === m.species;
        if (inTurn.some((e) => e.t < mv.t && e.t > m.t0 && ((e.type === 'switch' && e.side === m.side && base0(e.out) === m.species) || (e.type === 'faint' && isMe(e))))) continue;
        if (named.some((p) => p.kind !== 'flinch' && p.side === m.side && p.species === m.species && p.t > mv.t && p.t < tNext)) continue;
        if (inTurn.some((e) => e.type === 'hp' && isMe(e) && e.cause === 'move' && e.t >= mv.t && e.t < tNext)) continue;
        const hit = { type: 'hp', t: +(mv.t + 0.01).toFixed(2), src: 'inferred', conf: 'unsure', raw: `no result line after ${mv.move}`, side: m.side, slot: m.slot,
          species: nameAt(m.side, m.species, mv.t), from: null, to: null, unit: unitOf(m.side), cause: 'move', of: mv };
        emit(hit);
        inTurn.push(hit);
        if (!(mv.spread ??= []).includes(`${m.side}.${m.slot}`)) mv.spread.push(`${m.side}.${m.slot}`);
      }
    });
    inTurn.sort((x, y) => x.t - y.t);
    // One Pokémon's stay on the field in this turn: its HP events and the changes its plate showed, each change
    // with its event. First every stay is looked at with nothing written (`dry`), for the drops that have no
    // event: those are evidence for the turn solver. Then each stay is written, with the solver's answer.
    const keyOf = (k, s) => `${k}|${s.t}|${s.from}|${s.to}`;
    const stay = (m0, decided) => {
      const dry = !decided, m = dry ? { ...m0 } : m0, me = `${m.side}.${m.slot}`;
      const after = inTurn.filter((e) => e.t >= m.t0);
      const out = after.find((e) => e.type === 'switch' && e.side === m.side && base0(e.out) === m.species);
      const tStop = out?.t ?? Infinity;
      let mine = after.filter((e) => e.t <= tStop && e.type === 'hp' && e.side === m.side && base0(e.species) === m.species);
      const fainted = after.some((e) => e.t <= tStop && e.type === 'faint' && e.side === m.side && base0(e.species) === m.species);
      const next = b?.[m.side]?.[m.slot];
      const end = fainted ? 0 : out ? null : next?.species === m.species && next.hp ? (pctSide(m.side) ? next.hp.pct : next.hp.cur) : null;
      const k = `${m.side}:${m.species}`;
      // Its HP as it comes in is what it left with, also when that was earlier in this turn (the stays are in order).
      // First seen coming in means full HP, unless the recording missed what happened to it before.
      if (m.cameIn) {
        m.fresh = !(k in lastKnown);
        m.start = lastKnown[k] ?? (pctSide(m.side) ? 100 : game?.partial && hurtOnly.has(m.species) ? null : ownMax[m.species] ?? null);
      }
      if (!dry) { if (end != null) lastKnown[k] = end; else if (out && !mine.length && m.start != null) lastKnown[k] = m.start; }
      // A recording that starts mid-game: a Pokémon not seen before had lost HP already if its plate comes up standing
      // still below the 100% it would start with.
      const firstSeen = game?.partial && m.fresh && settled[k]?.find((s) => s.t0 >= m.t0 && s.t0 < Math.min(tStop, tOver));
      if (firstSeen && !firstSeen.path.length) m.start = firstSeen.v;
      const steps = stepsOf(k, m.start, m.t0, Math.min(tStop, tOver), mine);
      // The changes the plates showed during the turn, each with its event. One without an event is a hit that printed
      // nothing: the turn solver says which move did it.
      const pairs = pairSteps(mine, steps);
      const read = new Map([...pairs].filter(([, s]) => s.to != null).map(([e, s]) => [e, s.to]));
      const eventOf = new Map([...pairs].map(([e, s]) => [s, e]));
      const moveAt = (s) => turnMoves.filter((e) => e.t <= s.t).at(-1);
      // A change of a known size was still running where its number stood for a moment or the plate went away: as far as
      // that size goes, from the value it started at, it is one change (in % a rounding more).
      const sameRun = (e, from, to, up) => {
        const d = deltaOf(e, m.side, m.max);
        return d != null && d !== 0 && from != null && to != null && up === d > 0 && Math.abs(to - from) <= Math.abs(d) + (pctSide(m.side) ? 1 : 0);
      };
      // The hits of a multi-hit move are one change: drops in a row under one attack join the one that has its event.
      const join = (s, o) => {
        const e = o && eventOf.get(o);
        if (e && s.up != null && s.up === o.up && s.to != null && o.to != null && sameRun(e, steps.indexOf(s) < steps.indexOf(o) ? s.from : pairs.get(e)?.from, s.up ? Math.max(s.to, o.to) : Math.min(s.to, o.to), s.up)) {
          read.set(e, s.up ? Math.max(read.get(e), s.to) : Math.min(read.get(e), s.to));
          eventOf.set(s, e);
          return true;
        }
        if (s.up !== false || o?.up !== false || s.to == null || o.to == null || e?.cause !== 'move' || moveAt(s) !== moveAt(o)) return false;
        read.set(e, Math.min(read.get(e), s.to));
        eventOf.set(s, e);
        return true;
      };
      for (let j = steps.length - 2; j >= 0; j--) if (!eventOf.has(steps[j])) join(steps[j], steps[j + 1]);
      // Only fixed heals were logged but they don't add up to the end value: a hit with no message (a neutral hit)
      // came first.
      const short = () => {
        if (steps.length || m.start == null || end == null || fainted || !mine.length || !mine.every((e) => e.cause !== 'move' && e.cause !== 'recoil')) return false;
        const ds = mine.map((e) => deltaOf(e, m.side, m.max));
        return ds.every((d) => d != null) && m.start + ds.reduce((x, y) => x + y, 0) > end;
      };
      // A drop between the two choose screens that nothing in the turn tells of.
      const untold = !mine.length && !steps.length && end != null && m.start != null && end < m.start && !fainted;
      const loose = `${k}|${m.t0}`;
      if (dry) {
        for (const e of pairs.keys()) e.paired = true;
        // The drops that have no event, as the pass below finds them: one that goes on from the drop before it is
        // the same hit.
        const left = steps.filter((s, j) => {
          if (eventOf.has(s) || join(s, steps[j - 1])) return false;
          const stands = { cause: s.up === false ? 'move' : 'unknown' };
          eventOf.set(s, stands);
          if (s.to != null) read.set(stands, s.to);
          return s.up === false;
        });
        const species = nameAt(m.side, m.species, m.t0);
        return [...left.map((s) => ({ key: keyOf(k, s), t: s.t, place: me, species })),
          ...(untold || short() ? [{ key: loose, t: null, from: m.t0, until: tStop, place: me, species }] : [])].filter(() => m.slot);
      }
      steps.forEach((s, j) => {
        if (eventOf.has(s) || join(s, steps[j - 1])) return;
        const hurt = s.up === false;
        const mv = moveAt(s);
        const by = hurt ? decided.get(keyOf(k, s)) ?? null : null;
        // Its own move gives HP back: Roost, or half the damage of a draining attack.
        const healed = !hurt && s.up && mv && s.t - mv.t <= 12 && `${mv.side}.${mv.slot}` === me && MOVE_DATA.get(mv.move)?.flags?.heal ? mv : null;
        // Its place in the turn: before the events whose change came later, or that were printed later.
        const at = mine.findIndex((e) => (pairs.has(e) ? steps.indexOf(pairs.get(e)) > j : e.t > s.t));
        const hit = { type: 'hp', t: at < 0 ? s.t : Math.min(s.t, +(mine[at].t - 0.01).toFixed(2)), src: by ? 'inferred' : 'ocr', conf: 'likely', raw: by || healed ? `HP plate after ${(by ?? healed).move}` : 'HP plate',
          side: m.side, slot: m.slot, species: nameAt(m.side, m.species, s.t), from: null, to: null, unit: unitOf(m.side), cause: by ? 'move' : healed ? 'heal' : 'unknown' };
        emit(hit);
        mine.splice(at < 0 ? mine.length : at, 0, hit);
        if (s.to != null) read.set(hit, s.to);
        eventOf.set(s, hit);
      });
      // A knocked-out Pokémon's last number can be missed or misread by one.
      if (fainted && mine.length && read.has(mine.at(-1))) read.set(mine.at(-1), 0);
      if (!mine.length) {
        if (end != null && m.start != null && end !== m.start && !fainted) {
          const by = decided.get(loose) ?? null;
          emit({ type: 'hp', t: by ? +(by.t + 0.01).toFixed(2) : tEnd === Infinity ? lastT : tEnd - 0.01, src: by ? 'inferred' : 'ocr', conf: by ? 'likely' : 'unsure',
            raw: by ? `choose-screen diff after ${by.move}` : 'choose-screen diff', side: m.side, slot: m.slot,
            species: nameAt(m.side, m.species, by?.t ?? tEnd), from: m.start, to: end, unit: unitOf(m.side), cause: by ? 'move' : 'unknown' });
        }
        return null;
      }
      // Log that hit as the one unknown so the walk below solves it.
      if (short()) {
        const by = decided.get(loose) ?? null;
        const hit = { type: 'hp', t: by ? +(by.t + 0.01).toFixed(2) : mine[0].t - 0.01, src: by ? 'inferred' : 'ocr', conf: 'unsure', raw: by ? `choose-screen diff after ${by.move}` : 'choose-screen diff', side: m.side, slot: m.slot,
          species: nameAt(m.side, m.species, by?.t ?? mine[0].t), from: null, to: null, unit: unitOf(m.side), cause: by ? 'move' : 'unknown' };
        emit(hit);
        mine = [hit, ...mine];
      }
      // Each change read during the turn fixes the value after its event; what lies between two of them is solved alone.
      let v = m.start, part = [];
      for (const e of mine) {
        part.push(e);
        if (!read.has(e)) continue;
        solve(part, m, v, read.get(e));
        if (e.src === 'inferred' && e.conf === 'unsure') e.conf = 'likely'; // the plate shows the hit was there
        v = read.get(e);
        part = [];
      }
      if (part.length) solve(part, m, v, end);
      else if (end != null && end !== v) {
        const last = mine.at(-1);
        const way = Math.sign(v - last.from);
        // The number was still running when the plate went away, or the plate was misread (a hit that stops above what it
        // read, with no heal after it): the choose screen has where it stopped.
        if (last.from != null && ((Math.abs(end - v) <= 2 && Math.sign(end - v) === way) || (Math.sign(end - v) === way && sameRun(last, last.from, end, way > 0)) || (way < 0 && end > v && end < last.from))) last.to = end;
        else emit({ type: 'hp', t: tEnd - 0.01, src: 'ocr', conf: 'unsure', raw: 'choose-screen diff', side: m.side, slot: m.slot,
          species: nameAt(m.side, m.species, tEnd), from: v, to: end, unit: unitOf(m.side), cause: 'unknown' });
      }
      if (end == null && mine.at(-1).to != null) lastKnown[k] = mine.at(-1).to;
      if (m.fresh && m.start != null) mine[0].conf = 'likely';
      return null;
    };
    const drops = mons.flatMap((m) => stay(m, null));
    const decided = attribute(turns[i].t, tEnd, { you: Object.keys(a.you).length || 2, opp: Object.keys(a.opp).length || 2 }, drops, inTurn);
    for (const m of mons) stay(m, decided);
  }
  for (const e of events) for (const k of ['tgt', 'ev', 'of', 'paired', 'spread']) delete e[k];
  events.sort((a, b) => (a.type === 'match' ? -1 : b.type === 'match' ? 1 : a.t - b.t));

  function emitMatch() {
    const paste = preview.you.map((p) => `${p.species}${p.item ? ` @ ${p.item}` : ''}`).join('\n\n');
    emit({ type: 'match', schema: 1, source: 'ocr-prototype', language: profile.language, video: opt('--video', null),
      ...(game ? { profile: profile.name, game: game.n, ...(game.partial ? { partial: true } : {}) } : {}),
      players: { you: preview.players.you ?? null, opp: null }, yourTeam: paste, oppPreview: iconPreview(frames), t: preview.t ?? (game ? frames[0].t : 0), src: 'ocr',
      conf: preview.you.length === 6 ? 'likely' : 'unsure', raw: preview.you.map((p) => p.raw).join(' | ') });
  }
  if (forfeitAt && !ended) emit({ ...forfeitAt, type: 'end', conf: 'unsure', winner: null, forfeit: true });
  fixForms(events, frames);
  creditDisguise(events, lex);
  if (!ended && !forfeitAt) endByFaints(events);
  events[0].players.you = playerNames.you ?? null;
  events[0].players.opp = playerNames.opp ?? null;
  const used = Object.fromEntries(Object.entries(usedNicknames).filter(([, t]) => Object.keys(t).length));
  if (Object.keys(used).length) events[0].nicknames = used;
  return { events, sentences, turns };
}

// A game whose result was not read is over all the same once every Pokémon a side brought has fainted: the other side
// won. A faint counts for a Pokémon known by its species that shows no sign of life after it, as one does whose way back
// was missed or whose faint was misread. Nothing is written where the game goes on, nor where both sides have none left.
function endByFaints(events) {
  const down = { you: new Set(), opp: new Set() }, of = (name) => name?.replace(/-Mega.*/, '');
  let last = -1;
  for (const [i, e] of events.entries()) {
    if (e.type === 'turn') for (const side of ['you', 'opp']) for (const mon of Object.values(e.active?.[side] ?? {})) down[side].delete(of(mon?.species));
    if (!down[e.side]) continue;
    if (e.type === 'faint' && pokemonEntry(e.species)) { down[e.side].add(of(e.species)); last = i; }
    if (e.type === 'switch') down[e.side].delete(of(e.in));
    if (['move', 'mega'].includes(e.type) || (e.type === 'hp' && e.to > 0)) down[e.side].delete(of(e.species));
  }
  const out = ['you', 'opp'].filter((side) => down[side].size >= TEAM_SIZE);
  if (out.length !== 1 || events.slice(last).some((e) => e.type === 'turn' || (e.side === out[0] && ['move', 'switch', 'mega'].includes(e.type)))) return;
  const [side] = out;
  events.push({ type: 'end', t: events.at(-1).t, src: 'inferred', conf: 'likely', raw: `every Pokémon of ${side} fainted`, winner: side === 'you' ? 'opp' : 'you' });
}

// ---------- regional forms ----------
// Forms share a zh-TW name (風速狗 is Arcanine and Arcanine-Hisui), so the name alone picks one. A move the picked
// form can't learn but exactly one sibling form can (Head Smash) settles it: relabel that side's species everywhere.
const moveId = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
// The icon settles it before that: it shows the form itself. A form is an answer when the Pokémon keeps it for the
// whole battle and it differs from the plain one in stats, types or abilities (a regional form, a female Indeedee,
// Lycanroc-Dusk, Toxtricity-Low-Key, a white Squawkabilly). A form the same in battle keeps the plain name, which is the
// one the usage lists go by; a form taken during the battle (Palafin-Hero) is not what the Pokémon is.
const kept = (form) => {
  const p = pokemonEntry(form), plain = p && pokemonEntry(p.baseSpecies ?? p.name);
  return Boolean(p) && !battleForm(form) && (!plain || plain === p || !sameInBattle(p, plain));
};
// The form of a species that the plates' icons of one side show on two samples or more, and more often than any other
// of its looks: among its Megas (`mega`), or among the others, where only a form it keeps (kept) is an answer.
function iconForm(frames, side, species, mega) {
  const base = baseOf(species), count = new Map();
  // The team select screen shows the opponent's six too, also the ones a plate never showed.
  const places = [`${side}_left`, `${side}_right`, ...(side === 'opp' ? [1, 2, 3, 4, 5, 6].map((i) => `preview_opp_${i}`) : [])];
  for (const f of frames) for (const place of places) {
    const ic = f.icons?.[place];
    if (!ic?.species || ic.alike?.length || baseOf(ic.species) !== base) continue;
    if (/-Mega/.test(ic.species) === mega) count.set(ic.species, (count.get(ic.species) ?? 0) + 1);
  }
  const [best, next] = [...count].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 2 && best[1] > (next?.[1] ?? 0) && (mega || kept(best[0])) ? best[0] : null;
}
function fixForms(events, frames) {
  const byName = new Map(lex.allPokemon.map((p) => [p.name, p]));
  const used = new Map(); // "side|species" -> Set of move ids
  for (const e of events) if (e.type === 'move' && e.side && e.species) {
    const k = `${e.side}|${e.species}`;
    if (!used.has(k)) used.set(k, new Set());
    used.get(k).add(moveId(e.move));
  }
  const rename = new Map(); // "side|species" -> form
  const named = new Set((events[0].oppPreview ?? []).map((n) => `opp|${n}`).concat(events.flatMap((e) => [...(e.side ? ['species', 'in', 'out'].map((f) => e[f] && `${e.side}|${e[f]}`) : []),
    ...(e.type === 'turn' ? ['you', 'opp'].flatMap((side) => Object.values(e.active?.[side] ?? {}).map((a) => a?.species && `${side}|${a.species}`)) : [])]).filter(Boolean)));
  for (const k of named) {
    const [side, name] = k.split('|');
    const form = byName.has(name) && !/-Mega/.test(name) ? iconForm(frames, side, name, false) : null;
    if (form && form !== name) rename.set(k, form);
  }
  for (const [k, moves] of used) {
    if (rename.has(k)) continue;
    const [side, name] = k.split('|');
    const p = byName.get(name);
    if (!p?.moves || [...moves].every((m) => p.moves.includes(m))) continue;
    const base = p.baseSpecies ?? p.name;
    const fits = lex.allPokemon.filter((q) => q.name !== name && (q.baseSpecies ?? q.name) === base && !/-Mega/.test(q.name)
      && q.moves && [...moves].every((m) => q.moves.includes(m)));
    if (fits.length === 1) rename.set(`${side}|${name}`, fits[0].name);
  }
  if (!rename.size) return;
  const to = (side, n) => rename.get(`${side}|${n}`) ?? n;
  if (events[0].oppPreview) events[0].oppPreview = events[0].oppPreview.map((n) => to('opp', n));
  for (const e of events) {
    if (e.side) for (const f of ['species', 'in', 'out']) if (typeof e[f] === 'string') e[f] = to(e.side, e[f]);
    if (e.type === 'field' && e.by?.species) e.by.species = to(e.by.side, e.by.species);
    if (e.type === 'turn') for (const side of ['you', 'opp']) for (const a of Object.values(e.active?.[side] ?? {})) if (a?.species) a.species = to(side, a.species);
  }
}

// ---------- games ----------
// One splitter for every source: an iPad play session, a live capture, a broadcast with desk segments, an
// edited broadcast that cuts from one game straight to the next. A game starts at a leads line ("X sent out
// A and B!" / "派出了A和B"), and a leads line starts a new game only when the game before it is over:
//  - it ended: a result line (win, lose, "X lost!"), a broadcast's win screen or a forfeit;
//  - it ran out: one side has had TEAM_SIZE Pokémon faint (a cut can drop the result line);
//  - it went quiet: no battle message or choose screen for IDLE s (desk segment, menus);
//  - turns were played and both sides now send out leads within PAIR s with no choose screen between. Mid-game
//    that only happens when both sides replace two fainted Pokémon at once, so not when each side has lost
//    exactly two, both in the last turn.
// Anything else, such as one side naming two replacements in one line, stays in its game (R-20261218-02).
// The leads lines are up for a moment and can be missed. So once a game has ended, a choose screen with every HP on
// it full starts the next one too, when no leads line stands between: only turn 1 looks like that.
// A game's frames run from 5 s before its leads line (or, for a source that shows a team preview, from just
// after the game before ended, so the preview stays with its game; never before that end, also when its own leads line
// was not seen: a capture started on the last screens of a game holds only its result) to just after its last end line (a forfeit
// line comes before the result line) or, with no end line, just after its last battle message. Frames before
// the first game are kept as a partial game only if they hold battle messages and a choose screen (a broadcast that
// starts mid-game).
// The full-screen "GAME WIN!" / "MATCH WIN!" of a broadcast (region `result`) ends a game too. It counts when two samples
// in a row read it, so that one misread cannot cut a game short. -> the time each showing started
function winScreens(frames) {
  const ts = frames.filter((f) => lines(f, 'result').some((l) => /^W.?N/.test(l.text.trim()))).map((f) => f.t);
  return ts.filter((t, i) => ts[i + 1] - t <= 1 && !(t - ts[i - 1] <= 5));
}
const PLATES = ['you_left', 'you_right', 'opp_left', 'opp_right'];
const IDLE = 60, PAIR = 15; // TEAM_SIZE: the game model's
function splitGames(frames) {
  const { sentences } = parseGame(frames, 0, { sentencesOnly: true });
  const kind = (x) => TEMPLATES.find((tp) => tp.re.test(x.text));
  for (const x of sentences) x.tp = kind(x);
  sentences.push(...winScreens(frames).map((t) => ({ text: '', t, last: t, tp: { kind: 'result' } })));
  sentences.sort((a, b) => a.t - b.t);
  const is = (x, ...kinds) => kinds.includes(x.tp?.kind);
  const chooseTs = frames.filter((f) => f.choose).map((f) => f.t);
  const chooseIn = (a, b) => chooseTs.some((c) => c > a && c < b);
  const leadSide = (x) => (x.tp.re.exec(x.text).groups?.player !== undefined ? 'opp' : 'you');
  const faintSide = (x) => (/^(?:[Tt]he opposing |對手的)/.test(x.tp.re.exec(x.text).groups?.who ?? '') ? 'opp' : 'you');
  const leads = sentences.filter((x) => is(x, 'leads'));
  const isEnd = (x) => is(x, ...END_KINDS, 'result');
  const lastEnd = (a, b) => sentences.filter((x) => x.t > a && x.t < b && isEnd(x)).at(-1) ?? null;
  // A forfeit line and the result after it are one end: the last of them.
  const ends = sentences.filter(isEnd).filter((x, i, all) => !(all[i + 1]?.t - x.t <= PAIR));
  const teamSelect = (after, before) => frames.find((f) => f.t > after && f.t < before && lines(f, 'preview_own').filter((l) => cjkCount(l.text) >= 2).length >= 8);
  const from = (prev, s) => {
    // With no end line read, the game's team select, after the last battle line and choice of moves before it, is where it starts.
    const select = prev && !prev.end && profile.preview ? teamSelect(Math.max(prev.t, ...chooseTs.filter((c) => c < s.t), ...sentences.filter((x) => x.t < s.t && x.tp?.resolves).map((x) => x.last)), s.t) : null;
    if (!prev?.end) return Math.min(select?.t ?? Infinity, s.t - 5);
    const over = Math.min(prev.end.last + 1, s.t);
    if (!profile.preview) return Math.max(over, s.t - 5);
    // A game whose start and end were both missed can stand between. Only its choose screens show that one was played, and
    // that this one is another shows by a team select after them, or by a minute with nothing played.
    const screen = shown.filter((f) => f.t > prev.end.last && f.t < s.t).at(-1);
    if (!screen) return over;
    const next = teamSelect(screen.t, s.t);
    if (next) return next.t;
    const played = Math.max(screen.t, ...sentences.filter((x) => x.t < s.t && x.tp?.resolves && !isEnd(x)).map((x) => x.last));
    return s.t - played >= IDLE ? played + 0.01 : over;
  };

  // Times at which a game began whose leads lines were not read: its first battle message, or its first choose screen.
  const shown = framesWithPlates(frames.filter((f) => f.choose));
  const isFull = (plate, hp) => (pctSide(plate.split('_')[0]) ? parsePct(hp) === 100 : fullOwnHp(hp) != null);
  const starts = [];
  // Only on the player's own screens (they show the team preview): a broadcast can replay a first turn after the win.
  for (const [i, e] of profile.preview ? ends.entries() : []) {
    const until = ends[i + 1]?.t ?? Infinity;
    if (leads.some((x) => x.t > e.last && x.t < until)) continue;
    const first = shown.find((f) => f.t > e.last && f.t < until);
    if (!first) continue;
    const next = sentences.find((x) => x.t > first.t && x.tp?.resolves)?.t ?? Infinity;
    const same = shown.filter((f) => f.t >= first.t && f.t < Math.min(until, next)); // the whole first choice of moves
    if (!same.some((f) => { const hps = PLATES.map((p) => [p, text(f, `${p}_hp`)]).filter(([, hp]) => hp); return hps.length >= 3 && hps.every(([p, hp]) => isFull(p, hp)); })) continue;
    const said = sentences.find((x) => x.t > e.last + 1 && x.t < first.t && first.t - x.t <= PAIR && x.tp?.resolves);
    const t = Math.min(first.t, said?.t ?? Infinity);
    starts.push({ text: '', t, last: t, tp: { kind: 'start' } });
  }

  const games = []; // { t: leads line, from: first frame time, end: end line or null }
  for (const s of [...leads, ...starts].sort((a, b) => a.t - b.t)) {
    const cur = games.at(-1);
    // A game that ended before the first one seen to start: it was under way when the recording began.
    const before = !cur && lastEnd(-Infinity, s.t);
    if (cur) {
      const since = sentences.filter((x) => x.t > cur.t && x.t < s.t);
      const end = lastEnd(cur.t, s.t);
      const faints = { you: [], opp: [] };
      for (const x of since) if (is(x, 'faint')) faints[faintSide(x)].push(x.t);
      const ranOut = faints.you.length >= TEAM_SIZE || faints.opp.length >= TEAM_SIZE;
      const last = Math.max(cur.t, ...since.map((x) => x.last), ...chooseTs.filter((c) => c > cur.t && c < s.t));
      const lastChoose = Math.max(-Infinity, ...chooseTs.filter((c) => c < s.t));
      const doubleOut = (side) => faints[side].length === 2 && faints[side].every((t) => t > lastChoose);
      const paired = is(s, 'leads') && leads.some((o) => o !== s && leadSide(o) !== leadSide(s) && Math.abs(o.t - s.t) <= PAIR && !chooseIn(Math.min(o.t, s.t), Math.max(o.t, s.t)));
      const fresh = chooseIn(cur.t, s.t) && paired && !(doubleOut('you') && doubleOut('opp'));
      if (!(end || ranOut || s.t - last >= IDLE || fresh)) continue;
      cur.end = end;
    }
    games.push({ t: s.t, from: from(cur ?? (before ? { t: -Infinity, end: before } : null), s), end: null, before });
  }
  if (games.length) games.at(-1).end = lastEnd(games.at(-1).t, Infinity);
  // No leads line at all: one game, partial if the recording starts mid-battle.
  if (!games.length) return [{ frames, partial: sentences.some((x) => x.tp?.resolves) }];

  const out = [];
  // What was played before a game and after the end before it, with no start or end of its own read: a partial game. On a
  // broadcast such a stretch is highlights, so there only what comes before the first game is kept.
  const played = (a, b, screens) => {
    const fs = frames.filter((f) => f.t >= a && f.t < b);
    const is = screens.some((f) => f.t >= a && f.t < b) && sentences.some((x) => x.t >= a && x.t < b && x.tp?.resolves);
    if (is) out.push({ frames: fs, partial: true });
    return is;
  };
  const over = (end) => end.last + 1, chosen = frames.filter((f) => f.choose);
  games.forEach((g, i) => {
    const end = i ? games[i - 1].end : g.before;
    if (end && profile.preview) {
      if (!i) played(-Infinity, over(end), chosen);
      played(over(end), g.from, shown);
    } else if (!i && !played(-Infinity, g.from, chosen) && !end) g.from = -Infinity;
    // No end line: stop just after the game's last battle message (what follows is menus or a cut).
    const lastMsg = sentences.filter((x) => x.t >= g.t && x.t < (games[i + 1]?.from ?? Infinity) && x.tp?.resolves).at(-1);
    // A plate can come up seconds after its message (over 5 s after some attacks) and then has to settle.
    const lastPlate = lastMsg && frames.filter((f) => f.t <= lastMsg.last + 8 && !f.choose && PLATES.some((p) => lines(f, `${p}_hp`).length)).at(-1);
    // In the last game the choose screens after that message count too, once their plates are read: live, it is the
    // game being played, and its newest turn would otherwise wait for the next message.
    let last = lastMsg ? Math.max(lastMsg.last, lastPlate?.t ?? 0) : Infinity;
    if (i === games.length - 1) for (const { t: c } of shown) if (c > last && c - last < IDLE) last = c;
    const to = Math.min(g.end ? g.end.last + 1 : last + 3, games[i + 1]?.from ?? Infinity);
    const fs = frames.filter((f) => f.t >= g.from && f.t < to);
    // A capture's newest game counts from its leads line on: its first choose screen is still to come, or the capture
    // was stopped before it came.
    if (fs.some((f) => f.choose) || (live && i === games.length - 1 && fs.length)) out.push({ frames: fs, partial: false });
  });
  return out;
}
const games = splitGames(allFrames);
const numbered = games.length > 1 || games[0]?.partial;
// Each game is read with what its own Mega lines, the team paste (--team, the player's own side) and the icons
// on its plates say (the text sources win where they differ). A
// nickname learned in one game is then used in the other games where that side's player is known to be the
// same (a best-of-three; a ladder session keeps the player and meets a new opponent each game), unless two such
// games give the name to different species. Who the players are comes out of the parse, so games that gain a
// nickname this way are read a second time.
const teamPath = opt('--team', null);
const fromTeam = teamPath ? teamNicknames(readFileSync(teamPath, 'utf8')) : {};
const perGame = games.map((g) => {
  const { sentences } = parseGame(g.frames, 0, { sentencesOnly: true });
  const found = megaNicknames(sentences);
  const said = saidNames(sentences), seen = iconNicknames(g.frames, said);
  return { you: { ...seen.you, ...fromTeam, ...found.you }, opp: { ...seen.opp, ...found.opp }, said };
});
const parseAll = (nicknamesFor) => games.map((g, i) => {
  const { you, opp } = nicknamesFor(i);
  return parseGame(g.frames, numbered ? { n: i + 1, partial: g.partial } : null, { nicknames: { you, opp, unnamed: unnamed(g.frames, perGame[i].said, { you }) } });
});
let results = parseAll((i) => perGame[i]);
const player = (side) => results.map((r) => r.events[0].players[side]);
const names = { you: player('you'), opp: player('opp') };
const shared = (side, i) => {
  const seen = new Map();
  for (const j of games.keys()) {
    if (j !== i && !(names[side][i] && names[side][j] === names[side][i])) continue;
    for (const [nick, sp] of Object.entries(perGame[j][side])) seen.set(nick, (seen.get(nick) ?? new Set()).add(sp));
  }
  return Object.fromEntries([...seen].filter(([, sps]) => sps.size === 1).map(([nick, sps]) => [nick, [...sps][0]]));
};
const withShared = games.map((_, i) => ({ you: { ...shared('you', i), ...perGame[i].you }, opp: { ...shared('opp', i), ...perGame[i].opp } }));
const gained = (i) => ['you', 'opp'].some((side) => Object.keys(withShared[i][side]).length > Object.keys(perGame[i][side]).length);
if (games.some((_, i) => gained(i))) results = parseAll((i) => withShared[i]);
// The species each side used in a game, as named in its events.
function usedIn(r) {
  const seen = { you: new Set(), opp: new Set() };
  for (const e of r.events) {
    if (e.side && seen[e.side]) for (const f of ['species', 'in', 'out']) if (typeof e[f] === 'string') seen[e.side].add(e[f]);
    if (e.type === 'turn') for (const side of ['you', 'opp']) for (const a of Object.values(e.active?.[side] ?? {})) if (a?.species) seen[side].add(a.species);
  }
  return { you: [...seen.you], opp: [...seen.opp] };
}
// Teams the app saw in a live capture's picture (--teams: lines of { at, teamScreen | sheet }, `at` in seconds since 1970).
// They get the recording's own times, before 0 for what was seen before it. They stand in for a reader that was not up
// yet, read another screen or had its box off; what the reader read itself, steady and up close, is never voted on
// together with a look. So a visit to the menu whose two tabs it read is its own, and a look at one tab it read gives
// way, misread as it may be, unless it clearly shows another team: then it stays, so that own-team.mjs sees that the two
// do not agree. A sheet gives way to the reader's of the same player.
const STALE_S = 3600;
const liveStart = rows[0]?.liveStart, teamsPath = opt('--teams', null);
// The app adds lines while this runs: one not whole yet is left for the next time.
const seenLine = (l) => { try { const { at, teamScreen, sheet } = JSON.parse(l); return typeof at === 'number' && Array.isArray((teamScreen ?? sheet)?.mons) ? [{ t: +(at - liveStart).toFixed(2), teamScreen, sheet }] : []; } catch { return []; } };
const seenLines = teamsPath ? readFileSync(teamsPath, 'utf8').split('\n') : allRows.filter(seenBetween).map((r) => JSON.stringify(r));
const looks = liveStart != null ? seenLines.flatMap(seenLine).filter((r) => r.t >= -STALE_S) : [];
const readTabs = rows.filter((r) => r.teamScreen);
const readerHas = (look) => {
  const near = readTabs.filter((x) => Math.abs(x.t - look.t) <= MENU_VISIT);
  return new Set(near.map((x) => x.teamScreen.tab)).size === 2 || near.some((x) => x.teamScreen.tab === look.teamScreen.tab && !otherTeam(x.teamScreen, look.teamScreen));
};
const teamRows = [...looks.filter((r) => r.teamScreen && !readerHas(r)), ...readTabs].sort((a, b) => a.t - b.t);
// Open team sheets (broadcasts): every read of the recording, merged per player, then placed in each game by the
// species each side used there. A best-of-three shows the sheets once, before game 1, and keeps the teams.
const sheetsOf = (from) => sheetsFromReads(lex, from.filter((r) => r.sheet).map((r) => ({ ...r.sheet, t: r.t })));
const playerKey = (s) => String(s.player ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), sixOf = (s) => s.sets.map((x) => x.species).sort().join();
const sheets = sheetsOf(rows), named = new Set(rows.filter((r) => r.sheet).map((r) => playerKey(r.sheet)).filter(Boolean));
for (const s of sheetsOf(looks.filter((r) => r.sheet && !named.has(playerKey(r.sheet))))) if (!sheets.some((x) => sixOf(x) === sixOf(s))) sheets.push(s);
if (sheets.length) {
  for (const r of results) {
    const own = assignSheets(sheets, usedIn(r), baseOf);
    const m = r.events[0];
    if (own.you && !m.yourTeam) m.yourTeam = sheetPaste(own.you);
    if (own.opp) m.oppSheet = sheetPaste(own.opp);
    // The sheet names its player too; a name the battle text gave stands.
    for (const side of ['you', 'opp']) if (own[side]?.player) m.players[side] ??= own[side].player;
  }
}
// Your own team from the game's team sheet (player view, reader/team-screen.mjs): opened at the start of a
// recording or live run, it stands for every game whose own species it holds; opened again (sets changed), the newer
// one stands for the games after it. It replaces a team preview's lines (it has their items too) but those of
// Pokémon it left out, and never a paste with stat points.
const teamReads = teamRows.map((r) => ({ ...r.teamScreen, t: r.t }));
const ownTeams = teamsFromReads(lex, teamReads);
let lastUsed = null; // the team that stands for the last game
if (ownTeams.length) {
  const asSheets = ownTeams.map((team) => ({ team, sets: team.sets.filter((s) => s.species && !s.unsure.includes('species')) }));
  for (const r of results) {
    const m = r.events[0];
    // A game the reader saw none of your Pokémon in (a cut recording): the team select's species stand in; with
    // nothing read of your team at all, any sheet does.
    // Only names the catalog knows count: a name that is no Pokémon's (a nickname nothing identified, a misread one)
    // says nothing about whose sheet this is, unlike a species the sheet lacks.
    const used = usedIn(r).you.filter(isSpecies);
    const preview = (m.yourTeam ?? '').split(/\n\s*\n/).map((b) => b.split(' @ ')[0].trim()).filter(Boolean);
    const seen = used.length ? used : preview;
    const held = (x) => (seen.length ? assignSheets([x], { you: seen, opp: [] }, baseOf).you : x);
    const fit = asSheets.filter(held);
    // Of those, the last one opened before the game started, else the first one after.
    // The game starts at its team preview, or at its first battle line when no preview was read.
    const start = Math.max(m.t ?? 0, ...(m.yourTeam ? [] : r.events.slice(1, 2).map((e) => e.t ?? 0)));
    const you = fit.filter((x) => (x.team.t ?? 0) <= start).at(-1) ?? fit[0];
    if (r.events.length > 1) lastUsed = you?.team ?? null;
    if (!you || /^SPs:/m.test(m.yourTeam ?? '')) continue;
    // A Pokémon the sheet left out (its species not settled) keeps its team preview line.
    const onSheet = new Set(you.sets.map((x) => baseOf(x.species)));
    const kept = (m.yourTeam ?? '').split(/\n\s*\n/).filter((b) => b.trim() && !onSheet.has(baseOf(b.split(' @ ')[0].trim())));
    m.yourTeam = [teamPaste(you.team), ...kept].filter(Boolean).join('\n\n');
  }
}
// --team-out: the team a live capture would give its next game, known before that game starts. The last team read, the
// last visit to the team menu (it can have shown the 狀態 tab alone, which names no Pokémon), and the last game's team.
const teamOut = opt('--team-out', null);
if (teamOut) {
  const at = (t) => (liveStart != null ? liveStart + t : null), team = ownTeams.at(-1), visit = lastVisit(teamReads);
  writeFileSync(teamOut, JSON.stringify({
    team: team ? { t: team.t, at: at(team.t), tabs: team.tabs, sets: teamCards(team), paste: teamPaste(team) } : null,
    visit: visit ? { ...visit, at: at(visit.t) } : null,
    before: lastUsed ? teamCards(lastUsed) : null,
  }));
}
const events = results.flatMap((r) => r.events);
writeFileSync(outPath, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
writeFileSync(outPath.replace(/\.jsonl$/, '.sentences.txt'), results.map((r, i) => (results.length > 1 ? `# game ${i + 1}\n` : '')
  + r.sentences.map((s) => `${s.t.toFixed(1).padStart(6)}  ${(s.kind ?? '?').padEnd(13)} ${s.text}`).join('\n')).join('\n') + '\n');
console.error(`${allFrames.length} frames, ${results.length} game(s), ${results.reduce((n, r) => n + r.sentences.length, 0)} sentences (${results.reduce((n, r) => n + r.sentences.filter((s) => s.unmatched).length, 0)} unmatched), ${results.reduce((n, r) => n + r.turns.length, 0)} turns, ${events.length} events`);
