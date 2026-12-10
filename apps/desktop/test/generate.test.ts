/**
 * Kits generated in a batch (src/project/generate.ts; Samer, 9 Dec 2026): home in the club's own
 * colours with a random pattern, away and goalkeeper unlike it, each kit with a pattern of its
 * own; exported as kits, each in its slot.
 *
 * The clubs are made up (made-helpers.ts); the clubs they are made like are the game's.
 */
import { describe, expect, it } from 'vitest';
import { columnIndex, KIT_PATTERNS, kitNeeds, paintedKit, toInt, type ClubKit, type Db } from '@compforge/engine';
import { kitsToPaint, kitsWaiting } from '../src/project/export.ts';
import { generateAll, generateClub, generatedClubs, generateKits, ownColors, replaceable, seeded, UNLIKE, unlike } from '../src/project/generate.ts';
import { setKit, startKit } from '../src/project/kits.ts';
import { at, clubOf, clubsOf, LEAGUE, madeProject } from './made-helpers.ts';

const state = madeProject();
const NILE = 20001;
const source = (teamId: number): string => clubOf(state, teamId).source;
const colours = (kit: ClubKit): [string, string] => {
  const painted = paintedKit(kit);
  return [painted.colors.body, painted.colors.second];
};
const distance = (a: string, b: string): number => {
  const rgb = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
};

/** The rows of a team in teamkits.txt, as "slot prim" lines. */
function kitLines(db: Db, team: number): string[] {
  const table = db.tables.get('teamkits')!;
  const at = (name: string): number => columnIndex(table, name);
  return table.rows.filter((r) => toInt(r[at('teamtechid')]) === team).map((r) => `${r[at('teamkittypetechid')]} ${['r', 'g', 'b'].map((c) => r[at(`teamcolorprim${c}`)]).join(',')}`);
}

describe('a seeded generator', () => {
  it('gives the same numbers for the same seed, and others for another', () => {
    const [a, b, c] = [seeded(7), seeded(7), seeded(8)];
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    expect(first.every((n) => n >= 0 && n < 1)).toBe(true);
  });
});

describe('a club\'s own colours', () => {
  it('are the world database\'s, else the main colours of its crest, else none', () => {
    expect(ownColors(['#cc0000', '#ffffff'], [{ color: '#00ff00', share: 0.9 }])).toEqual({ colors: ['#cc0000', '#ffffff'], from: 'source' });
    const crest = [{ color: '#C8102E', share: 0.6 }, { color: '#ffffff', share: 0.3 }, { color: '#d4af37', share: 0.04 }, { color: '#000000', share: 0.06, background: true }];
    expect(ownColors([], crest)).toEqual({ colors: ['#c8102e', '#ffffff'], from: 'crest' });
    expect(ownColors([], undefined)).toEqual({ colors: [], from: 'none' });
  });
});

describe('the kits of one club', () => {
  it('home in its own colours, away unlike home, goalkeeper unlike both, each with a pattern of its own', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const [home, away, keeper] = generateKits(['#cc0000', '#ffffff'], seeded(seed));
      expect([home!.slot, away!.slot, keeper!.slot]).toEqual([0, 1, 2]);
      expect(colours(home!)).toEqual(['#cc0000', '#ffffff']);
      // Neither colour of the away kit is one of the home kit's.
      for (const c of colours(away!)) expect(unlike(c, colours(home!)), `seed ${seed}: away ${c}`).toBe(true);
      for (const c of [colours(keeper!)[0]]) expect(unlike(c, [...colours(home!), ...colours(away!)]), `seed ${seed}: keeper ${c}`).toBe(true);
      expect(new Set([home!.pattern, away!.pattern, keeper!.pattern]).size, `seed ${seed}`).toBe(3);
      // Written on export as they are: generated, the colour of their numbers said.
      for (const kit of [home!, away!, keeper!]) {
        expect(kit.generated).toBe(true);
        expect(kitNeeds(kit)).toEqual([]);
      }
    }
    expect(UNLIKE).toBeGreaterThan(100);
  });

  it('uses every pattern across a batch, and the club\'s third colour for its shorts', () => {
    const patterns = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) for (const kit of generateKits(['#0044aa'], seeded(seed))) patterns.add(kit.pattern);
    expect([...patterns].sort()).toEqual([...KIT_PATTERNS].sort());
    const [home] = generateKits(['#cc0000', '#ffffff', '#111111'], seeded(3));
    expect(paintedKit(home!).colors.shorts).toBe('#111111');
    // One colour of its own: the second is white or dark, whichever is unlike it.
    expect(colours(generateKits(['#0044aa'], seeded(3))[0]!)).toEqual(['#0044aa', '#ffffff']);
    expect(colours(generateKits(['#ffd200'], seeded(3))[0]!)[1]).toBe('#14161b');
  });

  it('carries the club\'s crest when it has one, and nothing else', () => {
    const kits = generateKits(['#cc0000'], seeded(1), { crest: 'clubs/20001 Nile City/crest.png' });
    expect(kits.map((k) => k.pieces)).toEqual([0, 1, 2].map(() => ({ crest: 'clubs/20001 Nile City/crest.png' })));
    expect(generateKits(['#cc0000'], seeded(1)).every((k) => k.pieces === undefined)).toBe(true);
  });

  it('with no colours of its own gets home colours from the palette, and the rest unlike them', () => {
    const [home, away] = generateKits([], seeded(5));
    for (const c of colours(away!)) expect(unlike(c, colours(home!))).toBe(true);
  });
});

describe('a club generated in the project', () => {
  const HOME = 'clubs/20001 Nile City/home.jpg';
  const real = (): ClubKit => ({ ...startKit(0, HOME, [{ color: '#cc0000', share: 0.6 }, { color: '#ffffff', share: 0.3 }]), colors: { body: '#cc0000', second: '#ffffff', number: '#dcdcdc' } });

  it('gets home, away and goalkeeper kits; a kit started from a picture stays, and the new ones are unlike it', () => {
    const next = generateClub(state, LEAGUE, source(NILE), { colors: ['#cc0000', '#ffffff'] }, seeded(4));
    expect(clubOf(next, NILE).spec.kits!.kits.map((k) => [k.slot, k.generated])).toEqual([[0, true], [1, true], [2, true]]);
    // A home kit from a picture: only away and goalkeeper are generated, the away unlike it.
    const started = setKit(state, LEAGUE, source(NILE), { ...real(), colors: { body: '#00843d', second: '#ffffff', number: '#dcdcdc' } });
    const around = generateClub(started, LEAGUE, source(NILE), { colors: ['#cc0000', '#ffffff'] }, seeded(4));
    const [home, away, keeper] = clubOf(around, NILE).spec.kits!.kits;
    expect(home!.pieces?.reference).toBe(HOME);
    expect([away!.generated, keeper!.generated]).toEqual([true, true]);
    for (const c of colours(away!)) expect(unlike(c, ['#00843d', '#ffffff'])).toBe(true);
    // Generated again, the generated kits change and the picture's stays.
    const again = generateClub(around, LEAGUE, source(NILE), { colors: ['#cc0000', '#ffffff'] }, seeded(99));
    expect(clubOf(again, NILE).spec.kits!.kits[0]).toEqual(home);
    expect(clubOf(again, NILE).spec.kits!.kits[1]).not.toEqual(away);
    // Nothing for a club that is not there.
    expect(generateClub(state, LEAGUE, 'test:nobody', { colors: [] }, seeded(1))).toBe(state);
  });

  it('replaces a kit it made and a kit that names no piece but its crest.png, and no other', () => {
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' } })).toBe(true);
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' }, pieces: {} })).toBe(true);
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' }, generated: true, pieces: { crest: 'clubs/x/crest.png' } })).toBe(true);
    // The button for every crest from Wikipedia gives a kit that names no crest its team's crest.png (Samer, 10 Dec 2026):
    // a kit the rule of 6 Dec 2026 painted stays one the generator may replace.
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' }, pieces: { crest: 'clubs/x/crest.png' } })).toBe(true);
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' }, pieces: { crest: 'clubs/x/Crest.PNG' } })).toBe(true);
    // A crest of another name was picked by hand, and anything else is somebody's work.
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' }, pieces: { crest: 'clubs/x/old-crest.png' } })).toBe(false);
    expect(replaceable({ slot: 0, pattern: 'plain', colors: { body: '#cc0000' }, pieces: { crest: 'clubs/x/crest.png', maker: 'makers/Puma.png' } })).toBe(false);
    expect(replaceable(real())).toBe(false);
  });
});

describe('a batch of every made club', () => {
  const clubOfColours = (club: { spec: { colors?: readonly string[] } }): { colors: string[] } => ({ colors: [...(club.spec.colors ?? [])] });
  const batch = generateAll(state, clubOfColours, 2026);

  it('gives every club its three kits, the same for the same seed', () => {
    expect(clubsOf(batch).map((c) => c.spec.kits!.kits.map((k) => k.slot))).toEqual([[0, 1, 2], [0, 1, 2], [0, 1, 2], [0, 1, 2]]);
    expect(generateAll(state, clubOfColours, 2026)).toEqual(batch);
    expect(generateAll(state, clubOfColours, 2027)).not.toEqual(batch);
    expect(generatedClubs(batch)).toBe(4);
    expect(generatedClubs(state)).toBe(0);
    // Every club's away kit is unlike its home kit.
    for (const club of clubsOf(batch)) {
      const [home, away] = club.spec.kits!.kits;
      const [hb, hs] = colours(home!);
      for (const c of colours(away!)) expect(Math.min(distance(c, hb), distance(c, hs))).toBeGreaterThanOrEqual(UNLIKE);
    }
  });

  it('is exported: every kit in its slot, home, away and goalkeeper, listed in kits.json as generated', () => {
    const { working } = at(batch);
    expect(working.clubs.map((c) => c.error)).toEqual([null, null, null, null]);
    const paint = kitsToPaint(working);
    expect([paint.kits, paint.clubs, paint.error]).toEqual([12, 4, null]);
    expect(paint.manifest!.kits.every((k) => k.generated === true && k.reference === undefined && k.maker === undefined)).toBe(true);
    expect(paint.manifest!.kits.map((k) => `${k.team}/${k.slot}`)).toEqual(clubsOf(batch).flatMap((c) => [0, 1, 2].map((slot) => `${c.spec.teamId}/${slot}`)));
    // Their rows: each kit's own colour in its own slot.
    const nile = clubOf(batch, NILE).spec.kits!.kits;
    const hex = (c: string): string => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',');
    const lines = kitLines(working.db, NILE);
    expect(lines.slice(0, 3).map((l) => l.split(' ')[0])).toEqual(['0', '1', '2']);
    // A shirt's main colour is the colour it has most of, which is its body colour unless its pattern or sleeves cover more.
    for (const [i, kit] of nile.entries()) expect([hex(paintedKit(kit).colors.body), hex(paintedKit(kit).colors.second)]).toContain(lines[i]!.split(' ')[1]);
    // No club is left wearing its like-club's kits, and no kit waits.
    expect(kitsWaiting(working)).toEqual({ clubs: 4, bare: 0, drafts: 0, lines: [] });
  });
});
