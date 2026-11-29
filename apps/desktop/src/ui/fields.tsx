/**
 * The inspector's fields: a label, the control, a hint. Shared by the Builder's forms, the
 * block editor and the form that adds a country.
 */
import { useState, type ReactNode } from 'react';
import { SEASON, SORT_RULES, type SeasonWindow } from '@compforge/engine';
import { sortLabel, type Choice } from '../model/builder.ts';

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }): ReactNode {
  return (
    <label className="bfield">
      <span className="bfield-label">{label}</span>
      {children}
      {hint !== undefined && <span className="bfield-hint">{hint}</span>}
    </label>
  );
}

export function NumberField({ label, value, min, max, hint, onChange }: {
  label: string; value: number; min?: number; max?: number; hint?: string; onChange: (value: number) => void;
}): ReactNode {
  // What is being typed, while it is not a whole number yet (an emptied field, a lone minus). It is never passed on.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label} {...(hint !== undefined ? { hint } : {})}>
      <input
        type="number" value={draft ?? (Number.isFinite(value) ? String(value) : '')} min={min} max={max}
        onChange={(e) => {
          const text = e.currentTarget.value;
          const n = Number(text);
          if (text !== '' && Number.isInteger(n)) {
            setDraft(null);
            onChange(n);
          } else {
            setDraft(text);
          }
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  );
}

export function TextField({ label, value, hint, onChange }: { label: string; value: string; hint?: string; onChange: (value: string) => void }): ReactNode {
  return (
    <Field label={label} {...(hint !== undefined ? { hint } : {})}>
      <input type="text" value={value} spellCheck={false} onChange={(e) => onChange(e.currentTarget.value)} />
    </Field>
  );
}

export function SelectField<T extends string | number>({ label, value, choices, hint, onChange }: {
  label: string; value: T; choices: readonly Choice<T>[]; hint?: string; onChange: (value: T) => void;
}): ReactNode {
  const known = choices.some((c) => c.value === value);
  return (
    <Field label={label} {...(hint !== undefined ? { hint } : {})}>
      <select
        value={String(value)}
        onChange={(e) => {
          const picked = choices.find((c) => String(c.value) === e.currentTarget.value);
          if (picked) onChange(picked.value);
        }}
      >
        {/* A value that is not on the list (a saved project, a league that is gone) stays visible instead of silently changing. */}
        {!known && <option value={String(value)}>{String(value) === '' ? 'Pick one' : `${String(value)} (not found)`}</option>}
        {choices.map((c) => <option key={String(c.value)} value={String(c.value)}>{c.label}</option>)}
      </select>
    </Field>
  );
}

export function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }): ReactNode {
  return (
    <label className="bcheck">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      <span>{label}</span>
    </label>
  );
}

export const GAMES: readonly Choice<number>[] = [
  { value: 1, label: 'Once' }, { value: 2, label: 'Twice' }, { value: 3, label: '3 times' }, { value: 4, label: '4 times' },
];

export const SEASONS: readonly (Choice & { window: SeasonWindow })[] = [
  { value: 'JUL', label: 'August to May', window: SEASON.JUL },
  { value: 'JAN', label: 'February to October', window: SEASON.JAN },
];

export function SeasonField({ value, onChange }: { value: SeasonWindow; onChange: (window: SeasonWindow) => void }): ReactNode {
  const current = SEASONS.find((s) => s.window.firstDay === value.firstDay && s.window.lastDay === value.lastDay)?.value ?? 'JUL';
  return (
    <SelectField
      label="Season" value={current} choices={SEASONS}
      hint="Rounds are put on Saturdays across these months, with Wednesdays added when there are too many."
      onChange={(v) => onChange(SEASONS.find((s) => s.value === v)!.window)}
    />
  );
}

/** Tie-breakers in order: click one to take it out, pick one to add it at the end. */
export function SortField({ value, onChange }: { value: readonly string[]; onChange: (rules: string[]) => void }): ReactNode {
  const left = SORT_RULES.filter((r) => !value.includes(r));
  return (
    <div className="bfield">
      <span className="bfield-label">Tie-breakers, in order</span>
      <div className="bchips">
        {value.map((rule) => (
          <button key={rule} type="button" className="bchip" title={`${rule}: click to take it out`} onClick={() => onChange(value.filter((r) => r !== rule))}>
            {sortLabel(rule)} <span aria-hidden="true">×</span>
          </button>
        ))}
        {left.length > 0 && (
          <select className="bchip-add" value="" aria-label="Add a tie-breaker" onChange={(e) => e.currentTarget.value !== '' && onChange([...value, e.currentTarget.value])}>
            <option value="">+ add</option>
            {left.map((rule) => <option key={rule} value={rule}>{sortLabel(rule)}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}
