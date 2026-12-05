/**
 * Last season's final places of a competition that is made here (ENTRY.md §5.4, Samer's paper:
 * "initteams.txt rows for any comp other comps fill from ... editable"). A design holds them,
 * the export writes them, another competition reads them when a season starts, and the
 * Builder sets them with the team picker.
 */
import { indexes, resolvePath, toInt } from '@compforge/engine';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { builderView } from '../src/model/builder.ts';
import { startSeating } from '../src/model/members.ts';
import { lastSeasonOf, parseProjectState, takesLastSeason, withLastSeason, type Design, type DesignKind } from '../src/project/design.ts';
import { BuilderScreen, keptHint, LastSeasonForm, lastSeasonLabel } from '../src/ui/Builder.tsx';
import { TeamPicker } from '../src/ui/TeamPicker.tsx';
import { stockCtx } from './helpers.ts';
import { built, named, type Step } from './project-helpers.ts';
import { visibleText } from './render.ts';

type Project = ReturnType<typeof built>;

const ARSENAL = 1;
const LIVERPOOL = 9;
const CHELSEA = 5;

const page = (p: Project, openId = 'd1'): string =>
  visibleText(renderToString(<BuilderScreen ctx={p.ctx} state={p.state} working={p.working} openId={openId} home="UEFA/ENGL" onChange={() => {}} />));
const kept = (p: Project, openId = 'd1') => builderView(p.ctx, p.state, p.working, openId).open!.lastSeason;
const form = (p: Project, openId = 'd1'): string => {
  const vm = builderView(p.ctx, p.state, p.working, openId);
  return visibleText(renderToString(<LastSeasonForm ctx={p.ctx} vm={vm} parts={vm.open!.lastSeason} onChange={() => {}} />));
};
/** The rows of initteams.txt of the competition at `path`: place counted from 0, then the team. */
const initteams = (p: Project, path: string): number[][] =>
  (indexes(p.working.model).initteams.get(resolvePath(p.working.model, path)!) ?? []).map((row) => [toInt(row[1]), toInt(row[2])]);
const last = (part: number, teams: number[]) => (design: Design): Design => withLastSeason(design, part, teams);
const errors = (p: Project): string[] => p.working.issues.filter((i) => i.sev === 'error').map((i) => `${i.code}: ${i.msg}`);

describe('the places of last season a design can say', () => {
  it('are those its competitions keep: one for every place a season writes at its end', () => {
    const places = (kind: DesignKind, parent: string): [label: string, places: number][] => kept(built([[kind, parent]])).map((p) => [p.label, p.places]);
    expect(places('league', 'UEFA/ENGL')).toEqual([['', 4]]);
    expect(places('splitLeague', 'UEFA/SCOT')).toEqual([['', 4]]);
    // A cup keeps its two finalists, a continental cup its winner.
    expect(places('cup', 'UEFA/ENGL')).toEqual([['', 2]]);
    expect(places('groupsKnockout', 'UEFA/ENGL')).toEqual([['', 2]]);
    expect(places('leaguePhase', 'UEFA')).toEqual([['', 1]]);
    expect(places('blocks', 'UEFA/ENGL')).toEqual([['', 4]]);
    // A design that makes two competitions says them for each.
    expect(places('aperturaClausura', 'CCAF/MEXI')).toEqual([['Apertura', 1], ['Clausura', 1]]);
    expect(places('cupPair', 'UEFA')).toEqual([['Upper cup', 1], ['Lower cup', 1]]);
    expect(kept(built([['cupPair', 'UEFA']]))[1]).toEqual({ part: 1, label: 'Lower cup', path: 'UEFA/C9003', places: 1, teams: [] });
  });

  it('and nothing where no table is kept, or where an import reads them', () => {
    // Nothing reads the table of a play-off or of a super cup: stock keeps no place of either.
    expect(kept(built([['playoff', 'UEFA/ENGL']]))).toEqual([]);
    expect(kept(built([['relegationPlayoff', 'UEFA/GERM']]))).toEqual([]);
    expect(kept(built([['superCup', 'UEFA/ENGL']]))).toEqual([]);
    const league = built([['league', 'UEFA/ENGL']]).state.designs[0]!;
    expect(takesLastSeason(league)).toBe(true);
    // An imported league's places are the source's final table (CLAUDE.md section 7), not a list made by hand.
    const imported = { ...league, imported: { competition: 'test:E1', country: 'EG', source: 'test', season: '2026/27', clubs: 20, teams: [], flagged: [], lastSeason: '2025/26' } };
    expect(takesLastSeason(imported)).toBe(false);
  });
});

describe('last season\'s places on a design', () => {
  const cup = built([['cup', 'UEFA/ENGL']]).state.designs[0]!;
  const pair = built([['cupPair', 'UEFA']]).state.designs[0]!;
  const league = built([['league', 'UEFA/ENGL']]).state.designs[0]!;

  it('are a list per competition, the winner first, and gone again when the last team is taken out', () => {
    expect(lastSeasonOf(cup)).toEqual([]);
    const set = withLastSeason(cup, 0, [ARSENAL, LIVERPOOL]);
    expect(set.lastSeason).toEqual([[ARSENAL, LIVERPOOL]]);
    expect(lastSeasonOf(set)).toEqual([ARSENAL, LIVERPOOL]);
    expect(withLastSeason(set, 0, [])).toEqual(cup);
    // The lower cup of a pair is its second competition.
    const lower = withLastSeason(pair, 1, [LIVERPOOL]);
    expect(lower.lastSeason).toEqual([[], [LIVERPOOL]]);
    expect([lastSeasonOf(lower, 0), lastSeasonOf(lower, 1)]).toEqual([[], [LIVERPOOL]]);
    expect(withLastSeason(lower, 0, [ARSENAL]).lastSeason).toEqual([[ARSENAL], [LIVERPOOL]]);
  });

  it('of a league are in its own choices, where an import writes them too', () => {
    const set = withLastSeason(league, 0, [ARSENAL, LIVERPOOL]);
    expect(set.options).toMatchObject({ lastSeason: [ARSENAL, LIVERPOOL] });
    expect(set.lastSeason).toBeUndefined();
    expect(lastSeasonOf(set)).toEqual([ARSENAL, LIVERPOOL]);
    expect(withLastSeason(set, 0, [])).toEqual(league);
    // A league is one competition.
    expect(withLastSeason(league, 1, [ARSENAL])).toBe(league);
    expect(lastSeasonOf(set, 1)).toEqual([]);
  });

  it('are kept in the project file, and a list that is not team ids is left out', () => {
    const state = { ...built([['cup', 'UEFA/ENGL']]).state, designs: [withLastSeason(cup, 0, [ARSENAL, LIVERPOOL])] };
    expect(parseProjectState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const broken = (lastSeason: unknown) => parseProjectState(JSON.parse(JSON.stringify({ ...state, designs: [{ ...cup, lastSeason }] }))).designs;
    // The design stays; only what cannot be read goes.
    expect(broken('Arsenal')).toEqual([cup]);
    expect(broken([[ARSENAL, 'Liverpool']])).toEqual([cup]);
    expect(broken([[]])).toEqual([cup]);
  });
});

describe('last season\'s places in the files', () => {
  const cupOf = (teams: number[]): Project => built([['cup', 'UEFA/ENGL', last(0, teams)]]);

  it('are the rows of initteams.txt, with an empty row for a place nobody is named for', () => {
    expect(initteams(cupOf([ARSENAL, LIVERPOOL]), 'UEFA/ENGL/C9002')).toEqual([[0, ARSENAL], [1, LIVERPOOL]]);
    expect(initteams(cupOf([ARSENAL]), 'UEFA/ENGL/C9002')).toEqual([[0, ARSENAL], [1, -1]]);
    expect(initteams(cupOf([]), 'UEFA/ENGL/C9002')).toEqual([[0, -1], [1, -1]]);
    expect(errors(cupOf([ARSENAL, LIVERPOOL]))).toEqual([]);
  });

  it('of every competition a design makes', () => {
    const pair = built([['cupPair', 'UEFA', last(1, [LIVERPOOL])]]);
    expect(initteams(pair, 'UEFA/C9002')).toEqual([[0, -1]]);
    expect(initteams(pair, 'UEFA/C9003')).toEqual([[0, LIVERPOOL]]);
    const halves = built([['aperturaClausura', 'CCAF/MEXI', (d) => withLastSeason(withLastSeason(d, 0, [ARSENAL]), 1, [LIVERPOOL])]]);
    expect(initteams(halves, 'CCAF/MEXI/C9002')).toEqual([[0, ARSENAL]]);
    expect(initteams(halves, 'CCAF/MEXI/C9003')).toEqual([[0, LIVERPOOL]]);
    // A league made by hand, and a competition put together from blocks.
    expect(initteams(built([['league', 'UEFA/ENGL', last(0, [ARSENAL, LIVERPOOL])]]), 'UEFA/ENGL/C9002')).toEqual([[0, ARSENAL], [1, LIVERPOOL], [2, -1], [3, -1]]);
    expect(initteams(built([['blocks', 'UEFA/ENGL', last(0, [ARSENAL])]]), 'UEFA/ENGL/C9002')).toEqual([[0, ARSENAL], [1, -1], [2, -1], [3, -1]]);
    expect(initteams(built([['leaguePhase', 'UEFA', last(0, [ARSENAL])]]), 'UEFA/C9002')).toEqual([[0, ARSENAL]]);
    expect(initteams(built([['groupsKnockout', 'UEFA/ENGL', last(0, [ARSENAL, LIVERPOOL])]]), 'UEFA/ENGL/C9002')).toEqual([[0, ARSENAL], [1, LIVERPOOL]]);
    expect(initteams(built([['splitLeague', 'UEFA/SCOT', last(0, [ARSENAL])]]), 'UEFA/SCOT/C9002')).toEqual([[0, ARSENAL], [1, -1], [2, -1], [3, -1]]);
  });
});

describe('a super cup of a cup that is made here', () => {
  /** A cup, and a super cup between its two finalists of last season. */
  const shield = (finalists: number[]): Project => built([
    ['cup', 'UEFA/ENGL', (d) => withLastSeason({ ...d, name: 'Trial Cup' }, 0, finalists)],
    ['superCup', 'UEFA/ENGL', (d) => ({ ...d, name: 'Trial Shield', options: { ...d.options, from: [{ comp: 'UEFA/ENGL/C9002', places: 2 }] } }) as Design],
  ]);
  const tie = (p: Project) => startSeating(p.ctx).groups.get(resolvePath(p.working.model, 'UEFA/ENGL/C9003/S1/G1')!)!;
  const seats = (p: Project): (number | null)[] => tie(p).seats.map((seat) => (seat === null ? null : seat.team));

  it('has the clubs that were named for last season when the first season starts', () => {
    const both = shield([ARSENAL, LIVERPOOL]);
    expect(seats(both)).toEqual([ARSENAL, LIVERPOOL]);
    expect(tie(both).settled).toBe(true);
    expect(errors(both)).toEqual([]);
  });

  it('and nobody for a place nobody was named for', () => {
    const winner = shield([ARSENAL]);
    expect(seats(winner)).toEqual([ARSENAL, null]);
    expect(tie(winner).settled).toBe(false);
    expect(seats(shield([]))).toEqual([null, null]);
  });
});

describe('the Builder\'s "Last season"', () => {
  it('names the list by how many places are kept', () => {
    expect(lastSeasonLabel(1)).toBe('Who won it last season');
    expect(lastSeasonLabel(2)).toBe("Last season's winner, then the runner-up");
    expect(lastSeasonLabel(4)).toBe('Who finished 1st to 4th last season, the winner first');
    expect(lastSeasonLabel(11)).toBe('Who finished 1st to 11th last season, the winner first');
  });

  it('starts empty, with the team picker to say who was there', () => {
    const text = form(built([['cup', 'UEFA/ENGL']]));
    expect(text).toContain("Last season Last season's winner, then the runner-up None yet.");
    expect(text).toContain('Paste a list');
    expect(text).toContain('Seed from a league');
    expect(text).toContain('2 places of its table are kept from one season to the next, and nobody is in them yet.');
    expect(text).toContain('Another competition reads them when a season starts, as a super cup takes the winner.');
  });

  it('lists who is named, and takes no more teams than the competition keeps places', () => {
    const one = form(built([['cup', 'UEFA/ENGL', last(0, [ARSENAL])]]));
    expect(one).toContain('1 Arsenal Premier League · England · 84');
    expect(one).toContain('1 of the 2 places it keeps has a team.');
    expect(one).toContain('Paste a list');
    const full = form(built([['cup', 'UEFA/ENGL', last(0, [ARSENAL, LIVERPOOL])]]));
    expect(full).toContain('2 Liverpool Premier League · England · 83');
    expect(full).toContain('Every place has a team. Take one out to put another in.');
    expect(full).toContain('2 of the 2 places it keeps have a team.');
    // A full list has nothing to add with.
    expect(full).not.toContain('Paste a list');
    expect(full).not.toContain('Seed from a league');
  });

  it('has a list for each competition of a design that makes two', () => {
    const text = form(built([['cupPair', 'UEFA', last(1, [LIVERPOOL])]]));
    expect(text).toContain('Last season: Upper cup Who won it last season None yet.');
    expect(text).toContain('1 place of its table is kept from one season to the next, and nobody is in it yet.');
    expect(text).toContain('Last season: Lower cup Who won it last season 1 Liverpool');
    expect(text).toContain('1 of the 1 place it keeps has a team.');
  });

  it('is on the page of a design that keeps places, and not on a super cup\'s', () => {
    expect(page(built([['cup', 'UEFA/ENGL', named('Trial Cup')]]))).toContain("Last season's winner, then the runner-up");
    expect(page(built([['league', 'UEFA/ENGL']]))).toContain('Who finished 1st to 4th last season, the winner first');
    expect(page(built([['superCup', 'UEFA/ENGL']]))).not.toContain('nobody is in them yet');
    expect(form(built([['superCup', 'UEFA/ENGL']]))).toBe('');
  });
});

describe('a team picker with only so many places', () => {
  const ctx = stockCtx();
  const picker = (teams: number[], max?: number): string =>
    visibleText(renderToString(<TeamPicker ctx={ctx} teams={teams} leagues={[]} max={max} onChange={() => {}} />));

  it('offers to add a team while there is room', () => {
    expect(picker([ARSENAL, LIVERPOOL], 3)).toContain('Paste a list');
    expect(picker([ARSENAL, LIVERPOOL])).toContain('Paste a list');
    expect(picker([], 0)).toContain('Every place has a team.');
  });

  it('and says so when every place is taken', () => {
    const full = picker([ARSENAL, LIVERPOOL, CHELSEA], 3);
    expect(full).toContain('3 Chelsea');
    expect(full).toContain('Every place has a team. Take one out to put another in.');
    expect(full).not.toContain('Paste a list');
    // A list that is longer than its places (a project file changed by hand) is shown whole.
    expect(picker([ARSENAL, LIVERPOOL, CHELSEA], 2)).toContain('3 Chelsea');
  });
});

describe('what a super cup can read', () => {
  it('is said with every competition: the places of its table it keeps', () => {
    const text = page(built([
      ['cup', 'UEFA/ENGL', named('Trial Cup')],
      ['superCup', 'UEFA/ENGL', named('Trial Shield')],
    ] satisfies Step[]), 'd2');
    expect(text).toContain('Emirates FA Cup · keeps 2 places');
    expect(text).toContain('Carabao Cup · keeps 1 place');
    expect(text).toContain('Premier League · keeps 9 places');
    expect(text).toContain('EFL Championship · keeps no place');
    // A cup that is made here keeps its finalists, as the FA Cup does.
    expect(text).toContain('Trial Cup · keeps 2 places');
    expect(text).toContain('One made here says who they were under "Last season" in its own settings');
  });

  it('and a source that keeps fewer places than are asked of it says so', () => {
    expect(keptHint(undefined, 1)).toBe('');
    expect(keptHint(2, 2)).toBe('');
    expect(keptHint(9, 1)).toBe('');
    expect(keptHint(0, 1)).toBe('It keeps no place of its table, so nobody can come from it.');
    expect(keptHint(1, 2)).toBe('It keeps only 1 place of its table: 2 clubs cannot come from it.');
    // The Carabao Cup keeps its winner only.
    const short = built([['superCup', 'UEFA/ENGL', (d) => ({ ...d, options: { ...d.options, from: [{ comp: 'UEFA/ENGL/C202', places: 2 }] } }) as Design]]);
    expect(page(short)).toContain('It keeps only 1 place of its table: 2 clubs cannot come from it.');
    // The validator holds the export for the same reason.
    expect(errors(short)).toEqual([
      'entry.table-short: C9002 takes 2 clubs from the final table of C202, and no UpdateTable task writes place 2 of it (it writes 1 place)',
    ]);
    const fine = built([['superCup', 'UEFA/ENGL', (d) => ({ ...d, options: { ...d.options, from: [{ comp: 'UEFA/ENGL/C201', places: 2 }] } }) as Design]]);
    expect(page(fine)).not.toContain('cannot come from it');
    expect(errors(fine)).toEqual([]);
  });
});
