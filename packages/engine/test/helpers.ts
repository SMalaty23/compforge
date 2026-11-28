import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, type CompdataFiles, type Model } from '../src/index.ts';
import { loadCompdataDir, type LoadedCompdata } from '../src/node.ts';

export const REPO = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
export const REFERENCE_DIR = path.join(REPO, 'reference');
export const STOCK_DIR = path.join(REFERENCE_DIR, 'stock');
export const DB_DIR = path.join(REFERENCE_DIR, 'db');

let stock: LoadedCompdata | undefined;

/** The stock FC 27 compdata, read from disk once. */
export function loadStock(): LoadedCompdata {
  stock ??= loadCompdataDir(STOCK_DIR);
  return stock;
}

export function stockFiles(): CompdataFiles {
  return loadStock().files;
}

/** A freshly parsed stock model. Each call returns a new one, so tests can change it freely. */
export function stockModel(): Model {
  return parse(stockFiles());
}

/** Build compdata text from lines, in stock format (CRLF, trailing CRLF). */
export function crlf(...lines: string[]): string {
  return lines.map((l) => l + '\r\n').join('');
}

/** A tiny but complete compdata set: one confed, one nation, one league (S1/G1) and a level-6 tournament. */
export function tinyFiles() {
  return {
    compobj: crlf(
      '0,0,FIFA,FIFA,-1',
      '1,1,UEFA, ,0',
      '2,2,ENGL,NationName_14,1',
      '3,3,C13,TrophyName_Abbr15_13,2',
      '4,4,S1,FCE_League_Stage,3',
      '5,5,G1, ,4',
      '6,6,C90001, ,1',
      '7,5,G1, ,6',
    ),
    settings: crlf(
      '0,comp_type,NONE',
      '2,nation_id,14',
      '2,rule_suspension,2',
      '3,asset_id,13',
      '3,comp_type,LEAGUE',
      '4,match_matchsituation,LEAGUE',
      '5,num_games,2',
      '5,info_slot_releg,3',
      '5,info_slot_releg,4',
      '7,match_stagetype,LEAGUE',
    ),
    standings: crlf('5,0', '5,1', '5,2', '5,3', '7,0', '7,1'),
    advancement: '',
    schedule: crlf('4,236,1,2,2,1500', '7,190,1,1,1,2000'),
    tasks: crlf(
      '3,start,FillFromLeague,5,13,0,0',
      '3,start,ClearLeagueStats,4,13,0,0',
      '3,end,UpdateLeagueStats,4,13,0,0',
      '3,end,UpdateTable,3,5,1,1',
    ),
    initteams: crlf('3,0,1', '3,1,2'),
    objectives: crlf('5,CHAMPION,1'),
    weather: crlf('2,1,80,10,5,0,5,1600,1900'),
    compids: crlf('3', '6'),
    activeteams: crlf('0', '1', '2'),
  };
}

/** Small seeded PRNG (mulberry32) so "random" tests are repeatable. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)]!;
}

export function randInt(rand: () => number, min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}
