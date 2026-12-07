/** Small pieces shared by the screens. */
import type { ReactNode } from 'react';
import type { JobChip } from '../model/jobs.ts';
import type { Club } from '../model/members.ts';
import type { Tone } from '../model/routes.ts';

/** A club's two colours as a small disc. Colours come from teams.txt and stand in for the kit. */
export function KitBadge({ club }: { club: Club | null }): ReactNode {
  if (!club) return <span className="kit kit-empty" aria-hidden="true" />;
  const primary = club.color ?? 'var(--dot)';
  const secondary = club.color2 ?? primary;
  return (
    <span
      className="kit"
      aria-hidden="true"
      style={{ background: `linear-gradient(135deg, ${primary} 0 58%, ${secondary} 58% 100%)` }}
    />
  );
}

export function ToneDot({ tone, title, size = 'md' }: { tone: Tone; title?: string; size?: 'sm' | 'md' }): ReactNode {
  return <span className={`dot dot-${size} tone-${tone}`} title={title} aria-hidden={title === undefined ? true : undefined} role={title === undefined ? undefined : 'img'} aria-label={title} />;
}

/** The words for a colour, used by legends. */
export const TONE_WORDS: Readonly<Partial<Record<Tone, string>>> = {
  champion: 'Champion',
  promotion: 'Promotion',
  playoff: 'Promotion play-off',
  relegation: 'Relegation',
  'relegation-playoff': 'Relegation play-off',
  knockout: 'Knockout rounds',
  'knockout-soft': 'Knockout rounds, entering a round earlier',
  'continental-1': 'Labelled ACL in settings',
  'continental-2': 'Labelled UEL in settings',
};

export function Legend({ tones, children }: { tones: readonly Tone[]; children?: ReactNode }): ReactNode {
  return (
    <div className="legend">
      {tones.map((tone) => (
        <span key={tone} className="legend-item">
          <ToneDot tone={tone} size="sm" /> {TONE_WORDS[tone] ?? tone}
        </span>
      ))}
      {children}
    </div>
  );
}

/** Text joined by middle dots, skipping empty parts. */
export function Dotted({ parts }: { parts: readonly (string | null | undefined | false)[] }): ReactNode {
  const shown = parts.filter((p): p is string => typeof p === 'string' && p !== '');
  return <>{shown.join(' · ')}</>;
}

/** A dot of a small card's chip, and the gap between two, in px. Keep in step with `.bjob-dot` and `.bjob-dots` in board.css. */
const JOB_DOT = { size: 6, gap: 3 } as const;

/**
 * The jobs of a stage or a group as chips. A small card has a dot for each job and the first
 * job in a word; the word gives way when the card's own name needs the room (board.css), so it
 * can be squeezed down to its dots and no further.
 */
export function JobChips({ chips, small = false }: { chips: readonly JobChip[]; small?: boolean }): ReactNode {
  if (chips.length === 0) return null;
  if (small) {
    const first = chips[0]!;
    return (
      <span className="bjob-mini" title={chips.map((c) => c.label).join(' + ')} style={{ minWidth: chips.length * JOB_DOT.size + (chips.length - 1) * JOB_DOT.gap }}>
        <span className="bjob-dots">{chips.map((c) => <i key={c.job} className={`bjob-dot job-${c.job}`} />)}</span>
        <span className={`bjob-word job-${first.job}`}>{first.short}</span>
      </span>
    );
  }
  return <>{chips.map((c) => <span key={c.job} className={`bjob job-${c.job}`} title={c.about}>{c.label}</span>)}</>;
}
