/**
 * The validator's rules about the players themselves (src/validate-players.ts; PLAYERS.md
 * §4.6). Each holds in stock, and in a club whose players are made from model players; every
 * other test breaks one thing in a copy of players.txt and looks for exactly that.
 */
import { describe, expect, it } from 'vitest';
import {
  addClub, clubSquad, columnIndex, layOverSquad, modelPool, rateSquad, replaceTables, validate, type ClubSpec, type Db, type Issue,
} from '../src/index.ts';
import { loadClubDb, stockModel } from './helpers.ts';

const model = stockModel();
const db = loadClubDb();
const playerIssues = (from: Db): Issue[] => validate(model, { db: from }).filter((i) => i.code.startsWith('player.'));

/** players.txt with one cell of one player changed. */
function withCell(playerId: number, column: string, value: string): Db {
  const players = db.tables.get('players')!;
  const id = columnIndex(players, 'playerid');
  const at = columnIndex(players, column);
  const rows = players.rows.map((r) => (r[id] === String(playerId) ? r.map((c, i) => (i === at ? value : c)) : r));
  return replaceTables(db, [{ ...players, rows }]);
}

/** A row of players.txt by id. */
const row = (playerId: number): string[] => {
  const players = db.tables.get('players')!;
  return players.rows.find((r) => r[columnIndex(players, 'playerid')] === String(playerId))!;
};
const value = (playerId: number, column: string): string => row(playerId)[columnIndex(db.tables.get('players')!, column)]!;

/** A striker of reputation 1 (rated 64 in stock), a star of reputation 5, and a placeholder of FIFA Twist rated 1. */
const PLAIN = Number(db.tables.get('players')!.rows.find((r) => {
  const p = db.tables.get('players')!;
  return r[columnIndex(p, 'preferredposition1')] === '25' && r[columnIndex(p, 'internationalrep')] === '1' && r[columnIndex(p, 'overallrating')] === '64';
})![columnIndex(db.tables.get('players')!, 'playerid')]);
const PLACEHOLDER = 27251;

describe('the players of stock', () => {
  it('pass every rule', () => {
    expect(playerIssues(db)).toEqual([]);
  });

  it('pass in a club made from model players', () => {
    let next = 88151;
    const laid = layOverSquad(clubSquad(db, 605), [], { nextPlayerId: () => next++ });
    const spec: ClubSpec = { teamId: 20000, like: 605, name: 'Made', leagueId: 350, tablePosition: 1, squad: laid.players.map((p) => p.spec) };
    const rated = rateSquad(db, spec, 66, { pool: modelPool(db), used: new Set() });
    expect(playerIssues(addClub(db, { ...spec, squad: rated.squad }))).toEqual([]);
  });
});

describe('a player that breaks a rule', () => {
  it('with an attribute outside 1 to 99 is an error', () => {
    for (const bad of ['0', '100', '']) {
      const issues = playerIssues(withCell(PLAIN, 'finishing', bad));
      expect(issues.map((i) => [i.sev, i.code])).toEqual([['error', 'player.attribute']]);
      expect(issues[0]!.msg).toContain(`player ${PLAIN}`);
      expect(issues[0]!.msg).toContain(`finishing ${bad === '' ? '(blank)' : bad}`);
    }
  });

  it('rated more than a point from what his attributes give is a warning, at reputation 1 or 2', () => {
    const was = Number(value(PLAIN, 'overallrating'));
    expect(playerIssues(withCell(PLAIN, 'overallrating', String(was + 1)))).toEqual([]);
    const issues = playerIssues(withCell(PLAIN, 'overallrating', String(was + 2)));
    expect(issues.map((i) => [i.sev, i.code])).toEqual([['warn', 'player.overall']]);
    expect(issues[0]!.msg).toContain(`${was + 2}, where his attributes give ${was}`);
    // A higher reputation carries up to 4 points nobody can work out, so it is not held to it; nor is a player rated 1.
    const star = replaceTables(withCell(PLAIN, 'overallrating', String(was + 3)), []);
    const players = star.tables.get('players')!;
    const id = columnIndex(players, 'playerid');
    const rep = columnIndex(players, 'internationalrep');
    const rows = players.rows.map((r) => (r[id] === String(PLAIN) ? r.map((c, i) => (i === rep ? '3' : c)) : r));
    expect(playerIssues(replaceTables(star, [{ ...players, rows }]))).toEqual([]);
    expect(value(PLACEHOLDER, 'overallrating')).toBe('1');
  });

  it('with a card number more than a point from its sum is a warning', () => {
    const was = Number(value(PLAIN, 'shohan'));
    expect(playerIssues(withCell(PLAIN, 'shohan', String(was - 1)))).toEqual([]);
    const issues = playerIssues(withCell(PLAIN, 'shohan', String(was - 2)));
    expect(issues.map((i) => [i.sev, i.code])).toEqual([['warn', 'player.card']]);
    expect(issues[0]!.msg).toContain(`shohan ${was - 2}, the sum ${was}`);
  });
});
