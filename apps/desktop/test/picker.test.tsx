/**
 * A competition of national teams and the career's competition picker (model/picker.ts; Samer, 9 Dec 2026, on the archive
 * "international menus": "Note it, build nothing"): the Builder says so on a competition the picker would not list.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { pickerNote, PICKER_INTERNATIONAL_IDS } from '../src/model/picker.ts';
import { PickerNoteLine } from '../src/ui/PickerNote.tsx';
import { stockCtx } from './helpers.ts';
import { built, options } from './project-helpers.ts';

const text = (node: React.ReactNode): string =>
  renderToStaticMarkup(node).replace(/<[^>]+>/g, '').replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe("a competition of national teams and the career's picker", () => {
  const stock = stockCtx();

  it('the World Cup and the EURO are listed by the game: no note', () => {
    expect(PICKER_INTERNATIONAL_IDS).toEqual([999, 1991, 980, 970]);
    expect(pickerNote(stock, 'C1991')).toBeNull();
    expect(pickerNote(stock, 'UEFA/C980')).toBeNull();
    // A club competition is not about national teams.
    expect(pickerNote(stock, 'UEFA/ENGL/C201')).toBeNull();
  });

  it('a cup of national teams under another asset id gets the note', () => {
    // A group cup under CAF that takes five of the game's African national teams by name.
    const teams = [111130, 1395, 111111, 111108, 111112].filter((id) => stock.teams.has(id));
    const project = built([['groupsKnockout', 'CAF', options({ groups: 2, groupSize: 4, fill: [{ kind: 'teams', teams, from: 1 }] })]]);
    const path = project.working.designs[0]!.path!;
    const note = pickerNote(project.ctx, path);
    expect(note).toMatchObject({ international: false });
    expect(note!.teams).toBeGreaterThan(0);
    const words = text(<PickerNoteLine note={note!} />);
    expect(words).toContain("the career's competition picker lists an international competition only under asset id 999, 1991, 980 or 970");
    expect(words).toContain('CompForge does not ship them');
  });
});
