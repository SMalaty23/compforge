/**
 * A competition of national teams that the career's competition picker would not list
 * (model/picker.ts; Samer, 9 Dec 2026, on the archive "international menus": "Note it, build nothing").
 */
import type { ReactNode } from 'react';
import { plural } from '../model/format.ts';
import { PICKER_INTERNATIONAL_IDS, type PickerNote } from '../model/picker.ts';

export function PickerNoteLine({ note, label }: { note: PickerNote; label?: string | null }): ReactNode {
  return (
    <p className="picker-note">
      <b>Note{label ? ` · ${label}` : ''}:</b>{' '}
      {note.teams > 0 ? `It takes ${plural(note.teams, 'national team')}. ` : ''}
      By the notes of the Live Editor scripts in &quot;international menus&quot; (FC 27), the career&apos;s competition picker lists an international competition only under
      asset id {PICKER_INTERNATIONAL_IDS.slice(0, -1).join(', ')} or {PICKER_INTERNATIONAL_IDS.at(-1)}
      {note.assetId !== null ? `, and this one is ${note.assetId}` : ''}. Those scripts list the rest; CompForge does not ship them, and nobody has seen this in the game yet.
    </p>
  );
}
