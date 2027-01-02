// The Totals pages: every team, one team, one battle. Which one shows is in the address (nothing, ?team=<its six>,
// ?id=<import>&game=<n>), so every row is a link. The numbers and their rules are ui/totals-model.mjs; this draws them.
import { namesAsked } from './language.js';
import { getLocale, nameOf, onLocaleChange, t, tn } from './i18n.mjs';
import { $, el, say, api } from './shared.js';
import { gameRows } from './games-model.mjs';
import { allTotals, battleOf, luckTone, LUCK_KINDS, teamTotals, withStats } from './totals-model.mjs';

const NO_TEAM = 'none'; // ?team=none: the games whose team was not read
const MODE = 'pokecal-tracker.totals-mode';
const params = new URLSearchParams(location.search);
const host = $('[data-totals]');
let games = null, sprites = {}, openTip = null;
let mode = (() => { try { return localStorage.getItem(MODE) === 'cards' ? 'cards' : 'table'; } catch { return 'table'; } })();

// ---------- words and small pieces ----------
const dateLocale = () => navigator.languages.find((l) => l.startsWith(getLocale())) ?? getLocale();
const day = (iso) => (iso ? new Date(iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' }) : '');
const when = (iso) => (iso ? new Date(iso).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '');
const pokemon = (species) => nameOf('pokemon', species);
const pct = (n) => `${Math.round(n)}%`;
const one = (n) => String(Math.round(n * 10) / 10);
const teamName = (six) => six.slice(0, 2).map(pokemon).join(' ');
const teamLink = (key) => `./totals.html?team=${encodeURIComponent(key || NO_TEAM)}`;
const battleLink = (g) => `./totals.html?id=${encodeURIComponent(g.id)}&game=${g.game + 1}`;
const RESULT = { won: 'good', lost: 'bad', draw: '', none: '' };
const resultWord = (result) => (result === 'won' ? t('Won') : result === 'lost' ? t('Lost') : result === 'draw' ? t('Draw') : t('No result'));
const resultPill = (result) => el('span', { className: `pill ${RESULT[result]}`.trim(), textContent: resultWord(result) });

const svg = (d, size = 16) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = { back: svg('<path d="M10 3 5 8l5 5"/>', 18), go: svg('<path d="M6 3l5 5-5 5"/>'), down: svg('<path d="M3 6l5 5 5-5"/>'), info: svg('<circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v3.6M8 5v.2"/>', 14) };

// A Pokémon's picture; its initial shows until the picture has loaded, and stays if it can't be fetched.
function sprite(species, more = '') {
  const name = pokemon(species);
  const box = el('span', { className: `sprite ${more}`.trim(), textContent: name.slice(0, 1), title: name });
  const id = sprites[species] ?? sprites[species.replace(/-.*$/, '')];
  if (id) {
    const img = el('img', { alt: '' });
    img.addEventListener('load', () => box.replaceChildren(img), { once: true });
    img.src = `https://play.pokemonshowdown.com/sprites/gen5/${id}.png`;
  }
  return box;
}
const six = (list, more = '') => el('span', { className: 'six' }, ...list.map((s) => sprite(s, more)));
const named = (species, ...after) => el('span', { className: 'mon-cell' }, sprite(species), el('strong', { textContent: pokemon(species) }), ...after);

// The "i" beside a heading: a white note with a bold title, opened by a click and closed by the next one or Escape.
function info(title, text) {
  const button = el('button', { type: 'button', className: 'info', innerHTML: ICON.info });
  const tip = el('span', { className: 'tip', role: 'note', hidden: true }, el('strong', { textContent: title }), text);
  button.setAttribute('aria-label', t('About {title}', { title }));
  button.setAttribute('aria-expanded', 'false');
  const wrap = el('span', { className: 'info-wrap' }, button, tip);
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = tip.hidden;
    closeTip();
    if (!opening) return;
    tip.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    // Where the heading stands near the window's right edge, the note opens to the left of it.
    wrap.classList.toggle('end', button.getBoundingClientRect().left > window.innerWidth - 320);
    openTip = { tip, button };
  });
  return wrap;
}
function closeTip() {
  if (!openTip) return;
  openTip.tip.hidden = true;
  openTip.button.setAttribute('aria-expanded', 'false');
  openTip = null;
}
let openMenu = null;
const closeMenu = () => { if (openMenu) { openMenu.menu.hidden = true; openMenu.button.setAttribute('aria-expanded', 'false'); openMenu = null; } };
document.addEventListener('click', (e) => { if (!e.target.closest?.('.tip')) closeTip(); if (!e.target.closest?.('.team-menu')) closeMenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeTip(); closeMenu(); } });

// A number with a bar of its share of `max`.
const bar = (share, look = '') => el('span', { className: `meter ${look}`.trim() }, share > 0 ? el('i', { style: `width:${Math.min(100, share * 100)}%` }) : null);
const shareOf = (n, max) => (max > 0 ? n / max : 0);
// A count that is nothing is shown, quietly.
const count = (n) => el('span', { className: n ? '' : 'zero', textContent: String(n) });
const wonLost = (r) => el('span', { className: 'won-lost' }, `${r.won}–${r.lost}`, r.other ? el('small', { textContent: ` +${r.other}`, title: tn(r.other, '{n} with no result', '{n} with no result') }) : null);
const wonBar = (r) => el('span', { className: 'won-bar', role: 'img', ariaLabel: t('{won} won, {lost} lost', { won: r.won, lost: r.lost }) },
  el('i', { className: 'w', style: `width:${shareOf(r.won, r.games) * 100}%` }), el('i', { className: 'l', style: `width:${shareOf(r.lost, r.games) * 100}%` }));

// A table: its headings ([text, class, "i"]) and its rows of cells ([content, class]); a row may be a link's address.
function table(look, heads, rows) {
  const th = ([text, cls = '', note]) => el('th', { className: cls, scope: 'col' }, el('span', { className: 'th' }, text, note ?? null));
  const tr = ({ cells, href, look: rowLook = '' }) => {
    const row = el('tr', { className: `${rowLook}${href ? ' opens' : ''}`.trim() }, ...cells.map(([content, cls = '']) => el('td', { className: cls }, ...[content].flat())));
    if (href) row.addEventListener('click', (e) => { if (!e.target.closest('a, button')) location.href = href; });
    return row;
  };
  return el('div', { className: 'table-wrap' }, el('table', { className: `totals-table ${look}`.trim() }, el('thead', {}, el('tr', {}, ...heads.map(th))), el('tbody', {}, ...rows.map(tr))));
}
const card = (title, ...children) => el('section', { className: 'card' }, title ? el('h2', { textContent: title }) : null, ...children);
// The chevron that ends a row which opens something: the row's link, named for a screen reader.
const opener = (href, label) => { const a = el('a', { className: 'go', href, innerHTML: ICON.go }); a.setAttribute('aria-label', label); return a; };
const backButton = (href, label) => { const a = el('a', { className: 'button back', href, innerHTML: ICON.back, title: label }); a.setAttribute('aria-label', label); return a; };

// The three luck columns, after a thin line, in grey: how often it happened for this Pokémon.
const luckHeads = () => [[t('Crits'), 'num luck first'], [t('Missed'), 'num luck'], [t('Effects'), 'num luck', info(t('Effects'), t('Side effects of its moves that came, such as a lowered stat, a status or a flinch, for moves whose chance is below 100%, and a status its ability gave a Pokémon that touched it.'))]];
const luckCells = (m) => [[count(m.crits), 'num luck first'], [count(m.missed), 'num luck'], [count(m.effects), 'num luck']];

// Critical hits, missed moves, side effects, turns lost and the other rolls, you against them, each with what was expected.
function luckBar(luck, them) {
  // How many of the chances on this line stand on the plain figure because a set is not known: said in the note.
  const over = (k) => ['you', 'opp'].reduce((n, who) => n + LUCK_KINDS.reduce((m, kind) => m + (luck[who][kind]?.[k] ?? 0), 0), 0);
  const known = tn(over('unknown'), '{n} of these {of} chances was worked out without knowing an ability or an item that could change it.', '{n} of these {of} chances were worked out without knowing an ability or an item that could change them.', { of: over('of') });
  const doubt = over('unknown') ? ` ${known}` : '';
  const none = { n: 0, of: 0, expected: 0 };
  const side = (who, label, x, unit, moreIsLucky, marked) => el('div', { className: `luck-side ${who}` },
    el('span', { className: 'who', textContent: label }),
    el('span', { className: 'got' }, el('b', { textContent: String(x.n) }), ` ${unit}`),
    el('span', { className: `expected ${luckTone(x.n, x.expected, moreIsLucky, marked)}`.trim(), textContent: t('{n} expected', { n: one(x.expected) }) }));
  // `marked`: counted from lines only a newer log has, so none counted is not coloured.
  const group = (title, kind, unit, moreIsLucky = true, marked = false) => {
    const you = luck.you[kind] ?? none, opp = luck.opp[kind] ?? none;
    return el('div', { className: 'luck-group' }, el('h3', { textContent: title }), side('you', t('You'), you, unit(you.of), moreIsLucky, marked), side('them', them, opp, unit(opp.of), moreIsLucky, marked));
  };
  const chances = (of) => tn(of, 'of {n} chance', 'of {n} chances');
  const more = t('A flinch counts as a side effect of the move that caused it, and a status from a contact ability that is known (Static, Flame Body, Poison Point, Effect Spore, Poison Touch) as one of its side. Couldn’t move is how often a Pokémon lost its move to full paralysis (1 in 8), a second turn asleep (2 in 3), a freeze that held (3 in 4, on each of two turns) or hitting itself in confusion (33%): fewer is luckier. Other rolls are the hits of a move that hits two to five times (3.1 of 5 expected), a Quick Claw (1 in 5 each turn), a Focus Band (1 in 10) and a Protect straight after a Protect (1 in 3, then 1 in 9). Battles captured before this version do not carry the marks for flinches, Couldn’t move and Other rolls, and count none there.');
  return el('section', { className: 'card luck' },
    el('div', { className: 'luck-title' }, el('strong', { textContent: t('Luck') }), info(t('Luck'), `${t('How often each happened, against how often the game’s rules say it should at each move. A miss goes by the move’s accuracy with the accuracy and evasion stages, Gravity, the weather and the abilities and items that are known. A critical hit goes by its stage, once in 24 hits to begin with. A side effect goes by its chance, where it can come. Green is luckier than expected by one or more, red unluckier.')} ${more}${doubt}`)),
    group(t('Critical hits'), 'crits', (of) => tn(of, 'of {n} hit', 'of {n} hits')),
    group(t('Missed moves'), 'missed', (of) => tn(of, 'of {n} move', 'of {n} moves'), false),
    group(t('Side effects triggered'), 'effects', chances),
    group(t('Couldn’t move'), 'cant', chances, false, true),
    group(t('Other rolls'), 'other', chances, true, true));
}
const DAMAGE_NOTE = () => t('Added up over every Pokémon it hit, in % of that Pokémon’s own HP. Each of theirs has 100%, so one game can pass 100%.');

// ---------- page 1: all teams ----------
function allTeams() {
  const all = allTotals(games);
  const figure = (value, small, label, note) => el('div', {}, el('b', {}, value, small ? el('small', { textContent: small }) : null), el('span', {}, label, note ?? null));
  const headline = el('section', { className: 'card figures' },
    figure(String(all.games), null, t('Games')),
    figure(all.wonPct == null ? '–' : `${all.wonPct}%`, null, t('Won, {won}–{lost}', { won: all.won, lost: all.lost })),
    figure(String(all.kos.you), ` – ${all.kos.opp}`, t('Knock-outs, yours – theirs'), info(t('Knock-outs'), t('Every Pokémon of theirs that fainted is one of yours, whatever made it faint, and the other way round.'))),
    figure(pct(all.dealtPerGame), null, t('Damage dealt a game'), info(t('Damage dealt'), t('Added up over every Pokémon you hit, in % of that Pokémon’s own HP. Each of theirs has 100%, so one game can pass 100%.'))),
    figure(one(all.turnsPerGame), null, t('Turns a game')));

  const teams = table('teams', [[t('Team')], [''], [t('Games'), 'num'], [t('Won'), 'num'], [''], [t('Won–Lost'), 'num'], [t('Knock-outs'), 'num'], [t('Last played'), 'num'], ['']], all.teams.map((x) => {
    const name = x.key ? teamName(x.six) : t('Team not read');
    return { href: teamLink(x.key), cells: [
      [x.key ? six(x.six) : el('span', { className: 'muted', textContent: t('Games with no team read') })],
      [el('strong', { textContent: name })], [String(x.games), 'num'],
      [el('b', { textContent: x.wonPct == null ? '–' : `${x.wonPct}%` }), 'num'], [wonBar(x), 'meter-cell'], [wonLost(x), 'num'],
      [`${x.kos.you} – ${x.kos.opp}`, 'num'], [day(x.last), 'num'], [opener(teamLink(x.key), t('Open {name}', { name })), 'end']] };
  }));

  const leaders = (title, list, value) => card(title, el('div', { className: 'leaders' }, ...(list.length ? list.map((m) => el('div', { className: 'leader' }, named(m.species), el('b', { textContent: value(m) }))) : [el('span', { className: 'muted', textContent: '–' })])));
  host.replaceChildren(el('h1', { textContent: t('Totals') }), headline, luckBar(all.luck, t('Them')), card(t('Your teams'), teams),
    el('div', { className: 'three' }, leaders(t('Most knock-outs'), all.leaders.kos, (m) => String(m.n)), leaders(t('Most damage a game'), all.leaders.damage, (m) => pct(m.n)), leaders(t('Most picked'), all.leaders.picked, (m) => tn(m.n, '{n} game', '{n} games'))));
}

// ---------- page 2: one team ----------
function teamMenu(all, key) {
  const item = (href, lead, name, r, current) => el('a', { className: `item${current ? ' current' : ''}`, href, ariaCurrent: current ? 'page' : null }, lead, el('strong', { textContent: name }),
    el('span', { className: 'record', textContent: `${tn(r.games, '{n} game', '{n} games')} · ${r.won}–${r.lost}` }));
  const read = all.teams.filter((x) => x.key), unread = all.teams.find((x) => !x.key);
  return el('div', { className: 'team-menu', hidden: true },
    ...read.map((x) => item(teamLink(x.key), six(x.six), teamName(x.six), x, x.key === key)), el('hr'),
    unread ? item(teamLink(''), el('span', { className: 'muted', textContent: t('Games with no team read') }), t('Team not read'), unread, !key) : null,
    item('./totals.html', el('span', { className: 'muted', textContent: t('Every game') }), t('All teams'), all, false));
}

function pokemonTable(team) {
  const most = { dealt: Math.max(...team.pokemon.map((m) => m.dealt ?? 0)), taken: Math.max(...team.pokemon.map((m) => m.taken ?? 0)) };
  const amount = (n, max, look) => (n == null ? [el('span', { className: 'zero', textContent: '–' })] : [el('b', { textContent: pct(n) }), bar(shareOf(n, max), look)]);
  return table('pokemon', [[t('Pokémon')], [t('Picked'), 'num', info(t('Picked'), t('How many of this team’s games it was brought to.'))], [''], [t('Led'), 'num'], [t('Won–Lost'), 'num'],
    [t('Damage dealt'), '', info(t('Damage dealt'), `${DAMAGE_NOTE()} ${t('Here: for each game it was picked in.')}`)],
    [t('Damage taken'), '', info(t('Damage taken'), t('The HP it lost for each game it was picked in, where its HP was read. Healing is not taken off, so it can pass 100%.'))],
    [t('Knock-outs'), 'num'], [t('Fainted'), 'num'], [t('Turns on field'), 'num'], ...luckHeads()],
  team.pokemon.map((m) => ({ look: m.picked ? '' : 'unpicked', cells: [
    [named(m.species)],
    [[el('b', { textContent: pct(100 * shareOf(m.picked, team.games)) }), el('small', { textContent: ` ${t('{n} of {all}', { n: m.picked, all: team.games })}` })], 'num'], [bar(shareOf(m.picked, team.games)), 'meter-cell short'],
    [count(m.led), 'num'], [m.picked ? wonLost(m) : count(0), 'num'],
    [amount(m.dealt, most.dealt, ''), 'amount'], [amount(m.taken, most.taken, 'taken'), 'amount'],
    [el('b', {}, count(m.kos)), 'num'], [m.picked ? [String(m.fainted), el('small', { textContent: ` ${t('of {n}', { n: m.picked })}` })] : count(0), 'num'],
    [m.turns == null ? count(0) : one(m.turns), 'num'], ...luckCells(m)] })));
}

function movesTable(team) {
  let last = null;
  return table('moves', [[t('Pokémon')], [t('Move')], [t('Used'), 'num'], [t('Missed'), 'num'], [t('Critical hits'), 'num'],
    [t('Damage a hit'), 'num', info(t('Damage a hit'), t('What one hit took from one Pokémon on average, in % of its HP, over the hits whose damage was read.'))], [t('Knock-outs'), 'num']],
  team.moves.map((m) => {
    const first = m.species !== last;
    last = m.species;
    const none = () => el('span', { className: 'zero', textContent: '–' });
    return { look: `${first ? 'first' : 'more'}${m.status ? ' status' : ''}`, cells: [
      [first ? named(m.species) : ''], [el('span', { className: 'move', textContent: nameOf('move', m.move) })], [String(m.used), 'num'],
      [m.missed ? el('b', { className: 'bad', textContent: t('{n} of {all}', { n: m.missed, all: m.used }) }) : count(0), 'num'],
      [m.status ? none() : count(m.crits), 'num'], [m.perHit == null ? none() : el('b', { textContent: pct(m.perHit) }), 'num'], [m.status ? none() : count(m.kos), 'num']] };
  }));
}

function gamesTable(team, of) {
  return table('games', [[t('Result')], [t('Against')], [t('When'), 'num'], [t('Turns'), 'num'], [t('You picked')], [t('Damage dealt'), 'num'], [t('Knock-outs'), 'num'], [t('Fainted'), 'num'], ['']],
    team.rows.map((r, i) => {
      const name = r.opp ?? t('Name not read');
      return { href: battleLink(of[i]), cells: [
        [resultPill(r.result)], [el('strong', { className: r.opp ? '' : 'unread', textContent: name })], [when(r.at), 'num'], [String(r.turns), 'num'], [six(r.picked)],
        [el('b', { textContent: pct(r.dealt) }), 'num'], [count(r.kos), 'num'], [count(r.fainted), 'num'], [opener(battleLink(of[i]), t('Open the game against {name}', { name })), 'end']] };
    }));
}

// The Cards mode: a card for each of the six, with its games as dots and its moves.
function pokemonCards(team) {
  const figure = (value, small, label, note) => el('div', {}, el('b', {}, value, small ? el('small', { textContent: small }) : null), el('span', {}, label, note ?? null));
  return el('div', { className: 'three mon-cards' }, ...team.pokemon.map((m) => {
    const moves = team.moves.filter((x) => x.species === m.species);
    const most = Math.max(1, ...moves.map((x) => x.perHit ?? 0));
    // Oldest first, as a season reads: won, lost, no result, and hollow where it stayed out.
    const dots = el('span', { className: 'dots', role: 'img', ariaLabel: t('{won} won, {lost} lost', { won: m.won, lost: m.lost }) }, ...[...m.played].reverse().map((r) => el('i', { className: r == null ? 'out' : r === 'won' ? 'w' : r === 'lost' ? 'l' : '' })));
    return el('section', { className: `card mon-card${m.picked ? '' : ' unpicked'}` },
      el('div', { className: 'top' }, sprite(m.species), el('div', {}, el('h3', { textContent: pokemon(m.species) }),
        el('span', { className: 'meta', textContent: `${t('Picked {n} of {all}', { n: m.picked, all: team.games })} · ${t('led {n}', { n: m.led })}` })), dots),
      el('div', { className: 'figures small' },
        figure(m.dealt == null ? '–' : pct(m.dealt), null, t('Damage dealt'), info(t('Damage dealt'), `${DAMAGE_NOTE()} ${t('Here: for each game it was picked in.')}`)),
        figure(m.taken == null ? '–' : pct(m.taken), null, t('Damage taken')), figure(String(m.kos), null, t('Knock-outs')), figure(String(m.fainted), m.picked ? ` ${t('of {n}', { n: m.picked })}` : null, t('Fainted'))),
      moves.length ? table('card-moves', [[t('Move')], [t('Used'), 'num'], [t('Damage a hit')], [t('Missed'), 'num']], moves.map((x) => ({ look: x.status ? 'status' : '', cells: [
        [el('span', { className: 'move', textContent: nameOf('move', x.move) })], [String(x.used), 'num'],
        [x.perHit == null ? '' : [bar(shareOf(x.perHit, most)), el('b', { textContent: pct(x.perHit) })], 'amount side'],
        [x.missed ? el('b', { className: 'bad', textContent: t('{n} of {all}', { n: x.missed, all: x.used }) }) : count(0), 'num']] }))) : null);
  }));
}

function oneTeam(asked) {
  const key = asked === NO_TEAM ? '' : asked;
  const of = games.filter((g) => (g.you.teamKey ?? '') === key);
  if (!of.length) return noSuch();
  const all = allTotals(games), team = teamTotals(of), mine = all.teams.find((x) => x.key === key);
  const name = key ? teamName(mine.six) : t('Team not read');
  const menu = teamMenu(all, key);
  const pick = el('button', { type: 'button', className: 'team-pick' }, el('h1', { textContent: name }), el('span', { innerHTML: ICON.down }));
  pick.setAttribute('aria-haspopup', 'true');
  pick.setAttribute('aria-expanded', 'false');
  pick.setAttribute('aria-label', t('{name}: choose another team', { name }));
  pick.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = menu.hidden;
    closeMenu(); closeTip();
    if (opening) { menu.hidden = false; pick.setAttribute('aria-expanded', 'true'); openMenu = { menu, button: pick }; }
  });
  const modeButton = (value, text) => {
    const b = el('button', { type: 'button', textContent: text });
    b.setAttribute('aria-pressed', String(mode === value));
    b.addEventListener('click', () => { mode = value; try { localStorage.setItem(MODE, value); } catch { /* storage is off: the choice lasts as long as the page */ } draw(); });
    return b;
  };
  const head = el('div', { className: 'totals-head' }, backButton('./totals.html', t('All teams')), key ? six(mine.six) : null,
    el('div', { className: 'team-title' }, pick, menu),
    el('div', { className: 'segmented', role: 'group', ariaLabel: t('How the team is shown') }, modeButton('table', t('Table')), modeButton('cards', t('Cards'))),
    el('div', { className: 'record' }, el('b', { textContent: team.wonPct == null ? '–' : `${team.wonPct}%` }),
      el('span', {}, el('span', { textContent: t('{won} won, {lost} lost', { won: team.won, lost: team.lost }) }),
        el('span', { textContent: [tn(team.games, '{n} game', '{n} games'), team.other ? tn(team.other, '{n} with no result', '{n} with no result') : null].filter(Boolean).join(' · ') }))));
  host.replaceChildren(head, ...(mode === 'cards' ? [pokemonCards(team)] : [card(t('Pokémon'), pokemonTable(team)), card(t('Moves'), movesTable(team))]), card(t('Games'), gamesTable(team, of)));
}

// ---------- page 3: one battle ----------
function sideTable(side, look) {
  const most = { dealt: Math.max(1, ...side.pokemon.map((m) => m.dealt)), taken: Math.max(1, ...side.pokemon.map((m) => m.taken)) };
  const amount = (n, max, barLook) => [el('b', { textContent: pct(n) }), bar(shareOf(n, max), barLook)];
  return table('battle', [[t('Pokémon')], [t('Moves used')], [t('Damage dealt'), '', info(t('Damage dealt'), DAMAGE_NOTE())], [t('Damage taken')], [t('Knock-outs'), 'num'], [t('Turns'), 'num'], ...luckHeads()],
    side.pokemon.map((m) => ({ look: m.fainted ? 'fainted' : '', cells: [
      [named(m.species, m.fainted ? el('span', { className: 'fainted-word', textContent: t('Fainted') }) : null)],
      [m.moves.length ? m.moves.map((x) => `${nameOf('move', x.move)}${x.used > 1 ? ` ×${x.used}` : ''}`).join(' · ') : el('span', { className: 'muted', textContent: t('No move read') }), 'moves-used'],
      [amount(m.dealt, most.dealt, look), 'amount under'], [amount(m.taken, most.taken, 'taken'), 'amount under'], [count(m.kos), 'num'], [String(m.turns), 'num'], ...luckCells(m)] })));
}

function oneBattle(id, n) {
  const g = battleOf(games, id, n - 1);
  if (!g) return noSuch();
  const { you, opp } = g.stats.sides, them = g.opp.player ?? t('Them');
  const against = (title, a, b, show, note) => el('div', { className: 'against' }, el('h3', {}, title, note ?? null),
    el('div', { className: 'values' }, el('b', { textContent: show(a) }), el('b', { className: 'them', textContent: show(b) })),
    el('div', { className: 'halves' }, el('span', {}, el('i', { style: `width:${shareOf(a, Math.max(a, b)) * 100}%` })), el('span', { className: 'them' }, el('i', { style: `width:${shareOf(b, Math.max(a, b)) * 100}%` }))),
    el('div', { className: 'names' }, el('span', { textContent: t('You') }), el('span', { textContent: them })));
  const head = el('div', { className: 'totals-head' }, backButton(teamLink(g.you.teamKey ?? ''), g.you.teamKey ? teamName(g.you.team) : t('Team not read')), resultPill(g.result),
    el('h1', { textContent: t('Against {name}', { name: g.opp.player ?? t('Name not read') }) }),
    g.you.teamKey ? el('span', { className: 'pill', textContent: teamName(g.you.team) }) : null, el('span', { className: 'meta', textContent: when(g.at) }),
    el('a', { className: 'button end', href: `./replay.html?id=${encodeURIComponent(g.id)}&game=${g.game + 1}`, textContent: t('Open the battle') }));
  host.replaceChildren(head,
    el('section', { className: 'card versus' }, against(t('Knock-outs'), you.kos, opp.kos, String), against(t('Damage dealt'), you.dealt, opp.dealt, pct, info(t('Damage dealt'), DAMAGE_NOTE())), against(t('Pokémon left'), you.left, opp.left, String)),
    luckBar({ you: you.luck, opp: opp.luck }, them), card(t('Yours'), sideTable(you, '')), card(t('Theirs'), sideTable(opp, 'them')));
}

function noSuch() {
  host.replaceChildren(el('div', { className: 'totals-head' }, backButton('./totals.html', t('All teams')), el('h1', { textContent: t('Totals') })), el('p', { className: 'muted none-fit', textContent: t('No game fits.') }));
}

// ---------- the page ----------
function draw() {
  document.title = t('Totals · PokéCal Tracker');
  if (!games) return;
  openTip = null; openMenu = null;
  $('[data-none]').hidden = games.length > 0;
  host.hidden = !games.length;
  if (!games.length) return;
  if (params.get('id')) oneBattle(params.get('id'), Number(params.get('game') ?? 1));
  else if (params.get('team')) oneTeam(params.get('team'));
  else allTeams();
}

onLocaleChange(draw);
draw();
(async () => {
  try {
    const [logs, stats, pictures] = await Promise.all([api('/api/logs'), api('/api/totals'), api('/api/sprites').catch(() => ({})), namesAsked]);
    sprites = pictures;
    games = withStats(gameRows(logs), stats);
    draw();
  } catch (e) { say(e); }
})();
