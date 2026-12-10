/**
 * The button on the Kits screen that puts every team's crest from Wikipedia in (Samer, 10 Dec 2026): which teams it
 * asks, what came of each, the groups of its summary, the batches that follow his "Replace these" and "Put these in
 * too", and the kits that take up their team's crest.png once it is in ("Yes, those kits too"). The clubs are made up
 * (made-helpers.ts); nothing here reads a picture.
 */
import { describe, expect, it } from 'vitest';
import type { ClubKit, WorldClubCrest, WorldCrest } from '@compforge/engine';
import { answered, byWhy, crestGroups, crestsToPut, crestTeams, startBatch, withAnswer, type CrestRun, type CrestTeam } from '../src/model/crest-run.ts';
import { generateKits, replaceable, seeded } from '../src/project/generate.ts';
import { crestOnKits, NATIONAL_DESIGN, setKit, startKit } from '../src/project/kits.ts';
import type { KitLibrary } from '../src/workspace/kits.ts';
import { clubOf, LEAGUE, madeProject } from './made-helpers.ts';

const crest = (more: Partial<WorldCrest> = {}): WorldCrest => ({
  file: 'crests/test_x-0123456789ab.png', source: null, page: null, width: 250, height: 250, seeThrough: true, sha256: 'ab'.repeat(32),
  fetched: '2026-12-08T10:00:00Z', note: null, approved: false, ...more,
});
const entry = (club: string, c: WorldCrest | null, country = 'EG'): [string, WorldClubCrest] => [club, { club, name: club, country, crest: c }];

const TEAMS: CrestTeam[] = [
  { design: LEAGUE, source: 'test:a', teamId: 20000, name: 'Alpha' },
  { design: LEAGUE, source: 'test:b', teamId: 20001, name: 'Bravo' },
  { design: LEAGUE, source: 'test:c', teamId: 20002, name: 'Charlie' },
  { design: LEAGUE, source: 'test:d', teamId: 20003, name: 'Delta' },
  { design: LEAGUE, source: 'test:e', teamId: 20004, name: 'Echo' },
  { design: LEAGUE, source: 'test:f', teamId: 20005, name: 'Foxtrot' },
  { design: NATIONAL_DESIGN, source: 'nt:SN', teamId: 1667, name: 'Senegal' },
];
const CRESTS = new Map<string, WorldClubCrest>([
  // A crest the kit maker takes, and one on white that the dev server has it clear.
  entry('test:a', crest()),
  entry('test:b', crest({ seeThrough: false, note: 'The kit maker would refuse it: it has no see-through background (every pixel of it is solid), so it would show as a square on the shirt.' })),
  // One it would refuse all the same, one its page has none of, and one nobody has read.
  entry('test:c', crest({ note: 'The kit maker would refuse it: it is 40 × 40 pixels, and a crest takes 64 or more.' })),
  entry('test:d', crest({ file: null, width: null, height: null, seeThrough: null, sha256: null, note: 'its Wikipedia page has no picture at the top of its infobox' })),
  entry('test:e', null),
  entry('nt:SN', null, 'SN'),
]);
const national = (team: CrestTeam): boolean => team.design === NATIONAL_DESIGN;
const NOW = new Date('2026-12-10T09:00:00Z');

describe('every crest from Wikipedia: the run', () => {
  it('knows before anything is asked which teams to ask, and why the others are passed over', () => {
    const teams = crestTeams(TEAMS, CRESTS, national);
    expect(teams.map((t) => [t.name, t.outcome])).toEqual([
      ['Alpha', 'waiting'], ['Bravo', 'waiting'], ['Charlie', 'refused'], ['Delta', 'none'], ['Echo', 'unread'], ['Foxtrot', 'unknown'], ['Senegal', 'unread'],
    ]);
    expect(teams[2]!.why).toContain('40 × 40 pixels');
    expect(teams[3]!.why).toBe('its Wikipedia page has no picture at the top of its infobox');
    expect(teams[5]!.why).toBe('the world database does not have it');
    expect(teams[6]).toMatchObject({ national: true, country: 'SN' });
    expect(teams.every((t) => !t.allow.replace && !t.allow.look)).toBe(true);
    // Only what the run needs is kept of a team.
    expect(Object.keys(teams[0]!).sort()).toEqual(['allow', 'country', 'design', 'name', 'national', 'outcome', 'source', 'teamId', 'why']);
    // The ones the button would put a crest in for: a picture is read, and the folder has no crest.png.
    expect(crestsToPut(teams, (id) => id === 20000)).toBe(1);
    expect(crestsToPut(teams, () => false)).toBe(2);
    // Not one the last run found the kit maker refuses, or that waits to be looked at: the button would pass it over again.
    let last = startBatch(null, 'all', teams, NOW);
    last = withAnswer(last, 20001, { outcome: 'refused', why: 'its edge is not one plain colour' });
    expect(crestsToPut(teams, () => false, { ...last, step: 'done' })).toBe(1);
    expect(crestsToPut(teams, () => false, last)).toBe(2);
  });

  it('says why a national team made before its article was read has no badge', () => {
    const early: CrestTeam = { design: NATIONAL_DESIGN, source: 'team:111448', teamId: 111448, name: 'Algeria' };
    const [algeria, club] = crestTeams([early, { ...TEAMS[5]!, source: 'team:20005' }], CRESTS, national);
    expect(algeria).toMatchObject({ outcome: 'unknown', why: 'made before its team was read from Wikipedia, so no badge is tied to it; a crest.png of your own goes in on its tile' });
    expect(club).toMatchObject({ outcome: 'unknown', why: 'the world database does not have it' });
  });

  it('lists the teams of a group by reason, one line for each', () => {
    const teams = crestTeams(TEAMS, CRESTS, national);
    const why = (t: (typeof teams)[number], text: string): (typeof teams)[number] => ({ ...t, why: text });
    const grouped = byWhy([why(teams[0]!, 'a'), why(teams[1]!, 'b'), why(teams[2]!, 'a')]);
    expect(grouped.map((g) => [g.why, g.teams.map((t) => t.name)])).toEqual([['a', ['Alpha', 'Charlie']], ['b', ['Bravo']]]);
  });

  it('asks the waiting teams, and each answer says what came of the team', () => {
    let run = startBatch(null, 'all', crestTeams(TEAMS, CRESTS, national), NOW);
    expect(run).toMatchObject({ step: 'running', batch: 'all', asked: 2, answered: 0, current: null, kits: null, error: null, started: NOW.toISOString(), ended: null });
    run = withAnswer(run, 20000, { outcome: 'in', place: 'clubs/20000 Alpha/crest.png', replaced: false, cleared: false, crest: crest({ approved: true }) });
    run = withAnswer(run, 20001, { outcome: 'look', warnings: ['Some white inside it went see-through too.'], picture: 'Q0xFQVJFRA==' });
    expect(run.answered).toBe(2);
    expect(run.teams[0]).toMatchObject({ outcome: 'in', cleared: false, replaced: false, why: null });
    expect(run.teams[1]).toMatchObject({ outcome: 'look', warnings: ['Some white inside it went see-through too.'], picture: 'data:image/png;base64,Q0xFQVJFRA==' });
    // A team that was answered is not answered again.
    expect(withAnswer(run, 20000, { failed: 'twice' }).teams[0]!.outcome).toBe('in');
    // The groups of the summary, in their order.
    const done: CrestRun = { ...run, step: 'done' };
    expect(crestGroups(done).map((g) => [g.outcome, g.teams.map((t) => t.name)])).toEqual([
      ['in', ['Alpha']], ['look', ['Bravo']], ['refused', ['Charlie']], ['unread', ['Echo', 'Senegal']], ['none', ['Delta']], ['unknown', ['Foxtrot']],
    ]);
  });

  it('turns every answer of the dev server, and a call that failed, into a group', () => {
    const team = crestTeams(TEAMS, CRESTS, national)[0]!;
    expect(answered(team, { outcome: 'same', place: 'clubs/20000 Alpha/crest.png', crest: crest() })).toMatchObject({ outcome: 'same', why: null });
    expect(answered(team, { outcome: 'other', place: 'clubs/20000 Alpha/crest.png' })).toMatchObject({ outcome: 'other', why: 'clubs/20000 Alpha/crest.png is another picture' });
    expect(answered(team, { outcome: 'refused', why: 'its edge is not one plain colour' })).toMatchObject({ outcome: 'refused', why: 'its edge is not one plain colour' });
    expect(answered(team, { outcome: 'none', why: 'its page gave none' })).toMatchObject({ outcome: 'none', why: 'its page gave none' });
    expect(answered(team, { failed: 'dev server: 500 Internal Server Error' })).toMatchObject({ outcome: 'failed', why: 'dev server: 500 Internal Server Error' });
    // What an earlier answer said goes with it.
    const looked = answered(team, { outcome: 'look', warnings: ['look at it'], picture: 'AA==' });
    const after = answered(looked, { outcome: 'in', place: 'clubs/20000 Alpha/crest.png', replaced: true, cleared: true, crest: crest() });
    expect(after).toMatchObject({ outcome: 'in', replaced: true, cleared: true });
    expect(after).not.toHaveProperty('warnings');
    expect(after).not.toHaveProperty('picture');
  });

  it('asks again in a later batch only the teams it is for, with Samer\'s yes, and keeps a yes he gave before', () => {
    let run = startBatch(null, 'all', crestTeams(TEAMS, CRESTS, national), NOW);
    run = withAnswer(run, 20000, { outcome: 'other', place: 'clubs/20000 Alpha/crest.png' });
    run = withAnswer(run, 20001, { outcome: 'look', warnings: ['look at it'], picture: 'AA==' });
    const replace = startBatch({ ...run, step: 'done' }, 'replace', [], NOW);
    expect(replace.asked).toBe(1);
    expect(replace.teams[0]).toMatchObject({ outcome: 'waiting', why: null, allow: { replace: true, look: false } });
    expect(replace.teams[1]).toMatchObject({ outcome: 'look', allow: { replace: false, look: false } });
    // Alpha's crest is one to look at as well: once it may replace, it waits for "Put these in too", and its yes to replacing stays.
    const after = withAnswer(replace, 20000, { outcome: 'look', warnings: ['look at it'], picture: 'AA==' });
    const look = startBatch({ ...after, step: 'done' }, 'look', [], NOW);
    expect(look.asked).toBe(2);
    expect(look.teams.slice(0, 2).map((t) => t.allow)).toEqual([{ replace: true, look: true }, { replace: false, look: true }]);
    // The teams a batch is not for are as they were.
    expect(look.teams.slice(2)).toEqual(run.teams.slice(2));
    // A new run over every team starts from what is known now.
    expect(startBatch(look, 'all', crestTeams(TEAMS, CRESTS, national), NOW).teams.map((t) => t.outcome).slice(0, 2)).toEqual(['waiting', 'waiting']);
  });
});

describe('kits made before their team had a crest.png (Samer, 10 Dec 2026: "Yes, those kits too")', () => {
  const [STARS, NILE] = [20000, 20001];
  const NILE_FOLDER = 'clubs/20001 Nile City';
  const NILE_CREST = `${NILE_FOLDER}/crest.png`;
  const OLD_CREST = `${NILE_FOLDER}/old-crest.png`;
  const library: KitLibrary = {
    root: 'C:\\compforge\\data\\kits\\library',
    clubs: [
      { team: STARS, folder: 'clubs/20000 Delta Stars', files: [] },
      { team: NILE, folder: NILE_FOLDER, files: [{ place: NILE_CREST, size: 900, at: 1 }, { place: OLD_CREST, size: 800, at: 1 }, { place: `${NILE_FOLDER}/home.jpg`, size: 5000, at: 2 }] },
    ],
    makers: [],
    sponsors: [],
  };
  const READ = [{ color: '#cc0000', share: 0.5 }, { color: '#ffffff', share: 0.3 }];
  const base = madeProject();
  const nile = clubOf(base, NILE).source;
  const stars = clubOf(base, STARS).source;
  // Nile City: a kit started from a picture before its crest.png was there, a generated one, one whose crest was picked by
  // hand, and one the rule of 6 Dec 2026 painted. Delta Stars: a generated kit, and no crest.png in its folder.
  const [, generatedAway] = generateKits(['#cc0000', '#ffffff'], seeded(3));
  const kits: ClubKit[] = [
    startKit(0, `${NILE_FOLDER}/home.jpg`, READ),
    generatedAway!,
    { slot: 2, pattern: 'plain', colors: { body: '#ffd200' }, pieces: { crest: OLD_CREST } },
    { slot: 3, pattern: 'stripes', colors: { body: '#cc0000', second: '#ffffff' } },
  ];
  let state = base;
  for (const kit of kits) state = setKit(state, LEAGUE, nile, kit);
  state = setKit(state, LEAGUE, stars, generateKits(['#00843d'], seeded(5), { slots: [0] })[0]!);
  const kitsOf = (s: typeof state, team: number): readonly ClubKit[] => clubOf(s, team).spec.kits!.kits;

  it('names the crest.png on every kit that names no crest, and leaves the others', () => {
    expect(kitsOf(state, NILE).map((k) => k.pieces?.crest)).toEqual([undefined, undefined, OLD_CREST, undefined]);
    const done = crestOnKits(state, library);
    expect(done).toMatchObject({ kits: 3, teams: 1 });
    const [home, away, keeper, third] = kitsOf(done.state, NILE);
    expect(home!.pieces).toEqual({ reference: `${NILE_FOLDER}/home.jpg`, crest: NILE_CREST });
    expect(away).toMatchObject({ generated: true, pieces: { crest: NILE_CREST } });
    expect(keeper!.pieces).toEqual({ crest: OLD_CREST });
    expect(third!.pieces).toEqual({ crest: NILE_CREST });
    // Nothing else of a kit changes.
    expect({ ...away, pieces: undefined }).toEqual({ ...generatedAway, pieces: undefined });
    // A team whose folder has no crest.png keeps its kits as they were.
    expect(kitsOf(done.state, STARS)).toEqual(kitsOf(state, STARS));
    // The kit the rule painted is still one the generator may replace; the one whose crest was picked by hand is not.
    expect(replaceable(third!)).toBe(true);
    expect(replaceable(keeper!)).toBe(false);
  });

  it('gives a project with nothing to change back as it is', () => {
    const once = crestOnKits(state, library).state;
    const twice = crestOnKits(once, library);
    expect(twice.state).toBe(once);
    expect(twice).toMatchObject({ kits: 0, teams: 0 });
    expect(crestOnKits(state, null).state).toBe(state);
    expect(crestOnKits(base, library).state).toBe(base);
  });
});
