// compdata.js — FC 27 compdata model: parse -> model -> validate -> serialize (with full ID renumbering)
(function (root) {
  'use strict';

  const FILES = ['compobj', 'settings', 'standings', 'advancement', 'schedule', 'tasks',
    'initteams', 'objectives', 'weather', 'compids', 'activeteams'];

  const LEVEL = { 0: 'root', 1: 'confed', 2: 'nation', 3: 'comp', 4: 'stage', 5: 'group', 6: 'special' };

  // settings keys whose VALUE is a compobj id (must be remapped on renumber)
  const REF_KEYS = new Set(['rule_suspension', 'advance_standingskeep', 'advance_pointskeep', 'schedule_forcecomp',
    'advance_teamcompdependency', 'advance_lsp_force_stage_logic', 'advance_maxteamsstageref', 'standings_checkrank',
    'advance_standingsrank', 'schedule_use_dates_comp', 'advance_2026_wc_third_place_setup']);

  // tasks: which param columns (p1..p3 => idx 4..6) are compobj ids, per action
  const TASK_PARAM_REFS = {
    UpdateTable: [4],
    FillFromCompTable: [4],
    FillFromCompTablePosBackupSameLeague: [4],
    FillFromCompTableBackupLeague: [4],
  };

  function splitLines(text) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const trailing = text.endsWith(eol);
    let lines = text.split(eol);
    if (trailing) lines.pop();
    return { lines, eol, trailing };
  }

  function parse(files) {
    const m = { meta: {}, nodes: new Map(), rows: {} };
    for (const f of FILES) {
      const t = files[f];
      if (t == null) { m.rows[f] = []; m.meta[f] = { eol: '\r\n', trailing: true, missing: true }; continue; }
      const { lines, eol, trailing } = splitLines(t);
      m.meta[f] = { eol, trailing };
      m.rows[f] = lines.map(l => l.split(','));
    }
    // compobj tree
    m.order = [];
    for (const r of m.rows.compobj) {
      const id = +r[0];
      const n = { id, level: +r[1], short: r[2], long: r[3], parent: +r[4], children: [], extra: r.slice(5) };
      m.nodes.set(id, n);
      m.order.push(id);
    }
    for (const n of m.nodes.values()) {
      const p = m.nodes.get(n.parent);
      if (p && p !== n) p.children.push(n.id);
    }
    m.rootId = m.order[0];
    index(m);
    return m;
  }

  // Build lookup indexes used by UI + validator
  function index(m) {
    const by = (rows, col = 0) => { const x = new Map(); rows.forEach(r => { const k = +r[col]; if (!x.has(k)) x.set(k, []); x.get(k).push(r); }); return x; };
    m.idx = {
      settings: by(m.rows.settings),
      standings: by(m.rows.standings),
      advFrom: by(m.rows.advancement, 0),
      advTo: by(m.rows.advancement, 2),
      schedule: by(m.rows.schedule),
      tasks: by(m.rows.tasks),
      tasksTarget: by(m.rows.tasks, 3),
      objectives: by(m.rows.objectives),
      initteams: by(m.rows.initteams),
    };
    // asset id -> comp id (leagues referenced by FillFromLeague use asset ids)
    m.assetToComp = new Map();
    for (const [id, rows] of m.idx.settings) for (const r of rows) if (r[1] === 'asset_id') { if (!m.assetToComp.has(+r[2])) m.assetToComp.set(+r[2], id); }
  }

  function setting(m, id, key) { const r = (m.idx.settings.get(id) || []).find(r => r[1] === key); return r ? r[2] : undefined; }
  function settingsAll(m, id, key) { return (m.idx.settings.get(id) || []).filter(r => r[1] === key).map(r => r[2]); }

  function compOf(m, id) { let n = m.nodes.get(id); while (n && n.level !== 3 && n.level !== 6) n = m.nodes.get(n.parent); return n; }

  function dfsOrder(m) {
    const out = [];
    const walk = id => { out.push(id); for (const c of m.nodes.get(id).children) walk(c); };
    walk(m.rootId);
    return out;
  }

  // ---- serialization with renumbering ----
  function serialize(m) {
    const order = dfsOrder(m);
    const map = new Map(); order.forEach((oldId, i) => map.set(oldId, i));
    const R = v => { const n = +v; return map.has(n) ? String(map.get(n)) : v; };
    let changed = 0;
    const R2 = v => { const o = R(v); if (o !== v) changed++; return o; };
    const out = {};
    const join = (f, rows) => { const { eol, trailing } = m.meta[f]; out[f] = rows.map(r => r.join(',')).join(eol) + (trailing && rows.length ? eol : ''); };

    join('compobj', order.map(id => { const n = m.nodes.get(id); return [map.get(id), n.level, n.short, n.long, n.parent === -1 || !map.has(n.parent) ? n.parent : map.get(n.parent), ...n.extra]; }));
    // other files: sort rows by remapped primary id (stable) so file stays grouped like the game expects
    const remapRows = (f, fn) => {
      const rows = m.rows[f].map((r, i) => { const c = fn(r.slice()); return { c, i }; });
      return rows.map(x => x.c);
    };
    const stableSortBy0 = rows => rows.map((r, i) => [r, i]).sort((a, b) => (+a[0][0] - +b[0][0]) || (a[1] - b[1])).map(x => x[0]);
    const needsSort = m._dirty;

    let s = remapRows('settings', r => { r[0] = R2(r[0]); if (REF_KEYS.has(r[1])) r[2] = R2(r[2]); return r; });
    join('settings', needsSort ? stableSortBy0(s) : s);
    s = remapRows('standings', r => { r[0] = R2(r[0]); return r; }); join('standings', needsSort ? stableSortBy0(s) : s);
    s = remapRows('advancement', r => { r[0] = R2(r[0]); r[2] = R2(r[2]); return r; }); join('advancement', s);
    s = remapRows('schedule', r => { r[0] = R2(r[0]); return r; }); join('schedule', needsSort ? stableSortBy0(s) : s);
    s = remapRows('tasks', r => { r[0] = R2(r[0]); r[3] = R2(r[3]); for (const c of (TASK_PARAM_REFS[r[2]] || [])) r[c] = R2(r[c]); return r; });
    join('tasks', needsSort ? stableSortBy0(s) : s);
    s = remapRows('initteams', r => { r[0] = R2(r[0]); return r; }); join('initteams', s);
    s = remapRows('objectives', r => { r[0] = R2(r[0]); return r; }); join('objectives', needsSort ? stableSortBy0(s) : s);
    s = remapRows('weather', r => { r[0] = R2(r[0]); return r; }); join('weather', s);
    s = remapRows('compids', r => { r[0] = R2(r[0]); return r; }); join('compids', needsSort ? stableSortBy0(s) : s);
    join('activeteams', m.rows.activeteams);
    return { files: out, idMap: map, refsChanged: changed };
  }

  // ---- validator ----
  function validate(m) {
    const issues = [];
    const E = (sev, file, id, msg) => issues.push({ sev, file, id, msg });
    const has = id => m.nodes.has(id);
    // compobj structure
    const seen = new Set();
    m.order.forEach((id, i) => { if (seen.has(id)) E('error', 'compobj', id, `Duplicate id ${id}`); seen.add(id); if (id !== i) E('error', 'compobj', id, `IDs not sequential: line ${i + 1} has id ${id}`); });
    for (const n of m.nodes.values()) {
      if (n.id === m.rootId) continue;
      if (!has(n.parent)) { E('error', 'compobj', n.id, `${n.short}: parent ${n.parent} doesn't exist`); continue; }
      const p = m.nodes.get(n.parent);
      if (n.level === 5 && !(p.level === 4 || p.level === 5 || p.level === 6)) E('error', 'compobj', n.id, `Group ${n.short} sits under a ${LEVEL[p.level]}`);
      if (n.level === 4 && p.level !== 3) E('error', 'compobj', n.id, `Stage ${n.short} sits under a ${LEVEL[p.level]}`);
    }
    const dfs = dfsOrder(m);
    if (dfs.some((id, i) => id !== m.order[i])) E('warn', 'compobj', null, 'File order is not tree order — export will renumber');
    // references in other files
    const chk = (f, col, label) => m.rows[f].forEach((r, i) => { const v = +r[col]; if (!has(v)) E('error', f, v, `Line ${i + 1}: ${label} ${v} doesn't exist in compobj`); });
    chk('settings', 0, 'id'); chk('standings', 0, 'group'); chk('advancement', 0, 'from-group'); chk('advancement', 2, 'to-group');
    chk('schedule', 0, 'id'); chk('tasks', 0, 'comp'); chk('tasks', 3, 'target'); chk('objectives', 0, 'group');
    chk('weather', 0, 'nation'); chk('compids', 0, 'comp'); chk('initteams', 0, 'comp');
    m.rows.settings.forEach((r, i) => { if (REF_KEYS.has(r[1]) && !has(+r[2])) E('error', 'settings', +r[0], `Line ${i + 1}: ${r[1]} → ${r[2]} doesn't exist`); });
    m.rows.tasks.forEach((r, i) => { for (const c of (TASK_PARAM_REFS[r[2]] || [])) if (!has(+r[c])) E('error', 'tasks', +r[0], `Line ${i + 1}: ${r[2]} references ${r[c]} which doesn't exist`); });
    // advancement slot math
    const filled = new Map();
    m.rows.advancement.forEach((r, i) => {
      const to = +r[2], slot = +r[3], from = +r[0], pos = +r[1];
      const cap = (m.idx.standings.get(to) || []).length;
      const fcap = (m.idx.standings.get(from) || []).length;
      if (cap && slot > cap) E('error', 'advancement', to, `Line ${i + 1}: sends a team into slot ${slot} of ${name(m, to)} but it only has ${cap} slots`);
      if (fcap && pos > fcap) E('error', 'advancement', from, `Line ${i + 1}: takes position ${pos} from ${name(m, from)} but it only has ${fcap} teams`);
      if (slot > 0) { const k = to + ':' + slot; if (filled.has(k)) E('warn', 'advancement', to, `Slot ${slot} of ${name(m, to)} filled twice (lines ${filled.get(k)} & ${i + 1})`); else filled.set(k, i + 1); }
    });
    // standings contiguity
    for (const [g, rows] of m.idx.standings) { rows.forEach((r, i) => { if (+r[1] !== i) E('warn', 'standings', g, `${name(m, g)}: positions not 0..n-1`); }); }
    // comps present in compids
    const cids = new Set(m.rows.compids.map(r => +r[0]));
    for (const n of m.nodes.values()) if ((n.level === 3) && !cids.has(n.id)) E('info', 'compids', n.id, `${n.short} not listed in compids.txt`);
    // leagues: a group with standings but no schedule anywhere in its stage
    for (const n of m.nodes.values()) if (n.level === 4) {
      const t = setting(m, n.id, 'match_stagetype');
      if (t && t !== 'SETUP' && !m.idx.schedule.has(n.id) && !n.children.some(c => m.idx.schedule.has(c))) E('warn', 'schedule', n.id, `${compOf(m, n.id)?.short} ${n.short} (${t}) has no schedule rows`);
    }
    return issues;
  }

  function name(m, id) { const n = m.nodes.get(id); if (!n) return '#' + id; const c = compOf(m, id); return c && c !== n ? `${c.short}/${(m.nodes.get(n.parent) || {}).short || ''}/${n.short}` : n.short; }

  // ---- templates: build a competition as a subtree + rows, using temp ids (negative) ----
  function addCompetition(m, parentId, spec) {
    let next = Math.max(...m.nodes.keys()) + 1;
    const mk = (level, short, long, parent) => { const id = next++; const n = { id, level, short, long, parent, children: [], extra: [] }; m.nodes.set(id, n); m.nodes.get(parent).children.push(id); m.order.push(id); return id; };
    const S = (id, k, v) => m.rows.settings.push([String(id), k, String(v)]);
    const st = (g, n) => { for (let i = 0; i < n; i++) m.rows.standings.push([String(g), String(i)]); };
    const T = (...a) => m.rows.tasks.push(a.map(String));
    const sched = (id, day, round, mn, mx, time) => m.rows.schedule.push([id, day, round, mn, mx, time].map(String));
    const created = { comp: null, stages: [] };

    const comp = mk(3, 'C' + spec.assetId, 'TrophyName_Abbr15_' + spec.assetId, parentId);
    created.comp = comp;
    S(comp, 'asset_id', spec.assetId);
    S(comp, 'comp_type', spec.kind === 'cup' || spec.kind === 'groupsko' ? 'CUP' : 'LEAGUE');
    m.rows.compids.push([String(comp)]);
    let day = spec.startDay || 220;

    if (spec.kind === 'league' || spec.kind === 'leagueplayoff') {
      const stage = mk(4, 'S1', 'FCE_League_Stage', comp); S(stage, 'match_matchsituation', 'LEAGUE');
      const g = mk(5, 'G1', ' ', stage); S(g, 'num_games', spec.legs); st(g, spec.teams);
      S(g, 'info_slot_champ', 1); S(g, 'info_label_slot_champ', 1);
      T(comp, 'start', 'FillFromLeague', g, spec.assetId, 0, 0); T(comp, 'start', 'ClearLeagueStats', stage, spec.assetId, 0, 0);
      T(comp, 'end', 'UpdateLeagueStats', stage, spec.assetId, 0, 0);
      const rounds = (spec.teams - (spec.teams % 2 ? 0 : 1)) * spec.legs;
      for (let r = 1; r <= rounds; r++) { sched(stage, day, r, Math.floor(spec.teams / 2), Math.floor(spec.teams / 2), 1500); day += 7; }
      created.stages.push(stage);
      if (spec.kind === 'leagueplayoff') {
        const ps = mk(4, 'S2', 'FCE_Playoffs', comp); S(ps, 'match_stagetype', 'KO1LEG'); S(ps, 'match_matchsituation', 'SEMI');
        const p1 = mk(5, 'G1', ' ', ps), p2 = mk(5, 'G2', ' ', ps); st(p1, 2); st(p2, 2); S(p1, 'num_games', 1); S(p2, 'num_games', 1);
        m.rows.advancement.push([g, 3, p1, 1].map(String), [g, 6, p1, 2].map(String), [g, 4, p2, 1].map(String), [g, 5, p2, 2].map(String));
        sched(ps, day, 1, 2, 2, 1900); day += 7;
        const fs = mk(4, 'S3', 'FCE_Final', comp); S(fs, 'match_stagetype', 'KO1LEG'); S(fs, 'match_matchsituation', 'FINAL');
        const f = mk(5, 'G1', ' ', fs); st(f, 2); S(f, 'num_games', 1); S(f, 'info_slot_promo', 1);
        m.rows.advancement.push([p1, 1, f, 1].map(String), [p2, 1, f, 2].map(String));
        sched(fs, day, 1, 1, 1, 1900);
        created.stages.push(ps, fs);
      }
    }
    if (spec.kind === 'cup' || spec.kind === 'groupsko') {
      let prevGroups = null;
      let si = 1;
      if (spec.kind === 'groupsko') {
        const setup = mk(4, 'S' + si++, 'FCE_Setup_Stage', comp); S(setup, 'match_stagetype', 'SETUP');
        const sg = mk(5, 'G1', ' ', setup); st(sg, spec.groups * spec.groupSize);
        T(comp, 'start', 'FillFromLeague', sg, spec.feedAsset || spec.assetId, 0, 0);
        const gs = mk(4, 'S' + si++, 'FCE_Group_Stage', comp); S(gs, 'match_stagetype', 'LEAGUE'); S(gs, 'match_matchsituation', 'GROUP');
        const gids = [];
        for (let i = 0; i < spec.groups; i++) { const gg = mk(5, 'G' + (i + 1), 'FCE_Group_' + String.fromCharCode(65 + i), gs); st(gg, spec.groupSize); S(gg, 'num_games', spec.legs); gids.push(gg); }
        let k = 1; for (let i = 0; i < spec.groupSize; i++) for (const gg of gids) m.rows.advancement.push([sg, k++, gg, i + 1].map(String));
        for (let r = 1; r <= (spec.groupSize - 1) * spec.legs; r++) { sched(gs, day, r, spec.groups * Math.floor(spec.groupSize / 2), spec.groups * Math.floor(spec.groupSize / 2), 2000); day += 7; }
        created.stages.push(setup, gs);
        // qualifiers -> KO pool
        const adv = spec.advance;
        prevGroups = { winners: gids.flatMap(gg => Array.from({ length: adv }, (_, p) => [gg, p + 1])) };
      } else {
        const setup = mk(4, 'S' + si++, 'FCE_Setup_Stage', comp); S(setup, 'match_stagetype', 'SETUP');
        const sg = mk(5, 'G1', ' ', setup); st(sg, spec.teams);
        T(comp, 'start', 'FillFromLeague', sg, spec.feedAsset || spec.assetId, 0, 0);
        created.stages.push(setup);
        prevGroups = { winners: Array.from({ length: spec.teams }, (_, p) => [sg, p + 1]) };
      }
      let pool = prevGroups.winners;
      const nameFor = n => ({ 2: ['FCE_Final', 'FINAL'], 4: ['FCE_Semi_Finals', 'SEMI'], 8: ['FCE_Quarter_Finals', 'QUARTER'], 16: ['FCE_Round_of_16', 'ROUND16'], 32: ['FCE_Round_of_32', 'ROUND32'], 64: ['FCE_Round_of_64', 'ROUND64'] }[n] || ['FCE_Round_' + n, 'ROUNDX']);
      while (pool.length >= 2) {
        const n = pool.length; const [lbl, sit] = nameFor(n); const legs = n === 2 ? 1 : spec.koLegs;
        const ks = mk(4, 'S' + si++, lbl, comp); S(ks, 'match_stagetype', legs === 2 ? 'KO2LEGS' : 'KO1LEG'); S(ks, 'match_matchsituation', sit);
        const next = [];
        for (let i = 0; i < n / 2; i++) {
          const kg = mk(5, 'G' + (i + 1), ' ', ks); st(kg, 2); S(kg, 'num_games', legs);
          const a = pool[i], b = pool[n - 1 - i];
          m.rows.advancement.push([a[0], a[1], kg, 1].map(String), [b[0], b[1], kg, 2].map(String));
          next.push([kg, 1]);
          if (n === 2) S(kg, 'info_slot_champ', 1);
        }
        sched(ks, day, 1, n / 2, n / 2, 2000); if (legs === 2) sched(ks, day + 7, 2, n / 2, n / 2, 2000); day += 21;
        created.stages.push(ks);
        if (n === 2) T(comp, 'end', 'UpdateTable', comp, next[0][0], 1, 1);
        pool = next;
        if (n % 2) break;
      }
    }
    m._dirty = true;
    // keep order list consistent with ids (new nodes appended); export renumbers to tree order
    index(m);
    return created;
  }

  function removeNode(m, id) {
    const kill = new Set();
    const walk = i => { kill.add(i); for (const c of m.nodes.get(i).children) walk(c); };
    walk(id);
    const p = m.nodes.get(m.nodes.get(id).parent); p.children = p.children.filter(c => c !== id);
    for (const k of kill) m.nodes.delete(k);
    m.order = m.order.filter(i => !kill.has(i));
    const dead = v => kill.has(+v);
    m.rows.settings = m.rows.settings.filter(r => !dead(r[0]));
    m.rows.standings = m.rows.standings.filter(r => !dead(r[0]));
    m.rows.advancement = m.rows.advancement.filter(r => !dead(r[0]) && !dead(r[2]));
    m.rows.schedule = m.rows.schedule.filter(r => !dead(r[0]));
    m.rows.tasks = m.rows.tasks.filter(r => !dead(r[0]) && !dead(r[3]));
    m.rows.objectives = m.rows.objectives.filter(r => !dead(r[0]));
    m.rows.compids = m.rows.compids.filter(r => !dead(r[0]));
    m.rows.initteams = m.rows.initteams.filter(r => !dead(r[0]));
    m._dirty = true; index(m);
    return kill.size;
  }

  // Re-key model after export so ids match the files again
  function commitRenumber(m) {
    const { files } = serialize(m);
    const fresh = parse(files);
    Object.assign(m, fresh);
    m._dirty = false;
    return m;
  }

  const api = { FILES, LEVEL, parse, validate, serialize, setting, settingsAll, compOf, name, addCompetition, removeNode, commitRenumber, dfsOrder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CompData = api;
})(this);
