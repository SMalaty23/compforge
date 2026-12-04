/**
 * What the Builder says about a design that was imported from the world database
 * (CLAUDE.md section 9): where it came from, and which of its clubs were left out because
 * they are not in the game or nobody has said which club they are. They are flagged here
 * and nothing is made up for them.
 *
 * It is what the import found on the day. The Import screen has it as it is now, and
 * brings the design up to date.
 */
import type { ReactNode } from 'react';
import { plural } from '../model/format.ts';
import type { FlaggedClub, ImportedFrom } from '../project/design.ts';
import { importHref } from '../router.ts';

/** More names than this are counted, not listed. */
const MOST_NAMES = 30;

function Flagged({ title, clubs, children }: { title: string; clubs: readonly FlaggedClub[]; children: ReactNode }): ReactNode {
  if (clubs.length === 0) return null;
  const shown = clubs.slice(0, MOST_NAMES).map((c) => c.name).join(', ');
  return (
    <p className="bnote bimported-list">
      <b>{title} ({clubs.length}):</b> {shown}{clubs.length > MOST_NAMES ? `, and ${clubs.length - MOST_NAMES} more` : ''}. {children}
    </p>
  );
}

export function ImportedNote({ imported }: { imported: ImportedFrom }): ReactNode {
  const of = (why: FlaggedClub['why']): FlaggedClub[] => imported.flagged.filter((f) => f.why === why);
  const inGame = imported.teams.length;
  return (
    <fieldset className="bgroup bimported">
      <legend>From the world database</legend>
      <p className="bnote">
        Imported{imported.source === '' ? '' : ` from ${imported.source}`} with its clubs of {imported.season}:{' '}
        {inGame === 0 ? 'none' : inGame} of its {plural(imported.clubs, 'club')} {inGame === 1 ? 'was' : 'were'} in the game{inGame === 0 ? '' : ` and went into its league`}.{' '}
        <a href={importHref(imported.country, imported.competition)}>Open it on the Import screen</a> to say which club is which, or to bring this up to date.
      </p>
      <Flagged title="Not in the game" clubs={of('missing')}>
        CompForge cannot make a club yet (CLAUDE.md section 4B). Until it can, the table needs clubs that are in the game, or fewer places.
      </Flagged>
      <Flagged title="To review" clubs={of('review')}>
        A club of the game might be each of them. Say so on the Import screen.
      </Flagged>
      <Flagged title="The same club of the game as another" clubs={of('taken')}>
        Two clubs of the source were matched to one club of the game, and a club plays in a league once.
      </Flagged>
      <p className="bnote">
        {imported.lastSeason === null
          ? 'The file had no final table to read, so the places kept from last season start empty.'
          : `Last season's places were read from ${imported.lastSeason}: a place whose club is not in the game starts empty.`}
      </p>
    </fieldset>
  );
}
