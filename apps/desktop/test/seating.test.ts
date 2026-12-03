/**
 * The screens and the dry run name the same clubs.
 *
 * Both read the season-start tasks through the engine's seating (CLAUDE.md section 4.5), and a
 * screen goes one step further: it names the club in a tie that reads a place of a pot. Here
 * every club a screen names as certain, anywhere in stock, is checked against where the dry
 * run had that club when it played the season.
 */
import { LEVEL, nodeLabel, potOrder, groupKind } from '@compforge/engine';
import { describe, expect, it } from 'vitest';
import { groupMembers, startSeating } from '../src/model/members.ts';
import { runOf } from '../src/model/simulate.ts';
import { stockCtx } from './helpers.ts';

const ctx = stockCtx();
const season = runOf(ctx, { seed: 1 }).seasons[0]!;
const groups = [...ctx.model.nodes.values()].filter((n) => n.level === LEVEL.GROUP && season.groups.has(n.id));

describe('the screens and the dry run', () => {
  it('have the same club in every place a screen names as certain', () => {
    let named = 0;
    let fromPots = 0;
    for (const node of groups) {
      const played = season.groups.get(node.id)!;
      if (season.comps.get(played.comp)?.status !== 'played') continue;
      groupMembers(ctx, node).members.forEach((member, i) => {
        if (member.club === null || member.provisional) return;
        named++;
        if (member.source?.endsWith('as the season starts')) fromPots++;
        expect(played.seats[i], `${nodeLabel(ctx.model, node.id)}, place ${i + 1}`).toBe(member.club.id);
      });
    }
    // Every league table and pot the tasks fill, and every tie that reads a pot place.
    expect(named).toBeGreaterThan(1500);
    expect(fromPots).toBeGreaterThan(40);
  });

  it('never name a club for certain where the dry run draws or ranks', () => {
    for (const node of groups) {
      const members = groupMembers(ctx, node).members;
      const rows = ctx.model.rows.advancement.filter((r) => Number(r[2]) === node.id);
      for (const row of rows) {
        const from = ctx.model.nodes.get(Number(row[0]));
        if (!from || groupKind(ctx.model, from) !== 'pot') continue;
        const member = members[Number(row[3]) - 1];
        const certain = member !== undefined && member.club !== null && !member.provisional;
        // A club is named from a pot only where the pot hands its clubs on as they were seated, by place.
        if (certain) {
          expect(potOrder(ctx.model, from), nodeLabel(ctx.model, from.id)).toBe('seated');
          expect(Number(row[1]), nodeLabel(ctx.model, node.id)).toBeGreaterThan(0);
        }
        if (Number(row[1]) === 0 || potOrder(ctx.model, from) !== 'seated') expect(certain, nodeLabel(ctx.model, node.id)).toBe(false);
      }
    }
  });

  it('seat a group from the tasks only when all of them could be applied', () => {
    const seating = startSeating(ctx);
    let described = 0;
    for (const node of groups) {
      const seated = seating.groups.get(node.id)!;
      const members = groupMembers(ctx, node).members;
      if (seated.settled) {
        seated.seats.forEach((seat, i) => {
          if (seat !== null) expect(members[i]?.club?.id, nodeLabel(ctx.model, node.id)).toBe(seat.team);
        });
      } else {
        described++;
      }
    }
    // The pots of the UEFA cups, the MLS conferences, the EURO pots: they are described, not seated.
    expect(described).toBeGreaterThan(5);
  });
});
