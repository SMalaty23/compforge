/**
 * A club of the world database as a club CompForge makes (CLAUDE.md §4B, §9).
 *
 * `addClub` (club.ts) knows which rows a club has in FET's tables. This file says what goes
 * into them for a real club: its name, colours and founding year from the source, its squad
 * list laid over the players of a club of the game (`layOverSquad`), and the four names the
 * game shows for a team.
 *
 * Samer decided (3 Dec 2026) that the players get the real names of the squad list and that
 * a club is made like a club of the game. Everything else here is Claude's, and is said on
 * each rule. What the source does not give stays the like-club's: its stadium and city, its
 * kits and crest, how good its players are and how they play.
 *
 * Pure: it reads the database and writes nothing.
 */
import { clubSquad, type ClubSpec } from '../club.ts';
import type { Db } from '../db.ts';
import { nationOfFifaCode } from '../fifa.ts';
import { layOverSquad, type SquadFillers } from '../squad.ts';
import { plural } from '../util.ts';
import { fcNations, type FcNation } from './fc.ts';
import type { WorldClub } from './types.ts';

/** The four names the game has for a team (CLAUDE.md §4.9). */
export interface ClubNames {
  /** `TeamName_<id>`. */
  full: string;
  /** `TeamName_Abbr15_<id>`. Stock has texts of more than 15 characters here (60 of 857). */
  abbr15: string;
  /** `TeamName_Abbr10_<id>`. */
  abbr10: string;
  /** `TeamName_Abbr3_<id>`: capital letters, three as a rule; no two clubs of a stock league share one. */
  abbr3: string;
}

/** The string ids of a team's names, with the texts: what goes into `strings_to_add.txt`. */
export function teamNameStrings(teamId: number, names: ClubNames): [stringId: string, text: string][] {
  return [
    [`TeamName_${teamId}`, names.full],
    [`TeamName_Abbr15_${teamId}`, names.abbr15],
    [`TeamName_Abbr10_${teamId}`, names.abbr10],
    [`TeamName_Abbr3_${teamId}`, names.abbr3],
  ];
}

/** Words a short name does not start or end on by themselves: stock abbreviates Al Hilal as HIL. */
const SMALL_WORDS: ReadonlySet<string> = new Set(['al', 'el', 'of', 'the', 'de']);
const isSmall = (word: string): boolean => SMALL_WORDS.has(word.toLowerCase());
/** The letters A to Z of a text, in capitals: accents are taken off, everything else is dropped. */
const capitals = (text: string): string => text.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase();

/**
 * The names of a made club. Claude's rules, read off how stock names its teams:
 *
 *  - the full name and the 15-character name are the club's name as the source has it;
 *  - the 10-character name is the name when it fits; else its first whole words that fit,
 *    never ending on "El" or "of" ("Ghazl El Mahalla" is "Ghazl"); when not even the first
 *    real word fits, that word is kept whole ("Al Mokawloon");
 *  - the three letters are the source's own abbreviation when it gives one of three letters
 *    ("AHL"); else the first three letters of the name without a leading "Al" or "El"
 *    (stock: Al Hilal is HIL, Abha Club is ABH). Letters that another club of the league
 *    has are changed until they are the club's own.
 *
 * They are what the screens show and what `strings_to_add.txt` lists; the game shows a name
 * only once the string is in FET, where each can be written differently.
 */
export function clubNames(name: string, shortName: string | null, taken: { has(abbr3: string): boolean } = new Set<string>()): ClubNames {
  const full = name.trim().replace(/\s+/g, ' ');
  const words = full === '' ? [] : full.split(' ');

  let abbr10 = full;
  if (full.length > 10) {
    let fit: string[] = [];
    for (const word of words) {
      if ([...fit, word].join(' ').length > 10) break;
      fit.push(word);
    }
    while (fit.length > 0 && isSmall(fit[fit.length - 1]!)) fit.pop();
    if (fit.length === 0) {
      const real = words.findIndex((w) => !isSmall(w));
      fit = words.slice(0, real === -1 ? 1 : real + 1);
    }
    abbr10 = fit.join(' ');
  }

  const given = (shortName ?? '').split(/[\s,;/]+/).map((s) => s.trim()).filter((s) => /^[A-Z]{3}$/.test(s));
  const real = words.filter((w) => !isSmall(w));
  const letters = capitals((real.length > 0 ? real : words).join(''));
  const candidates = [...given];
  if (letters.length >= 3) {
    candidates.push(letters.slice(0, 3));
    // The first two letters with each later one, then the first with every later pair.
    for (let k = 3; k < letters.length; k++) candidates.push(letters.slice(0, 2) + letters[k]);
    for (let j = 2; j < letters.length; j++) for (let k = j + 1; k < letters.length; k++) candidates.push(letters[0]! + letters[j] + letters[k]);
  } else if (letters.length > 0) {
    candidates.push(letters);
  }
  let abbr3 = candidates.find((c) => !taken.has(c));
  for (let n = 2; abbr3 === undefined; n++) {
    const numbered = `${(letters === '' ? 'T' : letters).slice(0, 2)}${n}`;
    if (!taken.has(numbered)) abbr3 = numbered;
  }
  return { full, abbr15: full, abbr10, abbr3 };
}

export interface MakeClubOptions {
  /** The new club's id. */
  teamId: number;
  /** `teamid` of the club of the game it is made like. */
  like: number;
  /** The league it plays in. */
  leagueId: number;
  /** Its place in the league's table as the season starts, from 1. */
  tablePosition: number;
  /** Where it finished last season, when the source has one final order. Left out, the like-club's place stays. */
  lastPosition?: number;
  /** True when it won its league last season. */
  champion?: boolean;
  /** `teamid` of its rival. Left out, the like-club's rival stays. */
  rival?: number;
  /** Hands out the ids of its players, one per call. */
  nextPlayerId: () => number;
  /** The three letters of the other clubs of its league. */
  takenAbbr3?: { has(abbr3: string): boolean };
  /** The nations of the game, when the caller has them already (`fcNations`). */
  nations?: readonly FcNation[];
  /**
   * Fillers (Samer, 10 Dec 2026): made-up players of the club's country where its list has nobody,
   * and its squad filled up to their size (27). Left out, the like-club's players stay there under
   * their own names, as before.
   */
  fillers?: SquadFillers;
}

/** A club of the world database, ready to be made. */
export interface ClubDraft {
  /** What `addClub` is given. */
  spec: ClubSpec;
  names: ClubNames;
  /** Players that come from the squad list, under their real names. */
  listed: number;
  /** Players of the like-club that stay under their own names, because the list has nobody for their place. */
  kept: number;
  /** Fillers: made-up players where the list has nobody, and up to the squad's size. */
  fillers: number;
  /** What is not as the source has it, as sentences for a screen or a log. */
  notes: string[];
}

/**
 * What `addClub` needs to make `club` like the club `options.like` of the game. Needs the
 * club tables (and nations.txt, for the players' countries). Throws when the like-club has
 * no players to copy.
 */
export function clubFromWorld(db: Db, club: WorldClub, options: MakeClubOptions): ClubDraft {
  const likeSquad = clubSquad(db, options.like);
  if (likeSquad.length === 0) throw new Error(`club ${options.like} has no players in teamplayerlinks.txt, so there is no squad to make ${club.name} like`);
  const nations = options.nations ?? fcNations(db);
  const laid = layOverSquad(likeSquad, club.squad, {
    nextPlayerId: options.nextPlayerId,
    ...(nations.length > 0 ? { nationOf: (code: string) => nationOfFifaCode(code, nations) } : {}),
    ...(options.fillers ? { fillers: options.fillers } : {}),
  });

  const colors = club.colors.filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 3);
  const spec: ClubSpec = {
    teamId: options.teamId,
    like: options.like,
    name: club.name.trim().replace(/\s+/g, ' '),
    leagueId: options.leagueId,
    tablePosition: options.tablePosition,
    ...(options.lastPosition !== undefined ? { lastPosition: options.lastPosition } : {}),
    ...(options.champion ? { champion: true } : {}),
    ...(colors.length > 0 ? { colors } : {}),
    ...(club.founded !== null ? { founded: club.founded } : {}),
    ...(options.rival !== undefined ? { rival: options.rival } : {}),
    squad: laid.players.map((p) => p.spec),
  };

  const notes = [...laid.notes];
  const likes: string[] = [];
  if (colors.length === 0) likes.push('colours');
  if (club.founded === null) likes.push('founding year');
  if (likes.length > 0) notes.push(`The source gives no ${likes.join(' and no ')} for it: ${likes.length === 1 && likes[0] === 'founding year' ? 'it is' : 'they are'} the like-club's.`);
  if (club.squad.length > 0 && nations.length === 0) notes.push(`nations.txt is not loaded, so all ${plural(laid.players.length, 'player')} have the like-players' countries.`);

  const listed = laid.players.filter((p) => p.listed).length;
  const fillers = laid.players.filter((p) => p.filler).length;
  return { spec, names: clubNames(club.name, club.shortName, options.takenAbbr3), listed, kept: laid.players.length - listed - fillers, fillers, notes };
}
