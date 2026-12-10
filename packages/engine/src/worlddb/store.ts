/**
 * `data/world.db` on disk. Node only (SQLite comes with Node): the pure engine and the
 * app's screens never import this file. The app gets the world as JSON from its own dev
 * server, which calls into here.
 *
 * The scraper (Python, `tools/scraper`) makes the file and writes everything about the
 * real world. This side reads it, and writes only what is about the game: which nation a
 * country is, which club of the game a real club is, and the review list.
 *
 * The tables are defined once, in `tools/scraper/compforge_scraper/schema.sql`. A test
 * builds a database from that file and runs every statement of this one against it.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Db } from '../db.ts';
import { fcIndex } from './fc.ts';
import { matchWorld, type MatchRun } from './match.ts';
import type {
  ClubMatch, MatchCandidate, MatchStatus, WorldClub, WorldClubCrest, WorldCompetition, WorldCountry, WorldCrest, WorldData, WorldFormat, WorldKind, WorldNationalPlayer,
  WorldNationalTeam, WorldPlayer, WorldPosition, WorldSeason, WorldSnapshot, WorldTable,
} from './types.ts';

/**
 * `PRAGMA user_version` of a world.db as the scraper makes it now: its `SCHEMA_VERSION`.
 * Version 2 added the squads (`squad_players`), version 3 a club's kit maker and sponsor,
 * version 4 a club's crest (`club_assets`), version 5 the men's national teams
 * (`national_teams`, `national_squads`, `national_assets`).
 */
export const WORLD_SCHEMA_VERSION = 5;
/**
 * The oldest version this code still reads. A file of version 2 says nothing about kit makers
 * and sponsors, nor one of version 2 or 3 about crests, nor one older than 5 about national
 * teams, and each is read as that: it does not have to be brought up to date first.
 */
export const WORLD_SCHEMA_OLDEST = 2;

/** Something about the file that the person at the keyboard can put right. */
export class WorldDbError extends Error {}

type Row = Record<string, string | number | null>;

function open(file: string, readOnly: boolean): DatabaseSync {
  // CompForge's screens start every reading on a button (Samer, 9 Dec 2026): what to press is said, not a command.
  if (!existsSync(file)) {
    throw new WorldDbError(`${file} is not there yet: nothing has been read from the real world into it. CompForge reads it on its screens: a country with "Read a country" on the Import screen, the men's national teams on the National teams screen.`);
  }
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly });
  } catch (e) {
    throw new WorldDbError(`${file} could not be opened: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (version < WORLD_SCHEMA_OLDEST || version > WORLD_SCHEMA_VERSION) {
      // The scraper brings an older file up to date whenever it opens it, and loses nothing doing so.
      const how = version > 0 && version < WORLD_SCHEMA_OLDEST ? '. Any reading of the scraper brings it up to date first: "Read the men\'s national teams" on the National teams screen, or "Read a country" on the Import screen' : '';
      throw new WorldDbError(`${file} is version ${version} of the world database, and this CompForge reads version ${WORLD_SCHEMA_VERSION}${how}`);
    }
    db.exec('PRAGMA foreign_keys = ON');
    return db;
  } catch (e) {
    db.close();
    if (e instanceof WorldDbError) throw e;
    throw new WorldDbError(`${file} is not a world database: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function using<T>(file: string, readOnly: boolean, work: (db: DatabaseSync) => T): T {
  const db = open(file, readOnly);
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = work();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const all = (db: DatabaseSync, sql: string, ...params: (string | number | null)[]): Row[] => db.prepare(sql).all(...params) as Row[];
const hasTable = (db: DatabaseSync, name: string): boolean => all(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", name).length > 0;
const text = (v: string | number | null | undefined): string | null => (v === null || v === undefined ? null : String(v));
const num = (v: string | number | null | undefined): number | null => (typeof v === 'number' ? v : null);

function parseFormat(json: string): WorldFormat | null {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as WorldFormat) : null;
  } catch {
    return null;
  }
}

function read(db: DatabaseSync): WorldData {
  const countries: WorldCountry[] = all(db, 'SELECT country_id, name, iso2, confederation, fc_nation_id, source FROM countries ORDER BY name, country_id').map((r) => ({
    id: String(r.country_id), name: String(r.name), iso2: text(r.iso2), confederation: text(r.confederation), fcNationId: num(r.fc_nation_id), source: String(r.source),
  }));

  // Seasons: every (competition, season) the scraper wrote anything about.
  const seasons = new Map<string, Map<number, WorldSeason>>();
  const seasonOf = (competition: string, season: number): WorldSeason => {
    let ofComp = seasons.get(competition);
    if (!ofComp) seasons.set(competition, (ofComp = new Map()));
    let s = ofComp.get(season);
    if (!s) ofComp.set(season, (s = { season, label: String(season), finished: false, retrieved: null, format: null, clubs: [], tables: [] }));
    return s;
  };
  const labels = new Map(all(db, 'SELECT season_id, label FROM seasons').map((r) => [Number(r.season_id), String(r.label)]));
  for (const r of all(db, 'SELECT competition_id, season_id, finished, retrieved FROM season_state')) {
    const s = seasonOf(String(r.competition_id), Number(r.season_id));
    s.finished = r.finished === 1;
    s.retrieved = text(r.retrieved);
  }
  for (const r of all(db, 'SELECT competition_id, season_id, club_id FROM club_competition ORDER BY competition_id, season_id, listed, club_id')) {
    seasonOf(String(r.competition_id), Number(r.season_id)).clubs.push(String(r.club_id));
  }
  for (const r of all(db, 'SELECT competition_id, season_id, format FROM formats')) {
    seasonOf(String(r.competition_id), Number(r.season_id)).format = parseFormat(String(r.format));
  }
  const standings = all(db, `SELECT competition_id, season_id, stage, position, club_id, played, won, drawn, lost, goals_for, goals_against, points, note
    FROM standings ORDER BY competition_id, season_id, stage, position`);
  for (const r of standings) {
    const s = seasonOf(String(r.competition_id), Number(r.season_id));
    const stage = String(r.stage);
    let table: WorldTable | undefined = s.tables.find((t) => t.stage === stage);
    if (!table) s.tables.push((table = { stage, rows: [] }));
    table.rows.push({
      position: Number(r.position), clubId: String(r.club_id), played: num(r.played), won: num(r.won), drawn: num(r.drawn), lost: num(r.lost),
      goalsFor: num(r.goals_for), goalsAgainst: num(r.goals_against), points: num(r.points), note: text(r.note),
    });
  }
  for (const ofComp of seasons.values()) for (const s of ofComp.values()) s.label = labels.get(s.season) ?? s.label;

  // Competitions: a country's men's leagues from the top down, then its cups, then the women's.
  const competitions: WorldCompetition[] = all(db, `SELECT competition_id, country_id, name, short_name, kind, tier, women, source, source_url FROM competitions
    ORDER BY country_id, women, CASE kind WHEN 'league' THEN 0 WHEN 'playoff' THEN 1 WHEN 'cup' THEN 2 WHEN 'supercup' THEN 3 ELSE 4 END, tier, name, competition_id`).map((r) => ({
    id: String(r.competition_id), countryId: text(r.country_id), name: String(r.name), shortName: text(r.short_name), kind: String(r.kind) as WorldKind,
    tier: num(r.tier), women: r.women === 1, source: String(r.source), url: text(r.source_url),
    seasons: [...(seasons.get(String(r.competition_id))?.values() ?? [])].sort((a, b) => b.season - a.season),
  }));

  const matches = new Map<string, ClubMatch>(all(db, 'SELECT club_id, fc_team_id, status, score, why FROM fc_team_map').map((r) => [
    String(r.club_id), { status: String(r.status) as MatchStatus, teamId: num(r.fc_team_id), score: num(r.score), why: text(r.why) },
  ]));
  const candidates = new Map<string, MatchCandidate[]>();
  for (const r of all(db, 'SELECT club_id, fc_team_id, score, why FROM fc_team_candidates ORDER BY club_id, rank')) {
    const list = candidates.get(String(r.club_id)) ?? [];
    list.push({ teamId: Number(r.fc_team_id), score: Number(r.score), why: text(r.why) ?? '' });
    candidates.set(String(r.club_id), list);
  }
  const squads = new Map<string, WorldPlayer[]>();
  for (const r of all(db, 'SELECT club_id, name, number, position, nation, source_id FROM squad_players ORDER BY club_id, listed')) {
    const list = squads.get(String(r.club_id)) ?? [];
    list.push({ name: String(r.name), number: num(r.number), position: text(r.position) as WorldPosition | null, nation: text(r.nation), sourceId: text(r.source_id) });
    squads.set(String(r.club_id), list);
  }
  // A file of version 2 has no kit maker and no sponsor: it says nothing about them.
  const columns = new Set(all(db, 'PRAGMA table_info(clubs)').map((r) => String(r.name)));
  const kit = columns.has('kit_maker') && columns.has('sponsor') ? 'kit_maker, sponsor' : 'NULL AS kit_maker, NULL AS sponsor';
  const clubs: WorldClub[] = all(db, `SELECT club_id, country_id, name, official_name, short_name, city, stadium, stadium_capacity, founded, color1, color2, color3, ${kit}, source, source_url
    FROM clubs ORDER BY name, club_id`).map((r) => ({
    id: String(r.club_id), countryId: text(r.country_id), name: String(r.name), officialName: text(r.official_name), shortName: text(r.short_name),
    city: text(r.city), stadium: text(r.stadium), capacity: num(r.stadium_capacity), founded: num(r.founded),
    colors: [r.color1, r.color2, r.color3].flatMap((c) => (typeof c === 'string' && c !== '' ? [c] : [])),
    kitMaker: text(r.kit_maker), sponsor: text(r.sponsor),
    source: String(r.source), url: text(r.source_url), squad: squads.get(String(r.club_id)) ?? [],
    match: matches.get(String(r.club_id)) ?? null, candidates: candidates.get(String(r.club_id)) ?? [],
  }));
  // A file older than version 5 has no national teams: it says nothing about them.
  if (!hasTable(db, 'national_teams')) return { countries, competitions, clubs };
  return { countries, competitions, clubs, nationalTeams: readNational(db) };
}

function readNational(db: DatabaseSync): WorldNationalTeam[] {
  const squads = new Map<string, WorldNationalPlayer[]>();
  for (const r of all(db, `SELECT team_id, called, name, number, position, born, caps, goals, club, club_article, source_id
    FROM national_squads ORDER BY team_id, listed`)) {
    const list = squads.get(String(r.team_id)) ?? [];
    list.push({
      called: r.called === 'recent' ? 'recent' : 'current', name: String(r.name), number: num(r.number), position: text(r.position) as WorldPosition | null,
      born: text(r.born), caps: num(r.caps), goals: num(r.goals), club: text(r.club), clubArticle: text(r.club_article), sourceId: text(r.source_id),
    });
    squads.set(String(r.team_id), list);
  }
  // The rank, the captain and the colours came a little after the table itself: a file without them says nothing about them.
  const columns = new Set(all(db, 'PRAGMA table_info(national_teams)').map((r) => String(r.name)));
  const later = ['fifa_rank', 'captain', 'color1', 'color2', 'color3'].map((c) => (columns.has(c) ? c : `NULL AS ${c}`)).join(', ');
  return all(db, `SELECT team_id, country_id, name, fifa_code, confederation, zone, source_url, ${later} FROM national_teams ORDER BY name, team_id`).map((r) => ({
    id: String(r.team_id), countryId: String(r.country_id), name: String(r.name), fifaCode: text(r.fifa_code), confederation: text(r.confederation),
    zone: text(r.zone), url: text(r.source_url), fifaRank: num(r.fifa_rank), captain: text(r.captain),
    colors: [r.color1, r.color2, r.color3].map(text).filter((c): c is string => c !== null),
    squad: squads.get(String(r.team_id)) ?? [],
  }));
}

/** Everything in the file, as plain data. Nothing is written. */
export function readWorld(file: string): WorldData {
  return using(file, true, read);
}

// -- snapshots ---------------------------------------------------------------------

/** The folder next to a world database that holds its snapshots (the scraper's snapshot.py). */
export const SNAPSHOT_FOLDER = 'snapshots';
const SNAPSHOT_ID = /^\d{8}T\d{6}Z-[0-9a-f]{8}$/;

/** Whether a text can be the id of a snapshot. Anything else is never made into a path. */
export function isSnapshotId(id: string): boolean {
  return SNAPSHOT_ID.test(id);
}

/** The file a snapshot of a world database is kept in. */
export function snapshotFile(file: string, id: string): string {
  if (!isSnapshotId(id)) throw new WorldDbError(`"${id}" is not the id of a snapshot`);
  return path.join(path.dirname(file), SNAPSHOT_FOLDER, `${id}.db`);
}

function metaOf(db: DatabaseSync): Map<string, string> {
  try {
    return new Map(all(db, "SELECT key, value FROM meta WHERE key LIKE 'snapshot%'").map((r) => [String(r.key), String(r.value)]));
  } catch {
    return new Map();
  }
}

export interface WorldSnapshots {
  /** The snapshot the world database is equal to, by its own word; null when it names none, or one that is gone. */
  current: string | null;
  /** The snapshots that are kept, the oldest first. */
  kept: WorldSnapshot[];
}

/**
 * The snapshots next to a world database, and which of them it is equal to. Nothing is written.
 * A file in the folder that is not a snapshot (another name, not a database, a copy that says it
 * is another snapshot) is passed over.
 */
export function worldSnapshots(file: string): WorldSnapshots {
  const folder = path.join(path.dirname(file), SNAPSHOT_FOLDER);
  const kept: WorldSnapshot[] = [];
  if (existsSync(folder)) {
    for (const name of readdirSync(folder).sort()) {
      const id = name.endsWith('.db') ? name.slice(0, -3) : '';
      if (!isSnapshotId(id)) continue;
      try {
        const said = using(path.join(folder, name), true, metaOf);
        if (said.get('snapshot') === id) kept.push({ id, taken: said.get('snapshot.taken') ?? '', what: said.get('snapshot.what') ?? '' });
      } catch (e) {
        if (!(e instanceof WorldDbError)) throw e;
      }
    }
  }
  let current: string | null = null;
  if (existsSync(file)) {
    const named = using(file, true, metaOf).get('snapshot');
    if (named !== undefined && kept.some((s) => s.id === named)) current = named;
  }
  return { current, kept };
}

/**
 * The world as a snapshot has it. A snapshot holds the real world and nothing of the game: no
 * club in it is looked up, and a country's nation is as it was when the snapshot was taken.
 */
export function readSnapshot(file: string, id: string): WorldData {
  const kept = snapshotFile(file, id);
  if (!existsSync(kept)) throw new WorldDbError(`Snapshot ${id} is not there any more (${kept}).`);
  return readWorld(kept);
}

const sameMatch = (a: ClubMatch | null, b: ClubMatch): boolean =>
  a !== null && a.status === b.status && a.teamId === b.teamId && a.score === b.score && a.why === b.why;
const sameCandidates = (a: readonly MatchCandidate[], b: readonly MatchCandidate[]): boolean =>
  a.length === b.length && a.every((x, i) => x.teamId === b[i]!.teamId && x.score === b[i]!.score && x.why === b[i]!.why);

export interface SaveResult {
  /** Clubs whose row or review list was written; 0 when the file already said the same. */
  clubs: number;
  /** Countries that got their nation of the game. */
  countries: number;
}

/**
 * Write a matcher run. What was decided by hand stays as it is, and a country keeps the
 * nation it already has. A club whose rows already say the same is not touched, so running
 * the matcher again on the same game leaves the file alone.
 */
export function saveMatches(file: string, run: MatchRun): SaveResult {
  return using(file, false, (db) => inTransaction(db, () => {
    const before = read(db);
    const clubBefore = new Map(before.clubs.map((c) => [c.id, c]));
    const countryBefore = new Map(before.countries.map((c) => [c.id, c]));
    const result: SaveResult = { clubs: 0, countries: 0 };

    const setNation = db.prepare('UPDATE countries SET fc_nation_id = ? WHERE country_id = ? AND fc_nation_id IS NULL');
    for (const { countryId, nationId } of run.nations) {
      const country = countryBefore.get(countryId);
      if (nationId === null || country === undefined || country.fcNationId !== null) continue;
      setNation.run(nationId, countryId);
      result.countries++;
    }

    const setMatch = db.prepare(`INSERT INTO fc_team_map (club_id, fc_team_id, status, score, why) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (club_id) DO UPDATE SET fc_team_id = excluded.fc_team_id, status = excluded.status, score = excluded.score, why = excluded.why`);
    const clearCandidates = db.prepare('DELETE FROM fc_team_candidates WHERE club_id = ?');
    const addCandidate = db.prepare('INSERT INTO fc_team_candidates (club_id, rank, fc_team_id, score, why) VALUES (?, ?, ?, ?, ?)');
    for (const r of run.clubs) {
      const club = clubBefore.get(r.clubId);
      if (club === undefined) continue;
      let wrote = false;
      const decidedByHand = club.match !== null && (club.match.status === 'confirmed' || club.match.status === 'rejected');
      if (!decidedByHand && !sameMatch(club.match, r.match)) {
        setMatch.run(r.clubId, r.match.teamId, r.match.status, r.match.score, r.match.why);
        wrote = true;
      }
      if (!sameCandidates(club.candidates, r.candidates)) {
        clearCandidates.run(r.clubId);
        r.candidates.forEach((c, i) => addCandidate.run(r.clubId, i + 1, c.teamId, c.score, c.why));
        wrote = true;
      }
      if (wrote) result.clubs++;
    }
    return result;
  }));
}

/**
 * Samer's word on one club: a team id says "it is this club of the game", null says "it is
 * not in the game", and 'auto' takes the decision back, so the next matcher run decides.
 */
export function decideClub(file: string, clubId: string, decision: number | null | 'auto'): void {
  using(file, false, (db) => inTransaction(db, () => {
    if (all(db, 'SELECT 1 AS found FROM clubs WHERE club_id = ?', clubId).length === 0) throw new WorldDbError(`no club ${clubId} in ${file}`);
    if (decision === 'auto') {
      db.prepare('DELETE FROM fc_team_map WHERE club_id = ?').run(clubId);
      return;
    }
    if (decision !== null && (!Number.isInteger(decision) || decision <= 0)) throw new WorldDbError(`"${decision}" is not a team id`);
    db.prepare(`INSERT INTO fc_team_map (club_id, fc_team_id, status, score, why) VALUES (?, ?, ?, NULL, NULL)
      ON CONFLICT (club_id) DO UPDATE SET fc_team_id = excluded.fc_team_id, status = excluded.status, score = NULL, why = NULL`)
      .run(clubId, decision, decision === null ? 'rejected' : 'confirmed');
  }));
}

/**
 * Look every club of the file up in the game's tables, write what was found, and hand back
 * the world as the file now has it. Safe to call on every read: it writes only what changed.
 */
export function matchWorldFile(file: string, db: Db): { world: WorldData; saved: SaveResult } {
  const saved = saveMatches(file, matchWorld(readWorld(file), fcIndex(db)));
  return { world: readWorld(file), saved };
}

// -- crests ------------------------------------------------------------------------

/** The folder next to a world database that holds the crests the scraper read (its crests.py). */
export const CRESTS_FOLDER = 'crests';
/** How the scraper names a crest's file: the club, then the start of the picture's fingerprint. */
const CREST_FILE = /^crests\/[A-Za-z0-9_]+-[0-9a-f]{12}\.(png|jpg)$/;

function crestOf(r: Row): WorldCrest {
  return {
    file: text(r.crest_png), source: text(r.source), page: text(r.file_page), width: num(r.width), height: num(r.height),
    seeThrough: r.see_through === null || r.see_through === undefined ? null : r.see_through === 1, sha256: text(r.sha256), fetched: text(r.fetched),
    note: text(r.note), approved: r.approved === 1,
  };
}

const CREST_COLUMNS = 'crest_png, source, approved, file_page, width, height, see_through, sha256, fetched, note';

/**
 * Every club of the file with its crest, by name: null where nobody has looked for one yet. A file
 * older than version 4 has no crests and is read as that. Nothing is written.
 */
export function readCrests(file: string): WorldClubCrest[] {
  return using(file, true, (db) => {
    const crests = new Map<string, WorldCrest>(
      hasTable(db, 'club_assets') ? all(db, `SELECT club_id, ${CREST_COLUMNS} FROM club_assets`).map((r) => [String(r.club_id), crestOf(r)]) : [],
    );
    return all(db, 'SELECT club_id, name, country_id FROM clubs ORDER BY name, club_id').map((r) => ({
      club: String(r.club_id), name: String(r.name), country: text(r.country_id), crest: crests.get(String(r.club_id)) ?? null,
    }));
  });
}

/** One club's crest, or null when the file has none for it. */
export function readCrest(file: string, clubId: string): WorldCrest | null {
  return using(file, true, (db) => {
    if (!hasTable(db, 'club_assets')) return null;
    const row = all(db, `SELECT ${CREST_COLUMNS} FROM club_assets WHERE club_id = ?`, clubId)[0];
    return row === undefined ? null : crestOf(row);
  });
}

/**
 * The file of a crest's picture on disk, next to the database. Only a path the scraper writes is
 * made into one (`crests/<club>-<fingerprint>.png`, or `.jpg` for a national team's badge that is a
 * JPEG photo, whose white the Kits screen clears): anything else in the column is refused.
 */
export function crestPath(file: string, crest: Pick<WorldCrest, 'file'>): string {
  if (crest.file === null || !CREST_FILE.test(crest.file)) throw new WorldDbError(`"${crest.file}" is not where the scraper keeps a crest`);
  return path.join(path.dirname(file), ...crest.file.split('/'));
}

/** The bytes of a crest's picture, checked against the fingerprint the database has for it. */
export function readCrestPicture(file: string, crest: WorldCrest): Buffer {
  const where = crestPath(file, crest);
  if (!existsSync(where)) throw new WorldDbError(`The picture of this crest is not there any more (${where}). Read the crests of its country again: "Read the crests" on the Kits screen.`);
  const bytes = readFileSync(where);
  if (crest.sha256 !== null && createHash('sha256').update(bytes).digest('hex') !== crest.sha256) {
    throw new WorldDbError(`${where} is not the picture the world database says it is. Read the crests of its country again: "Read the crests" on the Kits screen.`);
  }
  return bytes;
}

/**
 * Samer put a club's crest into the kit library: mark this very picture as his (`approved`). A
 * crest that has become another picture since it was looked at is not marked, and says so.
 */
export function approveCrest(file: string, clubId: string, sha256: string): WorldCrest {
  return using(file, false, (db) => inTransaction(db, () => {
    if (!hasTable(db, 'club_assets')) throw new WorldDbError(`${file} has no crests yet. Read them first: "Read the crests" on the Kits screen, or on a country of the Import screen.`);
    const changed = db.prepare('UPDATE club_assets SET approved = 1 WHERE club_id = ? AND sha256 = ? AND crest_png IS NOT NULL').run(clubId, sha256);
    if (Number(changed.changes) === 0) throw new WorldDbError(`The crest of ${clubId} is not that picture any more: look at it again.`);
    return crestOf(all(db, `SELECT ${CREST_COLUMNS} FROM club_assets WHERE club_id = ?`, clubId)[0]!);
  }));
}

/**
 * Every national team of the file with its badge (`national_assets`, schema version 5), by name:
 * `club` is the team's id. null where nobody has looked for one yet. Nothing is written.
 */
export function readNationalCrests(file: string): WorldClubCrest[] {
  return using(file, true, (db) => {
    if (!hasTable(db, 'national_teams')) return [];
    const crests = new Map<string, WorldCrest>(all(db, `SELECT team_id, ${CREST_COLUMNS} FROM national_assets`).map((r) => [String(r.team_id), crestOf(r)]));
    return all(db, 'SELECT team_id, name, country_id FROM national_teams ORDER BY name, team_id').map((r) => ({
      club: String(r.team_id), name: String(r.name), country: text(r.country_id), crest: crests.get(String(r.team_id)) ?? null,
    }));
  });
}

/** One national team's badge, or null when the file has none for it. */
export function readNationalCrest(file: string, teamId: string): WorldCrest | null {
  return using(file, true, (db) => {
    if (!hasTable(db, 'national_assets')) return null;
    const row = all(db, `SELECT ${CREST_COLUMNS} FROM national_assets WHERE team_id = ?`, teamId)[0];
    return row === undefined ? null : crestOf(row);
  });
}

/** Samer put a national team's badge into the kit library: mark this very picture as his, as `approveCrest` does a club's. */
export function approveNationalCrest(file: string, teamId: string, sha256: string): WorldCrest {
  return using(file, false, (db) => inTransaction(db, () => {
    if (!hasTable(db, 'national_assets')) throw new WorldDbError(`${file} has no national teams yet. Read them first: "Read the men's national teams" on the National teams screen.`);
    const changed = db.prepare('UPDATE national_assets SET approved = 1 WHERE team_id = ? AND sha256 = ? AND crest_png IS NOT NULL').run(teamId, sha256);
    if (Number(changed.changes) === 0) throw new WorldDbError(`The badge of ${teamId} is not that picture any more: look at it again.`);
    return crestOf(all(db, `SELECT ${CREST_COLUMNS} FROM national_assets WHERE team_id = ?`, teamId)[0]!);
  }));
}

/** The tables of the FET export the matcher reads. */
export function isWorldTable(name: string): boolean {
  return /^(languagestrings\d*|leagues|teams|leagueteamlinks|nations)$/i.test(name);
}
