// The heart of Git, in memory: objects with real SHA-1 names, diffs, three-way merges and history walks.
// Nothing here knows about commands or the page. Trees are Maps from path to file contents.
const utf8 = s => encodeURIComponent(s).replace(/%(..)/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
function sha1(s) {
  const n = s.length, w = new Array(((n + 8 >> 6) + 1) * 16).fill(0), rol = (x, k) => x << k | x >>> 32 - k;
  for (let i = 0; i < n; i++) w[i >> 2] |= s.charCodeAt(i) << 24 - i % 4 * 8;
  w[n >> 2] |= 0x80 << 24 - n % 4 * 8;
  w[w.length - 1] = n * 8;
  const h = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476, 0xc3d2e1f0 | 0];
  for (let k = 0; k < w.length; k += 16) {
    const v = w.slice(k, k + 16);
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      if (i > 15) v[i] = rol(v[i - 3] ^ v[i - 8] ^ v[i - 14] ^ v[i - 16], 1);
      const f = i < 20 ? (b & c | ~b & d) + 0x5a827999 : i < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : i < 60 ? (b & c | b & d | c & d) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
      const t = rol(a, 5) + f + e + v[i] | 0;
      e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    [a, b, c, d, e].forEach((x, i) => { h[i] = h[i] + x | 0; });
  }
  return h.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

// Every blob and tree ever named, for `git cat-file`. Commits belong to their repository.
const BLOBS = new Map(), BLOB_IDS = new Map(), TREES = new Map();
const objectId = (type, body) => sha1(`${type} ${body.length}\0${body}`);
function blobId(d) {
  let id = BLOB_IDS.get(d);
  if (!id) { id = objectId('blob', utf8(d)); BLOB_IDS.set(d, id); BLOBS.set(id, d); }
  return id;
}
const TREE_IDS = new WeakMap();
function treeId(files, keep) { // keep: this Map will never change, so remember the answer
  if (TREE_IDS.has(files)) return TREE_IDS.get(files);
  const make = list => { // list of [path, contents]
    const dirs = new Map(), e = [];
    for (const [p, d] of list) {
      const i = p.indexOf('/');
      if (i < 0) e.push({ mode: '100644', type: 'blob', id: blobId(d), name: p });
      else { const k = p.slice(0, i); if (!dirs.has(k)) dirs.set(k, []); dirs.get(k).push([p.slice(i + 1), d]); }
    }
    for (const [k, l] of dirs) e.push({ mode: '040000', type: 'tree', id: make(l), name: k });
    const key = x => x.type === 'tree' ? x.name + '/' : x.name;
    e.sort((a, b) => cmp(key(a), key(b)));
    const id = objectId('tree', e.map(x => `${x.mode.replace(/^0/, '')} ${utf8(x.name)}\0${x.id.replace(/../g, h => String.fromCharCode(parseInt(h, 16)))}`).join(''));
    TREES.set(id, e);
    return id;
  };
  const id = make([...files]);
  if (keep) TREE_IDS.set(files, id);
  return id;
}
const NONE = new Map();
const short = id => id.slice(0, 7);
const subject = c => c.msg.split('\n\n')[0].replace(/\n/g, ' ');

// ---------- differences ----------
const keepLines = d => d.match(/[^\n]*\n|[^\n]+$/g) || [];
function edits(A, B) { // list of [' ' | '-' | '+', line]
  let s = 0, e = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a = A.slice(s, A.length - e), b = B.slice(s, B.length - e), out = A.slice(0, s).map(l => [' ', l]);
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push([' ', a[i++]]); j++; }
    else if (j >= b.length || i < a.length && L[i + 1][j] >= L[i][j + 1]) out.push(['-', a[i++]]);
    else out.push(['+', b[j++]]);
  }
  return [...out, ...A.slice(A.length - e).map(l => [' ', l])];
}
function hunks(a, b, ctx = 3) {
  const ed = edits(keepLines(a), keepLines(b)), hit = ed.flatMap(([t], i) => t === ' ' ? [] : [i]);
  let out = '';
  for (let k = 0; k < hit.length;) {
    let z = k;
    while (z + 1 < hit.length && hit[z + 1] - hit[z] <= ctx * 2 + 1) z++;
    const from = Math.max(0, hit[k] - ctx), to = Math.min(ed.length, hit[z] + ctx + 1), part = ed.slice(from, to), before = ed.slice(0, from);
    const count = (l, t) => l.filter(x => x[0] !== t).length, range = t => { const n = count(part, t), at = count(before, t); return `${n ? at + 1 : at}${n === 1 ? '' : ',' + n}`; };
    const fn = before.filter(x => x[0] !== '+' && /^[A-Za-z_$]/.test(x[1])).pop();
    out += `@@ -${range('+')} +${range('-')} @@${fn ? ' ' + fn[1].trimEnd().slice(0, 80) : ''}\n` + part.map(([t, l]) => t + (l.endsWith('\n') ? l : l + '\n\\ No newline at end of file\n')).join('');
    k = z + 1;
  }
  return out;
}
function changes(A, B, renames = true) { // [{st, p, from, a, b, sim}], sorted by path
  let r = [];
  for (const [p, a] of A) if (!B.has(p)) r.push({ st: 'D', p, a }); else if (B.get(p) !== a) r.push({ st: 'M', p, a, b: B.get(p) });
  for (const [p, b] of B) if (!A.has(p)) r.push({ st: 'A', p, b });
  if (renames) {
    const like = (a, b) => { if (a === b) return 100; const same = edits(keepLines(a), keepLines(b)).filter(e => e[0] === ' ').reduce((n, e) => n + e[1].length, 0); return Math.floor(same * 100 / Math.max(a.length, b.length, 1)); };
    for (const n of r.filter(c => c.st === 'A' && c.b)) {
      const best = r.filter(c => c.st === 'D').map(c => [like(c.a, n.b), c]).filter(([s]) => s >= 50).sort((x, y) => y[0] - x[0])[0];
      if (best) { Object.assign(n, { st: 'R', from: best[1].p, a: best[1].a, sim: best[0] }); r = r.filter(c => c !== best[1]); }
    }
  }
  return r.sort((x, y) => cmp(x.p, y.p));
}
function patch(c) {
  const id = d => d === undefined ? '0000000' : short(blobId(d));
  let s = `diff --git a/${c.from || c.p} b/${c.p}\n`;
  if (c.st === 'A') s += 'new file mode 100644\n';
  if (c.st === 'D') s += 'deleted file mode 100644\n';
  if (c.st === 'R') s += `similarity index ${c.sim}%\nrename from ${c.from}\nrename to ${c.p}\n`;
  if (c.a === c.b) return s;
  s += `index ${id(c.a)}..${id(c.b)}${c.st === 'M' || c.st === 'R' ? ' 100644' : ''}\n`;
  const h = hunks(c.a || '', c.b || '');
  return s + (h ? `--- ${c.st === 'A' ? '/dev/null' : 'a/' + (c.from || c.p)}\n+++ ${c.st === 'D' ? '/dev/null' : 'b/' + c.p}\n${h}` : '');
}
const counts = c => { const e = edits(keepLines(c.a || ''), keepLines(c.b || '')); return [e.filter(x => x[0] === '+').length, e.filter(x => x[0] === '-').length]; };
function summary(list) {
  const t = list.map(counts), p = t.reduce((n, x) => n + x[0], 0), m = t.reduce((n, x) => n + x[1], 0), s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (!list.length) return '';
  return ` ${s(list.length, 'file')} changed${p || !m ? ', ' + s(p, 'insertion') + '(+)' : ''}${m || !p ? ', ' + s(m, 'deletion') + '(-)' : ''}\n`;
}
function stat(list) {
  const name = c => c.st === 'R' ? `${c.from} => ${c.p}` : c.p, t = list.map(counts), w = Math.max(...list.map(c => name(c).length)), max = Math.max(...t.map(x => x[0] + x[1])), d = String(max).length, room = Math.max(10, 80 - w - d - 6);
  const bar = n => max <= room ? n : n && Math.max(1, Math.round(n * room / max));
  return list.map((c, i) => ` ${name(c).padEnd(w)} | ${String(t[i][0] + t[i][1]).padStart(d)}${t[i][0] + t[i][1] ? ' ' : ''}${'+'.repeat(bar(t[i][0]))}${'-'.repeat(bar(t[i][1]))}\n`).join('') + summary(list);
}
const modes = list => list.map(c => c.st === 'A' ? ` create mode 100644 ${c.p}\n` : c.st === 'D' ? ` delete mode 100644 ${c.p}\n` : c.st === 'R' ? ` rename ${c.from} => ${c.p} (${c.sim}%)\n` : '').join('');

// ---------- merging ----------
function merge3(base, ours, theirs, la, lb) { // {text, bad}
  const O = keepLines(base), A = keepLines(ours), B = keepLines(theirs);
  const match = X => { const m = []; let i = 0, j = 0; for (const [t] of edits(O, X)) if (t === ' ') m[i++] = j++; else if (t === '-') i++; else j++; return m; };
  const ma = match(A), mb = match(B);
  let i = 0, a = 0, b = 0, text = '', bad = false;
  const same = (x, y) => x.length === y.length && x.every((l, k) => l === y[k]);
  while (i < O.length || a < A.length || b < B.length) {
    if (i < O.length && ma[i] === a && mb[i] === b) { text += O[i]; i++; a++; b++; continue; }
    let k = i;
    while (k < O.length && (ma[k] === undefined || mb[k] === undefined)) k++;
    const na = k < O.length ? ma[k] : A.length, nb = k < O.length ? mb[k] : B.length;
    const o = O.slice(i, k), x = A.slice(a, na), y = B.slice(b, nb);
    if (same(o, x) || same(x, y)) text += y.join('');
    else if (same(o, y)) text += x.join('');
    else {
      let pre = '', post = '';
      while (x.length && y.length && x[0] === y[0]) { pre += x.shift(); y.shift(); }
      while (x.length && y.length && x[x.length - 1] === y[y.length - 1]) { post = x.pop() + post; y.pop(); }
      const nl = l => l.map(s => s.endsWith('\n') ? s : s + '\n').join('');
      text += `${pre}<<<<<<< ${la}\n${nl(x)}=======\n${nl(y)}>>>>>>> ${lb}\n${post}`;
      bad = true;
    }
    i = k; a = na; b = nb;
  }
  return { text, bad };
}
function mergeTrees(base, ours, theirs, la, lb) {
  const files = new Map(), un = new Map(), msgs = [];
  for (const p of [...new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])].sort(cmp)) {
    const b = base.get(p), o = ours.get(p), t = theirs.get(p);
    let v;
    if (o === t || b === t) v = o;
    else if (b === o) v = t;
    else if (o !== undefined && t !== undefined) {
      const m = merge3(b ?? '', o, t, la, lb);
      msgs.push(`Auto-merging ${p}`);
      if (m.bad) { un.set(p, [b, o, t]); msgs.push(`CONFLICT (${b === undefined ? 'add/add' : 'content'}): Merge conflict in ${p}`); }
      v = m.text;
    } else {
      const [gone, kept] = o === undefined ? [la, lb] : [lb, la];
      msgs.push(`CONFLICT (modify/delete): ${p} deleted in ${gone} and modified in ${kept}.  Version ${kept} of ${p} left in tree.`);
      un.set(p, [b, o, t]);
      v = o ?? t;
    }
    if (v !== undefined) files.set(p, v);
  }
  return { files, un, msgs };
}

// ---------- a repository ----------
class Repo {
  constructor(branch = 'main') {
    this.o = new Map();        // commits by id
    this.refs = {};            // 'refs/heads/main' -> id
    this.tagInfo = {};         // annotated tags: name -> {msg, who, at}
    this.head = { ref: branch };
    this.index = new Map();    // the staging area
    this.un = new Map();       // files in conflict: path -> [base, ours, theirs]
    this.logs = { HEAD: [] };
    this.stash = [];
    this.op = null;            // a merge, rebase, cherry-pick or revert in progress
    this.bisect = null;
  }
  get tip() { return this.head.at ?? this.refs['refs/heads/' + this.head.ref] ?? null; }
  get branch() { return this.head.at ? null : this.head.ref; }
  tree(...a) { const id = a.length ? a[0] : this.tip; return id ? this.o.get(id).tree : NONE; }
  add(c) { // c: {tree, parents, an, ae, at, cn, ce, ct, msg}
    const body = `tree ${treeId(c.tree, true)}\n${c.parents.map(p => `parent ${p}\n`).join('')}author ${c.an} <${c.ae}> ${c.at} +0000\ncommitter ${c.cn} <${c.ce}> ${c.ct} +0000\n\n${c.msg}${c.raw ? '' : '\n'}`;
    const id = objectId('commit', utf8(body));
    if (!this.o.has(id)) this.o.set(id, { ...c, id, body });
    return id;
  }
  log(ref, id, msg) { (this.logs[ref] ||= []).push({ id, msg }); }
  setRef(ref, id, msg) {
    if (id) this.refs[ref] = id; else { delete this.refs[ref]; delete this.logs[ref]; return; }
    if (msg) this.log(ref, id, msg);
  }
  move(id, msg) { // move the current branch, or HEAD itself when detached
    if (this.head.at) this.head = { at: id }; else this.setRef('refs/heads/' + this.head.ref, id, msg);
    this.log('HEAD', id, msg);
  }
  reach(ids) { // every commit reachable from these
    const seen = new Set(), todo = [...ids].filter(Boolean);
    while (todo.length) { const id = todo.pop(); if (seen.has(id) || !this.o.has(id)) continue; seen.add(id); todo.push(...this.o.get(id).parents); }
    return seen;
  }
  isAncestor(a, b) { return this.reach([b]).has(a); }
  base(a, b) {
    const A = this.reach([a]), both = [...this.reach([b])].filter(i => A.has(i));
    return both.filter(i => !both.some(j => j !== i && this.isAncestor(i, j))).sort((x, y) => this.o.get(y).ct - this.o.get(x).ct)[0] || null;
  }
  // Newest first. topo: 'graph' keeps each line of history together, true only promises children before parents.
  walk(ids, { not = [], topo = false, first = false } = {}) {
    const hide = this.reach(not), q = [], seen = new Set(), out = [], par = c => first ? c.parents.slice(0, 1) : c.parents;
    const push = id => { if (!id || seen.has(id) || hide.has(id) || !this.o.has(id)) return; seen.add(id); const c = this.o.get(id); let i = q.length; while (i && q[i - 1].ct < c.ct) i--; q.splice(i, 0, c); };
    ids.forEach(push);
    while (q.length) { const c = q.shift(); out.push(c); par(c).forEach(push); }
    if (!topo) return out;
    const kids = new Map(out.map(c => [c.id, 0]));
    for (const c of out) for (const p of par(c)) if (kids.has(p)) kids.set(p, kids.get(p) + 1);
    const stack = out.filter(c => !kids.get(c.id)).reverse(), res = [];
    while (stack.length) { const c = stack.pop(); res.push(c); for (const p of par(c)) if (kids.has(p)) { kids.set(p, kids.get(p) - 1); if (!kids.get(p)) stack.push(this.o.get(p)); } }
    return res;
  }
  copyFrom(other, ids) { for (const id of other.reach(ids)) if (!this.o.has(id)) this.o.set(id, other.o.get(id)); }
}

// ---------- the text graph of `git log --graph`, drawn the way Git draws it ----------
class TextGraph {
  constructor() { this.cols = []; this.next = []; this.map = []; this.old = []; this.state = 'pad'; this.prev = 'pad'; this.at = 0; this.added = 0; }
  put(id, idx) {
    let i = this.next.indexOf(id), m;
    if (i < 0) i = this.next.push(id) - 1;
    if (this.par.length > 1 && idx > -1 && this.layout === -1) {
      const dist = idx - i, shift = dist > 1 ? 2 * dist - 3 : 1;
      this.layout = dist > 0 ? 0 : 1;
      this.added = this.par.length + this.layout - 2;
      m = this.width + (this.layout - 1) * shift;
      this.width += 2 * this.layout;
    } else if (this.added > 0 && i === this.map[this.width - 2]) { m = this.width - 2; this.added = -1; }
    else { m = this.width; this.width += 2; }
    this.map[m] = i;
  }
  update(id, parents) {
    this.id = id;
    this.par = parents;
    this.prevAt = this.at;
    this.cols = this.next;
    this.next = [];
    this.map = new Array(2 * (this.cols.length + parents.length)).fill(-1);
    this.width = 0;
    this.prevAdded = this.added;
    this.added = 0;
    this.each((c, i, me) => {
      if (!me) return this.put(c, -1);
      this.at = i;
      this.layout = -1;
      for (const p of parents) this.put(p, i);
      if (!parents.length) this.width += 2;
    });
    while (this.map.length > 1 && this.map[this.map.length - 1] < 0) this.map.pop();
    this.state = 'commit';
  }
  each(fn) { let seen = false; for (let i = 0; i <= this.cols.length; i++) { if (i === this.cols.length && seen) break; const c = i === this.cols.length ? this.id : this.cols[i], me = c === this.id; seen ||= me; fn(c, i, me, seen); } }
  go(s) { this.prev = this.state; this.state = s; }
  settled() { return this.map.every((t, i) => t < 0 || t === i >> 1); }
  line() { const [s, star] = this.draw(); return [s.padEnd(this.width), star]; }
  draw() { // [text, whether this is the line with the star]
    let s = '';
    if (this.state === 'pad') return [this.next.map(() => '| ').join(''), false];
    if (this.state === 'commit') {
      this.each((c, i, me, seen) => {
        if (me) s += '*' + (this.par.length > 2 ? '-'.repeat(2 * (this.par.length + this.layout - 3) - 1) + '.' : '');
        else if (seen && this.added > 1) s += '\\';
        else if (seen && this.added === 1) s += this.prev === 'post' && this.prevAdded > 0 && this.prevAt < i ? '\\' : '|';
        else s += this.prev === 'fold' && this.old[2 * i + 1] === i && this.map[2 * i] < i ? '/' : '|';
        s += ' ';
      });
      this.go(this.par.length > 1 ? 'post' : this.settled() ? 'pad' : 'fold');
      return [s, true];
    }
    if (this.state === 'post') {
      let far = false;
      this.each((c, i, me, seen) => {
        if (me) {
          let k = this.layout;
          this.par.forEach((p, j) => { s += '/|\\'[k]; if (k === 2) { if (this.added > 0 || j < this.par.length - 1) s += ' '; } else k++; });
          if (this.added === 0) s += ' ';
        } else if (seen) s += (this.added > 0 ? '\\' : '|') + ' ';
        else { s += '|'; if (this.layout !== 0 || i !== this.at - 1) s += far ? '_' : ' '; }
        if (c === this.par[0]) far = true;
      });
      this.go(this.settled() ? 'pad' : 'fold');
      return [s, false];
    }
    const from = this.map, m = new Array(from.length).fill(-1);
    let edge = -1, aim = -1, used = false;
    const slide = (i, t, at) => { m[at] = t; if (edge === -1) { edge = at + 1; aim = t; for (let j = t * 2 + 3; j < i - 2; j += 2) m[j] = t; } };
    from.forEach((t, i) => { if (t < 0) return; if (t * 2 === i) m[i] = t; else if (m[i - 1] < 0) slide(i, t, i - 1); else if (m[i - 1] !== t) slide(i, t, i - 2); });
    this.old = [...m];
    if (m[m.length - 1] < 0) m.pop();
    for (let i = 0; i < m.length; i++) {
      const t = m[i];
      if (t < 0) s += ' ';
      else if (t * 2 === i) s += '|';
      else if (t === aim && i !== edge - 1) { if (i !== t * 2 + 3) m[i] = -1; used = true; s += '_'; }
      else { if (used && i < edge) m[i] = -1; s += '/'; }
    }
    this.map = m;
    if (this.settled()) this.go('pad'); else this.prev = 'fold';
    return [s, false];
  }
  // Put one commit's text (a list of lines) next to its part of the graph.
  show(id, parents, text, after = []) {
    this.update(id, parents);
    let out = '', [s, star] = this.line();
    while (!star) { out += s.trimEnd() + '\n'; [s, star] = this.line(); }
    out += (s + text[0]).trimEnd() + '\n';
    for (const l of text.slice(1)) out += (this.line()[0] + l).trimEnd() + '\n';
    while (this.state !== 'pad') out += this.line()[0].trimEnd() + '\n';
    for (const l of after) out += (this.line()[0] + l).trimEnd() + '\n';
    return out;
  }
}
