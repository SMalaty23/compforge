/**
 * Zone -> colour name and words. Shared by the pyramid dots and the league table so both
 * always say the same thing about a place.
 */
import { nodePath, setting, toInt, type CompNode } from '@compforge/engine';
import type { Ctx } from './context.ts';
import { ordinal } from './format.ts';
import { groupTitle } from './members.ts';
import { compName, leagueName, objectName } from './names.ts';
import { compsOfLeague } from './structure.ts';
import type { Advance, SlotZone } from './zones.ts';

/**
 * Colour roles. The stylesheet turns each into a colour (theme.css). `continental-1..3` are
 * the three continental cup colours of the design (blue, orange, green), given out in the
 * order a confederation's cups appear in compobj.
 */
export type Tone =
  | 'champion'
  | 'promotion'
  | 'playoff'
  | 'relegation'
  | 'relegation-playoff'
  | 'knockout'
  | 'knockout-soft'
  | 'continental-1'
  | 'continental-2'
  | 'continental-3'
  | 'neutral';

export function zoneTone(zone: SlotZone): Tone {
  switch (zone.kind) {
    case 'relegation': return 'relegation';
    case 'relegation-playoff': return 'relegation-playoff';
    case 'promotion': return 'promotion';
    case 'promotion-playoff': return 'playoff';
    case 'knockout': return zone.rank === 0 ? 'knockout' : 'knockout-soft';
    default: break;
  }
  if (zone.labels.includes('ACL')) return 'continental-1';
  if (zone.labels.includes('UEL')) return 'continental-2';
  if (zone.champion) return 'champion';
  return 'neutral';
}

export interface Route {
  /** What happens to the club in this place, in a few words. Empty when nothing is recorded. */
  text: string;
  /** The competition to open for it, when there is one. */
  path: string | null;
}

/** The league a competition's own `info_league_promo` / `info_league_releg` names, as [name, path]. */
function linkedLeague(ctx: Ctx, comp: CompNode, key: 'info_league_promo' | 'info_league_releg'): { name: string; path: string | null } | null {
  const id = toInt(setting(ctx.model, comp.id, key));
  // `info_league_releg 0` means there is no league below (CLAUDE.md section 4.2).
  if (Number.isNaN(id) || id === 0) return null;
  const target = compsOfLeague(ctx, id)[0];
  return { name: target ? compName(ctx, target) : leagueName(ctx, id), path: target ? nodePath(ctx.model, target.id) : null };
}

/** Where an advancement row lands, in words: the round's name for a knockout, the group's name for a table. */
export function advanceTitle(ctx: Ctx, advance: Advance, withCompetition = true): string {
  const group = ctx.model.nodes.get(advance.toGroup);
  if (!group) return '';
  const stage = advance.toStage === null ? undefined : ctx.model.nodes.get(advance.toStage);
  const title = advance.knockout && stage ? objectName(ctx, stage) || stage.short : groupTitle(ctx, group);
  const comp = advance.toComp === null ? undefined : ctx.model.nodes.get(advance.toComp);
  if (advance.sameComp || !comp || !withCompetition) return title;
  const name = compName(ctx, comp);
  // Germany's "Relegation Play-Offs" competition has one round with the same name: say it once.
  return name === title ? name : `${name}: ${title}`;
}

function advancePath(ctx: Ctx, zone: SlotZone): string | null {
  const other = zone.advances.find((a) => !a.sameComp && a.toComp !== null);
  return other ? nodePath(ctx.model, other.toComp!) : null;
}

function advanceTitles(ctx: Ctx, zone: SlotZone, withCompetition = true): string {
  return [...new Set(zone.advances.map((a) => advanceTitle(ctx, a, withCompetition)).filter((t) => t !== ''))].join(' + ');
}

/** "Promoted to Premier League", "Play-off: Eliminator Tie", "Championship Group", "Champion"... */
export function slotRoute(ctx: Ctx, comp: CompNode, zone: SlotZone): Route {
  const via = advanceTitles(ctx, zone);
  const tags = zone.labels.length > 0 ? zone.labels.join(' ') : '';
  const withTags = (text: string): string => [text, tags].filter((t) => t !== '').join(' · ');

  switch (zone.kind) {
    case 'promotion': {
      const up = linkedLeague(ctx, comp, 'info_league_promo');
      return { text: withTags(up ? `Promoted to ${up.name}` : 'Promoted'), path: up?.path ?? null };
    }
    case 'relegation': {
      const down = linkedLeague(ctx, comp, 'info_league_releg');
      return { text: withTags(down ? `Relegated to ${down.name}` : 'Relegated'), path: down?.path ?? null };
    }
    case 'promotion-playoff': {
      // The play-off competition is implied; the round is what tells 3rd from 5th.
      const round = advanceTitles(ctx, zone, false);
      return { text: withTags(round !== '' ? `Play-off: ${round}` : 'Promotion play-off'), path: advancePath(ctx, zone) };
    }
    case 'relegation-playoff': {
      const round = advanceTitles(ctx, zone, false);
      return { text: withTags(round !== '' ? `Relegation play-off · ${round}` : 'Relegation play-off'), path: advancePath(ctx, zone) };
    }
    case 'knockout':
    case 'next-stage':
      return { text: withTags(zone.champion ? `Champion · ${via}` : via), path: advancePath(ctx, zone) };
    default:
      return { text: withTags(zone.champion ? 'Champion' : ''), path: null };
  }
}

/** Tooltip for a pyramid dot: "3rd: Play-off: Eliminator Tie". */
export function slotTitle(ctx: Ctx, comp: CompNode, zone: SlotZone): string {
  const route = slotRoute(ctx, comp, zone).text;
  return route === '' ? ordinal(zone.position) : `${ordinal(zone.position)}: ${route}`;
}
