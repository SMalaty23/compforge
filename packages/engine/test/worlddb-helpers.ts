/**
 * A world.db for the tests, made from the scraper's own schema file, so the engine's SQL is
 * always run against the tables the scraper really makes.
 *
 * The clubs in it are made up or are clubs of the game under their own names: no page of
 * any website is in these tests.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll } from 'vitest';
import type { WorldClub, WorldCompetition, WorldCountry, WorldData, WorldSeason } from '../src/index.ts';
import { isWorldTable, loadDbDir, WORLD_SCHEMA_VERSION } from '../src/node.ts';
import type { Db } from '../src/index.ts';
import { DB_DIR, REPO } from './helpers.ts';

export const SCHEMA_FILE = path.join(REPO, 'tools', 'scraper', 'compforge_scraper', 'schema.sql');

let worldDb: Db | undefined;

/** The tables of the reference export that the matcher reads, loaded once. */
export function loadWorldDb(): Db {
  worldDb ??= loadDbDir(DB_DIR, isWorldTable).db;
  return worldDb;
}

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A folder of its own for one test file, removed when the file is done. */
export function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'compforge-world-'));
  tempDirs.push(dir);
  return dir;
}

export function country(id: string, name: string, more: Partial<WorldCountry> = {}): WorldCountry {
  return { id, name, iso2: id.slice(0, 2), confederation: null, fcNationId: null, source: 'test', ...more };
}

export function club(id: string, name: string, countryId: string | null, more: Partial<WorldClub> = {}): WorldClub {
  return {
    id: `test:${id}`, countryId, name, officialName: null, shortName: null, city: null, stadium: null, capacity: null, founded: null,
    colors: [], kitMaker: null, sponsor: null, source: 'test', url: null, squad: [], match: null, candidates: [], ...more,
  };
}

export function season(year: number, clubs: readonly string[], more: Partial<WorldSeason> = {}): WorldSeason {
  return { season: year, label: `${year}/${String((year + 1) % 100).padStart(2, '0')}`, finished: false, retrieved: null, format: null, clubs: clubs.map((c) => `test:${c}`), tables: [], ...more };
}

export function competition(id: string, name: string, countryId: string | null, seasons: WorldSeason[], more: Partial<WorldCompetition> = {}): WorldCompetition {
  return { id: `test:${id}`, countryId, name, shortName: null, kind: 'league', tier: 1, women: false, source: 'test', url: null, seasons, ...more };
}

/**
 * Write a world into a new world.db the way the scraper would: the schema file, then rows.
 * What the game side decides (`match`, `candidates`, `fcNationId`) is written too when given.
 */
export function writeWorld(file: string, world: WorldData): void {
  const db = new DatabaseSync(file);
  try {
    db.exec(readFileSync(SCHEMA_FILE, 'utf8'));
    db.exec(`PRAGMA user_version = ${WORLD_SCHEMA_VERSION}`);
    db.exec('BEGIN');
    const addCountry = db.prepare('INSERT INTO countries (country_id, name, iso2, confederation, fc_nation_id, source) VALUES (?, ?, ?, ?, ?, ?)');
    for (const c of world.countries) addCountry.run(c.id, c.name, c.iso2, c.confederation, c.fcNationId, c.source);
    const addClub = db.prepare(`INSERT INTO clubs (club_id, country_id, name, official_name, short_name, city, stadium, stadium_capacity, founded, color1, color2, color3, kit_maker, sponsor, source, source_id, source_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const c of world.clubs) {
      addClub.run(c.id, c.countryId, c.name, c.officialName, c.shortName, c.city, c.stadium, c.capacity, c.founded, c.colors[0] ?? null, c.colors[1] ?? null, c.colors[2] ?? null,
        c.kitMaker, c.sponsor, c.source, c.id.slice(c.source.length + 1), c.url);
    }
    const addPlayer = db.prepare('INSERT INTO squad_players (club_id, listed, name, number, position, nation, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const c of world.clubs) c.squad.forEach((p, i) => addPlayer.run(c.id, i + 1, p.name, p.number, p.position, p.nation, p.sourceId));
    const addComp = db.prepare('INSERT INTO competitions (competition_id, country_id, name, short_name, kind, tier, women, source, source_id, source_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const addSeason = db.prepare('INSERT OR IGNORE INTO seasons (season_id, label) VALUES (?, ?)');
    const addState = db.prepare('INSERT INTO season_state (competition_id, season_id, finished, retrieved) VALUES (?, ?, ?, ?)');
    const addListed = db.prepare('INSERT INTO club_competition (competition_id, season_id, club_id, listed) VALUES (?, ?, ?, ?)');
    const addFormat = db.prepare('INSERT INTO formats (competition_id, season_id, format) VALUES (?, ?, ?)');
    const addPlace = db.prepare(`INSERT INTO standings (competition_id, season_id, stage, position, club_id, played, won, drawn, lost, goals_for, goals_against, points, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const comp of world.competitions) {
      addComp.run(comp.id, comp.countryId, comp.name, comp.shortName, comp.kind, comp.tier, comp.women ? 1 : 0, comp.source, comp.id.slice(comp.source.length + 1), comp.url);
      for (const s of comp.seasons) {
        addSeason.run(s.season, s.label);
        addState.run(comp.id, s.season, s.finished ? 1 : 0, s.retrieved);
        s.clubs.forEach((clubId, i) => addListed.run(comp.id, s.season, clubId, i));
        if (s.format !== null) addFormat.run(comp.id, s.season, JSON.stringify(s.format));
        for (const table of s.tables) {
          for (const r of table.rows) {
            addPlace.run(comp.id, s.season, table.stage, r.position, r.clubId, r.played, r.won, r.drawn, r.lost, r.goalsFor, r.goalsAgainst, r.points, r.note);
          }
        }
      }
    }
    const addMatch = db.prepare('INSERT INTO fc_team_map (club_id, fc_team_id, status, score, why) VALUES (?, ?, ?, ?, ?)');
    const addCandidate = db.prepare('INSERT INTO fc_team_candidates (club_id, rank, fc_team_id, score, why) VALUES (?, ?, ?, ?, ?)');
    for (const c of world.clubs) {
      if (c.match !== null) addMatch.run(c.id, c.match.teamId, c.match.status, c.match.score, c.match.why);
      c.candidates.forEach((cand, i) => addCandidate.run(c.id, i + 1, cand.teamId, cand.score, cand.why));
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}
