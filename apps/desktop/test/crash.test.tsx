/** The screen the app falls back to when another one fails: it must say what happened and always offer a way out. */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BrokenInspector } from '../src/ui/Builder.tsx';
import { Crash, CrashCard, Guard, storedProject } from '../src/ui/Crash.tsx';
import { projectOf } from './project-helpers.ts';
import { visibleText } from './render.ts';

const nothing = (): void => {};

describe('the crash screen', () => {
  it('says what failed, that nothing was written, and how to go on', () => {
    const page = visibleText(renderToString(<CrashCard message="the table has no places" project={null} onRetry={nothing} onWorld={nothing} onEmpty={nothing} />));
    expect(page).toContain('Something went wrong on this screen');
    expect(page).toContain('the table has no places');
    expect(page).toContain('Nothing was written.');
    expect(page).toContain('Try again');
    expect(page).toContain('Open the World screen');
    // With nothing built there is nothing to remove.
    expect(page).not.toContain('Start with an empty project');
  });

  it('hands the project over before it offers to start empty, and asks twice', () => {
    const project = JSON.stringify(projectOf([['cup', 'UEFA/SCOT']]));
    const html = renderToString(<CrashCard message="boom" project={project} onRetry={nothing} onWorld={nothing} onEmpty={nothing} />);
    expect(html).toMatch(/<textarea[^>]*readOnly=""[^>]*>/);
    expect(visibleText(html)).toContain('"kind":"cup"');
    // The first click only arms it.
    expect(visibleText(html)).toContain('Start with an empty project');
    expect(visibleText(html)).not.toContain('Click again to start empty');
  });

  it('only counts a stored project that holds a design', () => {
    const project = JSON.stringify(projectOf([['cup', 'UEFA/SCOT']]));
    expect(storedProject(() => project)).toBe(project);
    expect(storedProject(() => null)).toBeNull();
    expect(storedProject(() => '{"version":1,"designs":[]}')).toBeNull();
    expect(storedProject(() => 'not json')).toBeNull();
    expect(storedProject(() => { throw new Error('storage is off'); })).toBeNull();
  });

  it('stays out of the way while nothing fails, and turns any failure into a message', () => {
    expect(renderToString(<Crash storageKey="k"><p>all good</p></Crash>)).toBe('<p>all good</p>');
    expect(Guard.getDerivedStateFromError(new Error('no such group'))).toEqual({ message: 'no such group' });
    expect(Guard.getDerivedStateFromError('plain text')).toEqual({ message: 'plain text' });
  });

  it('lets a competition whose settings cannot be shown be taken out of the project', () => {
    const page = visibleText(renderToString(<BrokenInspector message="zones is undefined" onRemove={nothing} />));
    expect(page).toContain('These settings cannot be shown');
    expect(page).toContain('zones is undefined');
    expect(page).toContain('The rest of the project is untouched.');
    expect(page).toContain('Remove this competition');
  });
});
