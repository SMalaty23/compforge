/**
 * The league a designed competition is played in, when FET's database does not have it
 * (CLAUDE.md section 4B). Samer decided that CompForge writes it, so this is where he
 * says what goes in: which existing league its row is made like, its level, its name in
 * FET's table, and the clubs that play in it.
 *
 * The clubs picked here are clubs that are already in the game. A club plays in one league:
 * picking it here takes it out of the league it is in now. Clubs the game does not have are
 * made on the Import screen (CLAUDE.md section 4B), and are in the league besides these.
 */
import type { ReactNode } from 'react';
import type { LeagueRowVM } from '../model/builder.ts';
import type { Ctx } from '../model/context.ts';
import { plural } from '../model/format.ts';
import type { LeagueChoices } from '../project/design.ts';
import { ClubPicker } from './BlocksEditor.tsx';
import { NumberField, SelectField, TextField } from './fields.tsx';

export function LeagueRowForm({ ctx, row, choices, onChange }: {
  ctx: Ctx; row: LeagueRowVM; choices: LeagueChoices; onChange: (next: LeagueChoices) => void;
}): ReactNode {
  const set = (change: Partial<LeagueChoices>): void => onChange({ ...choices, ...change });
  const clubs = choices.clubs ?? [];
  const room = row.places === null ? null : row.places - clubs.length - row.made;
  /** Every club a league has now that can still be picked, up to the places that are free. */
  const take = (league: number): void => {
    const pool = (ctx.links.get(league) ?? []).map((l) => l.teamId).filter((id) => !clubs.includes(id) && !row.taken.has(id));
    set({ clubs: [...clubs, ...(room === null ? pool : pool.slice(0, Math.max(0, room)))] });
  };
  const made = row.made === 0 ? '' : `, and ${row.made} made by CompForge`;
  const count = row.places === null
    ? `${plural(clubs.length, 'club')}${made}`
    : `${clubs.length} of the ${plural(row.places, 'club')} its table has places for${made}`;

  return (
    <fieldset className="bgroup bleague">
      <legend>League {row.leagueId} in the database</legend>
      <p className="bnote">
        FET&apos;s database does not have this league, so CompForge writes it: a row in <code>leagues</code> and its clubs in <code>leagueteamlinks</code>.
        Both tables go out with the export, for import in FET.
      </p>
      {row.error !== null && <p className="bleague-error" role="alert">{row.error}</p>}
      {row.spec !== null && (
        <>
          <SelectField
            label="Made like" value={row.spec.like} choices={row.likes}
            hint="Its row is a copy of this league's, with its own id, country, level and name."
            onChange={(like) => set({ like })}
          />
          <div className="bgrid">
            <NumberField label="Level" value={row.spec.level} min={1} hint="1 is the top flight." onChange={(level) => set({ level })} />
          </div>
          <TextField
            label="Name in FET's table" value={choices.tableName ?? ''}
            hint={`Left empty it is "${row.defaultName}", the way FET lists its leagues.`}
            onChange={(tableName) => set({ tableName })}
          />
          <ClubPicker
            ctx={ctx} teams={clubs} label={`Clubs: ${count}`} exclude={row.taken}
            about={(team) => row.from.get(team) ?? row.home(team)}
            onChange={(next) => set({ clubs: next })}
          />
          <div className="bleague-take">
            <select
              className="bchip-add" value="" aria-label="Take the clubs of a league"
              onChange={(e) => {
                const league = Number(e.currentTarget.value);
                if (league > 0) take(league);
              }}
            >
              <option value="">+ take the clubs of a league</option>
              {row.sources.map((s) => <option key={s.value} value={s.value}>{s.label}: {plural(s.clubs, 'club')}</option>)}
            </select>
            {clubs.length > 0 && <button type="button" className="bchip" onClick={() => set({ clubs: [] })}>Take them all out</button>}
          </div>
          <p className="bnote">
            These are clubs that are already in the game. A club plays in one league: each one here leaves the league it is in now, and only its league
            changes in <code>leagueteamlinks</code> (its table place and form stay as FET exported them). Clubs the game does not have are made on the
            Import screen.
          </p>
        </>
      )}
    </fieldset>
  );
}
