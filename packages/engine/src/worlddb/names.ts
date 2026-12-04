/**
 * Comparing two club names that were written by different people: "GNK Dinamo Zagreb" and
 * "Dinamo Zagreb", "1. FC Köln" and "FC Koln", "Olympiakos Piraeus" and "Olympiacos".
 *
 * Claude's design, not a rule of the game. Nothing here decides alone that two clubs are
 * the same: `match.ts` asks for the country, the city or the founding year on top.
 */

/** Letters that Unicode does not take apart into a plain letter and an accent. */
const FOLD: Readonly<Record<string, string>> = {
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i', ħ: 'h', ĸ: 'k', ŋ: 'n',
};
const FOLD_LETTERS = new RegExp(`[${Object.keys(FOLD).join('')}]`, 'g');

/** Lower case, accents off, punctuation to spaces: "1.FC Köln" -> "1 fc koln", "A.S. Roma" -> "as roma", "Queen's Park" -> "queens park". */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(FOLD_LETTERS, (ch) => FOLD[ch] ?? ch)
    .replace(/&/g, ' and ')
    // A dot after a number ends a word ("1.FC"); any other dot, and an apostrophe, is inside one ("F.C.", "Queen's").
    .replace(/(\d)\./g, '$1 ')
    .replace(/['’`´.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Words that say "this is a football club" and little else, in the languages the game's
 * own names use, with the articles that come with them. They are left out when two names
 * are compared word by word; a name made only of them keeps them all.
 */
const CLUB_WORDS: ReadonlySet<string> = new Set([
  'fc', 'cf', 'sc', 'ac', 'afc', 'cfc', 'sfc', 'fk', 'sk', 'bk', 'if', 'ff', 'ik', 'kf', 'nk', 'gnk', 'hnk', 'pfc', 'fcm',
  'cd', 'ud', 'sd', 'rc', 'rcd', 'ca', 'cs', 'csd', 'ec', 'se', 'sad', 'as', 'ss', 'us', 'ssc', 'ssd', 'sv', 'vfb', 'vfl',
  'tsv', 'tsg', 'fsv', 'bsc', 'spvgg', 'club', 'clube', 'futbol', 'football', 'futebol', 'fussball', 'calcio', 'and',
  'de', 'del', 'do', 'da', 'di', 'la', 'le', 'el', 'al', 'the', 'of',
]);

export interface NameForms {
  /** The folded name: "gnk dinamo zagreb". */
  full: string;
  /** Its words without the club words and the numbers of a name, in order: ["dinamo", "zagreb"]. */
  words: string[];
  /** `words` put together: "dinamo zagreb". */
  core: string;
}

/**
 * A number that is part of a club's name: "1." FC Köln, Bayer "04", Mainz "05", TSV "1860".
 * A single digit from 2 up is kept as a word, because it usually names a second team.
 */
const NAME_NUMBER = /^(1|\d{2,})$/;

export function nameForms(text: string): NameForms {
  const full = fold(text);
  const all = full === '' ? [] : full.split(' ');
  const kept = all.filter((w) => !CLUB_WORDS.has(w) && !NAME_NUMBER.test(w));
  const words = kept.length > 0 ? kept : all;
  return { full, words, core: words.join(' ') };
}

/** The words of a place name, to tell "Ajax Amsterdam" from "Ajax" plus something else. */
export function placeWords(...places: (string | null | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const place of places) {
    if (place === null || place === undefined) continue;
    for (const w of fold(place).split(' ')) if (w !== '') out.add(w);
  }
  return out;
}

/** Edit distance (insert, delete, replace), stopping early once it must be more than `max`. */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      const v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length]!;
}

/** 1 for the same text, 0 for nothing in common: one minus the edit distance over the longer length. */
export function similarity(a: string, b: string): number {
  const longer = Math.max(a.length, b.length);
  return longer === 0 ? 1 : 1 - editDistance(a, b) / longer;
}

/**
 * How alike two names are, strongest first.
 *   same        the same text but for case, accents and punctuation
 *   same-words  the same but for club words and numbers: "GNK Dinamo Zagreb", "Dinamo Zagreb"
 *   plus-place  one has the city on top: "Ajax Amsterdam", "Ajax"
 *   inside      one has other words on top: "Hoffenheim II", "Hoffenheim". Often a second team.
 *   similar     nearly the same letters: "Olympiakos", "Olympiacos"
 *   shares-word they share a word that is not a club word: "Bayern Munich", "Bayern München"
 */
export type NameKind = 'same' | 'same-words' | 'plus-place' | 'inside' | 'similar' | 'shares-word';

export interface NameScore {
  /** 0 to 1. */
  score: number;
  kind: NameKind | null;
}

/**
 * What each kind scores. From `strong` up the names are taken as the same name; below that
 * a name never matches a club without somebody looking.
 */
export const NAME_SCORE = { same: 1, sameWords: 0.93, plusPlace: 0.93, strong: 0.93, inside: 0.78, similarTo: 0.85, similarFrom: 0.6, sharesWord: 0.5 } as const;

/** Two names, or two words of five letters or more, count as nearly the same from this much `similarity` up. */
const SIMILAR_FROM = 0.82;
const NEAR_WORD_FROM = 0.8;

const nearWord = (a: string, b: string): boolean => a.length >= 5 && b.length >= 5 && similarity(a, b) >= NEAR_WORD_FROM;

/**
 * Lay the shorter name's words onto the longer one's: each onto the same word, or failing
 * that onto a nearly same one. null when a word finds no partner.
 */
function align(small: readonly string[], big: readonly string[]): { near: number; extra: string[] } | null {
  const free = [...big];
  const left: string[] = [];
  for (const w of small) {
    const at = free.indexOf(w);
    if (at === -1) left.push(w);
    else free.splice(at, 1);
  }
  for (const w of left) {
    const at = free.findIndex((x) => nearWord(w, x));
    if (at === -1) return null;
    free.splice(at, 1);
  }
  return { near: left.length, extra: free };
}

/**
 * `places`: the words of the two clubs' cities, when known. They tell a club that is
 * written with its city from a club with something else behind its name.
 */
export function compareNames(a: NameForms, b: NameForms, places: ReadonlySet<string> = new Set()): NameScore {
  if (a.full === '' || b.full === '') return { score: 0, kind: null };
  if (a.full === b.full) return { score: NAME_SCORE.same, kind: 'same' };
  if (a.core === b.core) return { score: NAME_SCORE.sameWords, kind: 'same-words' };

  const [small, big] = a.words.length <= b.words.length ? [a.words, b.words] : [b.words, a.words];
  const laid = align(small, big);
  // One short word on its own ("AS" in "AS Roma") says nothing.
  const tooShort = small.length === 1 && small[0]!.length < 4;
  if (laid !== null && !tooShort) {
    const onlyPlaces = laid.extra.every((w) => places.has(w));
    // The same words in another order ("Praha Slavia") are the same words.
    if (laid.extra.length === 0) return laid.near === 0 ? { score: NAME_SCORE.sameWords, kind: 'same-words' } : { score: NAME_SCORE.similarTo, kind: 'similar' };
    if (laid.near === 0) return onlyPlaces ? { score: NAME_SCORE.plusPlace, kind: 'plus-place' } : { score: NAME_SCORE.inside, kind: 'inside' };
    return { score: onlyPlaces ? NAME_SCORE.inside : NAME_SCORE.similarFrom, kind: 'similar' };
  }

  const sim = similarity(a.core, b.core);
  if (sim >= SIMILAR_FROM) {
    const t = (sim - SIMILAR_FROM) / (1 - SIMILAR_FROM);
    return { score: NAME_SCORE.similarFrom + t * (NAME_SCORE.similarTo - NAME_SCORE.similarFrom), kind: 'similar' };
  }
  // A shared word that is neither a club word nor a place both could simply be from.
  const shared = a.words.some((w) => w.length >= 4 && !places.has(w) && b.words.some((x) => x === w || nearWord(w, x)));
  return shared ? { score: NAME_SCORE.sharesWord, kind: 'shares-word' } : { score: 0, kind: null };
}

/** The best score between any name of one club and any name of the other. */
export function bestNameScore(a: readonly NameForms[], b: readonly NameForms[], places: ReadonlySet<string> = new Set()): NameScore {
  let best: NameScore = { score: 0, kind: null };
  for (const x of a) {
    for (const y of b) {
      const s = compareNames(x, y, places);
      if (s.score > best.score) best = s;
    }
  }
  return best;
}

/** Keys that two names share when they could be alike: the first three letters of every word. */
export function nameKeys(forms: readonly NameForms[]): Set<string> {
  const keys = new Set<string>();
  for (const f of forms) for (const w of f.words) keys.add(w.slice(0, 3));
  return keys;
}
