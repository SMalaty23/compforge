/** One file's lines, exactly as they are written, with their line numbers. Used by the Compdata view and the Structure inspector. */
import { useState, type ReactNode } from 'react';
import type { CompdataFile } from '../model/compdata.ts';
import { plural } from '../model/format.ts';
import { Dotted } from './bits.tsx';

const LINES_SHOWN = 14;

export function FileCard({ file, shown = LINES_SHOWN }: { file: CompdataFile; shown?: number }): ReactNode {
  const [all, setAll] = useState(false);
  const lines = all ? file.lines : file.lines.slice(0, shown);
  const width = String(file.lines[file.lines.length - 1]?.line ?? 0).length;
  return (
    <section className="file-card" aria-label={`${file.file}.txt`}>
      <div className="file-head">
        <span className="file-name">{file.file}.txt</span>
        <span className="file-why"><Dotted parts={[file.why, plural(file.lines.length, 'line')]} /></span>
      </div>
      <pre className="file-lines">
        {lines.map((l) => (
          <span key={l.line} className={l.pointsHere ? 'file-line is-pointer' : 'file-line'} title={l.pointsHere ? 'A row of another object that points here' : undefined}>
            <span className="file-no">{String(l.line).padStart(width, ' ')}</span>
            {l.text}
            {'\n'}
          </span>
        ))}
      </pre>
      {file.lines.length > shown && (
        <button type="button" className="more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? 'Show fewer lines' : `Show all ${file.lines.length.toLocaleString('en-GB')} lines`}
        </button>
      )}
    </section>
  );
}
