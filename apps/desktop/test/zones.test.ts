/**
 * Where a group's zone settings come from. A stage's `info_slot_*` rows "can go to groups"
 * (CONFIRMED, Samer); a group's own rows still win.
 */
import { buildDb, parse, resolvePath } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { competitionView } from '../src/model/competition.ts';
import { createCtx, type Ctx } from '../src/model/context.ts';
import { groupZones, ueclPlaces } from '../src/model/zones.ts';
import { stockCtx } from './helpers.ts';

const crlf = (...lines: string[]): string => lines.map((l) => l + '\r\n').join('');

function champions(ctx: Ctx, path: string): number[] {
  const group = ctx.model.nodes.get(resolvePath(ctx.model, path)!)!;
  return groupZones(ctx, group).filter((z) => z.champion).map((z) => z.position);
}

describe('stage-level slot settings', () => {
  const stock = stockCtx();

  it('reach the groups of the two super cup finals that keep info_slot_champ on the stage', () => {
    // settings.txt has `info_slot_champ` on the stage itself for exactly these two.
    expect(champions(stock, 'UEFA/ITAL/C211/S2/G1')).toEqual([1]);
    expect(champions(stock, 'UEFA/SPAN/C225/S3/G1')).toEqual([1]);
    const supercopa = competitionView(stock, 'UEFA/SPAN/C225')!;
    expect(supercopa.stages.find((s) => s.name === 'Final')!.ties[0]!.next).toBe('Champion');
  });

  it('info_uecl_cup_slot is read as a count from the group that carries it', () => {
    const group = (path: string) => stock.model.nodes.get(resolvePath(stock.model, path)!)!;
    expect(ueclPlaces(stock, group('UEFA/ENGL/C13/S1/G1'))).toBe(1);
    expect(ueclPlaces(stock, group('UEFA/AUST/C80/S2/G1'))).toBe(1);
    expect(ueclPlaces(stock, group('UEFA/ROMA/C330/S2/G1'))).toBe(1);
    expect(ueclPlaces(stock, group('UEFA/ENGL/C14/S1/G1'))).toBe(0);
    // It adds no zone: the Premier League's first place is the champion and nothing else.
    expect(groupZones(stock, group('UEFA/ENGL/C13/S1/G1'))[0]).toMatchObject({ champion: true, kind: null, labels: [] });
  });

  it('change nothing where the group has its own rows', () => {
    expect(champions(stock, 'UEFA/ENGL/C13/S1/G1')).toEqual([1]);
    expect(champions(stock, 'UEFA/SCOT/C50/S1/G1')).toEqual([]);
    expect(champions(stock, 'UEFA/SCOT/C50/S2/G1')).toEqual([1]);
    expect(champions(stock, 'UEFA/SCOT/C50/S2/G2')).toEqual([]);
  });

  it('a group\'s own rows win over its stage\'s, key by key, and nothing above the stage is read', () => {
    const model = parse({
      compobj: crlf(
        '0,0,FIFA,FIFA,-1', '1,1,UEFA, ,0', '2,2,ENGL,NationName_14,1', '3,3,C13,TrophyName_Abbr15_13,2',
        '4,4,S1, ,3', '5,5,G1, ,4', '6,5,G2, ,4', '7,5,G3, ,4', '8,5,SG1, ,7',
      ),
      settings: crlf(
        // On the competition: must NOT reach any group.
        '3,info_slot_releg,3',
        // On the stage: reaches groups without their own rows of the same key.
        '4,match_matchsituation,LEAGUE', '4,info_slot_champ,1', '4,info_slot_promo,2',
        // G2 has its own champion row, but no promotion row.
        '6,info_slot_champ,3',
      ),
      standings: crlf('5,0', '5,1', '5,2', '6,0', '6,1', '6,2', '8,0', '8,1', '8,2'),
    });
    const ctx = createCtx(model, buildDb([]));
    const zones = (path: string): string[] => groupZones(ctx, model.nodes.get(resolvePath(model, path)!)!)
      .map((z) => `${z.champion ? 'C' : '-'}${z.kind === 'promotion' ? 'P' : z.kind === 'relegation' ? 'R' : '-'}`);
    expect(zones('UEFA/ENGL/C13/S1/G1')).toEqual(['C-', '-P', '--']);
    expect(zones('UEFA/ENGL/C13/S1/G2')).toEqual(['--', '-P', 'C-']);
    // A group inside a group reads through its section to the stage.
    expect(zones('UEFA/ENGL/C13/S1/G3/SG1')).toEqual(['C-', '-P', '--']);
  });
});
