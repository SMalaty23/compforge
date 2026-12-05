/**
 * A dry run brought onto the Bracket screen (CLAUDE.md section 7.3: "Redraw" uses the
 * simulator): who was drawn into every tie of one competition, and how each tie went.
 *
 * It is the same run the Simulate season screen shows for the same seed, first season. Nothing is played here: this only looks the competition's ties up in that run.
 * Approximate, and not FC's engine.
 */
import { renderText, resolvePath, unreadPlaces, type SimComp, type SimMatch } from '@compforge/engine';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { dayLabel } from './format.ts';
import { club, type Club } from './members.ts';
import { runOf, simNames } from './simulate.ts';

/** Which dry run: its seed (CLAUDE.md section 8). */
export interface RunSettings {
  seed: number;
}

export interface TieSideResult {
  club: Club;
  /** Goals over the whole tie: both games, extra time included. */
  goals: number;
  /** Kicks scored in the shoot-out, when there was one. */
  pens: number | null;
  winner: boolean;
}

export interface TieResult {
  /** The two sides in slot order: slot 1 first. */
  sides: [TieSideResult, TieSideResult];
  /** Every game of the tie in words, for the tooltip. */
  detail: string;
}

export interface BracketRun {
  settings: RunSettings;
  /** The season the run is of: "2026/27". */
  season: string;
  status: SimComp['status'];
  /** Why the competition was not played in this run, in words. Null when it was. */
  reason: string | null;
  /** How every tie went, by the tie's compobj id. Empty when the competition was not played. */
  ties: Map<number, TieResult>;
  /** Who won it: the club in the champion's place, else the winner of the tie that was played last. */
  winner: Club | null;
  /**
   * The clubs that were out without losing a tie, by the pot they were ranked in: those in the
   * places nothing reads (the worst third-placed clubs of a copy of the EURO). Empty when the
   * competition was not played or has no such pot.
   */
  out: Map<number, Club[]>;
}

const DASH = String.fromCharCode(0x2013);

function gameText(ctx: Ctx, match: SimMatch): string {
  const home = club(ctx, match.home).name;
  const away = club(ctx, match.away).name;
  const extra = match.extra ? `, ${match.goals[0] + match.extra[0]}${DASH}${match.goals[1] + match.extra[1]} after extra time` : '';
  const pens = match.pens ? `, ${match.pens[0]}${DASH}${match.pens[1]} on penalties` : '';
  const when = match.day === null ? '' : ` (${dayLabel(match.day, 0)})`;
  return `${home} ${match.goals[0]}${DASH}${match.goals[1]} ${away}${extra}${pens}${when}`;
}

/** The first season of a dry run, as it went for one competition. Null when the path names no competition. */
export function bracketRun(ctx: Ctx, path: string, settings: RunSettings): BracketRun | null {
  return cached(ctx, `bracket-run:${path}:${settings.seed}`, () => {
    const compId = resolvePath(ctx.model, path);
    const season = runOf(ctx, settings).seasons[0];
    const state = compId === undefined ? undefined : season?.comps.get(compId);
    if (compId === undefined || !season || !state) return null;

    const ties = new Map<number, TieResult>();
    const out = new Map<number, Club[]>();
    let last: { day: number; winner: number } | null = null;
    if (state.status === 'played') {
      for (const group of season.groups.values()) {
        if (group.comp !== compId || group.kind !== 'pot') continue;
        const clubs = unreadPlaces(ctx.model, group.id).flatMap((place) => (group.order[place - 1] === undefined ? [] : [club(ctx, group.order[place - 1]!)]));
        if (clubs.length > 0) out.set(group.id, clubs);
      }
      const games = new Map<number, SimMatch[]>();
      for (const match of season.matches) {
        if (match.comp !== compId) continue;
        games.set(match.group, [...(games.get(match.group) ?? []), match]);
      }
      for (const group of season.groups.values()) {
        if (group.comp !== compId || group.kind !== 'tie') continue;
        const [first, second] = group.seats;
        const played = (games.get(group.id) ?? []).sort((a, b) => a.round - b.round);
        if (first === null || second === null || first === undefined || second === undefined || played.length === 0) continue;
        const total = (team: number): number => played.reduce((sum, m) => sum + (m.home === team ? m.goals[0] + (m.extra?.[0] ?? 0) : m.goals[1] + (m.extra?.[1] ?? 0)), 0);
        const shootout = played.find((m) => m.pens);
        const kicks = (team: number): number | null => (shootout?.pens ? (shootout.home === team ? shootout.pens[0] : shootout.pens[1]) : null);
        const side = (team: number): TieSideResult => ({ club: club(ctx, team), goals: total(team), pens: kicks(team), winner: group.order[0] === team });
        ties.set(group.id, { sides: [side(first), side(second)], detail: played.map((m) => gameText(ctx, m)).join('; ') });
        const day = group.lastDay ?? -1;
        if (group.order[0] !== undefined && (last === null || day >= last.day)) last = { day, winner: group.order[0] };
      }
    }
    const winner = state.champion ?? last?.winner ?? null;
    return {
      settings,
      season: `${season.year}/${String((season.year + 1) % 100).padStart(2, '0')}`,
      status: state.status,
      reason: state.reason === null ? null : renderText(state.reason, simNames(ctx, 0)),
      ties,
      winner: winner === null ? null : club(ctx, winner),
      out,
    };
  });
}
