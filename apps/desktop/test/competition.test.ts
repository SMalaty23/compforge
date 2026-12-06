/** The Competition view model on the stock FC 27 data (CLAUDE.md section 7.2). */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildDb, LEVEL, nodePath, parse, parseTable, resolvePath } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { compdataView } from '../src/model/compdata.ts';
import { competitionView, defaultCompetitionPath, type CompetitionVM, type GroupTable } from '../src/model/competition.ts';
import { createCtx } from '../src/model/context.ts';
import { compTable, groupMembers, startSeating } from '../src/model/members.ts';
import { groupZones } from '../src/model/zones.ts';
import { STOCK_DIR, stockCtx } from './helpers.ts';

const ctx = stockCtx();
const DASH = String.fromCharCode(0x2013);
const view = (p: string): CompetitionVM => {
  const vm = competitionView(ctx, p);
  if (!vm) throw new Error(`no competition at ${p}`);
  return vm;
};
const tables = (vm: CompetitionVM): GroupTable[] => vm.stages.flatMap((s) => s.tables);
const cards = (vm: CompetitionVM): string[] => vm.leads.flatMap((s) => s.cards.map((c) => `${c.range} | ${c.to}`));

describe('Premier League', () => {
  const vm = view('UEFA/ENGL/C13');
  const table = tables(vm)[0]!;

  it('is one table of 20 with a header a fan would recognise', () => {
    expect(vm.ref.name).toBe('Premier League');
    expect(vm.crumbs.map((c) => c.label)).toEqual(['England', 'Tier 1']);
    expect(vm.subtitle).toEqual(['20 clubs', '38 matchdays', `Aug ${DASH} May`]);
    expect(vm.stages).toHaveLength(1);
    expect(table.rows).toHaveLength(20);
  });

  it('seats the 20 clubs of league 13 from leagueteamlinks, in the database\'s table order', () => {
    expect(table.leagueId).toBe(13);
    expect(table.rows.every((r) => r.club !== null && r.stats !== null)).toBe(true);
    expect(new Set(table.rows.map((r) => r.club!.id)).size).toBe(20);
    expect(table.rows[0]!.club).toMatchObject({ id: 1, name: 'Arsenal', code: 'ARS', color: 'rgb(218, 26, 53)' });
    expect(table.notes).toEqual([]);
  });

  it('paints zones from the group\'s own info_slot_* settings', () => {
    expect(table.rows.map((r) => r.tone).filter((t) => t !== 'neutral')).toEqual(['champion', 'relegation', 'relegation', 'relegation']);
    expect(table.rows[0]).toMatchObject({ champion: true, keys: ['info_slot_champ'], route: { text: 'Champion', path: null } });
    expect(table.rows[19]).toMatchObject({ keys: ['info_slot_releg'], route: { text: 'Relegated to EFL Championship', path: 'UEFA/ENGL/C14' } });
  });

  it('marks clubs that came up from the tier below', () => {
    const promoted = table.rows.filter((r) => r.last?.trend === 'up').map((r) => r.club!.name).sort();
    expect(promoted).toEqual(['Coventry City', 'Hull City', 'Ipswich Town']);
    expect(table.rows.find((r) => r.club!.name === 'Coventry City')!.last!.text).toBe('1st in EFL Championship');
  });

  it('says where the season leads and what feeds in', () => {
    expect(cards(vm)).toEqual([
      '1st | Champion',
      `2nd ${DASH} 17th | Stay in Premier League`,
      `18th ${DASH} 20th | Relegated to EFL Championship`,
      'UECL | One place goes to the UECL',
      'Final table | Feeds FA Community Shield',
    ]);
    expect(vm.feeds.map((f) => f.text)).toEqual([
      `2 promoted from EFL Championship + play-off (3rd ${DASH} 8th)`,
      'Clubs of Premier League into League',
    ]);
  });

  it('shows info_uecl_cup_slot as a count of places, never as a position', () => {
    // settings.txt: 820,info_uecl_cup_slot,1. Samer: "the one that goes to UECL", and the 1 is a count.
    const card = vm.leads.flatMap((s) => s.cards).find((c) => c.range === 'UECL')!;
    expect(card).toEqual({
      tone: 'continental-3',
      range: 'UECL',
      count: '1 place',
      to: 'One place goes to the UECL',
      detail: 'info_uecl_cup_slot is a count, not a table position: compdata does not say which place it is.',
      path: null,
    });
    // The value 1 must not paint the champion's place (or any other) in the UECL colour.
    expect(table.rows.some((r) => r.tone.startsWith('continental'))).toBe(false);
    // On a split league the key sits on a later group, and the card says which.
    const austria = view('UEFA/AUST/C80').leads.flatMap((s) => s.cards).find((c) => c.range === 'UECL')!;
    expect(austria.to).toBe('One place of Championship Round goes to the UECL');
    // A league without the key gets no card.
    expect(view('UEFA/ENGL/C14').leads.flatMap((s) => s.cards).some((c) => c.range === 'UECL')).toBe(false);
  });

  it('lists the board objectives as they are in objectives.txt, uninterpreted', () => {
    expect(vm.objectives[0]!.items).toEqual([
      { name: 'Champion', position: 1 },
      { name: 'Primary regional cup slot', position: 4 },
      { name: 'Secondary regional cup slot', position: 5 },
      { name: 'Mid table', position: 14 },
      { name: 'Avoid relegation', position: 17 },
    ]);
    // Those thresholds are NOT used to colour European places: nothing confirms what they mean.
    expect(table.rows.slice(1, 5).every((r) => r.tone === 'neutral')).toBe(true);
  });
});

describe('EFL Championship and its play-offs', () => {
  const vm = view('UEFA/ENGL/C14');
  const table = tables(vm)[0]!;

  it('has promotion, play-off and relegation zones', () => {
    expect(vm.subtitle).toEqual(['24 clubs', '46 matchdays', `Aug ${DASH} May`, 'then play-offs']);
    expect(table.rows.map((r) => r.tone[0]).join('')).toBe('ppppppppnnnnnnnnnnnnnrrr');
    expect(table.rows.slice(0, 8).map((r) => r.tone)).toEqual(['promotion', 'promotion', 'playoff', 'playoff', 'playoff', 'playoff', 'playoff', 'playoff']);
    expect(table.rows[2]!.route).toEqual({ text: 'Play-off: Promotion Playoff Semi-Final', path: 'UEFA/ENGL/C414' });
    expect(table.rows[4]!.route).toEqual({ text: 'Play-off: Eliminator Tie', path: 'UEFA/ENGL/C414' });
  });

  it('builds "Where the season leads" from zones and advancement', () => {
    const lead = vm.leads[0]!.cards;
    expect(lead.map((c) => [c.range, c.count, c.to, c.path])).toEqual([
      [`1st ${DASH} 2nd`, '2 clubs', 'Promoted to Premier League', 'UEFA/ENGL/C13'],
      [`3rd ${DASH} 8th`, '6 clubs', 'Promotion play-off: Champ Play-Offs', 'UEFA/ENGL/C414'],
      [`9th ${DASH} 21st`, '13 clubs', 'Stay in EFL Championship', null],
      [`22nd ${DASH} 24th`, '3 clubs', 'Relegated to EFL League One', 'UEFA/ENGL/C60'],
    ]);
    // The FC 27 format from CLAUDE.md section 4.4: 5 v 8 and 6 v 7, with 3rd and 4th waiting in the semis.
    expect(lead[1]!.detail).toBe('Eliminator Tie: 5th v 8th, 6th v 7th · Promotion Playoff Semi-Final: 3rd, 4th');
  });

  it('shows the play-off competition tie by tie, with where each side comes from', () => {
    const playoffs = view('UEFA/ENGL/C414');
    expect(playoffs.crumbs.map((c) => c.label)).toEqual(['England', 'Play-off']);
    const [eliminator, semi, final] = playoffs.stages.filter((s) => s.kind === 'knockout');
    expect([eliminator!.legs, semi!.legs, final!.legs]).toEqual([1, 2, 1]);
    expect(eliminator!.ties.map((t) => t.sides.map((s) => s.source))).toEqual([
      ['5th of EFL Championship', '8th of EFL Championship'],
      ['6th of EFL Championship', '7th of EFL Championship'],
    ]);
    expect(semi!.ties.map((t) => [t.label, t.sides.map((s) => s.source)])).toEqual([
      ['3 v 6', ['3rd of EFL Championship', 'Winner of Eliminator Tie, tie 1']],
      ['4 v 5', ['4th of EFL Championship', 'Winner of Eliminator Tie, tie 2']],
    ]);
    expect(final!.ties[0]).toMatchObject({ next: 'Promoted to Premier League', loserNext: '' });
    // Clubs in a later competition are only the ones holding the place today.
    expect(eliminator!.ties.flatMap((t) => t.sides).every((s) => s.club !== null && s.provisional)).toBe(true);
    expect(playoffs.feeds.map((f) => f.text)).toEqual([`3rd ${DASH} 8th of EFL Championship`]);
  });
});

describe('Scotland: a split league gets one table per group', () => {
  const vm = view('UEFA/SCOT/C50');

  it('shows the first stage and both second-stage groups', () => {
    expect(vm.subtitle).toEqual(['12 clubs', '33 matchdays', `Jul ${DASH} Apr`, 'then a second stage']);
    expect(tables(vm).map((t) => [t.title, t.slots])).toEqual([['First Stage', 12], ['Championship Group', 6], ['Bottom Group', 6]]);
  });

  it('routes the first stage into the two groups and keeps the relegation play-off place', () => {
    const first = tables(vm)[0]!;
    expect(first.rows.slice(0, 6).every((r) => r.route.text === 'Championship Group')).toBe(true);
    expect(first.rows.slice(6, 11).every((r) => r.route.text === 'Bottom Group')).toBe(true);
    expect(first.rows[11]).toMatchObject({ tone: 'relegation-playoff', route: { text: 'Relegation play-off · Bottom Group' } });
  });

  it('fills the second-stage groups from the first-stage places, as it stands', () => {
    const [first, championship, bottom] = tables(vm);
    expect(championship!.rows.map((r) => r.source)).toEqual(['1st', '2nd', '3rd', '4th', '5th', '6th'].map((p) => `${p} of First Stage`));
    expect(championship!.rows.map((r) => r.club?.id)).toEqual(first!.rows.slice(0, 6).map((r) => r.club!.id));
    expect(bottom!.rows.map((r) => r.club?.id)).toEqual(first!.rows.slice(6).map((r) => r.club!.id));
    expect(championship!.rows.every((r) => r.provisional && r.stats === null)).toBe(true);
    expect(championship!.rows[0]).toMatchObject({ tone: 'champion', route: { text: 'Champion' } });
  });

  it('says what carries over into the split', () => {
    const lead = vm.leads.find((s) => s.title === 'First Stage')!.cards;
    expect(lead.map((c) => [c.range, c.to])).toEqual([[`1st ${DASH} 6th`, 'Championship Group'], [`7th ${DASH} 11th`, 'Bottom Group'], ['12th', 'Relegation play-off']]);
    expect(lead[0]!.detail).toBe('Carries over from First Stage: standings and points');
  });
});

describe('Mexico: a league stage, then knockout rounds in the same competition', () => {
  const vm = view('CCAF/MEXI/C85');

  it('reads its league id from its tasks, because asset 85 is not a league', () => {
    expect(vm.crumbs.map((c) => c.label)).toEqual(['Mexico', 'Tier 1']);
    expect(vm.subtitle.slice(0, 3)).toEqual(['Apertura', '18 clubs', '17 matchdays']);
    expect(tables(vm)[0]!.leagueId).toBe(341);
    expect(tables(vm)[0]!.rows.every((r) => r.club !== null)).toBe(true);
  });

  it('colours the knockout places from advancement and pairs them up', () => {
    const rows = tables(vm)[0]!.rows;
    expect(rows.map((r) => r.tone[0] === 'k' ? (r.tone === 'knockout' ? 'K' : 'k') : '.').join('')).toBe('KKKKKKkkkk........');
    expect(cards(vm)).toEqual([`1st ${DASH} 6th | Apertura Quarter-Finals`, `7th ${DASH} 10th | Play-In`]);
    expect(vm.leads[0]!.cards.map((c) => c.detail)).toEqual(['1st, 4th v 5th, 2nd, 3rd v 6th', '7th v 8th, 9th v 10th']);
  });

  it('follows the play-in: the loser of 7 v 8 gets a second chance', () => {
    const playIn = vm.stages.find((s) => s.name === 'Play-In')!;
    expect(playIn.ties[0]).toMatchObject({ next: 'Apertura Quarter-Finals', loserNext: '8th Seed' });
    const eighth = vm.stages.find((s) => s.name === '8th Seed')!;
    expect(eighth.ties[0]!.sides.map((s) => s.source)).toEqual(['Loser of Play-In, tie 1', 'Winner of Play-In, tie 2']);
  });

  it('warns that Apertura and Clausura share one table in the database', () => {
    expect(vm.caveats.join(' ')).toMatch(/Liga BBVA MX AP and Liga BBVA MX CL play in the same league \(341\)/);
  });
});

describe('other shapes', () => {
  it('a cup becomes rounds of ties, with its draws marked and the competitions it feeds', () => {
    const cup = view('UEFA/ENGL/C201');
    expect(cup.subtitle.slice(0, 2)).toEqual(['Cup', '8 rounds']);
    expect(cup.stages.filter((s) => s.kind === 'knockout').map((s) => s.ties.length)).toEqual([8, 20, 32, 16, 8, 4, 2, 1]);
    expect(cup.stages.find((s) => s.name === 'Round 3')!.draw).toBe(true);
    expect(cards(cup)).toEqual(['Final table | Feeds UEFA Europa League', 'Final table | Feeds FA Community Shield']);
    expect(cup.feeds.map((f) => f.text)).toEqual([
      'Clubs of EFL League Two into Setup Stage',
      'Clubs of EFL League One into Round 2 Draw',
      'Clubs of EFL Championship into Round 3 Draw',
      'Clubs of Premier League into Round 3 Draw',
    ]);
  });

  it('a fill whose parameter is not understood names no clubs and says why', () => {
    const mls = view('CCAF/UNIT/C39');
    const conference = tables(mls)[0]!;
    expect(conference.slots).toBe(15);
    expect(conference.hasClubs).toBe(false);
    expect(conference.notes[0]).toMatch(/What that parameter selects is not confirmed/);
  });

  it('says so when a league table and its league do not hold the same number of clubs', () => {
    const crlf = (...lines: string[]): string => lines.map((l) => l + '\r\n').join('');
    const row = (...cells: (string | number)[]): string => cells.join('\t');
    const model = parse({
      compobj: crlf('0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '2,2,ENGL,NationName_14,1', '3,3,C13,TrophyName_Abbr15_13,2', '4,4,S1, ,3', '5,5,G1, ,4'),
      settings: crlf('3,asset_id,13', '3,comp_type,LEAGUE', '4,match_matchsituation,LEAGUE', '5,num_games,2'),
      standings: crlf('5,0', '5,1', '5,2'),
      tasks: crlf('3,start,FillFromLeague,5,13,0,0'),
    });
    const links = parseTable('leagueteamlinks', crlf(row('teamid', 'leagueid', 'currenttableposition'), row(1, 13, 1), row(2, 13, 2)));
    const small = createCtx(model, buildDb([links]));
    const table = competitionView(small, 'UEFA/ENGL/C13')!.stages[0]!.tables[0]!;
    expect(table.notes).toEqual(['League 13 has 2 clubs in the database, but this table has 3 slots.']);
    expect(table.rows.map((r) => r.club?.id ?? null)).toEqual([1, 2, null]);
    // No language strings and no teams table: ids stand in for names, nothing throws.
    expect(table.rows[0]!.club!.name).toBe('Team 1');
  });

  it('FillFromCompTable 1 seats the first team of that competition\'s initteams rows', () => {
    // tasks.txt: 508,start,FillFromCompTable,510,511,1,0 (FA Cup) and ...,510,818,1,0 (Premier League).
    // initteams.txt: 511,0,10 (Manchester City) and 818,0,1 (Arsenal).
    const shield = view('UEFA/ENGL/C228');
    const final = shield.stages[0]!.ties[0]!;
    expect(final.sides).toEqual([
      { club: expect.objectContaining({ id: 10, name: 'Manchester City' }), source: '1st of Emirates FA Cup last season', provisional: false },
      { club: expect.objectContaining({ id: 1, name: 'Arsenal' }), source: '1st of Premier League last season', provisional: false },
    ]);
    expect(final.next).toBe('Champion');
    expect(shield.feeds).toEqual([
      { text: '1st of Emirates FA Cup last season into Final', detail: 'FillFromCompTable 1 reads initteams: Manchester City', path: 'UEFA/ENGL/C201' },
      { text: '1st of Premier League last season into Final', detail: 'FillFromCompTable 1 reads initteams: Arsenal', path: 'UEFA/ENGL/C13' },
    ]);
    // These clubs are named by the file, so the "as it stands" warning does not apply.
    expect(shield.caveats).toEqual([]);
    const superCup = view('UEFA/C232').stages[0]!.ties[0]!;
    expect(superCup.sides.map((s) => s.club?.name)).toEqual(['Paris Saint-Germain', 'Aston Villa']);
  });

  it('a comp-table fill of n seats the first n teams (Samer, on the Supercopa pot)', () => {
    // tasks.txt: 1314,start,FillFromCompTableBackupLeague,1316,1322,53,2 and 1314,start,FillFromCompTable,1316,1422,2,0
    // into a pot of 4: the Copa's first two, then LaLiga's first two.
    const pot = resolvePath(ctx.model, 'UEFA/SPAN/C225/S1/G1')!;
    const members = groupMembers(ctx, ctx.model.nodes.get(pot)!);
    expect(members.members.map((m) => [m.club?.name, m.source])).toEqual([
      ['Real Sociedad', '1st of Copa de España last season'],
      ['Atlético de Madrid', '2nd of Copa de España last season'],
      ['FC Barcelona', '1st of LALIGA EA SPORTS last season'],
      ['Real Madrid', '2nd of LALIGA EA SPORTS last season'],
    ]);
    expect(members.notes).toEqual([]);
    expect(view('UEFA/SPAN/C225').feeds).toEqual([
      {
        text: 'First 2 of Copa de España last season into Setup Stage',
        detail: 'FillFromCompTableBackupLeague 2 reads initteams: Real Sociedad, Atlético de Madrid · backup league LALIGA EA SPORTS',
        path: 'UEFA/SPAN/C208',
      },
      {
        text: 'First 2 of LALIGA EA SPORTS last season into Setup Stage',
        detail: 'FillFromCompTable 2 reads initteams: FC Barcelona, Real Madrid',
        path: 'UEFA/SPAN/C53',
      },
    ]);
    // On the league's own page the card names the places.
    const reader = view('UEFA/SPAN/C53').leads.flatMap((s) => s.cards).find((c) => c.to === 'Feeds Supercopa')!;
    expect([reader.range, reader.count]).toEqual(['Final table', `1st ${DASH} 2nd`]);
    expect(reader.detail).toBe('The first 2 teams of the final table (initteams) enter at the start of next season');
  });

  it('a second fill from the same table adds only the places the first did not take', () => {
    // tasks.txt: 1655,start,FillFromCompTable,1657,1697,1,0 then ...,1657,1697,2,0 (the Indian league, asked for 1 and then 2).
    const pot = resolvePath(ctx.model, 'AFC/C3005/S1/G1')!;
    const members = groupMembers(ctx, ctx.model.nodes.get(pot)!);
    const fromIndia = members.members.filter((m) => m.source?.includes('MG ISL'));
    expect(fromIndia.map((m) => [m.club?.name, m.source])).toEqual([
      ['Jamshedpur FC', '1st of MG ISL last season'],
      ['Sporting Club Delhi', '2nd of MG ISL last season'],
    ]);
    expect(members.notes).toEqual([]);
  });

  it('seats nobody when several groups of one competition ask the same table', () => {
    // Four EURO pots of 6 each ask the qualifiers for 6. Whether each takes the next six is open (CLAUDE.md section 12).
    const euro = view('UEFA/C980');
    for (const g of ['G1', 'G2', 'G3', 'G4']) {
      const pot = ctx.model.nodes.get(resolvePath(ctx.model, `UEFA/C980/S1/${g}`)!)!;
      expect(groupMembers(ctx, pot).members.every((m) => m.club === null && m.source === null)).toBe(true);
    }
    expect(euro.feeds.slice(0, 4).map((f) => f.text)).toEqual(
      [1, 2, 3, 4].map((n) => `6 teams of last season's EC Qualifiers table into Setup Stage, group ${n}`),
    );
    const reader = view('UEFA/C981').leads.flatMap((s) => s.cards).find((c) => c.to === 'Feeds European Champ.')!;
    expect(reader.count).toBe('');
    expect(reader.detail).toBe('4 groups each ask for 6 teams of the final table (initteams) at the start of next season');
  });

  it('a cup that feeds a continental cup names the place and the backup league', () => {
    const reader = view('UEFA/ENGL/C201').leads.flatMap((s) => s.cards).find((c) => c.to === 'Feeds UEFA Europa League')!;
    expect([reader.tone, reader.count]).toEqual(['continental-2', '1st']);
    expect(reader.detail).toBe('The 1st team of the final table (initteams) enters at the start of next season · backup league Premier League');
  });

  it('gives a double winner\'s place to the cup\'s runner-up, and says so (CONFIRMED, Samer)', () => {
    // Stock: Bayern are first in both the Bundesliga and the DFB-Pokal tables, and both feed the Supercup pot.
    const pot = resolvePath(ctx.model, 'UEFA/GERM/C207/S1/G1')!;
    const members = groupMembers(ctx, ctx.model.nodes.get(pot)!);
    expect(members.members.map((m) => m.club?.name ?? null)).toEqual(['FC Bayern München', 'VfB Stuttgart']);
    expect(members.members.map((m) => m.source)).toEqual(['1st of DFB-Pokal last season', '2nd of DFB-Pokal last season, in for FC Bayern München']);
    expect(members.members.every((m) => !m.provisional)).toBe(true);
    expect(members.notes).toEqual(['FC Bayern München are named twice here, so the place goes to VfB Stuttgart, the next club of DFB-Pokal last season.']);
    // The Italian super cup asks the league first and the cup second: it is the cup's runner-up all the same.
    const italy = groupMembers(ctx, ctx.model.nodes.get(resolvePath(ctx.model, 'UEFA/ITAL/C211/S1/G1')!)!);
    expect(italy.members.map((m) => m.source)).toEqual(['1st of Serie A Enilive last season', '2nd of Coppa Italia last season, in for Lombardia FC']);
  });

  it('a row that names a fallback league gives the place to that league\'s next club (CONFIRMED, Samer, 5 Dec 2026)', () => {
    // Stock: both Argentine tournaments name Rosario Central first, and the Libertadores takes the champion of each by a row that names league 353.
    const pot = groupMembers(ctx, ctx.model.nodes.get(resolvePath(ctx.model, 'CNBL/C1003/S1/G1')!)!);
    expect(pot.members.slice(7, 9).map((m) => [m.club?.name, m.source])).toEqual([
      ['Rosario Central', '1st of Torneo Apertura last season'],
      ['Vélez Sarsfield', 'Best-placed club of Liga Profesional de Fútbol that is not in, in for Rosario Central'],
    ]);
    expect(pot.notes).toEqual(['Rosario Central are in already, so the place goes to Vélez Sarsfield, the best-placed club of Liga Profesional de Fútbol that is not in. The row names that league as its fallback.']);
    // A club that came by a nation row says which nation it counts for.
    expect(pot.members[2]).toMatchObject({ club: { name: 'Palmeiras' }, source: 'Club of Brazil', provisional: false });
    expect(pot.members.every((m) => m.club !== null)).toBe(true);
  });

  it('seats a pot by the league table as it stands, without the clubs that are in already', () => {
    // The Copa del Rey: four clubs from last season's tables, then a pot of 18 from LaLiga's 20 and
    // the league below, then a pot of 20 from that league again (CLAUDE.md section 4.5).
    const group = (p: string) => groupMembers(ctx, ctx.model.nodes.get(resolvePath(ctx.model, `UEFA/SPAN/C208/${p}`)!)!);
    const seeded = group('S1/G3').members.map((m) => m.club!.id);
    const first = group('S1/G1').members.map((m) => m.club!.id);
    const second = group('S1/G2').members.map((m) => m.club!.id);
    expect([seeded.length, first.length, second.length]).toEqual([4, 18, 20]);
    expect(new Set([...seeded, ...first, ...second]).size).toBe(42);
    const laLiga = ctx.links.get(53)!.map((l) => l.teamId);
    const below = ctx.links.get(54)!.map((l) => l.teamId);
    expect(first).toEqual([...laLiga.filter((t) => !seeded.includes(t)), ...below.slice(0, 2)]);
    expect(second).toEqual(below.slice(2));
    // A pot is not a league's own table: no row of results comes with its clubs, and no count is held against it.
    expect(group('S1/G1').leagueId).toBeNull();
    expect(group('S1/G1').notes).toEqual([]);
    const belgium = groupMembers(ctx, ctx.model.nodes.get(resolvePath(ctx.model, 'UEFA/BELG/C213/S1/G1')!)!);
    expect(belgium.members.map((m) => m.club!.id)).toEqual(ctx.links.get(4)!.slice(0, 16).map((l) => l.teamId));
    expect(belgium.notes).toEqual([]);
  });

  it('names the clubs of a tie that reads a pot place, and says where each holds its place', () => {
    const scottish = view('UEFA/SCOT/C219');
    const first = scottish.stages.find((s) => s.name === 'Round 1')!;
    const table = ctx.links.get(50)!.map((l) => l.teamId);
    expect(first.ties[0]!.sides).toEqual([
      { club: expect.objectContaining({ id: table[4] }), source: '5th of Scottish Prem as the season starts', provisional: false },
      { club: expect.objectContaining({ id: table[11] }), source: '12th of Scottish Prem as the season starts', provisional: false },
    ]);
    // Nothing here is "as it stands, the season decides": the pot is seated when the season starts.
    expect(scottish.caveats.join(' ')).not.toContain('holding that place right now');
    expect(scottish.caveats).toEqual(['A pot is seated by the league table as it stands when the season starts, the top club in its first place. Before a ball is kicked that order is roughly alphabetical.']);
    // A super cup is seated from last season's tables: no table order to explain.
    expect(view('UEFA/SPAN/C225').caveats).toEqual([]);
  });

  it('does not say who sits where when a task\'s rule is not known', () => {
    // The Europa League's pot: league places by coefficient rank, which no file gives (CLAUDE.md section 12, item 5).
    const seating = startSeating(ctx);
    const europa = resolvePath(ctx.model, 'UEFA/C224')!;
    expect(seating.stopped.has(europa)).toBe(true);
    // The four EURO pots each ask the qualifiers for six: nobody is seated.
    const pot = groupMembers(ctx, ctx.model.nodes.get(resolvePath(ctx.model, 'UEFA/C980/S1/G1')!)!);
    expect(pot.members.every((m) => m.club === null)).toBe(true);
  });

  it('lists last season\'s final standings from initteams, as far as the file has them', () => {
    expect(compTable(ctx, resolvePath(ctx.model, 'UEFA/ENGL/C13')!).slice(0, 3)).toEqual([1, 10, 11]);
    const league = view('UEFA/ENGL/C13').lastSeason;
    expect(league).toHaveLength(11);
    expect(league.slice(0, 2).map((e) => [e.place, e.club?.name])).toEqual([[1, 'Arsenal'], [2, 'Manchester City']]);
    expect(view('UEFA/ENGL/C201').lastSeason.map((e) => e.club?.name)).toEqual(['Manchester City', 'Chelsea']);
    // The Championship has no initteams rows; the EURO qualifiers have 24 empty ones (-1).
    expect(view('UEFA/ENGL/C14').lastSeason).toEqual([]);
    expect(view('UEFA/C981').lastSeason.every((e) => e.club === null)).toBe(true);
    expect(view('UEFA/C981').lastSeason).toHaveLength(24);
  });

  it('FillWithTeam puts the named club in the named slot', () => {
    const apertura = resolvePath(ctx.model, 'CNBL/ARGE/C152/S1/G1')!;
    const members = groupMembers(ctx, ctx.model.nodes.get(apertura)!);
    // tasks.txt: 1849,start,FillWithTeam,1851,1,1013,0 -> slot 1 is team 1013.
    expect(members.members[0]!.club?.id).toBe(1013);
    expect(members.members.every((m) => m.club !== null)).toBe(true);
    expect(members.leagueId).toBeNull();
  });

  it('a competition under the root links back to the International page', () => {
    expect(view('C1991').crumbs).toEqual([{ label: 'International', worldKey: '~international' }, { label: 'International cup', worldKey: null }]);
    expect(view('UEFA/C223').crumbs[0]).toEqual({ label: 'UEFA · Europe', worldKey: 'UEFA' });
  });

  it('a pre-season tournament shows its groups although it has no stages', () => {
    const tournament = view('UEFA/C90001');
    expect(tournament.ref.typeLabel).toBe('Pre-season tournament');
    expect(tournament.stages).toHaveLength(1);
    expect(tables(tournament).length).toBeGreaterThan(0);
  });

  it('a draw from a pot (advancement position 0) is never shown as a table place', () => {
    const pot = resolvePath(ctx.model, 'UEFA/C223/S3/G1')!;
    const zones = groupZones(ctx, ctx.model.nodes.get(pot)!);
    expect(zones.every((z) => z.advances.length === 0 && z.kind === null)).toBe(true);
    const ucl = view('UEFA/C223');
    expect(ucl.stages.find((s) => s.short === 'S6')!.ties[0]!.sides.map((s) => s.source)).toEqual(['Drawn from S3, group 1', 'Drawn from S3, group 2']);
  });

  it('every competition in stock builds, with a name and no undefined or NaN anywhere', () => {
    let count = 0;
    for (const node of ctx.model.nodes.values()) {
      if (node.level !== LEVEL.COMP && node.level !== LEVEL.SPECIAL) continue;
      const p = nodePath(ctx.model, node.id);
      const vm = view(p);
      count++;
      expect(vm.ref.name, p).toMatch(/\S/);
      expect(JSON.stringify(vm), p).not.toMatch(/undefined|NaN/);
      for (const table of tables(vm)) expect(table.rows.length, p).toBe(table.slots);
    }
    expect(count).toBe(104);
  });

  it('opens on a league of the chosen nation, and survives a bad path', () => {
    expect(defaultCompetitionPath(ctx, 'UEFA/SCOT')).toBe('UEFA/SCOT/C50');
    expect(defaultCompetitionPath(ctx, 'db:111')).toBe('UEFA/AUST/C80');
    expect(competitionView(ctx, 'UEFA/ENGL')).toBeNull();
    expect(competitionView(ctx, 'nowhere')).toBeNull();
  });
});

describe('Compdata view', () => {
  const championship = ctx.model.nodes.get(resolvePath(ctx.model, 'UEFA/ENGL/C14')!)!;
  const files = compdataView(ctx, championship);
  const lines = (name: string): string[] => readFileSync(path.join(STOCK_DIR, `${name}.txt`), 'latin1').split('\r\n');

  it('shows the exact lines of each file, at their real line numbers', () => {
    expect(files.map((f) => f.file)).toEqual(['compobj', 'settings', 'standings', 'advancement', 'schedule', 'tasks', 'objectives', 'compids']);
    for (const file of files) {
      const real = lines(file.file);
      for (const l of file.lines) expect(l.text, `${file.file}.txt line ${l.line}`).toBe(real[l.line - 1]);
    }
  });

  it('holds the tree, the 24 slots and the play-off routes from CLAUDE.md', () => {
    const of = (name: string): string[] => files.find((f) => f.file === name)!.lines.map((l) => l.text);
    expect(of('compobj')).toEqual(['821,3,C14,TrophyName_Abbr15_14,507', '822,4,S1,FCE_League_Stage,821', '823,5,G1, ,822']);
    expect(of('standings')).toHaveLength(24);
    expect(of('advancement')).toEqual(['823,5,834,1', '823,8,834,2', '823,6,835,1', '823,7,835,2', '823,3,837,1', '823,4,838,1']);
    expect(of('tasks')).toContain('821,start,FillFromLeague,823,14,0,0');
    expect(of('settings')).toContain('821,info_league_promo,13');
  });

  it('marks rows of other objects that only point at this competition', () => {
    const playoffs = ctx.model.nodes.get(resolvePath(ctx.model, 'UEFA/ENGL/C414')!)!;
    const view2 = compdataView(ctx, playoffs);
    const pointers = view2.flatMap((f) => f.lines.filter((l) => l.pointsHere).map((l) => `${f.file}: ${l.text}`));
    // The Championship forces this competition, and its places advance into it.
    expect(pointers).toContain('settings: 821,schedule_forcecomp,830');
    expect(pointers).toContain('advancement: 823,5,834,1');
    expect(view2.find((f) => f.file === 'compobj')!.lines.every((l) => !l.pointsHere)).toBe(true);
  });

  it('never includes weather or activeteams, which belong to no competition', () => {
    expect(files.some((f) => f.file === 'weather' || f.file === 'activeteams')).toBe(false);
  });
});
