/**
 * A project is the stock data plus the competitions Samer designs in the Builder.
 *
 * A design is small: which template, where it goes, its name and a handful of choices.
 * The engine turns those choices into a full template spec (calendar, zones, the rules
 * stock competitions of that kind carry) and the spec into compdata. Nothing here knows
 * about React or the disk.
 */
import {
  cupFromOptions, groupsKnockoutFromOptions, leagueFromOptions, playoffFromOptions, preseasonFromOptions,
  relegationPlayoffFromOptions, splitLeagueFromOptions, superCupFromOptions,
  type CompetitionSpec, type CupOptions, type GroupsKnockoutOptions, type LeagueOptions, type Model, type PlayoffOptions,
  type PreseasonOptions, type RelegationPlayoffOptions, type SplitLeagueOptions, type SuperCupOptions,
} from '@compforge/engine';

interface DesignBase {
  /** Stable handle inside the project (`d3`). Not written to compdata. */
  id: string;
  /** Path of the object it goes under: a nation, a confederation, or '' for the root. */
  parent: string;
  /** Its display name. A local name until the string exists in FET (CLAUDE.md section 4.9). */
  name: string;
}

export type Design =
  | (DesignBase & { kind: 'league'; options: LeagueOptions })
  | (DesignBase & { kind: 'splitLeague'; options: SplitLeagueOptions })
  | (DesignBase & { kind: 'playoff'; options: PlayoffOptions })
  | (DesignBase & { kind: 'relegationPlayoff'; options: RelegationPlayoffOptions })
  | (DesignBase & { kind: 'cup'; options: CupOptions })
  | (DesignBase & { kind: 'groupsKnockout'; options: GroupsKnockoutOptions })
  | (DesignBase & { kind: 'superCup'; options: SuperCupOptions })
  | (DesignBase & { kind: 'preseason'; options: PreseasonOptions });

export type DesignKind = Design['kind'];

export const DESIGN_KINDS: readonly DesignKind[] = [
  'league', 'splitLeague', 'playoff', 'relegationPlayoff', 'cup', 'groupsKnockout', 'superCup', 'preseason',
];

export interface ProjectState {
  version: 1;
  designs: Design[];
}

export const EMPTY_PROJECT: ProjectState = { version: 1, designs: [] };

/** The full template spec for a design. Throws with a plain message when the choices cannot work. */
export function specOf(model: Model, design: Design): CompetitionSpec {
  switch (design.kind) {
    case 'league': return leagueFromOptions(design.options);
    case 'splitLeague': return splitLeagueFromOptions(design.options);
    case 'playoff': return playoffFromOptions(model, design.options);
    case 'relegationPlayoff': return relegationPlayoffFromOptions(model, design.options);
    case 'cup': return cupFromOptions(design.options);
    case 'groupsKnockout': return groupsKnockoutFromOptions(design.options);
    case 'superCup': return superCupFromOptions(model, design.options);
    case 'preseason': return preseasonFromOptions(design.options);
  }
}

/** The number in the competition's short name: its asset id, or a pre-season tournament's code. */
export function numberOf(design: Design): number {
  return design.kind === 'preseason' ? design.options.code : design.options.assetId;
}

/** Where the competition will sit in the tree: `UEFA/SCOT/C9002`. */
export function pathOf(design: Design): string {
  const short = `C${numberOf(design)}`;
  return design.parent === '' ? short : `${design.parent}/${short}`;
}

/** The language string that names it, or null for a pre-season tournament (stock gives those no name). */
export function nameKeyOf(design: Design): string | null {
  return design.kind === 'preseason' ? null : `TrophyName_Abbr15_${design.options.assetId}`;
}

/**
 * Change one design. Other designs that point at it by path (a play-off at its table, a
 * super cup at the competition) follow when its place or number changes.
 */
export function updateDesign(state: ProjectState, id: string, change: (design: Design) => Design): ProjectState {
  const before = state.designs.find((d) => d.id === id);
  if (!before) return state;
  const after = change(before);
  const from = pathOf(before);
  const to = pathOf(after);
  const follow = (value: string): string => (value === from ? to : value.startsWith(`${from}/`) ? `${to}${value.slice(from.length)}` : value);
  const designs = state.designs.map((d): Design => {
    if (d.id === id) return after;
    if (from === to) return d;
    switch (d.kind) {
      case 'playoff':
        return { ...d, options: { ...d.options, table: follow(d.options.table) } };
      case 'relegationPlayoff':
        return { ...d, options: { ...d.options, upper: { ...d.options.upper, table: follow(d.options.upper.table) }, lower: { ...d.options.lower, table: follow(d.options.lower.table) } } };
      case 'superCup':
        return { ...d, options: { ...d.options, from: d.options.from.map((s) => ({ ...s, comp: follow(s.comp) })) } };
      default:
        return d;
    }
  });
  return { ...state, designs };
}

export function removeDesign(state: ProjectState, id: string): ProjectState {
  return { ...state, designs: state.designs.filter((d) => d.id !== id) };
}

/** The next free design id: `d1`, `d2`... */
export function nextDesignId(state: ProjectState): string {
  const used = state.designs.map((d) => Number(d.id.slice(1))).filter((n) => Number.isInteger(n));
  return `d${Math.max(0, ...used) + 1}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Read a saved project. Anything that is not a design of a known kind is dropped rather
 * than trusted; a design whose choices no longer work shows its error in the Builder.
 */
export function parseProjectState(json: unknown): ProjectState {
  if (!isRecord(json) || json.version !== 1 || !Array.isArray(json.designs)) return EMPTY_PROJECT;
  const designs: Design[] = [];
  const seen = new Set<string>();
  for (const raw of json.designs as unknown[]) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !/^d\d+$/.test(raw.id) || seen.has(raw.id)) continue;
    if (typeof raw.parent !== 'string' || typeof raw.name !== 'string' || !isRecord(raw.options)) continue;
    if (!(DESIGN_KINDS as readonly unknown[]).includes(raw.kind)) continue;
    seen.add(raw.id);
    designs.push(raw as unknown as Design);
  }
  return { version: 1, designs };
}
