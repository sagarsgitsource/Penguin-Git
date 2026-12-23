// The page: shows a challenge or the playground, runs what is typed, draws the repository, and keeps progress.
(() => {
const $ = id => document.getElementById(id), esc = html;
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const FISH = on => `<svg viewBox="0 0 38 20" aria-hidden="true"><path fill="${on ? '#ff9a6b' : '#3a4768'}" d="M2 10Q14-4 27 9L36 2v16L27 11Q14 24 2 10z"/><circle cx="9" cy="8.500" r="1.700" fill="#0b1020"/></svg>`;
const FLOE = done => `<svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true"><path fill="#33507a" d="M5 22L12 42 34 50 70 48 92 38 96 20z"/><path fill="${done ? '#f3f9ff' : '#8fa9cc'}" d="M5 22L22 9 58 6 88 10 96 20 74 31 30 33z"/></svg>`;
const wing = (c, d) => `<path class="${c}" fill="#1b2744" d="${d}"/>`;
$('track').insertAdjacentHTML('afterend', `<div id="pen"><svg viewBox="0 0 76 92" aria-hidden="true"><path fill="#ff8a3c" d="M18 90q2-9 13-8l2 8zM43 90l2-8q11-1 13 8z"/>${wing('dn', 'M15 40Q2 54 6 70q8-4 13-14zM61 40q13 14 9 30-8-4-13-14z')}${wing('up', 'M17 44Q0 34-2 16q12 2 22 18zM59 44q17-10 19-28-12 2-22 18z')}<path fill="#1b2744" stroke="#5f7bb0" stroke-width="1.500" d="M38 3q22 0 22 25 6 12 6 30 0 28-28 28T10 58q0-18 6-30Q16 3 38 3z"/><path fill="#fff" d="M38 46q20 0 20 18 0 19-20 19T18 64q0-18 20-18z"/><path fill="#fff" d="M38 22q4-9 11-7 7 3 5 13-3 10-16 10T22 28q-2-10 5-13 7-2 11 7z"/><circle cx="30" cy="24" r="3" fill="#1b2744"/><circle cx="46" cy="24" r="3" fill="#1b2744"/><path fill="#ff8a3c" d="M31 29h14l-7 8z"/><path fill="#5cc8ff" d="M14 38q24 10 48 0v8q-6 3-12 4l4 16-9 1-3-16Q26 51 14 46z"/></svg></div>`);

const KEY = 'penguin-git';
let save = { done: {}, cards: {}, cur: LEVELS[0].id, play: { from: 'project', ev: [] }, view: 'graph' };
try { save = Object.assign(save, JSON.parse(localStorage.getItem(KEY))); } catch {}
const review = new Review(save.cards), byId = id => LEVELS.find(l => l.id === id);
for (const id of Object.keys(save.cards)) if (!byId(id)) delete save.cards[id];
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch {} };
const touch = matchMedia('(pointer: coarse)').matches;

// ---- the playground: no task, and it is still there tomorrow ----
const STARTS = {
  empty: ['An empty directory', []],
  project: ['A small project', THREE],
  branches: ['Two branches to merge', [...BASE, 'git switch -qc pool', A('pool.txt', 'deep', 'Dig pool'), 'git switch -q main', A('fish.txt', 'cod', 'Add fish list')]],
  conflict: ['A conflict waiting to happen', CONFLICT],
  github: ['A project on GitHub, with a teammate', [...HUB, PIP + 'git switch -qc slide; ' + A('slide.txt', 'fast', 'Build slide') + '; git push -q -u origin slide; gh pr create -t "Build slide" -b "Wheee"', 'gh issue create -t "Roof leaks" -b "Drips on my bed"', 'git fetch -q']],
};
const playLevel = () => ({ id: 'play', t: 'Playground', c: -1, i: 0, use: [], setup: (STARTS[save.play.from] || STARTS.project)[1] });

let ed = null, L, sh, won, help, mode = 'level', queue = [], scheduled = false, at = 0, draft = '', tab = 0, ev = [], now = null, seen = new Set(), undone = false;
const solved = () => LEVELS.filter(l => save.done[l.id]);
const repoNow = s => new Git({ sh: s }).open(false);

function say(text, cls = '', paint) {
  if (!text) return;
  const d = document.createElement('div');
  d.className = cls;
  if (paint) d.innerHTML = paint(text.replace(/\n$/, '')); else d.textContent = text.replace(/\n$/, '');
  $('log').append(d);
  while ($('log').childElementCount > 400) $('log').firstChild.remove();
}
// Colours like a real terminal gives them.
function painter(cmd) {
  if (!/\bgit\b|\bgh pr diff/.test(cmd)) return null;
  const line = (l, st) => {
    const c = k => `<span class="${k}">${esc(l)}</span>`;
    if (/^Changes to be committed/.test(l)) st.k = 'ok'; else if (/^(Changes not staged|Untracked|Unmerged|Ignored)/.test(l)) st.k = 'no';
    if (/^diff --/.test(l)) st.d = true; else if (/^(commit|\S* ?\* )/.test(l)) st.d = false;
    if (l[0] === '\t' && st.k) return c(st.k);
    if (st.d) return /^(diff|index|---|\+\+\+|new file|deleted|similarity|rename)/.test(l) ? c('dim') : /^@@/.test(l) ? c('hl') : l[0] === '+' ? c('ok') : l[0] === '-' ? c('no') : esc(l);
    const m = /^([|\\/_ ]*\*[|\\/_ ]*|)(commit )?([0-9a-f]{7,40})( \([^)]*\))?(?=\s|$)(.*)$/.exec(l);
    if (m && (m[2] || /\b(log|reflog|branch|show|blame)\b|\blg\b/.test(cmd))) return `<span class="hl">${esc(m[1])}</span>${m[2] || ''}<span class="yl">${m[3]}</span><span class="ok">${esc(m[4] || '')}</span>${esc(m[5])}`;
    if (/^\* \S/.test(l) && /\bbranch\b/.test(cmd)) return c('ok');
    if (/^\s.*\|\s+\d+ [+-]+$/.test(l)) { const i = l.search(/[+-]+$/); return esc(l.slice(0, i)) + `<span class="ok">${l.slice(i).replace(/-/g, '')}</span><span class="no">${l.slice(i).replace(/\+/g, '')}</span>`; }
    return /^CONFLICT/.test(l) ? c('no') : esc(l);
  };
  return t => { const st = {}; return t.split('\n').map(l => line(l, st)).join('\n'); };
}
const down = () => { $('scr').scrollTop = $('scr').scrollHeight; };
const where = () => { const r = repoNow(sh).r; return `${sh.tilde(sh.cwd)}${r ? ` (${r.branch || short(r.tip || '')}${r.op ? '|' + r.op.kind.toUpperCase() : ''})` : ''}`; };
const prompt = () => `${where()} $ `;
const setPrompt = () => { const r = repoNow(sh).r; $('ps').innerHTML = `${esc(sh.tilde(sh.cwd))}${r ? ` <i>(${esc(r.branch || short(r.tip || ''))}${r.op ? '|' + r.op.kind.toUpperCase() : ''})</i>` : ''} $ `; };
const focus = () => { if (!touch && !ed) $('cmd').focus({ preventScroll: true }); };
function tip(s) { $('tip').hidden = !s; $('tip').innerHTML = s ? md(s) : ''; }

function status() {
  const n = review.due(Date.now()).length, fish = Object.values(save.done).reduce((a, b) => a + b, 0), k = solved().length;
  $('score').textContent = `${k} of ${LEVELS.length} solved, ${fish} fish caught`;
  $('rev').textContent = n ? `Review ${n} from memory` : 'No reviews due';
  $('rev').className = n ? 'go' : '';
  $('rev').disabled = !n;
}
function map() {
  const play = mode === 'play';
  $('tabs').innerHTML = `<button data-play="1" aria-current="${play}">Playground</button>` + CHAPTERS.map((c, i) => `<button data-c="${i}" aria-current="${!play && i === tab}">${esc(c.name)}<small>${c.levels.filter(l => save.done[l.id]).length}/${c.levels.length}</small></button>`).join('');
  const c = CHAPTERS[tab], here = !play && tab === L.c;
  $('track').innerHTML = play ? '' : c.levels.map((l, i) => `<button data-id="${l.id}" class="${here && l.id === L.id ? 'on' : ''}" title="${esc(l.t)}" aria-label="Challenge ${i + 1}: ${esc(l.t)}${save.done[l.id] ? ', solved' : ''}">${FLOE(save.done[l.id])}<span>${i + 1}</span></button>`).join('');
  $('pen').hidden = !here;
  if (here) $('pen').style.left = `calc(max(16px,2vw) + (100% - 2*max(16px,2vw))*${(L.i + .5) / c.levels.length})`;
  document.body.classList.toggle('playing', play);
}
function sheet() {
  const s = solved();
  $('none').hidden = !!s.length;
  $('all').hidden = !s.length;
  $('mine').innerHTML = s.map(l => `<div><h3>${esc(l.t)}</h3><code>${esc(l.sol)}</code><p>${md(l.learn)}</p></div>`).join('');
  $('cert').hidden = s.length < LEVELS.length;
}
function ref() {
  const q = $('find').value.trim().toLowerCase(), all = Object.keys(MAN).filter(n => /^(git|gh) /.test(n)).sort();
  const hit = all.filter(n => !q || (n + ' ' + MAN[n][0] + ' ' + MAN[n][2].flat().join(' ')).toLowerCase().includes(q));
  $('ref').innerHTML = hit.map(n => `<div><button data-man="${n}">${n}</button><p>${esc(MAN[n][0])}</p><code>${esc(MAN[n][3])}</code></div>`).join('') || '<p>No command matches. Try a shorter word.</p>';
}

// ---- the panels beside the terminal ----
const VIEWS = { graph: 'Graph', files: 'Files', hub: 'GitHub', goal: 'Goal' };
let view = VIEWS[save.view] ? save.view : 'graph';
function panel(text) {
  const g = repoNow(sh), b = glance(g.r), t = text ?? story(now, b, g.r);
  if (view === 'goal' && mode === 'play') view = 'graph';
  $('views').innerHTML = Object.entries(VIEWS).filter(([k]) => k !== 'goal' || mode !== 'play').map(([k, n]) => `<button role="tab" data-view="${k}" aria-selected="${k === view}">${n}${k === 'files' && g.r && !g.bare ? count(g) : ''}</button>`).join('');
  $('told').innerHTML = md(t || '');
  $('told').hidden = !t || view === 'goal';
  $('pane').innerHTML = view === 'graph' ? drawGraph(g.r, { seen, ghosts: true }) + bits(g) : view === 'files' ? files(g) : view === 'hub' ? hub() : target();
  now = b;
  seen = new Set(b ? b.o : []);
  $('undo').disabled = !ev.length;
}
const count = g => { const n = g.staged().length + g.unstaged().length + g.untracked().length + g.r.un.size; return n ? `<small>${n}</small>` : ''; };
const bits = g => g.r ? `${g.r.stash.length ? `<h4>Stash</h4><ul>${g.r.stash.map((s, i) => `<li><code>stash@{${i}}</code> ${esc(s.msg)}</li>`).join('')}</ul>` : ''}${worktrees(g.r).length > 1 ? `<h4>Worktrees</h4><ul>${worktrees(g.r).map(w => `<li><code>${esc(sh.tilde(w.path))}</code> ${esc(w.repo.branch || 'detached')}</li>`).join('')}</ul>` : ''}` : '';
function files(g) {
  if (!g.r || g.bare) return '<p class="quiet">No repository in this directory yet.</p>';
  const w = g.work(), KIND = { A: 'new', M: 'changed', D: 'deleted', R: 'renamed' }, st = g.staged(), un = g.unstaged(w), nw = g.untracked(w), tree = g.r.tree(), body = c => esc(patch(c)).split('\n').filter(l => !/^(diff|index|---|\+\+\+|new file|deleted file|similarity|rename)/.test(l)).map(l => `<span class="${l[0] === '+' ? 'ok' : l[0] === '-' ? 'no' : /^@@/.test(l) ? 'hl' : ''}">${l}</span>`).join('\n');
  const item = (p, k, c) => `<li><details><summary><code>${esc(p)}</code> <em class="${k}">${k}</em></summary>${c && c.a !== c.b ? `<pre>${body(c)}</pre>` : ''}<button data-edit="${esc(p)}">Edit</button></details></li>`;
  const box = (t, d, l) => `<section><h4>${t}</h4><p>${d}</p>${l.length ? `<ul>${l.join('')}</ul>` : '<p class="quiet">Nothing here</p>'}</section>`;
  return `<div class="flow">${box('Working directory', 'Changed since you last staged', [...[...g.r.un.keys()].map(p => item(p, 'conflict')), ...un.map(c => item(c.p, KIND[c.st], c)), ...nw.map(p => item(p, 'untracked', { st: 'A', p, b: w.get(p) }))])}<div class="to">git add</div>${box('Staging area', 'Goes into the next commit', st.map(c => item(c.p, KIND[c.st], c)))}<div class="to">git commit</div>${box('Last commit', g.r.tip ? `<code>${short(g.r.tip)}</code> ${esc(subject(g.r.o.get(g.r.tip)))}` : 'No commits yet', [...tree.keys()].map(p => `<li><code>${esc(p)}</code></li>`))}</div>`;
}
function hub() {
  const R = Object.values(sh.hub.repos), li = (l, f) => `<ul>${l.map(f).join('')}</ul>`;
  const form = mode === 'play' && R.length ? `<details class="mate"><summary>Act as your teammate Pip</summary><form id="mate"><label>Repository<select name="repo">${R.map(r => `<option>${esc(r.full)}</option>`).join('')}</select></label><label>Branch<input name="branch" value="main"></label><label>File<input name="file" value="snow.txt"></label><label>Contents<textarea name="text" rows="2">fresh</textarea></label><label>Commit message<input name="msg" value="Add snow"></label><button>Commit and push as Pip</button></form></details>` : '';
  if (!R.length) return `<p class="quiet">Nothing on GitHub yet. ${mode === 'play' ? 'Type <code>gh repo create demo --public --source=. --push</code> to publish this repository.' : ''}</p>`;
  return form + R.map(r => `<section class="hub"><h4>${esc(r.full)}${r.private ? ' (private)' : ''}${r.fork ? `, a fork of ${esc(r.fork)}` : ''}${r.protect ? ', main is protected' : ''}</h4>${drawGraph(r, { ghosts: false, empty: 'Empty. Nobody has pushed yet.' })}${r.prs.length ? `<h5>Pull requests</h5>${li(r.prs, p => `<li>#${p.n} ${esc(p.title)} <em class="${p.state}">${p.draft && p.state === 'OPEN' ? 'draft' : p.state.toLowerCase()}</em> <code>${esc(p.head)}</code> into <code>${esc(p.base)}</code>${p.reviews.map(v => `<br>${esc(v[0])}: ${esc(v[1].toLowerCase())}`).join('')}</li>`)}` : ''}${r.issues.length ? `<h5>Issues</h5>${li(r.issues, i => `<li>#${i.n} ${esc(i.title)} <em class="${i.state}">${i.state.toLowerCase()}</em></li>`)}` : ''}${r.releases.length ? `<h5>Releases</h5>${li(r.releases, x => `<li>${esc(x.title)} <code>${esc(x.tag)}</code></li>`)}` : ''}</section>`).join('');
}
function target() {
  if ((L.ck || 'git') !== 'git') return '<p class="quiet">This challenge is about what a command prints, so there is no picture to match.</p>';
  const q = goal(L).sh, g = repoNow(q), H = Object.values(q.hub.repos), G = g.r || repoNow(Object.assign(Object.create(q), { cwd: [...picture(q).repos.keys()].map(p => HOME + p)[0] || HOME })).r;
  return `<p>Your graph should look like this in the end. Hashes and dates may differ.</p>${drawGraph(G, { ghosts: false })}${L.use.some(u => /^(push|gh)/.test(u)) && H.length ? H.map(r => `<h4>On GitHub: ${esc(r.full)}</h4>${drawGraph(r, { ghosts: false })}`).join('') : ''}`;
}

function open(l, m = 'level') {
  const hop = L && L.id !== l.id;
  mode = m;
  L = m === 'review' ? reviewOf(l) : l;
  if (m !== 'play') tab = L.c;
  won = false;
  help = 3;
  scheduled = m === 'review' && review.due(Date.now()).includes(l.id);
  if (m === 'level') save.cur = l.id;
  save.playing = m === 'play';
  store();
  const c = CHAPTERS[L.c];
  $('where').textContent = m === 'play' ? 'No task, no rules' : m === 'level' ? `${c.name}, challenge ${L.i + 1} of ${c.levels.length}` : `From memory${queue.length ? `, ${queue.length} more after this` : ''}`;
  $('name').textContent = m === 'review' ? 'Which command was it?' : L.t;
  $('what').innerHTML = m === 'play' ? 'Try anything, and watch the graph. Click a commit to look inside it. If something goes wrong, press <b>Undo</b>. Your playground is still here when you come back.' : md(L.task);
  $('starts').hidden = m !== 'play';
  $('use').innerHTML = m === 'level' && c.hard ? '<p class="lead">Hard: choose the commands yourself.</p>' : m === 'level' ? L.use.map(u => { const n = u.startsWith('gh ') ? u : 'git ' + u; return `<button class="cmd" data-man="${n}" title="Open the manual page">man ${n}</button>`; }).join('') : '';
  $('hint').hidden = m !== 'level';
  $('ans').hidden = m === 'play';
  $('ans').textContent = m === 'level' ? 'Show the answer' : 'I forgot';
  $('reset').textContent = m === 'play' ? 'Start over' : 'Reset';
  $('acts').hidden = $('use').hidden = false;
  $('won').hidden = true;
  tip('');
  $('log').textContent = '';
  ev = m === 'play' ? save.play.ev : [];
  build();
  if (m === 'level' && L.id === 'init' && !solved().length) say('Welcome to the ice. Type a command below and press Enter.\nThe picture beside the terminal shows your repository.', 'g');
  if (m === 'play' && ev.length) say(`Your playground is as you left it, after ${ev.length} command${ev.length > 1 ? 's' : ''}.`, 'g');
  map();
  status();
  $('pen').classList.remove('yay');
  if (hop) { $('pen').classList.remove('hop'); void $('pen').offsetWidth; $('pen').classList.add('hop'); }
  document.querySelector('#tabs [aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  focus();
}
// Every command is remembered, so undo can start again and stop one command earlier.
function build() {
  const h = sh?.hist || [];
  sh = newShell(L);
  for (const e of ev) replay(e);
  sh.hist = h;
  at = h.length;
  closeEd();
  sh.onedit = openEd;
  sh.onclear = () => { $('log').textContent = ''; };
  now = null;
  seen = new Set([...repoNow(sh).r?.o.keys() || []]);
  setPrompt();
  panel('');
}
function replay(e) {
  if (e.mate) return mateCommit(sh, e.repo, e.mate);
  const texts = [...e.ed || []];
  sh.onedit = o => { const t = texts.shift(); if (typeof t === 'string') { try { o.save(t); } catch {} } o.done?.({ out() {}, err() {} }); };
  sh.run(e.c);
}
const keep = e => { ev.push(e); if (mode === 'play') { save.play.ev = ev; store(); } };
function undo() {
  if (!ev.length) return;
  const e = ev.pop();
  if (mode === 'play') store();
  build();
  say(`Undone: ${e.c || 'Pip’s push'}`, 'g');
  if (won) { won = false; $('won').hidden = true; $('acts').hidden = $('use').hidden = false; }
  down();
  focus();
}

function hint() { if (won || mode !== 'level') return; help = Math.min(help, 2); tip(L.hint); }
function answer() {
  if (won || mode === 'play') return;
  help = 1;
  const a = L.sol.split('\n').map(s => `\`${s}\``).join('\n');
  tip(`${mode === 'level' ? `Type this yourself, it helps you remember:` : 'It was this. Type it now, and it will come back in ten minutes.'}\n${a}${L.how ? '\n' + L.how : ''}`);
  if (mode === 'review') { review.grade(L.id, false, Date.now()); scheduled = false; store(); status(); }
  focus();
}
function reset() { ev = []; if (mode === 'play') { save.play.ev = ev; store(); } build(); tip(''); say('Everything is back as it was at the start.', 'g'); down(); focus(); }

function win() {
  won = true;
  const t = Date.now();
  let head, next, extra = '';
  if (mode === 'level') {
    save.done[L.id] = Math.max(save.done[L.id] || 0, help);
    review.learn(L.id, t);
    head = `<div class="fish" role="img" aria-label="${help} of 3 fish">${[1, 2, 3].map(i => FISH(i <= help)).join('')}</div><h3>Solved</h3>`;
    const due = review.due(t).length, n = LEVELS[LEVELS.indexOf(byId(L.id)) + 1];
    if (due >= 3) next = `<button class="go" data-do="review">Review ${due} from memory</button>` + (n ? '<button data-do="next">Next challenge</button>' : '');
    else next = n ? '<button class="go" data-do="next">Next challenge</button>' : '<button class="go" data-do="know">Practice what I know</button>';
    extra = '<button data-do="again">Once more from memory</button>';
  } else {
    if (scheduled) review.grade(L.id, true, t);
    const w = save.cards[L.id].at - t, d = Math.round(w / 864e5);
    head = `<h3>${help === 3 ? 'You remembered' : 'Got it'}</h3><p>Next review in ${d >= 1 ? `${d} day${d > 1 ? 's' : ''}` : `${Math.max(1, Math.round(w / 6e4))} minutes`}.</p>`;
    next = `<button class="go" data-do="next">${queue.length ? 'Next one' : 'Back to the challenges'}</button>`;
  }
  store();
  tip('');
  $('won').innerHTML = `${head}<p>One way to do it:</p><pre>${esc(L.sol)}</pre>${L.how ? `<p>${md(L.how)}</p>` : ''}<p>${md(L.learn)}</p><div class="row">${next}${extra}</div>`;
  $('won').hidden = false;
  $('acts').hidden = $('use').hidden = true;
  if (innerWidth < 900) $('won').scrollIntoView({ block: 'nearest' });
  say(touch ? 'Solved!' : 'Solved! Press Enter to go on.', 'g');
  $('pen').classList.remove('hop');
  $('pen').classList.add('yay');
  map(); status(); sheet();
}
function next() {
  if (mode === 'review') {
    if (queue.length) return open(byId(queue.shift()), 'review');
    return open(LEVELS.find(l => !save.done[l.id]) || byId(save.cur));
  }
  const n = LEVELS[LEVELS.indexOf(byId(L.id)) + 1];
  if (n && mode !== 'play') open(n);
}
function startReview(ids) { if (!ids.length) return; queue = ids.slice(0, 10); open(byId(queue.shift()), 'review'); scrollTo({ top: 0 }); }
const DO = { next, review: () => startReview(review.due(Date.now())), again: () => { queue = []; open(byId(L.id), 'review'); }, know: () => startReview(solved().map(l => l.id).sort((a, b) => save.cards[a].at - save.cards[b].at)) };

const mark = () => { const p = picture(sh); return JSON.stringify([[...p.repos], [...p.files], p.hub]); };
let last = '';
function check(r, before) {
  if (won || ed || mode === 'play') return;
  const j = judge(L, r, sh);
  if (j.ok) win();
  else if (r.err && r.code) tip(/\bgit (merge|rebase|pull|cherry-pick|revert|stash)\b/.test(last) && repoNow(sh).r?.un.size ? 'There is a conflict to solve. `git status` shows the file. Open it with `nano`, or use the **Edit** button in the Files tab.' : 'Something went wrong. The message in the terminal says what.');
  else if (j.why && mark() !== before) tip(help === 3 && L.sol.includes('\n') ? '' : j.why + ' **Undo** takes back one command.');
  else if (help === 3) tip('');
}
function enter(line) {
  if (!line.trim()) {
    if (won) return $('won').querySelector('.go').click();
    say(prompt());
    return down();
  }
  say(prompt() + line, 'in');
  if (sh.hist[sh.hist.length - 1] !== line) sh.hist.push(line);
  at = sh.hist.length;
  const w = line.trim(), game = { hint, answer, reset, next, undo }[w];
  if (game) { game(); return down(); }
  last = w;
  const before = mark();
  keep({ c: line });
  const r = sh.run(line), paint = painter(line);
  if (r.log.length > 300) r.log.splice(0, r.log.length, [1, r.log.map(l => l[1]).join('')]);
  for (const [fd, s] of r.log) say(s, fd === 2 && r.code ? 'e' : '', fd === 1 || !r.code ? paint : null);
  setPrompt();
  panel();
  check(r, before);
  down();
}

// ---- full-screen programs: nano, vi and less ----
function openEd(o) {
  const vi = o.kind !== 'nano';
  ed = { ...o, wrote: null, s: { t: o.text, saved: o.text, p: 0, m: vi ? 'n' : 'i', c: '', msg: '' } };
  $('ed').hidden = false;
  $('edt').textContent = `${o.kind}  ${o.path}`;
  $('edk').innerHTML = ({ nano: [['Save', '^o', 'Ctrl+O'], ['Exit', '^x', 'Ctrl+X']], vi: [['i', 'i', 'type'], ['Esc', 'Escape', 'stop typing'], [':wq', ':wq', 'save, quit'], [':q!', ':q!', 'quit, no save']], less: [['/', '/', 'search'], ['n', 'n', 'next match'], ['Space', ' ', 'next page'], ['q', 'q', 'quit']] })[o.kind].map(([t, k, d]) => `<button type="button" data-k="${esc(k)}"><b>${esc(t)}</b> ${d}</button>`).join('');
  draw();
  $('edx').focus({ preventScroll: true });
  if (!vi) $('edx').setSelectionRange(0, 0);
}
function closeEd() { ed = null; $('ed').hidden = true; }
function draw() {
  const { s, kind } = ed, x = $('edx');
  if (x.value !== s.t) x.value = s.t;
  if (kind !== 'nano') {
    x.setSelectionRange(s.p, s.m === 'i' ? s.p : Math.min(s.t.length, s.p + (s.find && s.t.startsWith(s.find, s.p) ? s.find.length : 1)));
    if (s.m !== 'i') x.scrollTop = Math.max(0, (s.t.slice(0, s.p).split('\n').length - 5) * parseFloat(getComputedStyle(x).lineHeight));
  }
  $('edm').textContent = s.msg || (s.m === ':' || s.m === '/' ? s.m + s.c + '_' : kind === 'nano' ? (s.t === s.saved ? '' : 'Modified') : s.m === 'i' ? '-- INSERT --' : kind === 'less' ? 'Type / to search, q to quit' : 'Press i to type');
}
function saveEd() {
  let t = ed.s.t;
  if (t && !t.endsWith('\n')) t += '\n';
  try { ed.save(t); ed.s.t = ed.s.saved = ed.wrote = t; ed.s.msg = 'Saved'; return true; } catch (e) { ed.s.msg = e.message; ed.s.q = false; return false; }
}
function doneEd() {
  const { done, wrote } = ed, r = { out: '', err: '', log: [], code: 0 };
  closeEd();
  const e = ev[ev.length - 1];
  if (e) { (e.ed ||= []).push(wrote); if (mode === 'play') store(); }
  done?.({ out: s => { r.out += s; say(s, '', painter(last)); }, err: s => { r.err += s; say(s, /^(error|fatal|Abort)/m.test(s) ? 'e' : ''); } });
  sync(sh);
  r.code = done ? sh.code : 0;
  setPrompt();
  panel();
  if (!ed) check(r, '');
  down();
  if (!ed) $('cmd').focus({ preventScroll: true });
}
function edKey(k) { // returns false when the text box should handle the key itself
  const x = $('edx');
  ed.s.t = x.value;
  if (ed.kind === 'nano') {
    if (ed.ask) { if (/^y$/i.test(k)) { ed.ask = false; if (saveEd()) return doneEd(); } else if (/^n$/i.test(k)) return doneEd(); else if (k === 'Escape') { ed.ask = false; ed.s.msg = ''; } draw(); return; }
    if (k === '^o' || k === '^s') saveEd();
    else if (k === '^x') { if (ed.s.t === ed.s.saved) return doneEd(); ed.ask = true; ed.s.msg = 'Save changes? Press Y for yes, N for no'; $('edk').insertAdjacentHTML('beforeend', '<button type="button" data-k="y">Yes</button><button type="button" data-k="n">No</button>'); }
    else return false;
    return draw();
  }
  if (ed.s.m === 'i') ed.s.p = x.selectionStart;
  if (ed.s.m === 'i' && k !== 'Escape') return false;
  ed.s = viKey(ed.s, k, ed.kind === 'less');
  if (ed.s.w) saveEd();
  if (ed.s.q) return doneEd();
  draw();
}
$('edx').onkeydown = e => {
  if (e.isComposing || /^(Shift|Control|Alt|Meta|Unidentified|Process)$/.test(e.key)) return;
  if (e.ctrlKey || e.metaKey) { const k = e.key.toLowerCase(); if (ed.kind === 'nano' && 'oxs'.includes(k) && !(k === 'x' && $('edx').selectionStart !== $('edx').selectionEnd)) { e.preventDefault(); edKey('^' + k); } return; }
  if (edKey(e.key) !== false) e.preventDefault();
};
$('edx').addEventListener('beforeinput', e => { if (ed && (ed.ask || ed.kind !== 'nano' && ed.s.m !== 'i')) { e.preventDefault(); for (const c of e.data || '') if (ed) edKey(c); if (ed && /Break|Paragraph/.test(e.inputType)) edKey('Enter'); } });
$('edx').oninput = () => { ed.s.t = $('edx').value; ed.s.msg = ''; if (ed.kind !== 'nano') ed.s.p = $('edx').selectionStart; draw(); };
$('edx').onclick = () => { if (ed.kind !== 'nano') { ed.s.p = $('edx').selectionStart; draw(); } };
$('edk').onclick = e => { const k = e.target.closest('button')?.dataset.k; if (!k) return; if (k.length > 1 && k[0] === ':') { for (const c of ['Escape', ...k, 'Enter']) if (ed) edKey(c); } else edKey(k); if (ed) $('edx').focus({ preventScroll: true }); };

$('f').onsubmit = e => { e.preventDefault(); const v = $('cmd').value; $('cmd').value = ''; enter(v); };
function tabKey() {
  const i = $('cmd'), p = i.selectionStart, { text, list } = sh.complete(i.value.slice(0, p));
  if (list.length > 1 && text === i.value.slice(0, p)) { say(prompt() + i.value, 'in'); say(list.map(s => s.trim()).join('  ')); down(); }
  i.value = text + i.value.slice(p);
  i.setSelectionRange(text.length, text.length);
}
function recall(d) {
  if (at === sh.hist.length) draft = $('cmd').value;
  at = Math.max(0, Math.min(sh.hist.length, at + d));
  const v = at === sh.hist.length ? draft : sh.hist[at];
  $('cmd').value = v;
  $('cmd').setSelectionRange(v.length, v.length);
}
$('cmd').onkeydown = e => {
  const c = e.ctrlKey && e.key.toLowerCase(), i = $('cmd');
  if (e.key === 'Tab' && !e.shiftKey && i.value) tabKey();
  else if (e.key === 'ArrowUp') recall(-1);
  else if (e.key === 'ArrowDown') recall(1);
  else if (c === 'l') $('log').textContent = '';
  else if (c === 'c' && i.selectionStart === i.selectionEnd) { say(prompt() + i.value + '^C', 'in'); i.value = ''; at = sh.hist.length; down(); }
  else if (c === 'u') i.value = i.value.slice(i.selectionStart);
  else if (c === 'a') i.setSelectionRange(0, 0);
  else if (c === 'e') i.setSelectionRange(i.value.length, i.value.length);
  else return;
  e.preventDefault();
};
$('scr').onclick = () => { if (!String(getSelection())) $('cmd').focus({ preventScroll: true }); };
$('keys').innerHTML = ['Tab', '↑', 'git ', '-', '"', '~', '^', '/', '.', '|', '>', '{', '}'].map(k => `<button type="button">${esc(k)}</button>`).join('');
$('keys').onpointerdown = e => e.preventDefault();
$('keys').onclick = e => {
  const k = e.target.closest('button')?.textContent, i = $('cmd');
  if (!k) return;
  if (k === 'Tab') tabKey(); else if (k === '↑') recall(-1); else i.setRangeText(k, i.selectionStart, i.selectionEnd, 'end');
  i.focus({ preventScroll: true });
};
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.id) { queue = []; open(byId(d.id)); }
  else if (d.play) { queue = []; open(playLevel(), 'play'); }
  else if (d.c) { tab = +d.c; const l = CHAPTERS[tab].levels; queue = []; open(l.find(x => !save.done[x.id]) || l[0]); }
  else if (d.view) { view = save.view = d.view; store(); panel(''); }
  else if (d.do) DO[d.do]();
  else if (ed) return;
  else if (d.commit) { const g = repoNow(sh).r; if (g && [...g.o.keys()].some(k => k.startsWith(d.commit)) && !b.closest('.hub') && view !== 'goal') enter('git show ' + d.commit); }
  else if (d.edit) { const g = repoNow(sh); enter(`nano ${/^[\w./-]+$/.test(g.name(d.edit)) ? g.name(d.edit) : `'${g.name(d.edit)}'`}`); }
  else if (d.man) {
    const c = 'man ' + d.man;
    say(prompt() + c, 'in');
    say(newShell().run(c).out);
    down();
    if (b.closest('#ref')) $('term').scrollIntoView({ block: 'center' });
    focus();
  }
});
$('pane').addEventListener('submit', e => {
  if (e.target.id !== 'mate') return;
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target)), m = { mate: { file: v.file.trim(), text: v.text, msg: v.msg.trim(), branch: v.branch.trim() }, repo: v.repo };
  if (!m.mate.file || !m.mate.msg || !m.mate.branch) return say('Pip needs a file name, a message and a branch.', 'e');
  const bad = mateCommit(sh, m.repo, m.mate);
  if (bad) say(`Pip could not push:\n${bad}`, 'e'); else { keep(m); say(`Pip pushed "${m.mate.msg}" to ${m.mate.branch}. Your computer does not know yet: try git fetch.`, 'g'); }
  panel(bad ? '' : `Pip pushed to \`${m.mate.branch}\` on GitHub.`);
  down();
});
$('starts').innerHTML = `<label>Start with <select id="from">${Object.entries(STARTS).map(([k, [n]]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></label>`;
$('from').value = save.play.from;
$('from').onchange = () => { if (ev.length && !confirm('Start over with this? Your current playground will be erased.')) { $('from').value = save.play.from; return; } save.play = { from: $('from').value, ev: [] }; store(); open(playLevel(), 'play'); };
$('hint').onclick = () => { hint(); focus(); };
$('ans').onclick = answer;
$('undo').onclick = undo;
$('reset').onclick = () => { if (mode === 'play' && ev.length > 5 && !confirm('Erase the playground and start over?')) return; reset(); };
$('rev').onclick = DO.review;
$('all').onclick = DO.know;
$('find').oninput = ref;
$('print').onclick = () => { $('who').textContent = $('yourname').value.trim() || 'A very good penguin'; $('day').textContent = new Date().toLocaleDateString('en-GB', { dateStyle: 'long' }); print(); };
$('wipe').onclick = () => {
  if ($('wipe').dataset.sure) { try { localStorage.removeItem(KEY); } catch {} location.reload(); return; }
  $('wipe').dataset.sure = 1;
  $('wipe').textContent = 'Press again to erase everything';
  setTimeout(() => { delete $('wipe').dataset.sure; $('wipe').textContent = 'Erase my progress'; }, 4000);
};
setInterval(status, 30e3);
sheet();
ref();
if (save.playing) open(playLevel(), 'play'); else open(byId(save.cur) || LEVELS[0]);
})();
