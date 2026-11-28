/**
 * The World screen's view model (CLAUDE.md section 7.1): confederations and nations for the
 * sidebar, and one nation's pyramid: league tiers with a dot per club coloured by zone,
 * promotion and relegation counts between tiers, the cups with the tiers that enter them,
 * and the continental competitions the nation feeds.
 *
 * Everything is read from the compdata model and the database tables. Nothing is listed
 * here by name: a new nation or league shows up as soon as its rows exist.
 */
import {
  compOf, indexes, LEVEL, nodePath, resolvePath, setting, settingsAll, slotCount, TASK_COL, TASKS, toInt,
  type CompNode,
} from '@compforge/engine';
import type { Ctx } from './context.ts';
import { cached } from './context.ts';
import { humanizeConstant, numberRanges, ordinalRanges, plural } from './format.ts';
import { groupTitle } from './members.ts';
import { compName, confederationId, confederationRegion, dbNationName, nationName, objectName } from './names.ts';
import { slotTitle, zoneTone, type Tone } from './routes.ts';
import {
  compLeagueId, compRef, compType, isCompetition, leagueLabel, stageKind, stageOf, stageSchedule, stagesOf, teamGroups,
  type CompRef,
} from './structure.ts';
import { groupZones, positionsOf, ueclPlaces, type SlotZone } from './zones.ts';

// ---------------------------------------------------------------------------
// sidebar
// ---------------------------------------------------------------------------

export interface NationEntry {
  /** Selection key: the compobj path (`UEFA/ENGL`), or `db:<nationid>` for a nation that is only in the database. */
  key: string;
  name: string;
  /** The compobj short name (`ENGL`), or the ISO code for a database-only nation. */
  code: string;
  nationId: number | null;
  inCompdata: boolean;
  competitions: number;
  /** Men's league tiers. */
  tiers: number;
  /** Nothing to play here yet: the sidebar flags it "build it". */
  empty: boolean;
}

export interface ConfedEntry {
  key: string;
  id: number;
  /** The compobj short name: UEFA, CCAF, AFC, CNBL, CAF, OFC, CRCT. */
  code: string;
  /** compobj long name when it has one ("European FA"). */
  longName: string;
  /** `TXT_CONFEDERATION_<n>` ("Europe"), or '' when there is no string. */
  region: string;
  /** Nations that exist in compobj, by name. */
  nations: NationEntry[];
  /** Nations of this confederation in nations.txt that compdata does not have yet, by name. */
  unbuilt: NationEntry[];
  competitions: CompRef[];
  preseason: CompRef[];
}

/** Selection key for the competitions that sit directly under the root. Not a compobj path (no short name starts with `~`). */
export const INTERNATIONAL = '~international';

export interface WorldVM {
  confeds: ConfedEntry[];
  /** Competitions directly under the root (World Cup, international friendlies). */
  international: CompRef[];
  objects: number;
}

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, 'en');

function childNodes(ctx: Ctx, node: CompNode): CompNode[] {
  return node.children.map((id) => ctx.model.nodes.get(id)).filter((n): n is CompNode => n !== undefined);
}

function nationLeagues(ctx: Ctx, nation: CompNode): { comp: CompNode; level: number; women: boolean }[] {
  return childNodes(ctx, nation)
    .filter((c) => c.level === LEVEL.COMP && compType(ctx, c) === 'LEAGUE')
    .map((comp) => {
      const league = ctx.leagues.get(compLeagueId(ctx, comp) ?? NaN);
      const women = setting(ctx.model, comp.id, 'is_women_competition') === 'true' || league?.women === true;
      // Tier 0 = "the database does not say": shown after the real tiers.
      return { comp, level: league && league.level > 0 ? league.level : 0, women };
    });
}

function nationEntry(ctx: Ctx, nation: CompNode): NationEntry {
  const comps = childNodes(ctx, nation).filter(isCompetition);
  const tiers = new Set(nationLeagues(ctx, nation).filter((l) => !l.women).map((l) => l.level));
  const id = toInt(setting(ctx.model, nation.id, 'nation_id'));
  return {
    key: nodePath(ctx.model, nation.id),
    name: nationName(ctx, nation),
    code: nation.short,
    nationId: Number.isNaN(id) ? null : id,
    inCompdata: true,
    competitions: comps.length,
    tiers: tiers.size,
    empty: comps.length === 0,
  };
}

export function worldView(ctx: Ctx): WorldVM {
  return cached(ctx, 'world', () => {
    const root = ctx.model.nodes.get(ctx.model.rootId);
    const top = root ? childNodes(ctx, root) : [];
    const builtNationIds = new Set<number>();
    for (const node of ctx.model.nodes.values()) {
      if (node.level !== LEVEL.NATION) continue;
      const id = toInt(setting(ctx.model, node.id, 'nation_id'));
      if (!Number.isNaN(id)) builtNationIds.add(id);
    }

    const confeds = top.filter((n) => n.level === LEVEL.CONFED).map((confed): ConfedEntry => {
      const kids = childNodes(ctx, confed);
      const dbConfed = confederationId(ctx, confed);
      const unbuilt: NationEntry[] = [];
      if (dbConfed !== null) {
        for (const nation of ctx.nations.values()) {
          if (nation.confederation !== dbConfed || builtNationIds.has(nation.id)) continue;
          unbuilt.push({
            key: `db:${nation.id}`,
            name: dbNationName(ctx, nation.id),
            code: nation.iso,
            nationId: nation.id,
            inCompdata: false,
            competitions: 0,
            tiers: 0,
            empty: true,
          });
        }
      }
      return {
        key: nodePath(ctx.model, confed.id),
        id: confed.id,
        code: confed.short,
        longName: confed.long.trim(),
        region: confederationRegion(ctx, confed),
        nations: kids.filter((n) => n.level === LEVEL.NATION).map((n) => nationEntry(ctx, n)).sort(byName),
        unbuilt: unbuilt.sort(byName),
        competitions: kids.filter((n) => n.level === LEVEL.COMP).map((n) => compRef(ctx, n)),
        preseason: kids.filter((n) => n.level === LEVEL.SPECIAL).map((n) => compRef(ctx, n)),
      };
    });

    return {
      confeds,
      international: top.filter(isCompetition).map((n) => compRef(ctx, n)),
      objects: ctx.model.nodes.size,
    };
  });
}

/** The nation the app opens on when nothing was chosen yet: the one with the most competitions. */
export function defaultNationKey(ctx: Ctx): string | null {
  let best: NationEntry | null = null;
  for (const confed of worldView(ctx).confeds) {
    for (const nation of confed.nations) if (!best || nation.competitions > best.competitions) best = nation;
  }
  return best?.key ?? null;
}

// ---------------------------------------------------------------------------
// one nation
// ---------------------------------------------------------------------------

export interface Dot {
  position: number;
  tone: Tone;
  /** Tooltip: "18th: Relegated to EFL Championship". */
  title: string;
}

export interface LeagueCard {
  comp: CompRef;
  leagueId: number | null;
  /** `league_type` in words ("Apertura"), or null. */
  leagueType: string | null;
  clubs: number;
  /** Distinct rounds of the table stage in schedule.txt. */
  matchdays: number;
  /** One row of dots per table group (two for two conferences). */
  groups: { title: string; dots: Dot[] }[];
  notes: string[];
  /** Play-off competitions this league forces (`schedule_forcecomp`). */
  playoffs: CompRef[];
}

export interface Tier {
  /** 1 = top flight. 0 = the database gives no tier. */
  level: number;
  leagues: LeagueCard[];
}

export interface TierLink {
  upper: number;
  lower: number;
  /** "3 relegated", or null when the upper league names no league below. */
  down: string | null;
  /** "2 promoted + play-off winner", or null. */
  up: string | null;
}

export interface CupCard {
  comp: CompRef;
  /** Who plays: "Tiers 1–4", "From Emirates FA Cup and Premier League". */
  who: string;
  /** "8 rounds · Round 1: tier 4 · Round 2: tier 3 · Round 3: tiers 1–2". */
  detail: string;
  /** One flag per men's tier of the nation, top tier first: does that tier enter? */
  tiers: boolean[];
}

export interface EuropePill {
  comp: CompRef;
  tone: Tone;
  /** How clubs of this nation get in. */
  from: string;
}

export interface NationVM {
  entry: NationEntry;
  confed: { key: string; code: string; region: string };
  iso: string;
  counts: { leagues: number; cups: number; playoffs: number; clubs: number };
  tiers: Tier[];
  links: TierLink[];
  women: Tier[];
  cups: CupCard[];
  europe: EuropePill[];
  /** Competitions that are neither league, cup, super cup nor play-off. */
  others: CompRef[];
}

/** The first league-table stage of a competition and the groups that hold its clubs. */
export function tableStage(ctx: Ctx, comp: CompNode): { stage: CompNode | null; groups: CompNode[] } {
  for (const stage of stagesOf(ctx, comp)) {
    if (stageKind(ctx, stage) !== 'league') continue;
    const groups = teamGroups(ctx, stage.id);
    if (groups.length > 0) return { stage, groups };
  }
  return { stage: null, groups: [] };
}

function forcedPlayoffs(ctx: Ctx, comp: CompNode): CompNode[] {
  const out: CompNode[] = [];
  for (const cell of settingsAll(ctx.model, comp.id, 'schedule_forcecomp')) {
    const target = ctx.model.nodes.get(toInt(cell));
    if (target && isCompetition(target) && !out.includes(target)) out.push(target);
  }
  return out;
}

function leagueCard(ctx: Ctx, comp: CompNode): LeagueCard & { zones: SlotZone[] } {
  const { stage, groups } = tableStage(ctx, comp);
  const zones = groups.flatMap((g) => groupZones(ctx, g));
  const notes: string[] = [];
  const playoffPlaces = groups.length > 0 ? positionsOf(groupZones(ctx, groups[0]!), 'promotion-playoff') : [];
  if (playoffPlaces.length > 0) notes.push(`Play-off: ${ordinalRanges(playoffPlaces)}`);
  const relegationPlayoff = groups.length > 0 ? positionsOf(groupZones(ctx, groups[0]!), 'relegation-playoff') : [];
  if (relegationPlayoff.length > 0) notes.push(`Relegation play-off: ${ordinalRanges(relegationPlayoff)}`);
  // The one European fact compdata keeps on a league: a count of places for the UECL, not which place.
  const uecl = teamGroups(ctx, comp.id).reduce((n, g) => n + ueclPlaces(ctx, g), 0);
  if (uecl > 0) notes.push(`UECL: ${plural(uecl, 'place')}`);

  if (stage) {
    const stages = stagesOf(ctx, comp);
    const later = stages.slice(stages.indexOf(stage) + 1);
    const split = later.filter((s) => stageKind(ctx, s) === 'league').flatMap((s) => teamGroups(ctx, s.id));
    if (split.length > 0) {
      notes.push(split.length <= 3 ? `Then splits: ${split.map((g) => groupTitle(ctx, g)).join(', ')}` : `Then ${split.length} more groups`);
    }
    const knockout = later.filter((s) => stageKind(ctx, s) === 'knockout').length;
    if (knockout > 0) notes.push(`${plural(knockout, 'knockout round')} follow`);
  }

  const type = setting(ctx.model, comp.id, 'league_type');
  return {
    comp: compRef(ctx, comp),
    leagueId: compLeagueId(ctx, comp),
    leagueType: type === undefined ? null : humanizeConstant(type),
    clubs: groups.reduce((n, g) => n + slotCount(ctx.model, g.id), 0),
    matchdays: stage ? stageSchedule(ctx, stage).rounds : 0,
    groups: groups.map((g) => ({
      title: groups.length > 1 ? groupTitle(ctx, g) : '',
      dots: groupZones(ctx, g).map((z) => ({ position: z.position, tone: zoneTone(z), title: slotTitle(ctx, comp, z) })),
    })),
    notes,
    playoffs: forcedPlayoffs(ctx, comp).map((c) => compRef(ctx, c)),
    zones,
  };
}

function toTiers(cards: { level: number; card: LeagueCard }[]): Tier[] {
  const levels = [...new Set(cards.map((c) => c.level))].sort((a, b) => (a === 0 ? Infinity : a) - (b === 0 ? Infinity : b));
  return levels.map((level) => ({ level, leagues: cards.filter((c) => c.level === level).map((c) => c.card) }));
}

const count = (zones: readonly SlotZone[], kind: SlotZone['kind']): number => zones.filter((z) => z.kind === kind).length;

/** Promotion places handed out inside a league's play-off competitions (`info_slot_promo` on their groups). */
function playoffWinners(ctx: Ctx, league: CompNode): number {
  let winners = 0;
  for (const playoff of forcedPlayoffs(ctx, league)) {
    if (compType(ctx, playoff) !== 'PLAYOFF') continue;
    for (const group of teamGroups(ctx, playoff.id)) winners += count(groupZones(ctx, group), 'promotion');
  }
  return winners;
}

function tierLinks(ctx: Ctx, tiers: Tier[], zonesOf: Map<number, SlotZone[]>): TierLink[] {
  const links: TierLink[] = [];
  for (let i = 0; i + 1 < tiers.length; i++) {
    const upper = tiers[i]!;
    const lower = tiers[i + 1]!;
    if (upper.level === 0 || lower.level === 0) continue;
    const lowerIds = new Set(lower.leagues.map((l) => l.leagueId));
    const upperIds = new Set(upper.leagues.map((l) => l.leagueId));

    let relegated = 0;
    let relegationPlayoff = 0;
    let downLinked = false;
    for (const league of upper.leagues) {
      const below = toInt(setting(ctx.model, league.comp.id, 'info_league_releg'));
      if (!lowerIds.has(below)) continue;
      downLinked = true;
      const zones = zonesOf.get(league.comp.id) ?? [];
      relegated += count(zones, 'relegation');
      relegationPlayoff += count(zones, 'relegation-playoff');
    }

    let promoted = 0;
    let playoffPlaces = 0;
    let winners = 0;
    let upLinked = false;
    for (const league of lower.leagues) {
      const above = toInt(setting(ctx.model, league.comp.id, 'info_league_promo'));
      if (!upperIds.has(above)) continue;
      upLinked = true;
      const zones = zonesOf.get(league.comp.id) ?? [];
      promoted += count(zones, 'promotion');
      playoffPlaces += count(zones, 'promotion-playoff');
      const node = ctx.model.nodes.get(league.comp.id);
      if (node) winners += playoffWinners(ctx, node);
    }

    let down: string | null = null;
    if (downLinked) {
      down = `${relegated} relegated`;
      if (relegationPlayoff > 0) down += ` + ${relegationPlayoff} in a play-off`;
    }
    let up: string | null = null;
    if (upLinked) {
      up = `${promoted} promoted`;
      if (playoffPlaces > 0) {
        // A play-off against the club from the tier above decides nothing in advance; a play-off among
        // the lower league's own clubs always sends its winner up.
        if (relegationPlayoff > 0 || winners === 0) up += ` + ${playoffPlaces} in a play-off`;
        else up += winners === 1 ? ' + play-off winner' : ` + ${winners} play-off winners`;
      }
    }
    if (down !== null || up !== null) links.push({ upper: upper.level, lower: lower.level, down, up });
  }
  return links;
}

/** The first round a group's teams actually play in: follow advancement through draw and setup stages. */
export function entryRound(ctx: Ctx, group: CompNode): CompNode | null {
  const idx = indexes(ctx.model);
  let frontier = [group.id];
  const seen = new Set<number>(frontier);
  for (let depth = 0; depth < 12 && frontier.length > 0; depth++) {
    const playing = frontier
      .map((id) => stageOf(ctx, id))
      .filter((s): s is CompNode => s !== null && stageKind(ctx, s) !== 'setup');
    if (playing.length > 0) return playing.reduce((a, b) => (a.id <= b.id ? a : b));
    const next: number[] = [];
    for (const id of frontier) {
      for (const row of idx.advFrom.get(id) ?? []) {
        const to = toInt(row[2]);
        if (!Number.isNaN(to) && !seen.has(to)) {
          seen.add(to);
          next.push(to);
        }
      }
    }
    frontier = next;
  }
  return null;
}

function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function cupCard(ctx: Ctx, cup: CompNode, nationId: number | null, tierLevels: readonly number[]): CupCard {
  const idx = indexes(ctx.model);
  const entered = new Set<number>();
  const byRound = new Map<number, { round: CompNode; tiers: number[] }>();
  const otherLeagues: string[] = [];
  const tables: string[] = [];
  let namedClubs = 0;

  for (const row of idx.tasks.get(cup.id) ?? []) {
    const action = row[TASK_COL.action] ?? '';
    const spec = TASKS[action];
    if (!spec || !action.startsWith('Fill')) continue;
    if (action === 'FillWithTeam') namedClubs++;
    for (const col of spec.refParams) {
      const source = compOf(ctx.model, toInt(row[col]));
      if (source && source.id !== cup.id && !tables.includes(compName(ctx, source))) tables.push(compName(ctx, source));
    }
    // The backup league of a comp-table fill is not an entrant in its own right.
    if (spec.refParams.length > 0) continue;
    for (const col of spec.leagueParams) {
      const leagueId = toInt(row[col]);
      const league = ctx.leagues.get(leagueId);
      if (league && league.countryId === nationId && league.level > 0 && !league.women) {
        entered.add(league.level);
        const target = ctx.model.nodes.get(toInt(row[TASK_COL.target]));
        const round = target ? entryRound(ctx, target) : null;
        if (round) {
          const slot = byRound.get(round.id) ?? { round, tiers: [] };
          if (!slot.tiers.includes(league.level)) slot.tiers.push(league.level);
          byRound.set(round.id, slot);
        }
      } else if (!Number.isNaN(leagueId) && !otherLeagues.includes(leagueLabel(ctx, leagueId))) {
        otherLeagues.push(leagueLabel(ctx, leagueId));
      }
    }
  }

  const parts: string[] = [];
  if (entered.size > 0) parts.push(`${entered.size === 1 ? 'Tier' : 'Tiers'} ${numberRanges([...entered])}`);
  if (otherLeagues.length > 0) parts.push(joinWords(otherLeagues));
  // For a cup that leagues enter, a comp-table fill only seeds a pot; it is not who plays.
  if (tables.length > 0 && entered.size === 0 && otherLeagues.length === 0) parts.push(`From ${joinWords(tables)}`);
  if (namedClubs > 0) parts.push(plural(namedClubs, 'named club'));

  const rounds = stagesOf(ctx, cup).filter((s) => stageKind(ctx, s) !== 'setup').length;
  const detail: string[] = [plural(rounds, 'round')];
  const entries = [...byRound.values()].sort((a, b) => a.round.id - b.round.id);
  if (entries.length > 1) {
    for (const e of entries) detail.push(`${objectName(ctx, e.round) || e.round.short}: ${e.tiers.length === 1 ? 'tier' : 'tiers'} ${numberRanges(e.tiers)}`);
  }

  return {
    comp: compRef(ctx, cup),
    who: parts.join(' · '),
    detail: detail.join(' · '),
    tiers: tierLevels.map((level) => entered.has(level)),
  };
}

/** The continental competitions clubs of this nation can reach, with how. */
function europe(ctx: Ctx, nation: CompNode, confed: CompNode, nationId: number | null): EuropePill[] {
  const idx = indexes(ctx.model);
  const pills: EuropePill[] = [];
  // Colours go by the order the confederation's men's cups appear in compobj: in stock that is
  // Champions League, Europa League, Conference League, matching the design's blue, orange, green.
  const cups = childNodes(ctx, confed).filter((c) => c.level === LEVEL.COMP && compType(ctx, c) === 'CUP' && setting(ctx.model, c.id, 'is_women_competition') !== 'true');
  const TONES: readonly Tone[] = ['continental-1', 'continental-2', 'continental-3'];

  for (const comp of childNodes(ctx, confed)) {
    if (comp.level !== LEVEL.COMP) continue;
    const women = setting(ctx.model, comp.id, 'is_women_competition') === 'true';
    const sources: string[] = [];
    let byCoefficient = false;
    let special = 0;
    for (const row of idx.tasks.get(comp.id) ?? []) {
      const action = row[TASK_COL.action] ?? '';
      const spec = TASKS[action];
      if (!spec || !action.startsWith('Fill')) continue;
      if (action === 'FillFromTopCoefficientCountry' || action === 'FillFromTopYear5CoefficientCountry') byCoefficient = true;
      if (action === 'FillFromSpecialTeamsWithNation' && nationId !== null && toInt(row[TASK_COL.p2]) === nationId) special++;
      for (const col of spec.refParams) {
        const source = compOf(ctx.model, toInt(row[col]));
        if (source && source.parent === nation.id && !sources.includes(compName(ctx, source))) sources.push(compName(ctx, source));
      }
      if (spec.refParams.length > 0) continue;
      for (const col of spec.leagueParams) {
        const league = ctx.leagues.get(toInt(row[col]));
        if (league && league.countryId === nationId && !sources.includes(leagueLabel(ctx, league.id))) sources.push(leagueLabel(ctx, league.id));
      }
    }
    const parts: string[] = [];
    // Which rank a country holds is not in compdata, so the number of league places cannot be stated.
    if (byCoefficient && !women) parts.push('league places by country coefficient rank');
    parts.push(...sources);
    if (special > 0) parts.push(plural(special, 'special team'));
    if (parts.length === 0) continue;
    const cupIndex = cups.indexOf(comp);
    pills.push({
      comp: compRef(ctx, comp),
      tone: cupIndex >= 0 ? (TONES[cupIndex] ?? 'neutral') : 'neutral',
      from: parts.join(' + '),
    });
  }
  return pills;
}

function findConfed(ctx: Ctx, nationId: number): CompNode | null {
  const nation = ctx.nations.get(nationId);
  if (!nation) return null;
  const root = ctx.model.nodes.get(ctx.model.rootId);
  for (const confed of root ? childNodes(ctx, root) : []) {
    if (confed.level === LEVEL.CONFED && confederationId(ctx, confed) === nation.confederation) return confed;
  }
  return null;
}

/** A nation by its selection key (`UEFA/ENGL` or `db:111`), or null when the key points at nothing. */
export function nationView(ctx: Ctx, key: string): NationVM | null {
  return cached(ctx, `nation:${key}`, () => {
    if (key.startsWith('db:')) {
      const id = toInt(key.slice(3));
      const row = ctx.nations.get(id);
      if (!row) return null;
      const confed = findConfed(ctx, id);
      return {
        entry: { key, name: dbNationName(ctx, id), code: row.iso, nationId: id, inCompdata: false, competitions: 0, tiers: 0, empty: true },
        confed: confed
          ? { key: nodePath(ctx.model, confed.id), code: confed.short, region: confederationRegion(ctx, confed) }
          : { key: '', code: '', region: '' },
        iso: row.iso,
        counts: { leagues: 0, cups: 0, playoffs: 0, clubs: 0 },
        tiers: [], links: [], women: [], cups: [], europe: [], others: [],
      };
    }

    const id = resolvePath(ctx.model, key);
    const nation = id === undefined ? undefined : ctx.model.nodes.get(id);
    if (!nation || nation.level !== LEVEL.NATION) return null;
    const confed = ctx.model.nodes.get(nation.parent);
    const entry = nationEntry(ctx, nation);
    const comps = childNodes(ctx, nation).filter(isCompetition);

    const leagues = nationLeagues(ctx, nation).map((l) => ({ ...l, full: leagueCard(ctx, l.comp) }));
    const zonesOf = new Map(leagues.map((l) => [l.comp.id, l.full.zones]));
    const strip = (l: (typeof leagues)[number]): { level: number; card: LeagueCard } => {
      const { zones: _zones, ...card } = l.full;
      return { level: l.level, card };
    };
    const tiers = toTiers(leagues.filter((l) => !l.women).map(strip));
    const women = toTiers(leagues.filter((l) => l.women).map(strip));
    const tierLevels = tiers.map((t) => t.level).filter((level) => level > 0);

    const leagueIds = new Set(leagues.map((l) => l.full.leagueId).filter((n): n is number => n !== null));
    let clubs = 0;
    for (const leagueId of leagueIds) clubs += ctx.links.get(leagueId)?.length ?? 0;

    const cups = comps.filter((c) => compType(ctx, c) === 'CUP' || compType(ctx, c) === 'SUPERCUP');
    const playoffs = comps.filter((c) => compType(ctx, c) === 'PLAYOFF');
    const known = new Set(['LEAGUE', 'CUP', 'SUPERCUP', 'PLAYOFF']);

    return {
      entry,
      confed: confed
        ? { key: nodePath(ctx.model, confed.id), code: confed.short, region: confed.level === LEVEL.CONFED ? confederationRegion(ctx, confed) : '' }
        : { key: '', code: '', region: '' },
      iso: ctx.nations.get(entry.nationId ?? NaN)?.iso ?? '',
      counts: { leagues: leagues.length, cups: cups.length, playoffs: playoffs.length, clubs },
      tiers,
      links: tierLinks(ctx, tiers, zonesOf),
      women,
      cups: cups.map((c) => cupCard(ctx, c, entry.nationId, tierLevels)),
      europe: confed && confed.level === LEVEL.CONFED ? europe(ctx, nation, confed, entry.nationId) : [],
      others: comps.filter((c) => !known.has(compType(ctx, c))).map((c) => compRef(ctx, c)),
    };
  });
}

/** A confederation by its key (`UEFA`). */
export function confedView(ctx: Ctx, key: string): ConfedEntry | null {
  return worldView(ctx).confeds.find((c) => c.key === key) ?? null;
}
