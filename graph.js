// The picture of a repository: one row per commit, newest on top, a lane and a colour for each line of work.
const LANES = ['#7cc4ff', '#ffb86b', '#7ee0a8', '#f58fc0', '#c5a3ff', '#ffe07a', '#ff8f7d', '#6fe0d8'];
const html = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// Where everything goes. Returns {rows: [{c, lane, y, h, ghost, tags}], lines, width, height}
function layout(r, { ghosts = true } = {}) {
  const live = [r.tip, ...Object.values(r.refs)].filter(Boolean), alive = r.reach(live), old = new Set();
  if (ghosts) for (const l of Object.values(r.logs)) for (const e of l || []) old.add(e.id);
  if (ghosts && r.logs && Object.getPrototypeOf(r.logs) !== Object.prototype) for (const k in r.logs) for (const e of r.logs[k] || []) old.add(e.id);
  const lost = [...old].filter(id => !alive.has(id)), list = r.walk([...live, ...lost]).slice(0, 200), at = new Map();
  const lanes = [], take = id => { let i = lanes.indexOf(id); if (i < 0) { i = lanes.findIndex((x, k) => x === null && k > 0); if (i < 0) i = Math.max(lanes.length, 1); lanes[i] = id; } return i; };
  lanes[0] = r.refs['refs/heads/main'] || r.refs['refs/heads/master'] || r.tip || null;
  let y = 0, wide = 1;
  const rows = list.map(c => {
    const lane = take(c.id);
    lanes.forEach((x, i) => { if (x === c.id) lanes[i] = null; });
    const out = c.parents.map((p, i) => { if (!i) { lanes[lane] = p; return [p, lane]; } let k = lanes.indexOf(p); if (k < 0) { lanes[lane] = lanes[lane] ?? '-'; k = take(p); } return [p, k]; });
    if (lanes[lane] === '-') lanes[lane] = null;
    for (let i = 0; i < lanes.length; i++) lanes[i] ??= null;
    wide = Math.max(wide, lanes.length);
    const tags = names(r, c.id), h = tags.length ? 56 : 34, row = { c, lane, y: y + 17, h, ghost: !alive.has(c.id), tags, out };
    y += h;
    at.set(c.id, row);
    return row;
  });
  return { rows, at, width: wide * 18 + 14, height: y };
}
function names(r, id) { // labels on a commit: {t: text, k: kind}
  const l = [];
  if (r.tip === id) l.push(r.branch ? { t: r.branch, k: 'head' } : { t: 'HEAD', k: 'head' });
  for (const k of Object.keys(r.refs).sort(cmp)) if (r.refs[k] === id) {
    if (k.startsWith('refs/heads/') && k.slice(11) !== r.branch) l.push({ t: k.slice(11), k: 'branch' });
    else if (k.startsWith('refs/remotes/') && !k.endsWith('/HEAD')) l.push({ t: k.slice(13), k: 'remote' });
    else if (k.startsWith('refs/tags/')) l.push({ t: k.slice(10), k: 'tag' });
  }
  return l;
}
function drawGraph(r, { seen, ghosts, empty } = {}) { // seen: commits that were there before, so new ones can fade in
  if (!r || !r.o.size || !(r.tip || Object.keys(r.refs).length)) return `<p class="quiet">${html(empty || (r ? 'No commits yet. The first one will appear here.' : 'No repository in this directory yet.'))}</p>`;
  const g = layout(r, { ghosts }), X = l => 14 + l * 18, fresh = id => seen && !seen.has(id);
  let s = '';
  for (const w of [...g.rows].reverse()) for (const [p, lane] of w.out) {
    const q = g.at.get(p), x = X(w.lane), y = w.y, via = X(lane), Y = q ? q.y : g.height, end = q ? X(q.lane) : via;
    let d = `M${x} ${y}`;
    if (via !== x) d += `C${x} ${y + 20} ${via} ${y + 8} ${via} ${y + 28}`;
    d += end !== via ? `L${via} ${Math.max(Y - 26, via !== x ? y + 28 : y)}C${via} ${Y - 6} ${end} ${Y - 18} ${end} ${Y}` : `L${end} ${Y}`;
    s += `<path d="${d}" stroke="${LANES[Math.max(lane, w.lane) % LANES.length]}"${w.ghost ? ' class="gh"' : ''}/>`;
  }
  for (const w of g.rows) { const col = LANES[w.lane % LANES.length], me = w.c.id === r.tip; s += `<g${w.ghost ? ' class="gh"' : fresh(w.c.id) ? ' class="new"' : ''}>${me ? `<circle cx="${X(w.lane)}" cy="${w.y}" r="10.500" fill="none" stroke="#fff" stroke-width="2"/>` : ''}<circle cx="${X(w.lane)}" cy="${w.y}" r="6.500" fill="${w.c.parents.length > 1 ? 'var(--panel)' : col}" stroke="${col}" stroke-width="3"/></g>`; }
  const pill = t => `<span class="pill ${t.k}">${t.k === 'head' && t.t !== 'HEAD' ? '<b>HEAD</b> ' : ''}${html(t.t)}</span>`;
  return `<div class="graph" style="height:${g.height}px"><svg width="${g.width}" height="${g.height}" aria-hidden="true">${s}</svg>${g.rows.map(w => `<button class="row${w.ghost ? ' gh' : fresh(w.c.id) ? ' new' : ''}" data-commit="${short(w.c.id)}" style="top:${w.y - 17}px;height:${w.h}px;padding-left:${g.width}px" title="${html(`${w.c.msg}\n\n${w.c.an}, ${when(w.c.at)}${w.ghost ? '\n\nNo branch or tag reaches this commit any more. The reflog still knows it.' : ''}`)}"><span class="msg"><code>${short(w.c.id)}</code> ${html(subject(w.c))}</span>${w.tags.length ? `<span class="pills">${w.tags.map(pill).join('')}</span>` : ''}</button>`).join('')}</div>`;
}

// One sentence about what the last command did, worked out from the difference.
function glance(r) { return r ? { refs: { ...r.refs }, head: r.head.at || r.head.ref, on: !!r.branch, tip: r.tip, op: r.op?.kind, un: r.un.size, stash: r.stash.length, index: treeId(r.index), o: new Set(r.o.keys()) } : null; }
function story(a, b, r) {
  if (!b) return '';
  if (!a) return b.tip ? 'You have a repository, with its whole history.' : 'You have a repository. It is empty until the first commit.';
  const s = [], nm = k => k.replace(/^refs\/(heads|tags|remotes)\//, ''), c = id => `\`${short(id)}\``;
  if (b.un && !a.un) s.push(`Git stopped: ${b.un} file${b.un > 1 ? 's need' : ' needs'} your decision. \`git status\` lists what to do.`);
  if (a.op && !b.op) s.push(`The ${a.op} is over.`);
  for (const k of new Set([...Object.keys(a.refs), ...Object.keys(b.refs)])) {
    if (k.endsWith('/HEAD') || a.refs[k] === b.refs[k]) continue;
    const x = a.refs[k], y = b.refs[k], n = `\`${nm(k)}\``;
    if (!x) s.push(k.startsWith('refs/tags/') ? `The tag ${n} marks ${c(y)}.` : `${n} now exists and points at ${c(y)}.`);
    else if (!y) s.push(`${n} is gone. Only the name was deleted.`);
    else if (r.isAncestor(x, y)) { const m = [...r.reach([y])].filter(i => !r.isAncestor(i, x)).length; s.push(`${n} moved forward by ${m} commit${m > 1 ? 's' : ''}, to ${c(y)}.`); }
    else if (r.isAncestor(y, x)) s.push(`${n} moved back to ${c(y)}.`);
    else s.push(`${n} moved from ${c(x)} to ${c(y)}, which is a new version of the history.`);
  }
  if (a.head !== b.head) s.push(b.on ? `You are on \`${b.head}\`.` : `HEAD is detached at ${c(b.tip)}.`);
  if (b.stash > a.stash) s.push('Your changes are in the stash.');
  if (b.stash < a.stash) s.push('An entry left the stash.');
  if (!s.length && a.index !== b.index) s.push('The staging area changed. Look at the Files tab.');
  return s.slice(0, 3).join(' ');
}
