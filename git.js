// The `git` command: reads arguments, uses the engine in gitcore.js, and prints what real Git prints.
const START = 1767603600, TICK = 600; // Mon 5 Jan 2026 09:00 UTC; every git command moves the clock ten minutes
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = n => String(n).padStart(2, '0');
function when(t, how = '', now = t) {
  const d = new Date(t * 1000), hm = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`, day = `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`;
  if (how === 'short') return day;
  if (how === 'iso') return `${day} ${hm} +0000`;
  if (how === 'relative') { const s = now - t, [n, u] = s < 90 ? [s, 'second'] : s < 5400 ? [Math.round(s / 60), 'minute'] : s < 129600 ? [Math.round(s / 3600), 'hour'] : [Math.round(s / 86400), 'day']; return `${n} ${u}${n === 1 ? '' : 's'} ago`; }
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]} ${MON[d.getUTCMonth()]} ${d.getUTCDate()} ${hm} ${d.getUTCFullYear()} +0000`;
}
const die = (m, code = 128) => { throw new Fail('fatal: ' + m, code); };
const oops = (m, code = 1) => { throw new Fail('error: ' + m, code); };

// spec: "a,all m,message= u,set-upstream" ; "=" takes a value, "?" only as --name=value
function flags(args, spec) {
  const map = {}, f = {}, a = [];
  for (const s of spec.split(' ').filter(Boolean)) { const kind = /[=?]$/.exec(s)?.[0] || '', names = s.replace(/[=?]$/, '').split(','), key = names[names.length - 1]; for (const n of names) map[n] = { key, kind }; }
  const set = (k, v) => { f[k] = k === 'message' && f[k] !== undefined ? f[k] + '\n\n' + v : v; };
  let paths = null;
  for (let i = 0; i < args.length; i++) {
    const s = args[i];
    if (s === '--') { paths = args.slice(i + 1); break; }
    if (s.startsWith('--')) {
      const [n, v] = s.slice(2).split(/=(.*)/s), o = map[n];
      if (!o) throw new Fail(`error: unknown option \`${n}'`, 129);
      if (o.kind === '=' && v === undefined && i + 1 >= args.length) throw new Fail(`error: option \`${n}' requires a value`, 129);
      set(o.key, o.kind === '=' ? v ?? args[++i] : v ?? true);
    } else if (/^-\d+$/.test(s) && map.n) f[map.n.key] = s.slice(1);
    else if (s[0] === '-' && s.length > 1) {
      for (let j = 1; j < s.length; j++) {
        const o = map[s[j]];
        if (!o) throw new Fail(`error: unknown switch \`${s[j]}'`, 129);
        if (o.kind === '=') { const v = s.slice(j + 1) || args[++i]; if (v === undefined) throw new Fail(`error: switch \`${s[j]}' requires a value`, 129); set(o.key, v); break; }
        if (o.kind === '?' && s.slice(j + 1)) { set(o.key, s.slice(j + 1)); break; }
        set(o.key, true);
      }
    } else a.push(s);
  }
  return { f, a, paths };
}

// ---------- settings files ----------
function readCfg(text) {
  const out = [];
  let sec = '';
  for (const l of lines(text)) {
    const s = /^\s*\[([\w.-]+)(?:\s+"(.*)")?\]/.exec(l), k = /^\s*([\w-]+)\s*=\s*(.*?)\s*$/.exec(l);
    if (s) sec = s[1].toLowerCase() + (s[2] !== undefined ? '.' + s[2] : '');
    else if (k) out.push([`${sec}.${k[1].toLowerCase()}`, k[2].replace(/^"(.*)"$/, '$1').replace(/\\(["\\])/g, '$1')]);
  }
  return out;
}
function writeCfg(list) {
  const secs = new Map();
  for (const [k, v] of list) { const i = k.lastIndexOf('.'), s = k.slice(0, i); if (!secs.has(s)) secs.set(s, []); secs.get(s).push(`\t${k.slice(i + 1).replace('repositoryformatversion', 'repositoryformatversion').replace('defaultbranch', 'defaultBranch')} = ${/[#;"]|^\s|\s$/.test(v) ? '"' + v.replace(/["\\]/g, '\\$&') + '"' : v}\n`); }
  return [...secs].map(([s, l]) => { const i = s.indexOf('.'); return `[${i < 0 ? s : `${s.slice(0, i)} "${s.slice(i + 1)}"`}]\n${l.join('')}`; }).join('');
}
const cfgKey = k => { const p = k.split('.'); if (p.length < 2) oops(`key does not contain a section: ${k}`, 2); return [p[0].toLowerCase(), ...p.slice(1, -1), p[p.length - 1].toLowerCase()].join('.'); };
const NEW_CFG = '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n';

// ---------- names of files ----------
function wild(p) {
  let r = '';
  for (let i = 0; i < p.length; i++) {
    if (p.startsWith('**/', i)) { r += '(?:.*/)?'; i += 2; } else if (p.startsWith('**', i)) { r += '.*'; i++; }
    else if (p[i] === '*') r += '[^/]*'; else if (p[i] === '?') r += '[^/]';
    else if (p[i] === '[' && p.indexOf(']', i + 1) > 0) { const e = p.indexOf(']', i + 1); r += p.slice(i, e + 1).replace('[!', '[^'); i = e; }
    else r += p[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return r;
}
function ignoreRules(files) {
  const rules = [];
  for (const [p, d] of files) if (base(p) === '.gitignore') {
    const at = p.slice(0, -10);
    for (let l of lines(d)) {
      l = l.trimEnd();
      if (!l || l[0] === '#') continue;
      const neg = l[0] === '!', s = (neg ? l.slice(1) : l), dirOnly = s.endsWith('/'), b = s.replace(/\/$/, ''), anchored = b.includes('/');
      rules.push({ neg, dirOnly, at, text: l, from: p, re: new RegExp(`^${anchored ? '' : '(?:.*/)?'}${wild(b.replace(/^\//, ''))}$`) });
    }
  }
  const hit = (p, isDir) => { let r = null; for (const x of rules) if (p.startsWith(x.at) && (!x.dirOnly || isDir) && x.re.test(p.slice(x.at.length))) r = x; return r; };
  return p => { const s = p.split('/'); for (let i = 1; i <= s.length; i++) { const r = hit(s.slice(0, i).join('/'), i < s.length); if (r && !r.neg) return r; if (i === s.length) return null; } return null; };
}

const HINT_CONFLICT = 'Automatic merge failed; fix conflicts and then commit the result.\n';
const OP_NAME = { merge: 'merging', 'cherry-pick': 'cherry-picking', revert: 'reverting', rebase: 'rebasing' };

class Git {
  constructor(x, over = {}) { this.x = x; this.sh = x.sh; this.over = over; }
  out(s) { this.x.out(s); }
  err(s) { this.x.err(s); }
  get now() { return this.sh.gitClock.t; }

  open(need = true) {
    for (let d = this.sh.cwd; ; d = dirOf(d)) {
      const g = this.sh.get(d)?.c?.get('.git'), n = this.sh.get(d);
      if (g?.repo) { this.top = d; this.r = g.repo; return this; }
      if (n?.repo) { this.top = d; this.r = n.repo; this.bare = true; return this; }
      if (d === '/') break;
    }
    if (need) die('not a git repository (or any of the parent directories): .git');
    return this;
  }
  needTree() { if (this.bare) die('this operation must be run in a work tree'); }
  get dir() { return this.r.home; } // the .git directory node of the main working tree

  // ---- settings ----
  globalPath() { return this.sh.env.HOME + '/.gitconfig'; }
  cfgAll() { return [...readCfg(this.sh.get(this.globalPath())?.d || ''), ...(this.r ? readCfg(this.dir.c.get('config').d) : []), ...Object.entries(this.over)]; }
  cfg(k) { k = cfgKey(k); return this.cfgAll().filter(e => e[0] === k).pop()?.[1]; }
  setCfg(k, v, global, add) {
    k = cfgKey(k);
    let node = global ? this.sh.get(this.globalPath()) : this.dir.c.get('config');
    if (!node) { this.sh.put(this.globalPath(), ''); node = this.sh.get(this.globalPath()); }
    const l = readCfg(node.d), at = l.findIndex(e => e[0] === k);
    if (v === null) { if (at < 0) return false; node.d = writeCfg(l.filter(e => e[0] !== k)); return true; }
    if (at >= 0 && !add) l[at][1] = v; else l.push([k, v]);
    node.d = writeCfg(l);
    return true;
  }
  dropCfg(prefix) { const n = this.dir.c.get('config'); n.d = writeCfg(readCfg(n.d).filter(e => !e[0].startsWith(prefix + '.') || e[0].slice(prefix.length + 1).includes('.'))); }
  who() {
    const n = this.cfg('user.name'), e = this.cfg('user.email');
    if (!n || !e) throw new Fail(`Author identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n  git config --global user.email "you@example.com"\n  git config --global user.name "Your Name"\n\nto set your account's default identity.\nOmit --global to set the identity only in this repository.\n\nfatal: unable to auto-detect email address (got '${this.sh.user}@${this.sh.host}.(none)')`, 128);
    return { n, e };
  }

  // ---- files in the working directory ----
  work() {
    const m = new Map(), go = (n, pre) => { for (const k of [...n.c.keys()].sort(cmp)) { const c = n.c.get(k); if (k === '.git') continue; if (c.t === 'f') m.set(pre + k, c.d); else if (c.t === 'd' && !c.c.get('.git')?.repo) go(c, pre + k + '/'); } };
    go(this.sh.get(this.top), '');
    return m;
  }
  write(p, d) {
    const abs = join(this.top, p), sh = this.sh;
    if (d === undefined) {
      if (!sh.get(abs)) return;
      sh.drop(abs);
      for (let q = dirOf(abs); q !== this.top && q.length > this.top.length && !sh.get(q).c.size && q !== sh.cwd; q = dirOf(q)) sh.drop(q);
      return;
    }
    if (sh.get(dirOf(abs))?.t !== 'd') sh.mkdirs(dirOf(abs));
    const n = sh.get(abs);
    if (n?.t === 'f') n.d = d; else sh.put(abs, d);
  }
  toRepo(p) { const a = this.sh.abs(p); if (a !== this.top && !a.startsWith(this.top === '/' ? '/' : this.top + '/')) die(`${p}: '${p}' is outside repository at '${this.top}'`); return a.slice(this.top.length).replace(/^\//, ''); }
  name(p) { // how to show a repository path from where we are
    const a = this.sh.cwd.slice(this.top.length).split('/').filter(Boolean), b = p.split('/');
    while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift(); }
    return '../'.repeat(a.length) + b.join('/');
  }
  spec(list) { // a test for paths, remembering which patterns matched
    const s = list.map(p => { const magic = p.startsWith(':/') ? p.slice(2) : null, q = magic ?? this.toRepo(p); return { p, q, re: /[*?[]/.test(q) ? new RegExp('^' + wild(q).replace(/\[\^\/\]\*/g, '.*') + '(/.*)?$') : null, used: false }; });
    const f = path => { let ok = !s.length; for (const x of s) if (x.q === '' || x.q === path || path.startsWith(x.q + '/') || x.re?.test(path)) { x.used = true; ok = true; } return ok; };
    f.unused = () => s.filter(x => !x.used).map(x => x.p);
    return f;
  }
  untracked(w = this.work()) { const ig = ignoreRules(w); return [...w.keys()].filter(p => !this.r.index.has(p) && !this.r.un.has(p) && !ig(p)); }
  staged() { const I = new Map(this.r.index), H = new Map(this.r.tree()); for (const p of this.r.un.keys()) { I.delete(p); H.delete(p); } return changes(H, I); }
  unstaged(w = this.work()) { const I = this.r.index, W = new Map(); for (const p of I.keys()) if (w.has(p)) W.set(p, w.get(p)); return changes(I, W, false).filter(c => !this.r.un.has(c.p)); }
  clean() { return !this.r.un.size && !this.staged().length && !this.unstaged().length; }

  // Replace the current files by another tree, keeping local edits that are not in the way.
  checkout(to, why, force) {
    const r = this.r, cur = r.tree(), w = this.work(), lost = [], block = [], todo = [];
    for (const p of [...new Set([...cur.keys(), ...to.keys(), ...(force ? r.index.keys() : [])])].sort(cmp)) {
      const a = cur.get(p), b = to.get(p), i = r.index.get(p), f = w.get(p);
      if (force) { if (f !== b) todo.push([p, b]); continue; }
      if (a === b || i === b && f === b) { if (a !== b) todo.push([p, b]); continue; }
      if (i === a && (f === a || f === undefined && a !== undefined)) todo.push([p, b]);
      else if (a === undefined && i === undefined) { if (f === undefined || f === b) todo.push([p, b]); else block.push(p); }
      else lost.push(p);
    }
    const [verb, before] = why === 'merge' ? ['merge', 'merge'] : ['checkout', 'switch branches'];
    let m = '';
    if (lost.length) m += `error: Your local changes to the following files would be overwritten by ${verb}:\n${lost.map(p => `\t${p}\n`).join('')}Please commit your changes or stash them before you ${before}.\n`;
    if (block.length) m += `error: The following untracked working tree files would be overwritten by ${verb}:\n${block.map(p => `\t${p}\n`).join('')}Please move or remove them before you ${before}.\n`;
    if (m) throw new Fail(m + 'Aborting', why === 'merge' ? 2 : 1);
    for (const [p, b] of todo) this.write(p, b);
    if (force) { r.index = new Map(to); r.un = new Map(); } else for (const [p, b] of todo) if (b === undefined) r.index.delete(p); else r.index.set(p, b);
  }

  // ---- naming commits ----
  ref(n) { // full reference name
    const R = this.r.refs;
    for (const k of [n, 'refs/' + n, 'refs/tags/' + n, 'refs/heads/' + n, 'refs/remotes/' + n, `refs/remotes/${n}/HEAD`]) if (k.startsWith('refs/') && R[k]) return k;
    return null;
  }
  upstream(b = this.r.branch) { // {remote, name, ref}
    if (!b) return null;
    const remote = this.cfg(`branch.${b}.remote`), merge = this.cfg(`branch.${b}.merge`);
    if (!remote || !merge) return null;
    const name = merge.replace('refs/heads/', '');
    return { remote, name, ref: remote === '.' ? merge : `refs/remotes/${remote}/${name}`, short: remote === '.' ? name : `${remote}/${name}` };
  }
  prev(n) { const l = this.r.logs.HEAD.filter(e => e.msg.startsWith('checkout: moving from ')); const e = l[l.length - n]; return e ? /from (\S+) to/.exec(e.msg)[1] : null; }
  find(rev, quiet) {
    const r = this.r;
    const m = /^(.*?)((?:[~^]\d*|\^\{\w*\}|@\{[^}]*\})*)$/.exec(rev), ops = m[2].match(/[~^]\d*(?!\{)|\^\{\w*\}|@\{[^}]*\}/g) || [];
    let n = m[1] === '@' || m[1] === '' && /^@\{/.test(m[2]) ? 'HEAD' : m[1], id = null, i = 0;
    const no = () => { if (quiet) return null; die(`ambiguous argument '${rev}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`); };
    if (n === '-') n = this.prev(1) || no();
    if (n === null) return null;
    if (ops[0]?.startsWith('@{')) {
      const k = ops[0].slice(2, -1);
      i = 1;
      if (/^(u|upstream)$/.test(k)) { const u = this.upstream(n === 'HEAD' ? undefined : n); if (!u) { if (quiet) return null; die(`no upstream configured for branch '${n === 'HEAD' ? r.branch : n}'`); } id = r.refs[u.ref]; }
      else if (/^-\d+$/.test(k)) { const b = this.prev(-k); id = b && this.find(b, true); }
      else if (n === 'stash') id = r.stash[k]?.id;
      else { const ref = n === 'HEAD' ? (m[1] === '' && r.branch ? 'refs/heads/' + r.branch : 'HEAD') : this.ref(n), l = r.logs[ref] || []; id = l[l.length - 1 - k]?.id; if (!id && !quiet) die(`log for '${n}' only has ${l.length} entries`); }
    } else if (n === 'HEAD') { id = r.tip; if (!id && !quiet && ops.length === 0 && rev !== 'HEAD') return no(); }
    else if (n === 'ORIG_HEAD') id = r.orig;
    else if (n === 'MERGE_HEAD') id = r.op?.kind === 'merge' ? r.op.other : null;
    else if (n === 'CHERRY_PICK_HEAD' || n === 'REBASE_HEAD') id = r.op?.at;
    else if (n === 'FETCH_HEAD') id = r.fetched;
    else if (n === 'stash') id = r.stash[0]?.id;
    else {
      const ref = this.ref(n);
      if (ref) id = r.refs[ref];
      else if (/^[0-9a-f]{4,40}$/.test(n)) { const hit = [...r.o.keys()].filter(k => k.startsWith(n)); if (hit.length === 1) id = hit[0]; }
    }
    for (; i < ops.length && id; i++) {
      const o = ops[i], k = o.slice(1);
      if (o[1] === '{') continue;
      if (o[0] === '^') id = k === '0' ? id : r.o.get(id).parents[(k || 1) - 1];
      else for (let j = 0; j < (k === '' ? 1 : +k) && id; j++) id = r.o.get(id).parents[0];
    }
    return id && r.o.has(id) ? id : no();
  }
  treeAt(rev) { return this.r.tree(this.find(rev)); }
  range(args) { // revisions -> {tips, not}
    const tips = [], not = [];
    for (const a of args) {
      const m = /^(.*?)(\.\.\.?)(.*)$/.exec(a);
      if (m) { const x = this.find(m[1] || 'HEAD'), y = this.find(m[3] || 'HEAD'); tips.push(y); if (m[2] === '..') not.push(x); else { tips.push(x); const b = this.r.base(x, y); if (b) not.push(b); } }
      else if (a[0] === '^') not.push(this.find(a.slice(1)));
      else tips.push(this.find(a));
    }
    return { tips, not };
  }
  // Split "revisions then paths" the way git does when there is no --
  split(a, paths) {
    if (paths) return [a, paths];
    const revs = [];
    for (let i = 0; i < a.length; i++) {
      const isRev = /\.\./.test(a[i]) ? a[i].split(/\.\.\.?/).every(s => this.find(s || 'HEAD', true)) : this.find(a[i].replace(/^\^/, ''), true);
      if (isRev) revs.push(a[i]);
      else { const p = a.slice(i); for (const f of p) if (!this.sh.get(f) && !/[*?]/.test(f)) die(`ambiguous argument '${f}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`); return [revs, p]; }
    }
    return [revs, []];
  }
  labels(id, full) { // names that point at a commit, HEAD first
    const r = this.r, l = [];
    if (r.tip === id) l.push(r.branch ? `HEAD -> ${r.branch}` : 'HEAD');
    const by = p => Object.keys(r.refs).filter(k => k.startsWith(p) && r.refs[k] === id).sort(cmp).reverse();
    for (const k of by('refs/tags/')) l.push('tag: ' + k.slice(10));
    for (const k of by('refs/remotes/')) l.push(k.slice(13));
    for (const k of by('refs/heads/')) if (k.slice(11) !== r.branch) l.push(k.slice(11));
    if (r.stash[0]?.id === id) l.push('refs/stash');
    return l;
  }
  deco(id, on) { const l = on ? this.labels(id) : []; return l.length ? ` (${l.join(', ')})` : ''; }

  // ---- making commits ----
  commit({ msg, parents, tree, author, at, raw }) {
    const { n, e } = this.who();
    return this.r.add({ tree: new Map([...tree || this.r.index].sort((x, y) => cmp(x[0], y[0]))), parents, raw, msg: msg.trimEnd(), an: author?.an ?? n, ae: author?.ae ?? e, at: author?.at ?? at ?? this.now, cn: n, ce: e, ct: this.now });
  }
  report(id, { date, quiet, root } = {}) { // what `git commit` prints
    if (quiet) return;
    const r = this.r, c = r.o.get(id), list = changes(r.tree(c.parents[0]), c.tree);
    this.out(`[${r.branch || 'detached HEAD'}${c.parents.length ? '' : ' (root-commit)'} ${short(id)}] ${subject(c)}\n${c.an !== c.cn ? ` Author: ${c.an} <${c.ae}>\n` : ''}${date ? ` Date: ${when(c.at)}\n` : ''}${c.parents.length > 1 ? '' : summary(list) + modes(list)}`);
  }
  // Hand text to an editor, then go on with cb(text). In the page this waits for the person to save.
  edit(file, text, cb, seq) {
    const sh = this.sh, ed = seq && sh.env.GIT_SEQUENCE_EDITOR || sh.env.GIT_EDITOR || this.cfg('core.editor') || 'nano';
    const put = t => this.dir.c.set(file, { t: 'f', d: t, m: 0o644, at: 0 });
    put(text);
    if (!/^(nano|vim?|code|notepad)\b/.test(ed)) {
      const home = sh.sys.tmpEdit = '/tmp/.git-editor';
      sh.put(home, text);
      const code = sh.runList(`${ed} ${home}`, (fd, s) => (fd === 1 ? this.x.out : this.x.err)(s), false), t = sh.get(home).d;
      sh.drop(home);
      if (code) oops(`there was a problem with the editor '${ed}'`);
      put(t);
      return cb(t);
    }
    if (!sh.onedit) throw new Fail('error: Terminal is dumb, but EDITOR unset\nPlease supply the message using either -m or -F option.', 1);
    let now = text;
    this.x.code = 0;
    sh.onedit({ kind: /^vi/.test(ed) ? 'vi' : 'nano', path: '.git/' + file, text, save: t => { now = t; put(t); }, done: io => {
      if (io) { this.x.out = io.out; this.x.err = io.err; }
      try { sh.code = cb(now) ?? 0; } catch (e) { if (!(e instanceof Fail)) throw e; this.x.err(e.message + '\n'); sh.code = e.code; }
    } });
  }
  askMessage(start, cb) {
    const st = this.statusText().split('\n').map(l => l ? (l[0] === '\t' ? '#' + l : '# ' + l) : '#').join('\n').replace(/#\n?$/, '');
    this.edit('COMMIT_EDITMSG', `${start}\n# Please enter the commit message for your changes. Lines starting\n# with '#' will be ignored, and an empty message aborts the commit.\n#\n${st}`, t => {
      const m = cleanMsg(t);
      if (!m) throw new Fail('Aborting commit due to empty commit message.', 1);
      return cb(m);
    });
  }

  // ---- merge machinery shared by merge, rebase, cherry-pick, revert and stash ----
  apply(res, ours) { // write a merge result; returns true when there are conflicts
    const next = new Map(ours);
    for (const p of new Set([...ours.keys(), ...res.files.keys()])) if (!res.un.has(p)) if (res.files.has(p)) next.set(p, res.files.get(p)); else next.delete(p);
    this.checkout(next, 'merge');
    for (const [p, v] of res.un) { this.write(p, res.files.get(p)); this.r.index.delete(p); if (v[1] !== undefined) this.r.index.set(p, v[1]); this.r.un.set(p, v); }
    return !!res.un.size;
  }
  ff(id, name, how, quiet, said) {
    const r = this.r, old = r.tip, list = changes(r.tree(old), r.tree(id));
    if (!quiet) this.out(`Updating ${short(old)}..${short(id)}\n`);
    this.checkout(r.tree(id), 'merge');
    r.orig = old;
    r.move(id, `${how || 'merge ' + name}: Fast-forward`);
    if (!quiet) this.out(`Fast-forward${said ? ' (no commit created; -m option ignored)' : ''}\n${list.length ? stat(list) + modes(list) : ''}`);
  }
  merge(id, name, msg, f = {}) {
    const r = this.r;
    if (r.op?.kind === 'merge') throw new Fail('fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.', 128);
    if (r.un.size) throw new Fail("error: Merging is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.", 128);
    if (!r.tip) { this.checkout(r.tree(id), 'merge'); r.move(id, 'initial pull'); return 0; }
    if (r.isAncestor(id, r.tip)) { this.out('Already up to date.\n'); return 0; }
    const base = r.base(r.tip, id);
    if (!base && !f['allow-unrelated-histories']) die('refusing to merge unrelated histories');
    if (base === r.tip && !f['no-ff']) {
      if (f.squash) {
        const list = changes(r.tree(), r.tree(id));
        this.checkout(r.tree(id), 'merge');
        this.squashMsg([id]);
        this.out(`Updating ${short(r.tip)}..${short(id)}\nFast-forward\nSquash commit -- not updating HEAD\n${stat(list)}${modes(list)}`);
        return 0;
      }
      this.ff(id, name, f.how, false, f.message !== undefined);
      return 0;
    }
    if (f['ff-only']) throw new Fail("hint: Diverging branches can't be fast-forwarded, you need to either:\nhint:\nhint: \tgit merge --no-ff\nhint:\nhint: or:\nhint:\nhint: \tgit rebase\nhint:\nhint: Disable this message with \"git config set advice.diverging false\"\nfatal: Not possible to fast-forward, aborting.", 128);
    if (this.staged().length) throw new Fail(`error: Your local changes to the following files would be overwritten by merge:\n${this.staged().map(c => '  ' + c.p).join(' ')}\nMerge with strategy ort failed.`, 2);
    const ours = r.tree(), res = mergeTrees(r.tree(base), ours, r.tree(id), 'HEAD', name);
    if (f['strategy-option']) { const k = f['strategy-option'] === 'theirs' ? 2 : 1; for (const [p, v] of res.un) { if (v[k] === undefined) res.files.delete(p); else { const m = pickSide(v[0] ?? '', v[1] ?? '', v[2] ?? '', k); res.files.set(p, m); } } res.un.clear(); res.msgs = res.msgs.filter(m => !m.startsWith('CONFLICT')); }
    const bad = this.apply(res, ours);
    if (!f['no-ff'] || res.msgs.length) this.out(res.msgs.map(m => m + '\n').join(''));
    if (f.squash) { this.squashMsg([id]); this.out('Squash commit -- not updating HEAD\n'); if (bad) { this.out(HINT_CONFLICT); return 1; } this.err('Automatic merge went well; stopped before committing as requested\n'); return 0; }
    r.orig = r.tip;
    if (bad || f['no-commit']) {
      r.op = { kind: 'merge', other: id, msg: msg + (bad ? `\n\n# Conflicts:\n${[...res.un.keys()].map(k => `#\t${k}`).join('\n')}` : ''), un: [...res.un.keys()] };
      if (bad) { this.out(HINT_CONFLICT); return 1; }
      this.err('Automatic merge went well; stopped before committing as requested\n');
      return 0;
    }
    const c = this.commit({ msg, parents: [r.tip, id], tree: r.index }), list = changes(ours, r.tree(c) );
    r.move(c, `${f.how || 'merge ' + name}: Merge made by the 'ort' strategy.`);
    this.out(`Merge made by the 'ort' strategy.\n${list.length ? stat(list) + modes(list) : ''}`);
    return 0;
  }
  squashMsg(tips) { const l = this.r.walk(tips, { not: [this.r.tip] }); this.r.squash = 'Squashed commit of the following:\n\n' + l.map(c => `commit ${c.id}\nAuthor: ${c.an} <${c.ae}>\nDate:   ${when(c.at)}\n\n${c.msg.split('\n').map(s => s && '    ' + s).join('\n')}\n`).join('\n').trimEnd(); }
  // Copy one commit's change onto HEAD. Returns the new id, or null when it stopped on a conflict.
  pick(id, { undo, main = 1, how, label, note, noCommit, msg, squash } = {}) {
    const r = this.r, c = r.o.get(id), par = c.parents[main - 1];
    if (!undo && !noCommit && !squash && !note && !msg && r.tip === par && how?.startsWith('rebase')) { this.checkout(c.tree, 'merge'); r.move(id, `rebase: fast-forward`); return id; }
    const mine = noCommit ? r.index : r.tree(), name = `${short(id)} (${subject(c)})`;
    const res = undo ? mergeTrees(c.tree, mine, r.tree(par), 'HEAD', 'parent of ' + name) : mergeTrees(r.tree(par), mine, c.tree, 'HEAD', name);
    const text = msg ?? (undo ? `${/^Revert "/.test(subject(c)) ? subject(c).replace(/^Revert "(.*)"$/, 'Reapply "$1"') : `Revert "${subject(c)}"`}\n\nThis reverts commit ${id}${c.parents.length > 1 ? `, reversing\nchanges made to ${par}` : ''}.` : c.msg + (note ? `\n\n(cherry picked from commit ${id})`.slice(/\n\n.*\(cherry picked/s.test(c.msg) ? 1 : 0) : ''));
    if (noCommit) { const old = r.index; const next = new Map(res.files); for (const p of new Set([...old.keys(), ...next.keys()])) if (old.get(p) !== next.get(p)) { this.write(p, next.get(p)); if (next.has(p)) r.index.set(p, next.get(p)); else r.index.delete(p); } for (const [p, v] of res.un) r.un.set(p, v); this.out(res.msgs.map(m => m + '\n').join('')); return res.un.size ? null : r.tip; }
    const bad = this.apply(res, mine);
    if (res.msgs.length) this.out(res.msgs.map(m => m + '\n').join(''));
    if (bad) { r.pending = { at: id, text, author: undo ? null : c }; return null; }
    if (treeId(r.index) === treeId(mine) && !squash) return 'empty';
    return this.finishPick({ at: id, text, author: undo ? null : c }, how, squash);
  }
  finishPick(p, how, squash) {
    const r = this.r, top = r.o.get(r.tip);
    const id = squash ? this.commit({ msg: p.text, parents: top.parents, tree: r.index, author: top }) : this.commit({ msg: p.text, parents: [r.tip], tree: r.index, author: p.author });
    r.move(id, `${how}: ${subject(r.o.get(id))}`);
    return id;
  }

  // ---- text blocks ----
  tracking(long = true) {
    const r = this.r, u = this.upstream();
    if (!u || !r.tip) return '';
    if (!r.refs[u.ref]) return `Your branch is based on '${u.short}', but the upstream is gone.\n${long ? '  (use "git branch --unset-upstream" to fixup)\n' : ''}`;
    const { ahead, behind } = this.apart(r.tip, r.refs[u.ref]), s = n => `${n} commit${n === 1 ? '' : 's'}`;
    if (!ahead && !behind) return `Your branch is up to date with '${u.short}'.\n`;
    if (!behind) return `Your branch is ahead of '${u.short}' by ${s(ahead)}.\n  (use "git push" to publish your local commits)\n`;
    if (!ahead) return `Your branch is behind '${u.short}' by ${s(behind)}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)\n`;
    return `Your branch and '${u.short}' have diverged,\nand have ${ahead} and ${behind} different commits each, respectively.\n${long ? '  (use "git pull" if you want to integrate the remote branch with yours)\n' : ''}`;
  }
  apart(a, b) { const A = this.r.reach([a]), B = this.r.reach([b]); return { ahead: [...A].filter(i => !B.has(i)).length, behind: [...B].filter(i => !A.has(i)).length }; }
  statusText() {
    const r = this.r, w = this.work(), st = this.staged(), ch = this.unstaged(w), un = [...r.un.keys()].sort(cmp), nw = folders(this.untracked(w), r.index).map(p => this.name(p)), op = r.op;
    const pad = l => 12, kind = { A: 'new file:', M: 'modified:', D: 'deleted:', R: 'renamed:' };
    const row = c => `\t${kind[c.st].padEnd(12)}${c.st === 'R' ? `${this.name(c.from)} -> ` : ''}${this.name(c.p)}\n`;
    let s = '';
    if (op?.kind === 'rebase') s += `interactive rebase in progress; onto ${short(op.onto)}\n`;
    else s += r.branch ? `On branch ${r.branch}\n` : `HEAD detached ${op || r.detached !== r.tip ? 'from' : 'at'} ${r.detachedName || short(r.head.at)}\n`;
    if (op?.kind === 'rebase') {
      const d = op.done, row = t => `   ${t.op} ${short(t.id)} # ${subject(r.o.get(t.id))}\n`;
      s += d.length ? `Last command${d.length > 1 ? 's' : ''} done (${d.length} command${d.length > 1 ? 's' : ''} done):\n${d.slice(-2).map(row).join('')}` : 'No commands done.\n';
      s += op.todo.length ? `Next command${op.todo.length > 1 ? 's' : ''} to do (${op.todo.length} remaining command${op.todo.length > 1 ? 's' : ''}):\n${op.todo.slice(0, 2).map(row).join('')}  (use "git rebase --edit-todo" to view and edit)\n` : 'No commands remaining.\n';
      const on = op.branch ? `branch '${op.branch}' on '${short(op.onto)}'` : `on '${short(op.onto)}'`;
      if (op.edit) s += `You are currently editing a commit while rebasing ${on}.\n  (use "git commit --amend" to amend the current commit)\n  (use "git rebase --continue" once you are satisfied with your changes)\n\n`;
      else s += un.length ? `You are currently rebasing ${on}.\n  (fix conflicts and then run "git rebase --continue")\n  (use "git rebase --skip" to skip this patch)\n  (use "git rebase --abort" to check out the original branch)\n\n` : `You are currently rebasing ${on}.\n  (all conflicts fixed: run "git rebase --continue")\n\n`;
    } else { const t = this.tracking(); if (t) s += t + '\n'; }
    if (op?.kind === 'merge') s += un.length ? 'You have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)\n\n' : 'All conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)\n\n';
    if (op?.kind === 'cherry-pick' || op?.kind === 'revert') { const v = op.kind; s += `You are currently ${OP_NAME[v]} commit ${short(op.at)}.\n${un.length ? `  (fix conflicts and run "git ${v} --continue")\n` : `  (all conflicts fixed: run "git ${v} --continue")\n`}  (use "git ${v} --skip" to skip this patch)\n  (use "git ${v} --abort" to cancel the ${v === 'revert' ? 'revert' : 'cherry-pick'} operation)\n\n`; }
    if (r.bisect && r.bisect.start) s += `You are currently bisecting, started from branch '${r.bisect.start}'.\n  (use "git bisect reset" to get back to the original branch)\n\n`;
    if (!r.tip) s += '\nNo commits yet\n\n';
    if (st.length) s += `Changes to be committed:\n${/merge|cherry/.test(op?.kind) ? '' : r.tip ? '  (use "git restore --staged <file>..." to unstage)\n' : '  (use "git rm --cached <file>..." to unstage)\n'}${st.map(row).join('')}\n`;
    if (un.length) { const t = p => { const [, o, t] = r.un.get(p); return o === undefined ? 'deleted by us:   ' : t === undefined ? 'deleted by them: ' : r.un.get(p)[0] === undefined ? 'both added:      ' : 'both modified:   '; }, del = un.some(p => /deleted/.test(t(p))); s += `Unmerged paths:\n${/merge|cherry/.test(op?.kind) ? '' : '  (use "git restore --staged <file>..." to unstage)\n'}  (use "git ${del ? 'add/rm' : 'add'} <file>..." ${del ? 'as appropriate ' : ''}to mark resolution)\n${un.map(p => `\t${t(p)}${this.name(p)}\n`).join('')}\n`; }
    if (ch.length) s += `Changes not staged for commit:\n  (use "git ${ch.some(c => c.st === 'D') ? 'add/rm' : 'add'} <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n${ch.map(row).join('')}\n`;
    if (nw.length) s += `Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n${nw.map(p => `\t${p}\n`).join('')}\n`;
    if (!st.length) {
      if (ch.length || un.length) s += 'no changes added to commit (use "git add" and/or "git commit -a")\n';
      else if (nw.length) s += 'nothing added to commit but untracked files present (use "git add" to track)\n';
      else if (op?.kind === 'merge') s = s.replace(/\n$/, '') ;
      else s += r.tip ? 'nothing to commit, working tree clean\n' : 'nothing to commit (create/copy files and use "git add" to track)\n';
    }
    return s.replace(/^(On branch \S+\n)\n\n/, '$1\n');
  }
  shortStatus(f) {
    const r = this.r, w = this.work(), m = new Map(), get = p => { if (!m.has(p)) m.set(p, [' ', ' ', '']); return m.get(p); };
    for (const c of this.staged()) { const e = get(c.p); e[0] = c.st; if (c.from) e[2] = `${this.name(c.from)} -> `; }
    for (const c of this.unstaged(w)) get(c.p)[1] = c.st;
    for (const [p, v] of r.un) { const e = get(p); [e[0], e[1]] = v[1] === undefined ? ['D', 'U'] : v[2] === undefined ? ['U', 'D'] : v[0] === undefined ? ['A', 'A'] : ['U', 'U']; }
    let s = '';
    if (f.branch) { const u = this.upstream(); let t = r.tip ? r.branch || 'HEAD (no branch)' : `No commits yet on ${r.branch}`; if (u && r.tip) { t += '...' + u.short; if (!r.refs[u.ref]) t += ' [gone]'; else { const { ahead, behind } = this.apart(r.tip, r.refs[u.ref]), b = [ahead && `ahead ${ahead}`, behind && `behind ${behind}`].filter(Boolean); if (b.length) t += ` [${b.join(', ')}]`; } } s += `## ${t}\n`; }
    return s + [...m].sort((a, b) => cmp(a[0], b[0])).map(([p, [a, b, from]]) => `${a}${b} ${from}${this.name(p)}\n`).join('') + folders(this.untracked(w), r.index).map(p => `?? ${this.name(p)}\n`).join('') + (f.ignored ? this.ignored(w).map(p => `!! ${this.name(p)}\n`).join('') : '');
  }
  ignored(w = this.work()) { const ig = ignoreRules(w); return folders([...w.keys()].filter(p => !this.r.index.has(p) && ig(p)), new Map([...this.r.index, ...[...w].filter(([p]) => !ig(p))])); }

  // Print one commit. o: {how, deco, date, short, body lines after it}
  show(c, o = {}) {
    const d = this.deco(c.id, o.deco), id = o.short || o.how === 'oneline' ? short(c.id) : c.id, how = o.how || 'medium';
    const msg = c.msg.split('\n').map(l => l && '    ' + l).join('\n');
    if (how === 'oneline') return `${o.long ? c.id : short(c.id)}${d} ${subject(c)}\n`;
    if (how.startsWith('format:')) return this.fill(how.slice(7), c, o) + '\n';
    const merge = c.parents.length > 1 ? `Merge: ${c.parents.map(short).join(' ')}\n` : '', date = when(c.at, o.date, this.now);
    if (how === 'short') return `commit ${id}${d}\n${merge}Author: ${c.an} <${c.ae}>\n\n    ${subject(c)}\n`;
    if (how === 'full') return `commit ${id}${d}\n${merge}Author: ${c.an} <${c.ae}>\nCommit: ${c.cn} <${c.ce}>\n\n${msg}\n`;
    if (how === 'fuller') return `commit ${id}${d}\n${merge}Author:     ${c.an} <${c.ae}>\nAuthorDate: ${date}\nCommit:     ${c.cn} <${c.ce}>\nCommitDate: ${when(c.ct, o.date, this.now)}\n\n${msg}\n`;
    return `commit ${id}${d}\n${merge}Author: ${c.an} <${c.ae}>\nDate:   ${date}\n\n${msg}\n`;
  }
  fill(f, c, o = {}) {
    const lab = this.labels(c.id), v = { H: c.id, h: short(c.id), T: treeId(c.tree), t: short(treeId(c.tree)), P: c.parents.join(' '), p: c.parents.map(short).join(' '), an: c.an, ae: c.ae, ad: when(c.at, o.date, this.now), ar: when(c.at, 'relative', this.now), as: when(c.at, 'short'), ai: when(c.at, 'iso'), at: c.at, cn: c.cn, ce: c.ce, cd: when(c.ct, o.date, this.now), cr: when(c.ct, 'relative', this.now), cs: when(c.ct, 'short'), ci: when(c.ct, 'iso'), ct: c.ct, s: subject(c), b: c.msg.includes('\n\n') ? c.msg.slice(c.msg.indexOf('\n\n') + 2) + '\n' : '', B: c.msg + '\n', d: lab.length ? ` (${lab.join(', ')})` : '', D: lab.join(', '), n: '\n', '%': '%' };
    return f.replace(/%C(\([^)]*\)|reset|red|green|blue)/g, '').replace(/%x09/g, '\t').replace(/%([ac][nedrsit]|[HhTtPpsbBdDn%])/g, (m, k) => v[k]);
  }
}
const cleanMsg = t => { const l = t.split('\n').filter(s => s[0] !== '#').map(s => s.trimEnd()); return l.join('\n').replace(/\n{3,}/g, '\n\n').trim(); };
const tidyMsg = m => m.split('\n').map(s => s.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
function pickSide(b, o, t, k) { // resolve conflicts with one side only
  const m = merge3(b, o, t, 'A', 'B').text;
  return m.replace(/^<<<<<<< A\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> B\n/gm, (x, a, c) => k === 1 ? a : c);
}
function folders(list, tracked) { // show a wholly untracked directory as "dir/"
  const t = [...tracked.keys()], out = [];
  for (const p of list) {
    const s = p.split('/');
    let n = p;
    for (let i = 1; i < s.length; i++) { const d = s.slice(0, i).join('/') + '/'; if (!t.some(q => q.startsWith(d))) { n = d; break; } }
    if (!out.includes(n)) out.push(n);
  }
  return out;
}
