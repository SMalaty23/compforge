/**
 * Validator rules about the players themselves (PLAYERS.md §4.6), checked when players.txt is
 * loaded. Each holds in stock (checked on 9 Dec 2026, a test holds it):
 *
 *  - [E] an attribute outside 1 to 99 (stock: 1 to 97);
 *  - [W] an overall more than 1 point from his position's sum (`overallOf`). Only players of
 *    international reputation 1 or 2 rated above 1 are held to it: a higher reputation carries
 *    up to 4 points more that nothing in the files explains, and the four placeholder players of
 *    team 114019 are rated 1 with sums of 2 and 3. Every made player has reputation 1;
 *  - [W] a card number more than 1 from its sum (`cardNumbersOf`): exact for every player of stock.
 */
import { columnIndex, type Table } from './db.ts';
import { attributesOf, ATTRIBUTE_MAX, ATTRIBUTE_MIN, ATTRIBUTES, cardNumbersOf, CARD_NUMBERS, overallOf } from './ratings.ts';
import { fmt, plural, toInt } from './util.ts';
import type { AddIssue } from './validate.ts';

/** How many examples a message names before it says "and n more". */
const SHOWN = 5;
/** 1-based line of a row in its file: the header is line 1. */
const lineOf = (rowIndex: number): number => rowIndex + 2;

function listed(examples: readonly string[], total: number): string {
  const shown = examples.slice(0, SHOWN).join('; ');
  return total > SHOWN ? `${shown}; and ${fmt(total - SHOWN)} more` : shown;
}

export function validatePlayers(tables: ReadonlyMap<string, Table>, add: AddIssue): void {
  const players = tables.get('players');
  if (!players) return;
  const at = (name: string): number => columnIndex(players, name);
  const need = ['playerid', 'preferredposition1', 'overallrating', 'internationalrep', ...ATTRIBUTES];
  if (need.some((name) => at(name) === -1)) return;
  const hasCards = CARD_NUMBERS.every((card) => at(card) !== -1);

  const outside: string[] = [];
  const offOverall: string[] = [];
  const offCards: string[] = [];
  let [outsideLine, overallLine, cardLine] = [undefined as number | undefined, undefined as number | undefined, undefined as number | undefined];
  players.rows.forEach((row, i) => {
    const id = row[at('playerid')] ?? '';
    const attrs = attributesOf(players, row);
    const bad = ATTRIBUTES.filter((name) => !(attrs[name] >= ATTRIBUTE_MIN && attrs[name] <= ATTRIBUTE_MAX));
    if (bad.length > 0) {
      outsideLine ??= lineOf(i);
      outside.push(`player ${id} (line ${fmt(lineOf(i))}): ${bad.map((name) => `${name} ${row[at(name)] === '' ? '(blank)' : row[at(name)]}`).join(', ')}`);
      return;
    }
    const position = toInt(row[at('preferredposition1')]);
    const overall = toInt(row[at('overallrating')]);
    const reputation = toInt(row[at('internationalrep')]);
    const sum = overallOf(attrs, position);
    if (sum !== null && (reputation === 1 || reputation === 2) && overall > 1 && Math.abs(overall - sum) > 1) {
      overallLine ??= lineOf(i);
      offOverall.push(`player ${id} (line ${fmt(lineOf(i))}): ${overall}, where his attributes give ${sum}`);
    }
    if (!hasCards) return;
    const cards = cardNumbersOf(attrs, position);
    const wrong = CARD_NUMBERS.filter((card) => Math.abs(toInt(row[at(card)]) - cards[card]) > 1 || Number.isNaN(toInt(row[at(card)])));
    if (wrong.length > 0) {
      cardLine ??= lineOf(i);
      offCards.push(`player ${id} (line ${fmt(lineOf(i))}): ${wrong.map((card) => `${card} ${row[at(card)]}, the sum ${cards[card]}`).join(', ')}`);
    }
  });

  if (outside.length > 0) {
    add('error', 'player.attribute', 'db', null,
      `${players.name}.txt: ${plural(outside.length, 'player')} ${outside.length === 1 ? 'has an attribute' : 'have attributes'} outside 1 to 99: ${listed(outside, outside.length)}`, outsideLine);
  }
  if (offOverall.length > 0) {
    add('warn', 'player.overall', 'db', null,
      `${players.name}.txt: ${plural(offOverall.length, 'player')} of international reputation 1 or 2 ${offOverall.length === 1 ? 'is' : 'are'} rated more than 1 point from what ${offOverall.length === 1 ? 'his' : 'their'} attributes give at ${offOverall.length === 1 ? 'his' : 'their'} position: ${listed(offOverall, offOverall.length)}`,
      overallLine);
  }
  if (offCards.length > 0) {
    add('warn', 'player.card', 'db', null,
      `${players.name}.txt: ${plural(offCards.length, 'player')} ${offCards.length === 1 ? 'has a card number' : 'have card numbers'} more than 1 point from what the attributes give: ${listed(offCards, offCards.length)}`,
      cardLine);
  }
}
