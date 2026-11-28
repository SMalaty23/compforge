/** The three screens that come in later milestones (CLAUDE.md section 7 and 11). They say so plainly. */
import type { ReactNode } from 'react';

const SCREENS = {
  bracket: {
    title: 'Bracket',
    milestone: 'M2',
    points: [
      'Knockout stages as a TV-style bracket.',
      'A "road so far" strip of every round with the tiers that enter it.',
      'Draws marked as draws.',
    ],
    meanwhile: 'Until then, the Competition screen lists every knockout round tie by tie.',
  },
  simulate: {
    title: 'Simulate season',
    milestone: 'M4',
    points: [
      'A week-by-week dry run of the whole season, offline, with a seeded random generator.',
      'Promotion, relegation, draws, play-offs and the end-of-season tasks applied.',
      'A "What the dry run caught" list before you ever launch FC.',
    ],
    meanwhile: 'Until then, tables show the standings that are in the FET database.',
  },
  builder: {
    title: 'Builder',
    milestone: 'M3',
    points: [
      'Blocks for entries, tables, groups, knockout rounds, draws and exits, wired together.',
      'The board rebuilds as you change a setting.',
      'Export to FET, gated by the validator.',
    ],
    meanwhile: 'Until then, everything here is read-only.',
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
