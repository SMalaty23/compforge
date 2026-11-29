/** The screen that comes in a later milestone (CLAUDE.md section 7 and 11). It says so plainly. */
import type { ReactNode } from 'react';

const SCREENS = {
  simulate: {
    title: 'Simulate season',
    milestone: 'M4',
    points: [
      'A week-by-week dry run of the whole season, offline, with a seeded random generator.',
      'Promotion, relegation, draws, play-offs and the end-of-season tasks applied.',
      'A "What the dry run caught" list before you ever launch FC.',
    ],
    meanwhile: 'Until then, tables show the standings that are in the FET database, and what you build is checked by the validator only.',
  },
} as const;

export function Placeholder({ screen }: { screen: keyof typeof SCREENS }): ReactNode {
  const s = SCREENS[screen];
  return (
    <main className="placeholder">
      <div className="placeholder-card">
        <span className="chip chip-coral">Arrives with {s.milestone}</span>
        <h1>{s.title}</h1>
        <ul>{s.points.map((p) => <li key={p}>{p}</li>)}</ul>
        <p className="muted">{s.meanwhile}</p>
      </div>
    </main>
  );
}
