/**
 * The World view model on the stock FC 27 data. M1 is done when England, Spain, Scotland
 * and Mexico come out right (CLAUDE.md section 7.1), so those four are pinned here.
 */
import { describe, expect, it } from 'vitest';
import { confedView, defaultNationKey, nationView, worldView, type LeagueCard, type NationVM } from '../src/model/world.ts';
import { stockCtx } from './helpers.ts';

const ctx = stockCtx();
const nation = (key: string): NationVM => {
  const vm = nationView(ctx, key);
  if (!vm) throw new Error(`no nation at ${key}`);
  return vm;
};
/** One letter per place, so a whole table reads at a glance. */
const LETTER: Readonly<Record<string, string>> = {
  champion: 'C', promotion: 'P', playoff: 'o', relegation: 'R', 'relegation-playoff': 'r',
  knockout: 'K', 'knockout-soft': 'k', 'continental-1': '1', 'continental-2': '2', 'continental-3': '3', neutral: '.',
};
const dots = (league: LeagueCard): string => league.groups.map((g) => g.dots.map((d) => LETTER[d.tone]).join('')).join('|');
const league = (vm: NationVM, name: string): LeagueCard => {
  const found = [...vm.tiers, ...vm.women].flatMap((t) => t.leagues).find((l) => l.comp.name === name);
  if (!found) throw new Error(`no league "${name}"`);
  return found;
};

describe('sidebar', () => {
  const world = worldView(ctx);

  it('lists the confederations in compobj order with their region names from the language strings', () => {
    expect(world.confeds.map((c) => c.code)).toEqual(['UEFA', 'CCAF', 'AFC', 'CNBL', 'CAF', 'OFC', 'CRCT']);
    expect(confedView(ctx, 'UEFA')?.region).toBe('Europe');
    expect(confedView(ctx, 'CAF')?.region).toBe('Africa');
    // AFC has no confederation_id setting; its number comes from its nations' rows in nations.txt.
    expect(confedView(ctx, 'AFC')?.region).toBe('Asia');
  });

  it('names nations from NationName_<id> and sorts them', () => {
    const uefa = confedView(ctx, 'UEFA')!;
    expect(uefa.nations).toHaveLength(18);
    expect(uefa.nations.map((n) => n.name).slice(0, 4)).toEqual(['Austria', 'Belgium', 'Denmark', 'England']);
    expect(uefa.nations.find((n) => n.code === 'ENGL')).toMatchObject({ key: 'UEFA/ENGL', tiers: 4, competitions: 12, empty: false, nationId: 14 });
  });

  it('flags what there is to build: CAF has no nations at all, and Egypt is only in the database', () => {
    const caf = confedView(ctx, 'CAF')!;
    expect(caf.nations).toEqual([]);
    expect(caf.unbuilt).toHaveLength(54);
    expect(caf.unbuilt.find((n) => n.name === 'Egypt')).toMatchObject({ key: 'db:111', inCompdata: false, empty: true });
    // A nation that is in compobj but has no competitions is flagged too.
    expect(confedView(ctx, 'CRCT')?.nations).toMatchObject([{ empty: true, competitions: 0 }]);
  });

  it('never lists a nation as unbuilt when compobj already has it', () => {
    for (const confed of world.confeds) {
      const built = new Set(confed.nations.map((n) => n.nationId));
      expect(confed.unbuilt.filter((n) => built.has(n.nationId))).toEqual([]);
    }
  });

  it('keeps continental and international competitions reachable', () => {
    expect(confedView(ctx, 'UEFA')?.competitions.map((c) => c.short)).toEqual(['C980', 'C981', 'C232', 'C223', 'C224', 'C226', 'C227']);
    expect(confedView(ctx, 'UEFA')?.preseason).toHaveLength(6);
    expect(world.international.map((c) => c.short)).toEqual(['C1991', 'C900', 'C901', 'C2136']);
  });

  it('opens on the nation with the most competitions', () => {
    expect(defaultNationKey(ctx)).toBe('UEFA/ENGL');
  });
});

describe('England', () => {
  const vm = nation('UEFA/ENGL');

  it('has four men\'s tiers from leagues.txt, top flight first', () => {
    expect(vm.tiers.map((t) => [t.level, t.leagues.map((l) => l.comp.name)])).toEqual([
      [1, ['Premier League']],
      [2, ['EFL Championship']],
      [3, ['EFL League One']],
      [4, ['EFL League Two']],
    ]);
    expect(vm.tiers.flatMap((t) => t.leagues).map((l) => [l.clubs, l.matchdays])).toEqual([[20, 38], [24, 46], [24, 46], [24, 46]]);
    expect(vm.counts).toEqual({ leagues: 5, cups: 4, playoffs: 3, clubs: 106 });
  });

  it('colours one dot per place from the group\'s info_slot_* settings', () => {
    expect(dots(league(vm, 'Premier League'))).toBe('C................RRR');
    expect(dots(league(vm, 'EFL Championship'))).toBe('PPoooooo.............RRR');
    expect(dots(league(vm, 'EFL League One'))).toBe('PPoooo..............RRRR');
    expect(dots(league(vm, 'EFL League Two'))).toBe('PPPoooo.................');
    expect(league(vm, 'Premier League').groups[0]!.dots[17]!.title).toBe('18th: Relegated to EFL Championship');
  });

  it('notes the UECL place count on the league that carries info_uecl_cup_slot, without colouring a dot', () => {
    expect(league(vm, 'Premier League').notes).toEqual(['UECL: 1 place']);
    expect(league(vm, 'EFL League Two').notes.some((n) => n.startsWith('UECL'))).toBe(false);
    // Austria keeps the key on its championship group, a stage after the regular season.
    expect(league(nation('UEFA/AUST'), 'Ö. Bundesliga').notes[0]).toBe('UECL: 1 place');
  });

  it('counts promotion and relegation between tiers', () => {
    expect(vm.links).toEqual([
      { upper: 1, lower: 2, down: '3 relegated', up: '2 promoted + play-off winner' },
      { upper: 2, lower: 3, down: '3 relegated', up: '2 promoted + play-off winner' },
      { upper: 3, lower: 4, down: '4 relegated', up: '3 promoted + play-off winner' },
    ]);
  });

  it('notes the play-off places and links the play-off competitions', () => {
    const championship = league(vm, 'EFL Championship');
    expect(championship.notes).toEqual([`Play-off: 3rd ${String.fromCharCode(0x2013)} 8th`]);
    expect(championship.playoffs.map((p) => p.path)).toEqual(['UEFA/ENGL/C414']);
  });

  it('shows the cups with the tiers that enter them', () => {
    expect(vm.cups.map((c) => [c.comp.name, c.tiers])).toEqual([
      ['FA Community Shield', [false, false, false, false]],
      ['Emirates FA Cup', [true, true, true, true]],
      ['Carabao Cup', [true, true, true, true]],
      ['EFL Trophy', [false, false, true, true]],
    ]);
    expect(vm.cups[0]!.who).toBe('From Emirates FA Cup and Premier League');
    // Tier 4 enters the FA Cup in Round 1, tier 3 in Round 2, tiers 1 and 2 in Round 3.
    expect(vm.cups[1]!.detail).toMatch(/^8 rounds · Round 1: tier 4 · Round 2: tier 3 · Round 3: tiers 1.2$/);
  });

  it('shows the continental competitions it feeds, without inventing how many league places', () => {
    expect(vm.europe.map((e) => [e.comp.short, e.tone])).toEqual([
      ['C223', 'continental-1'], ['C224', 'continental-2'], ['C226', 'continental-3'], ['C227', 'neutral'],
    ]);
    expect(vm.europe[0]!.from).toBe('league places by country coefficient rank');
    expect(vm.europe[1]!.from).toBe('league places by country coefficient rank + Emirates FA Cup');
    expect(vm.europe[2]!.from).toBe('league places by country coefficient rank + Carabao Cup');
    expect(vm.europe.map((e) => e.from).join(' ')).not.toMatch(/top \d/i);
  });

  it('keeps the women\'s league in its own pyramid', () => {
    expect(vm.women.map((t) => t.leagues.map((l) => l.comp.name))).toEqual([['Barclays WSL']]);
    expect(vm.tiers.flatMap((t) => t.leagues).some((l) => l.comp.women)).toBe(false);
  });
});

describe('Spain', () => {
  const vm = nation('UEFA/SPAN');

  it('has two tiers, a promotion play-off and no relegation from the second tier', () => {
    expect(vm.tiers.map((t) => t.leagues.map((l) => l.comp.name))).toEqual([['LALIGA EA SPORTS'], ['LALIGA HYPERMOTION']]);
    expect(dots(league(vm, 'LALIGA EA SPORTS'))).toBe('C................RRR');
    expect(dots(league(vm, 'LALIGA HYPERMOTION'))).toBe('PPoooo................');
    expect(vm.links).toEqual([{ upper: 1, lower: 2, down: '3 relegated', up: '2 promoted + play-off winner' }]);
    expect(league(vm, 'LALIGA HYPERMOTION').playoffs.map((p) => p.short)).toEqual(['C354']);
  });

  it('has a cup, a super cup and a women\'s league', () => {
    expect(vm.cups.map((c) => [c.comp.name, c.comp.type])).toEqual([['Supercopa', 'SUPERCUP'], ['Copa de España', 'CUP']]);
    expect(vm.cups[1]!.who).toMatch(/^Tiers 1.2$/);
    expect(vm.women.flatMap((t) => t.leagues).map((l) => l.comp.name)).toEqual(['Liga F Moeve']);
    expect(vm.europe.find((e) => e.comp.short === 'C224')?.from).toContain('Copa de España');
  });
});

describe('Scotland', () => {
  const vm = nation('UEFA/SCOT');

  it('is one split league: twelve clubs, then two groups of six', () => {
    expect(vm.tiers).toHaveLength(1);
    const prem = league(vm, 'Scottish Prem');
    expect([prem.clubs, prem.matchdays]).toEqual([12, 33]);
    expect(dots(prem)).toBe('...........r');
    expect(prem.notes).toEqual(['Relegation play-off: 12th', 'Then splits: Championship Group, Bottom Group']);
    expect(vm.links).toEqual([]);
  });

  it('has the Scottish Cup, which feeds the Europa League', () => {
    expect(vm.cups.map((c) => c.comp.name)).toEqual(['Scottish Cup']);
    expect(vm.cups[0]).toMatchObject({ who: 'Tier 1', tiers: [true] });
    expect(vm.europe.find((e) => e.comp.short === 'C224')?.from).toBe('league places by country coefficient rank + Scottish Cup');
  });
});

describe('Mexico', () => {
  const vm = nation('CCAF/MEXI');

  it('puts Apertura and Clausura side by side in tier 1, both on league 341', () => {
    expect(vm.tiers).toHaveLength(1);
    expect(vm.tiers[0]!.leagues.map((l) => [l.comp.short, l.leagueType, l.leagueId, l.clubs, l.matchdays])).toEqual([
      ['C85', 'Apertura', 341, 18, 17],
      ['C84', 'Clausura', 341, 18, 17],
    ]);
    // 18 clubs, not 36: both competitions play the same league.
    expect(vm.counts).toEqual({ leagues: 2, cups: 0, playoffs: 0, clubs: 18 });
  });

  it('colours the places that go to the knockout rounds from advancement.txt', () => {
    const apertura = vm.tiers[0]!.leagues[0]!;
    // 1st to 6th go straight to the quarter-finals, 7th to 10th to the play-in a round earlier.
    expect(dots(apertura)).toBe('KKKKKKkkkk........');
    expect(apertura.groups[0]!.dots[0]!.title).toBe('1st: Apertura Quarter-Finals');
    expect(apertura.groups[0]!.dots[6]!.title).toBe('7th: Play-In');
    expect(apertura.notes).toEqual(['5 knockout rounds follow']);
  });

  it('has no cups and no continental competition in stock', () => {
    expect(vm.cups).toEqual([]);
    expect(vm.europe).toEqual([]);
  });
});

describe('other shapes', () => {
  it('Germany: a relegation play-off shared by two tiers reads as "in a play-off" on both sides', () => {
    const vm = nation('UEFA/GERM');
    expect(dots(league(vm, 'Bundesliga'))).toBe('C..............rRR');
    expect(vm.links[0]).toEqual({ upper: 1, lower: 2, down: '2 relegated + 1 in a play-off', up: '2 promoted + 1 in a play-off' });
  });

  it('a nation that is only in the database opens as an empty page with its confederation', () => {
    const egypt = nation('db:111');
    expect(egypt.entry).toMatchObject({ name: 'Egypt', inCompdata: false, empty: true });
    expect(egypt.confed).toEqual({ key: 'CAF', code: 'CAF', region: 'Africa' });
    expect(egypt.tiers).toEqual([]);
  });

  it('every nation in compobj builds without a blank or undefined name', () => {
    for (const confed of worldView(ctx).confeds) {
      for (const entry of confed.nations) {
        const vm = nation(entry.key);
        const names = [vm.entry.name, ...[...vm.tiers, ...vm.women].flatMap((t) => t.leagues.map((l) => l.comp.name)), ...vm.cups.map((c) => c.comp.name)];
        for (const name of names) expect(name, entry.key).toMatch(/\S/);
        expect(JSON.stringify(vm), entry.key).not.toMatch(/undefined|NaN/);
        for (const l of [...vm.tiers, ...vm.women].flatMap((t) => t.leagues)) expect(l.clubs, `${entry.key} ${l.comp.name}`).toBeGreaterThan(0);
      }
    }
  });

  it('a key that points at nothing gives null instead of throwing', () => {
    expect(nationView(ctx, 'UEFA/NOPE')).toBeNull();
    expect(nationView(ctx, 'db:999999')).toBeNull();
    expect(nationView(ctx, 'UEFA/ENGL/C13')).toBeNull();
  });
});
