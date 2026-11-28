/**
 * What a place in a group leads to.
 *
 * Two confirmed sources only (CLAUDE.md section 4.2, 4.4):
 *  - the `info_slot_*` settings of the group, or of the stage it sits in when the group has
 *    none of its own: champion, promotion, promotion play-off, relegation, relegation play-off;
 *  - advancement.txt: where a position moves on to.
 *
 * European places are NOT in here. Stock compdata does not mark them on a league: the UEFA
 * cups fill by country coefficient rank (`FillFromTopCoefficientCountry`), and which rank a
 * country holds is not in these files. objectives.txt is no substitute: its rows are what the
 * board asks of a club by where it stands, not who qualifies (CONFIRMED, Samer). Nothing is
 * guessed to fill that gap.
 */
import { compOf, indexes, LEVEL, setting, settingsAll, slotCount, toInt, type CompNode } from '@compforge/engine';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { stageKind, stageOf } from './structure.ts';

export type ZoneKind =
  | 'promotion'
  | 'promotion-playoff'
  | 'relegation'
  | 'relegation-playoff'
  /** advancement into a knockout round */
  | 'knockout'
  /** advancement into another table (a split league's second stage, a next group stage) */
  | 'next-stage';

export interface Advance {
  toGroup: number;
  /** The target group's stage, or null under a pre-season tournament. */
  toStage: number | null;
  toComp: number | null;
  /** 1-based slot in the target group. */
  slot: number;
  /** The target stage is a knockout round. */
  knockout: boolean;
  /** The target is in the same competition as the source group. */
  sameComp: boolean;
}

export interface SlotZone {
  /** 1-based table position. */
  position: number;
  /** `info_slot_champ` names this position. */
  champion: boolean;
  kind: ZoneKind | null;
  /**
   * For `knockout`: 0 for the positions that enter at the latest round, 1 for the next, and so on.
   * Lets the screen draw a straight entry and a play-in differently without knowing what they are called.
   */
  rank: number;
  /** The `info_slot_*` keys that name this position, as they are in settings.txt. */
  keys: string[];
  /** Short tags from label-only keys: `info_label_slot_acl` -> "ACL", `info_label_slot_uel` -> "UEL". */
  labels: string[];
  advances: Advance[];
}

const SLOT_KEYS: readonly (readonly [key: string, kind: ZoneKind | 'champion'])[] = [
  ['info_slot_champ', 'champion'],
  ['info_slot_promo', 'promotion'],
  ['info_slot_promo_poss', 'promotion-playoff'],
  ['info_slot_releg', 'relegation'],
  ['info_slot_releg_poss', 'relegation-playoff'],
];

/** When one position carries several keys, the one that decides its colour. Relegation outranks everything. */
const KIND_ORDER: readonly ZoneKind[] = ['relegation', 'relegation-playoff', 'promotion', 'promotion-playoff', 'knockout', 'next-stage'];

/** Label keys that say something no `info_slot_*` key says. The tag is the key's own suffix. */
const LABEL_TAGS: readonly (readonly [key: string, tag: string])[] = [
  ['info_label_slot_acl', 'ACL'],
  ['info_label_slot_uel', 'UEL'],
];

/**
 * The rows of one `info_slot_*` key for a group: its own, else those of the section or the
 * stage it sits in. A stage's rows "can go to groups" (CONFIRMED, Samer): stock keeps
 * `info_slot_champ` on the stage of two super cup finals. This is only for the slot keys and
 * stops at the stage. Settings inheritance in general is still INFERRED (CLAUDE.md section 4.2).
 */
function slotRows(ctx: Ctx, group: CompNode, key: string): string[] {
  let node: CompNode | undefined = group;
  for (let guard = 0; node && guard < 8; guard++) {
    if (node.level !== LEVEL.GROUP && node.level !== LEVEL.STAGE) break;
    const own = settingsAll(ctx.model, node.id, key);
    if (own.length > 0) return own;
    if (node.level === LEVEL.STAGE) break;
    node = ctx.model.nodes.get(node.parent);
  }
  return [];
}

function advancesFrom(ctx: Ctx, group: CompNode): Map<number, Advance[]> {
  const out = new Map<number, Advance[]>();
  const ownComp = compOf(ctx.model, group.id)?.id ?? null;
  for (const row of indexes(ctx.model).advFrom.get(group.id) ?? []) {
    const position = toInt(row[1]);
    const toGroup = toInt(row[2]);
    const slot = toInt(row[3]);
    // Position 0 is a random draw from the pot (CLAUDE.md section 4.4): it belongs to no table place.
    if (Number.isNaN(position) || position < 1 || !ctx.model.nodes.has(toGroup)) continue;
    const stage = stageOf(ctx, toGroup);
    const toComp = compOf(ctx.model, toGroup)?.id ?? null;
    const target = ctx.model.nodes.get(toGroup)!;
    // A group can carry its own stage type (pre-season tournaments, one Italian play-off).
    const kind = setting(ctx.model, toGroup, 'match_stagetype') !== undefined ? stageKind(ctx, target) : stage ? stageKind(ctx, stage) : 'other';
    const advance: Advance = {
      toGroup,
      toStage: stage?.id ?? null,
      toComp,
      slot: Number.isNaN(slot) ? 0 : slot,
      knockout: kind === 'knockout',
      sameComp: toComp !== null && toComp === ownComp,
    };
    const list = out.get(position);
    if (list) list.push(advance);
    else out.set(position, [advance]);
  }
  return out;
}

/** One entry per slot of the group, position 1 first. */
export function groupZones(ctx: Ctx, group: CompNode): SlotZone[] {
  return cached(ctx, `zones:${group.id}`, () => {
    const slots = slotCount(ctx.model, group.id);
    const zones: SlotZone[] = Array.from({ length: slots }, (_, i) => ({
      position: i + 1, champion: false, kind: null, rank: 0, keys: [], labels: [], advances: [],
    }));
    const at = (cell: string): SlotZone | undefined => zones[toInt(cell) - 1];

    const kinds = new Map<SlotZone, Set<ZoneKind>>();
    for (const [key, kind] of SLOT_KEYS) {
      for (const cell of slotRows(ctx, group, key)) {
        const zone = at(cell);
        if (!zone) continue;
        zone.keys.push(key);
        if (kind === 'champion') zone.champion = true;
        else {
          const set = kinds.get(zone) ?? new Set<ZoneKind>();
          set.add(kind);
          kinds.set(zone, set);
        }
      }
    }
    for (const [key, tag] of LABEL_TAGS) {
      for (const cell of settingsAll(ctx.model, group.id, key)) at(cell)?.labels.push(tag);
    }

    const advances = advancesFrom(ctx, group);
    for (const [position, list] of advances) {
      const zone = zones[position - 1];
      if (!zone) continue;
      zone.advances = list;
      const set = kinds.get(zone) ?? new Set<ZoneKind>();
      // A place already named by an info_slot key keeps that meaning; advancement only adds the route.
      if (set.size === 0) set.add(list.some((a) => a.knockout) ? 'knockout' : 'next-stage');
      kinds.set(zone, set);
    }
    for (const [zone, set] of kinds) zone.kind = KIND_ORDER.find((k) => set.has(k)) ?? null;

    // Rank knockout entries by how late their round is: the later the stage, the better the place.
    const stageOrder = (z: SlotZone): number => Math.max(-1, ...z.advances.map((a) => a.toStage ?? -1));
    const knockout = zones.filter((z) => z.kind === 'knockout');
    const tiers = [...new Set(knockout.map(stageOrder))].sort((a, b) => b - a);
    for (const z of knockout) z.rank = tiers.indexOf(stageOrder(z));
    return zones;
  });
}

/**
 * `info_uecl_cup_slot` on a group: how many of its places go to the UECL. Samer: it is "the
 * one that goes to UECL", and its value is a count, not a table position (stock: 1 on three
 * league groups). Which place that is, the key does not say, so no position is coloured for it.
 */
export function ueclPlaces(ctx: Ctx, group: CompNode): number {
  const count = toInt(setting(ctx.model, group.id, 'info_uecl_cup_slot'));
  return Number.isNaN(count) || count < 0 ? 0 : count;
}

/** Positions of a group that carry a kind, e.g. the relegation places. */
export function positionsOf(zones: readonly SlotZone[], kind: ZoneKind): number[] {
  return zones.filter((z) => z.kind === kind).map((z) => z.position);
}
