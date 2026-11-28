/** Small pieces shared by the screens. */
import type { ReactNode } from 'react';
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
