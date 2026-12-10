/**
 * FC 27's compdata limits as meters (the engine's limits.ts, model/limits.ts): the game budget
 * on the Import screen shows all of them, the Export panel the ones that are passed or close.
 *
 * Samer, 9 Dec 2026: a meter is amber with less than a tenth left, and a passed limit is never
 * held: the export raises it in LIVE_EDITOR_LIMITS.json, and the game then needs Live Editor.
 * A count by CompForge's own reading says so, and nothing is said about the ones nobody counts
 * but that they are not counted.
 */
import type { ReactNode } from 'react';
import { EXPORT_LIVE_EDITOR_LIMITS } from '@compforge/engine';
import { plural } from '../model/format.ts';
import { metersToShow, type LimitMeter } from '../model/limits.ts';

const fmt = (n: number): string => n.toLocaleString('en-GB');

const STATE_CLASS: Readonly<Record<LimitMeter['state'], string>> = {
  room: '', close: ' is-close', over: ' is-over', untouched: '', uncounted: '',
};

/** What a meter says under its numbers. */
function meterWords(meter: LimitMeter): string {
  switch (meter.state) {
    case 'over':
      return `Passed: an export raises ${meter.key} to ${fmt(meter.raiseTo ?? 0)} for Live Editor.`;
    case 'close':
      return `${fmt((meter.own ?? 0) - (meter.count ?? 0))} left: less than a tenth.`;
    case 'untouched':
      return 'Passed through as it is: its 64 rows are the 64 clubs a league can hold.';
    case 'room':
      return `${fmt((meter.own ?? 0) - (meter.count ?? 0))} left.`;
    case 'uncounted':
      return 'Not counted.';
  }
}

/** One limit: its label, what the game holds with the project in it of FC 27's own number, and a bar. */
export function LimitMeterRow({ meter }: { meter: LimitMeter }): ReactNode {
  const count = meter.count ?? 0;
  const own = meter.own ?? 0;
  return (
    <div className={`limit-meter${STATE_CLASS[meter.state]}`} title={`${meter.key}. ${meter.about}`}>
      <div className="limit-head">
        <span className="limit-label">
          {meter.label}
          {meter.reading === 'reading' && <span className="limit-reading">CompForge&apos;s reading</span>}
        </span>
        <span className="limit-count">
          <b>{fmt(count)}</b> of {fmt(own)}
          {meter.yours !== 0 && <span className="limit-yours">{meter.yours > 0 ? '+' : ''}{fmt(meter.yours)} yours</span>}
        </span>
      </div>
      <span className="meter-bar" role="meter" aria-label={meter.label} aria-valuemin={0} aria-valuemax={own} aria-valuenow={count}>
        <span style={{ width: `${own > 0 ? Math.min(100, (count / own) * 100) : 0}%` }} />
      </span>
      <span className="limit-words">{meterWords(meter)}</span>
    </div>
  );
}

/** The limits nobody knows what the game counts for, in one line. */
function Uncounted({ meters }: { meters: readonly LimitMeter[] }): ReactNode {
  if (meters.length === 0) return null;
  return (
    <p className="meter-note">
      Not counted, because nobody knows what the game counts for them: {meters.map((m) => `${m.label.toLowerCase()} (${fmt(m.own ?? 0)})`).join(', ')}.
    </p>
  );
}

/** Every limit, for the game budget. */
export function LimitMeters({ meters }: { meters: readonly LimitMeter[] }): ReactNode {
  const { uncounted } = metersToShow(meters);
  const counted = meters.filter((m) => m.state !== 'uncounted');
  const passed = meters.filter((m) => m.state === 'over').length;
  return (
    <section className="limits" aria-label="FC 27's limits">
      <h4 className="limits-title">FC 27&apos;s limits</h4>
      <p className="meter-note">
        What the compdata files hold with your project in them, against the most FC 27 holds of each (Live Editor&apos;s numbers for FC 27).
        A meter turns amber with less than a tenth left.{' '}
        {passed > 0
          ? `${passed === 1 ? 'One is' : `${passed} are`} passed: an export raises ${passed === 1 ? 'it' : 'them'} in LIVE_EDITOR_LIMITS.json, and the game then needs Live Editor.`
          : 'A limit that is passed is raised by the export, for Live Editor.'}
      </p>
      <div className="limit-list">
        {counted.map((m) => <LimitMeterRow key={m.limit} meter={m} />)}
      </div>
      <Uncounted meters={uncounted} />
    </section>
  );
}

/** The limits an export passes or comes close to, for the Export panel. */
export function ExportLimits({ meters, writes }: { meters: readonly LimitMeter[]; writes: boolean }): ReactNode {
  if (meters.length === 0) return null;
  const { shown, others, uncounted } = metersToShow(meters);
  const passed = shown.filter((m) => m.state === 'over');
  return (
    <div className="export-limits">
      {passed.length > 0 ? (
        <p className="export-warn">
          This project passes {plural(passed.length, "of FC 27's limits", "of FC 27's limits")}.{' '}
          {writes ? 'The export raises' : 'Once the export can be made, it raises'} {passed.length === 1 ? 'it' : 'them'} in{' '}
          <code>{EXPORT_LIVE_EDITOR_LIMITS}</code>: start the game with Live Editor, which reads that file from where the compdata files go in FET.
          Without Live Editor the game keeps its own numbers.
        </p>
      ) : (
        <p className="muted">FC 27&apos;s limits: none is passed.</p>
      )}
      {shown.length > 0 && <div className="limit-list">{shown.map((m) => <LimitMeterRow key={m.limit} meter={m} />)}</div>}
      <p className="muted">
        {others.length > 0 && `${others.length === 1 ? 'The other one has' : `The other ${others.length} have`} more than a tenth left. `}
        {uncounted.length > 0 && `${uncounted.length} ${uncounted.length === 1 ? 'is' : 'are'} not counted, because nobody knows what the game counts for ${uncounted.length === 1 ? 'it' : 'them'}.`}
      </p>
    </div>
  );
}
