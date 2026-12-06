/**
 * The Kits screen rendered to HTML, through the same `Screens` the app renders (CLAUDE.md
 * section 10). The kit maker's pictures are handed in as data, so no dev server and no
 * Python is needed. The clubs are made up (made-helpers.ts).
 */
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KIT_SLOTS, paintedKit } from '@compforge/engine';
import { Screens, type ProjectProps } from '../src/App.tsx';
import { teamName } from '../src/model/names.ts';
import type { ProjectState } from '../src/project/design.ts';
import { newKit, paintAll, pictureKey, setKit, withColor, withPattern } from '../src/project/kits.ts';
import { kitsHref, parseHash } from '../src/router.ts';
import { NO_KIT_PICTURES, type KitsUi } from '../src/ui/Kits.tsx';
import type { Workspace } from '../src/workspace/load.ts';
import { clubWorkspace, stockCtx, stockWorkspace } from './helpers.ts';
import { at, clubOf, LEAGUE, madeProject } from './made-helpers.ts';
import { visibleText } from './render.ts';

const base = clubWorkspace();
const state = madeProject();
const painted = paintAll(at(state).ctx, state);
const [STARS, NILE] = [20000, 20001];

/** The Kits screen with a project open, as the app renders it: every screen reads the working data. */
function page(hash: string, project: ProjectState, kits: Partial<KitsUi> = {}): string {
  const { working, ctx } = at(project);
  const inProject: Workspace = { ...base, model: working.model, issues: working.issues, counts: working.counts };
  const props: ProjectProps = { state: project, working, onChange: () => {}, phase: { step: 'idle' }, onExport: () => {} };
  return renderToString(
    <Screens ws={inProject} ctx={ctx} route={parseHash(hash)} memory={{ world: null, competition: null }} project={props} kits={{ ...NO_KIT_PICTURES, ...kits }} />,
  );
}
const words = (hash: string, project: ProjectState, kits: Partial<KitsUi> = {}): string => visibleText(page(hash, project, kits));

describe('Kits screen', () => {
  it('is a screen of its own in the navigation, and its tab keeps the club that is open', () => {
    const stock = renderToString(<Screens ws={stockWorkspace()} ctx={stockCtx()} route={parseHash('#/world/UEFA/ENGL')} memory={{ world: null, competition: null }} />);
    expect(stock).toMatch(/<a href="#\/kits" class="">Kits<\/a>/);
    expect(page('#/kits', state)).toMatch(/<a href="#\/kits" class="is-on" aria-current="page">Kits<\/a>/);
    expect(page(kitsHref(NILE), state)).toMatch(/<a href="#\/kits\/20001" class="is-on" aria-current="page">Kits<\/a>/);
  });

  it('says where kits come from when the project makes no club', () => {
    const empty = renderToString(<Screens ws={stockWorkspace()} ctx={stockCtx()} route={parseHash('#/kits')} memory={{ world: null, competition: null }} />);
    expect(visibleText(empty)).toContain('No clubs to paint kits for yet. Kits are painted for the clubs CompForge makes. Import a league and make its clubs on the Import screen ; they are listed here then.');
    expect(empty).toContain('<a href="#/import">Import screen</a>');
    expect(empty).not.toContain('class="sidebar"');
  });

  it('lists the made clubs, and offers to paint them all', () => {
    const html = page('#/kits', state);
    const text = visibleText(html);
    // The clubs of the league on the left, each not painted yet.
    expect(html).toContain('<span class="side-label">Nile league</span>');
    expect(html.match(/<a href="#\/kits\/\d+" class="side-nation/g)).toHaveLength(4);
    expect(text).toContain('Delta Stars not painted Nile City not painted Delta Port not painted Canal Bank of Sinai not painted');
    expect(text).toContain('Kits 4 clubs · 0 painted');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary">Paint kits for all 4 clubs<\/button>/);
    expect(html).not.toContain('Take the painted kits off');
    // With no club named the first one is open.
    expect(html).toMatch(/<a href="#\/kits\/20000" class="side-nation is-selected is-empty" aria-current="page">/);
    expect(text).toContain(`Delta Stars team 20000 · made like ${teamName(at(state).ctx, clubOf(state, STARS).spec.like)} · Nile league`);
  });

  it('shows what the rule would paint a club that is not painted, and offers it', () => {
    const like = teamName(at(state).ctx, clubOf(state, STARS).spec.like);
    const stars = words('#/kits', state);
    expect(stars).toContain(`The world database has no colours for it, so by rule it is painted in the colours of ${like}, the club it is made like.`);
    expect(stars).toContain(`Not painted: it has the kit rows of ${like} under its own team id, and no textures of its own.`);
    expect(stars).toContain('What the rule would paint it : a home, an away and a goalkeeper kit. Each can be changed once it is painted.');
    expect(stars).toContain(`Home kit The colours of ${like}'s home kit: the source has none for this club.`);
    expect(stars).toContain(`Goalkeeper kit The colours of ${like}'s goalkeeper kit: the source has none for this club.`);

    const html = page(kitsHref(NILE), state);
    const nile = visibleText(html);
    expect(nile).toContain('The world database has 2 colours for it: #cc0000 #ffffff');
    expect(nile).toContain("Home kit The club's own colours, from the world database.");
    expect(nile).toContain('Away kit Made up from the home kit: no source names it.');
    expect(nile).toContain('Its row in teamkits.txt: #cc0000 93% of the shirt · #ffffff 6% · shorts #ffffff · numbers #dcdcdc');
    expect(html).toMatch(/<button type="button" class="imp-btn is-primary">Paint these kits<\/button>/);
    // What is only shown cannot be changed: no pattern to pick, no colour to set, nothing to take out.
    expect(html).not.toContain('<select');
    expect(html).not.toContain('type="color"');
    expect(html).not.toContain('Take it out');
    // Until the kit maker has painted them there is no picture.
    expect(html).not.toContain('<img');
    expect(html.match(/The kit maker is painting it\.\.\./g)).toHaveLength(3);
  });

  it('shows the kits of a painted club with everything that can be changed about them', () => {
    const html = page(kitsHref(NILE), painted);
    const text = visibleText(html);
    expect(text).toContain('Kits 4 clubs · 4 painted · 12 kits');
    expect(html).toContain('<button type="button" class="imp-btn is-quiet" title="Every club has the kit rows of the club it is made like again">Take the painted kits off all 4 clubs</button>');
    expect(html).not.toContain('Paint kits for');
    expect(text).toContain('Nile City 3 kits');
    // Its home colours next to its name on the left.
    expect(html).toContain('style="background:linear-gradient(135deg, #cc0000 0 58%, #ffffff 58% 100%)"');
    for (const title of ['Home kit', 'Away kit', 'Goalkeeper kit']) expect(html).toContain(`<h3>${title}</h3>`);
    // A pattern, the colours, sleeves and side panels for each kit.
    expect(html.match(/<span class="bfield-label">Pattern<\/span>/g)).toHaveLength(3);
    expect(html).toContain('<option value="plain" selected="">Plain</option><option value="stripes">Stripes</option><option value="hoops">Hoops</option><option value="halves">Halves</option><option value="sash">Sash</option><option value="chevron">Chevron</option>');
    expect(html).toContain('<input type="color" value="#cc0000"/><code>#cc0000</code>');
    expect(text).toContain('Shirt #cc0000 Second colour #cc0000 As the shirt Collar and cuffs #ffffff As the shirt again Sleeves');
    expect(text).toContain('Shorts #ffffff As the shirt again Numbers and names #dcdcdc By rule: light on a dark shirt, dark on a light one');
    // A plain kit has no side to turn round.
    expect(text).not.toContain('The other way round');
    // The home kit stays; the other two can be taken out, and a third and a fourth added.
    expect(html.match(/>Take it out<\/button>/g)).toHaveLength(2);
    expect(html).toMatch(/<button type="button" class="imp-btn">Add a third kit<\/button><button type="button" class="imp-btn">Add a fourth kit<\/button>/);
    // A shirt of one colour: its row says the colour once here.
    expect(text).toContain('Its row in teamkits.txt: #f2c200 100% of the shirt · shorts #f2c200 · numbers #0c0c0c');
    expect(html).toContain(`<button type="button" class="imp-btn is-quiet" title="It has the kit rows of ${teamName(at(state).ctx, clubOf(state, NILE).spec.like)} again">Take its painted kits off</button>`);
    // Nothing was changed by hand, so there is nothing to paint by rule again.
    expect(html).not.toContain('Paint it by rule again');
    expect(text).toContain("the kit maker then paints their textures into the export's kits folder, in a folder named 20001.");
    expect(text).toContain('What is painted, and what is not');
  });

  it('a kit that was changed by hand says so, and can be painted by rule again', () => {
    const home = clubOf(painted, NILE).spec.kits!.kits[0]!;
    const sash = setKit(painted, LEAGUE, clubOf(painted, NILE).source, { ...withColor(withPattern(home, 'sash'), 'number', '#ffff00'), mirror: true });
    const html = page(kitsHref(NILE), sash);
    const text = visibleText(html);
    expect(text).toContain('Home kit Changed by hand.');
    expect(html).toContain('<option value="sash" selected="">Sash</option>');
    expect(text).toContain('Second colour (the sash) #ffffff As the shirt again');
    expect(html).toMatch(/<input type="checkbox" checked=""\/><span>The other way round<\/span>/);
    expect(text).toContain('Numbers and names #ffff00 By rule: light on a dark shirt, dark on a light one again');
    expect(html).toContain('>Paint it by rule again</button>');
    // The other two are as the rule gave them.
    expect(text).toContain('Away kit Made up from the home kit: no source names it.');
  });

  it('a third kit is one that was added by hand: the rule paints three', () => {
    const club = clubOf(painted, NILE);
    const third = newKit(at(painted).ctx, club, KIT_SLOTS.third)!;
    const html = page(kitsHref(NILE), setKit(painted, LEAGUE, club.source, third));
    const text = visibleText(html);
    expect(text).toContain('Nile City 4 kits');
    // Shirt and collar of the home kit the other way round, to start from.
    expect(text).toContain('Third kit Added by hand: the rule paints no third kit.');
    expect(text).toContain('Its row in teamkits.txt: #ffffff 93% of the shirt · #cc0000 6% · shorts #ffffff · numbers #0c0c0c');
    expect(html.match(/>Take it out<\/button>/g)).toHaveLength(3);
    expect(html).toMatch(/<button type="button" class="imp-btn">Add a fourth kit<\/button>/);
    expect(html).not.toContain('Add a third kit');
    // Painting by rule again would take it out, so that is on offer.
    expect(html).toContain('>Paint it by rule again</button>');
  });

  it("shows the kit maker's pictures for the kits it has painted", () => {
    const kits = clubOf(painted, NILE).spec.kits!.kits;
    const key = pictureKey(paintedKit(kits[0]!));
    const pictures = new Map([[key, { flat: 'data:image/png;base64,RkxBVA==', shirt: 'data:image/png;base64,U0hJUlQ=' }]]);
    const html = page(kitsHref(NILE), painted, { pictures });
    expect(html).toContain('<img src="data:image/png;base64,U0hJUlQ=" alt="Nile City, home kit: the shirt, front and back"/>');
    expect(html).toContain('<img src="data:image/png;base64,RkxBVA==" alt="Nile City, home kit: the shirt&#x27;s texture, laid out flat"/>');
    // The other two are still to come.
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html.match(/The kit maker is painting it\.\.\./g)).toHaveLength(2);
  });

  it('says so when the kit maker could not paint', () => {
    const why = 'The kit maker is a Python tool, and "python" was not found.';
    const html = page(kitsHref(NILE), painted, { error: why });
    expect(visibleText(html)).toContain(`The kit maker could not paint the pictures: ${why} Try again`);
    expect(html.match(/No picture: the kit maker did not paint it\./g)).toHaveLength(3);
    // The kits can be changed all the same: the pictures are only pictures.
    expect(html.match(/<span class="bfield-label">Pattern<\/span>/g)).toHaveLength(3);
  });

  it('an address that names no made club says so', () => {
    const text = words('#/kits/99', painted);
    expect(text).toContain('Nothing at "99". No club CompForge makes has that team id. Choose one on the left.');
    expect(text).toContain('Nile City 3 kits');
  });
});
