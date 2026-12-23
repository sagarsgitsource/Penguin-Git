// One function per git command. Each gets a Git helper (g) and the words after the command name.
const GIT = {
  init(g, a) {
    const { f, a: [p] } = flags(a, 'q,quiet bare b,initial-branch='), sh = g.sh, at = p ? sh.abs(p) : sh.cwd;
    if (!sh.get(at)) sh.mkdirs(at);
    const d = sh.get(at), branch = f['initial-branch'] || g.cfg('init.defaultBranch');
    if (d.repo || d.c.get('.git')?.repo) { g.out(`Reinitialized existing Git repository in ${at}/.git/\n`); return; }
    if (!branch) g.err("hint: Using 'master' as the name for the initial branch. This default branch name\nhint: is subject to change. To configure the initial branch name to use in all\nhint: of your new repositories, which will suppress this warning, call:\nhint:\nhint: \tgit config --global init.defaultBranch <name>\n");
    makeRepo(d, branch || 'master', f.bare, at);
    if (!f.quiet) g.out(`Initialized empty Git repository in ${at}${f.bare ? '' : '/.git'}/\n`);
  },
  config(g, a) {
    g.open(false);
    const { f, a: p } = flags(a, 'global local system l,list unset unset-all get get-all add show-origin e,edit');
    if (['list', 'get', 'set', 'unset'].includes(p[0]) && !p[0].includes('.')) { const v = p.shift(); if (v !== 'set') f[v] = true; }
    if (!f.global && !g.r && (p.length > 1 || f.local)) die('not in a git directory');
    if (f.edit) { const n = f.global ? g.sh.get(g.globalPath()) : g.dir.c.get('config'); return g.edit('CONFIG_EDIT', n?.d || '', t => { n.d = t; }); }
    if (f.list) { const l = f.global ? readCfg(g.sh.get(g.globalPath())?.d || '') : f.local ? readCfg(g.dir.c.get('config').d) : g.cfgAll(); g.out(l.map(([k, v]) => `${k}=${v}\n`).join('')); return; }
    if (!p.length) throw new Fail('usage: git config [--global] <name> [<value>]', 129);
    if (f.unset || f['unset-all']) return g.setCfg(p[0], null, f.global) ? 0 : 5;
    if (p.length > 1) { g.setCfg(p[0], p.slice(1).join(' '), f.global, f.add); return; }
    const k = cfgKey(p[0]), v = f.global ? readCfg(g.sh.get(g.globalPath())?.d || '').filter(e => e[0] === k).pop()?.[1] : g.cfg(k);
    if (v === undefined) return 1;
    g.out(v + '\n');
  },
  status(g, a) {
    const { f } = flags(a, 's,short b,branch porcelain? long ignored u,untracked-files?');
    g.needTree();
    if (f.short || f.porcelain) return void g.out(g.shortStatus(f));
    const s = g.statusText(), ig = f.ignored ? g.ignored() : [];
    g.out(ig.length ? s.replace(/((?:nothing|no changes)[^\n]*\n)?$/, m => `Ignored files:\n  (use "git add -f <file>..." to include in what will be committed)\n${ig.map(p => `\t${g.name(p)}\n`).join('')}\n${m}`) : s);
  },
  add(g, a) {
    g.needTree();
    const { f, a: p, paths } = flags(a, 'A,all u,update f,force n,dry-run v,verbose p,patch N,intent-to-add'), list = [...p, ...paths || []], r = g.r, w = g.work();
    if (f.patch) oops('choosing pieces with -p is not available in this practice terminal. Add whole files instead');
    if (!list.length && !f.all && !f.update) { g.err("Nothing specified, nothing added.\nhint: Maybe you wanted to say 'git add .'?\nhint: Disable this message with \"git config set advice.addEmptyPathspec false\"\n"); return; }
    const has = g.spec(list), ig = ignoreRules(w), blocked = [];
    for (const [k, d] of w) {
      const known = r.index.has(k) || r.un.has(k);
      if (!known && ig(k) && !f.force) { if (list.some(s => g.sh.abs(s) === join(g.top, k) || g.sh.abs(s) !== g.top && k.startsWith(g.toRepo(s) + '/') && ig(g.toRepo(s) + '/x'))) { if (has(k)) blocked.push(k); } continue; }
      if (!has(k) || f.update && !known) continue;
      if (f['dry-run'] || f.verbose) { if (r.index.get(k) !== d) g.out(`add '${k}'\n`); }
      if (f['dry-run']) continue;
      r.index.set(k, d); r.un.delete(k);
    }
    for (const k of new Set([...r.index.keys(), ...r.un.keys()])) if (!w.has(k) && has(k) && !f['dry-run']) { r.index.delete(k); r.un.delete(k); }
    const miss = has.unused().filter(s => !g.sh.get(s));
    if (miss.length) die(`pathspec '${miss[0]}' did not match any files`);
    if (blocked.length) throw new Fail(`The following paths are ignored by one of your .gitignore files:\n${folders(blocked, r.index).map(s => s.replace(/\/$/, '')).join('\n')}\nhint: Use -f if you really want to add them.\nhint: Disable this message with "git config set advice.addIgnoredFile false"`, 1);
  },
  commit(g, a) {
    g.needTree();
    const { f, a: p, paths } = flags(a, 'm,message= a,all amend no-edit q,quiet v,verbose allow-empty allow-empty-message F,file= author= date= s,signoff n,no-verify fixup= C,reuse-message= only'), r = g.r, op = r.op, list = [...p, ...paths || []];
    if (r.un.size && !f.all) throw new Fail(`${[...r.un.keys()].map(k => `U\t${k}\n`).join('')}error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.`, 128);
    if (f.all) GIT.add(g, ['-u', ':/']);
    let rest = null;
    if (list.length) { // commit only these files
      const w = g.work(), has = g.spec(list), next = new Map(r.tree());
      for (const k of new Set([...r.index.keys(), ...next.keys()])) if (has(k)) { if (w.has(k)) { next.set(k, w.get(k)); r.index.set(k, w.get(k)); } else { next.delete(k); r.index.delete(k); } }
      const miss = has.unused();
      if (miss.length) oops(`pathspec '${miss[0]}' did not match any file(s) known to git`);
      rest = r.index; r.index = next;
    }
    const top = r.tip && r.o.get(r.tip), back = () => { if (rest) r.index = rest; };
    if (f.amend && !top) die('You have nothing to amend.');
    if (f.amend && op?.kind === 'merge') die('You are in the middle of a merge -- cannot amend.');
    const same = r.tip ? treeId(r.index) === treeId(r.tree(f.amend ? top.parents[0] : r.tip)) : !r.index.size;
    if (same && !f['allow-empty'] && op?.kind !== 'merge' && !(f.amend && top.parents.length !== 1)) { back(); if (f.amend) throw new Fail('You asked to amend the most recent commit, but doing so would make\nit empty. You can repeat your command with --allow-empty, or you can\nremove the commit entirely with "git reset HEAD^".', 1); g.out(g.statusText()); return 1; }
    const who = g.who();
    if (f.fixup) f.message = `fixup! ${subject(r.o.get(g.find(f.fixup)))}`;
    if (f['reuse-message']) f.message = r.o.get(g.find(f['reuse-message'])).msg;
    if (f.file) f.message = f.file === '-' ? g.x.in || '' : g.sh.read(f.file);
    let author = f.amend ? top : op?.kind === 'cherry-pick' ? r.pending?.author : null;
    if (f.author) { const m = /^(.*?)\s*<(.*)>$/.exec(f.author); if (!m) die(`--author '${f.author}' is not 'Name <email>' and matches no existing author`); author = { an: m[1], ae: m[2], at: author?.at ?? g.now }; }
    const done = msg => {
      msg = tidyMsg(msg);
      if (f.signoff) msg += `\n\nSigned-off-by: ${who.n} <${who.e}>`;
      if (!msg && !f['allow-empty-message']) throw new Fail('Aborting commit due to empty commit message.', 1);
      const id = g.commit({ msg, parents: f.amend ? top.parents : [r.tip, op?.kind === 'merge' && op.other].filter(Boolean), author });
      if (f.amend) r.orig = r.tip;
      r.move(id, `commit${f.amend ? ' (amend)' : op?.kind === 'merge' ? ' (merge)' : top ? '' : ' (initial)'}: ${subject(r.o.get(id))}`);
      if (op && op.kind !== 'rebase') { r.op = null; }
      if (op?.kind === 'rebase' && !f.amend) op.committed = true;
      r.pending = null;
      r.squash = null;
      back();
      if (r.bisect === null && r.op === null) r.un.clear();
      g.report(id, { date: f.amend || op?.kind === 'cherry-pick', quiet: f.quiet });
    };
    if (f.message !== undefined) return done(f.message);
    if (f['no-edit']) return done(f.amend ? top.msg : op?.msg || r.pending?.text || r.squash || '');
    const start = f.amend ? top.msg + '\n' : op?.msg ? op.msg + '\n' : r.pending?.text ? r.pending.text + '\n' : r.squash ? r.squash + '\n' : '';
    try { return g.askMessage(start, done); } catch (e) { back(); throw e; }
  },
  log(g, a) {
    const { f, a: p, paths } = flags(a, 'oneline graph all n,max-count= decorate? no-decorate stat p,u,patch author= committer= grep= i,regexp-ignore-case after,since= before,until= reverse pretty,format= merges no-merges first-parent name-only name-status shortstat follow S= G= abbrev-commit date= topo-order date-order branches tags remotes no-pager skip= left-right cherry-pick no-patch L= show-signature full-history'), r = g.r;
    let how = f.oneline ? 'oneline' : f.format === true ? 'medium' : f.format || 'medium';
    if (/%/.test(how) && !how.startsWith('format:')) how = 'format:' + how.replace(/^tformat:/, '');
    if (!/^(oneline|short|medium|full|fuller|reference|format:)/.test(how)) die(`invalid --pretty format: ${how}`);
    if (how === 'reference') how = 'format:%h (%s, %as)';
    let [revs, files] = g.split(p, paths);
    if (!r.tip && !revs.length && !f.all) die(`your current branch '${r.branch}' does not have any commits yet`);
    const { tips, not } = g.range(revs);
    if (f.all) tips.push(...(r.tip ? [r.tip] : []), ...Object.keys(r.refs).sort(cmp).map(k => r.refs[k]), ...r.stash.slice(0, 1).map(s => s.id));
    if (f.branches) tips.push(...Object.keys(r.refs).filter(k => k.startsWith('refs/heads/')).map(k => r.refs[k]));
    if (f.tags) tips.push(...Object.keys(r.refs).filter(k => k.startsWith('refs/tags/')).map(k => r.refs[k]));
    if (f.remotes) tips.push(...Object.keys(r.refs).filter(k => k.startsWith('refs/remotes/')).map(k => r.refs[k]));
    if (!tips.length && !revs.some(s => s.includes('..')) && !f.all) tips.push(r.tip);
    let l = r.walk(tips, { not, topo: f.graph || f['topo-order'], first: f['first-parent'] });
    const has = files.length && g.spec(files), re = s => { try { return new RegExp(s, f['regexp-ignore-case'] ? 'i' : ''); } catch { return new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); } }, time = s => { const m = /^(\d+)[ .](second|minute|hour|day|week|month|year)s?[ .]ago$/.exec(s); if (s === 'yesterday') return g.now - 86400; if (m) return g.now - m[1] * { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, month: 2592000, year: 31536000 }[m[2]]; const t = Date.parse(/\d{4}-\d\d-\d\d$/.test(s) ? s + 'T09:00:00Z' : s + 'Z'); if (isNaN(t)) die(`cannot read the date '${s}'. Try 2026-01-05 or "2 hours ago"`); return t / 1000; };
    let track = files.length === 1 && f.follow ? g.toRepo(files[0]) : null;
    const diffs = c => { const d = changes(r.tree(c.parents[0]), c.tree); return track ? d.filter(e => e.p === track) : has ? d.filter(e => has(e.p) || e.from && has(e.from)) : d; };
    if (track) l = l.filter(c => { if (c.parents.length > 1) return false; const e = changes(r.tree(c.parents[0]), c.tree).find(e => e.p === track); if (!e) return false; c = null; if (e.from) track = e.from; return true; });
    else if (has) l = l.filter(c => { const only = t => new Map([...t].filter(([k]) => has(k))), me = treeId(only(c.tree)); return c.parents.length ? c.parents.every(q => treeId(only(r.tree(q))) !== me) : me !== treeId(NONE); });
    if (f.author) l = l.filter(c => re(f.author).test(`${c.an} <${c.ae}>`));
    if (f.committer) l = l.filter(c => re(f.committer).test(`${c.cn} <${c.ce}>`));
    if (f.grep) l = l.filter(c => re(f.grep).test(c.msg));
    if (f.since) { const t = time(f.since); l = l.filter(c => c.ct >= t); }
    if (f.until) { const t = time(f.until); l = l.filter(c => c.ct <= t); }
    if (f.merges) l = l.filter(c => c.parents.length > 1);
    if (f['no-merges']) l = l.filter(c => c.parents.length < 2);
    if (f.S) l = l.filter(c => c.parents.length < 2 && diffs(c).some(e => (e.a || '').split(f.S).length !== (e.b || '').split(f.S).length));
    if (f.G) l = l.filter(c => c.parents.length < 2 && diffs(c).some(e => edits(keepLines(e.a || ''), keepLines(e.b || '')).some(x => x[0] !== ' ' && re(f.G).test(x[1]))));
    if (f.skip) l = l.slice(+f.skip);
    if (f['max-count'] !== undefined) l = l.slice(0, +f['max-count']);
    if (f.reverse) l.reverse();
    const deco = !f['no-decorate'] && f.decorate !== 'no' && (f.decorate || g.x.tty), one = how === 'oneline' || how.startsWith('format:');
    const body = c => {
      if (c.parents.length > 1 || !(f.stat || f.patch || f['name-only'] || f['name-status'] || f.shortstat)) return '';
      const d = f.follow && files.length === 1 ? changes(r.tree(c.parents[0]), c.tree).filter(e => has(e.p) || e.from) : diffs(c);
      return [f.stat && stat(d), f.shortstat && summary(d), f['name-only'] && d.map(e => e.p + '\n').join(''), f['name-status'] && d.map(nameStatus).join(''), f.patch && d.map(patch).join('')].filter(Boolean).join('\n');
    };
    const text = (c, i) => { const b = body(c); return g.show(c, { how, deco, date: f.date, short: f['abbrev-commit'] }) + (b ? (how === 'oneline' ? '' : '\n') + b : ''); };
    if (!f.graph) return void g.out(l.map(text).join(one ? '' : '\n'));
    const T = new TextGraph(), kept = new Set(l.map(c => c.id)), near = id => { const seen = new Set(), go = q => { if (kept.has(q)) return [q]; if (seen.has(q) || !r.o.has(q)) return []; seen.add(q); return r.o.get(q).parents.flatMap(go); }; return go(id); };
    const all = has || f.author || f.grep || f.merges || f['no-merges'];
    g.out(l.map((c, i) => { const par = (f['first-parent'] ? c.parents.slice(0, 1) : c.parents), q = all ? [...new Set(par.flatMap(near))] : par.filter(k => kept.has(k) || !r.reach(not).has(k) && r.o.has(k)); const b = body(c), gap = one || i === l.length - 1 ? '' : '\n', cut = s => s.replace(/\n$/, '').split('\n'), head = g.show(c, { how, deco, date: f.date, short: f['abbrev-commit'] }); return b ? T.show(c.id, q, cut(head + (how === 'oneline' ? '' : '\n')), cut(b + gap)) : T.show(c.id, q, cut(head + gap)); }).join(''));
  },
  show(g, a) {
    const { f, a: p, paths } = flags(a, 'stat oneline name-only name-status q,quiet s,no-patch pretty,format= abbrev-commit p,patch no-decorate shortstat'), r = g.r, [revs, files] = g.split(p.filter(s => !s.includes(':')), paths), blobs = p.filter(s => s.includes(':'));
    for (const s of blobs) g.out(blobAt(g, s));
    if (blobs.length && !revs.length) return;
    let how = f.oneline ? 'oneline' : f.format || 'medium';
    if (/%/.test(how)) how = 'format:' + how.replace(/^t?format:/, '');
    const has = g.spec(files);
    (revs.length ? revs : ['HEAD']).forEach((s, i) => {
      const id = g.find(s), c = r.o.get(id), t = r.tagInfo[s];
      if (i) g.out('\n');
      if (t && r.refs['refs/tags/' + s]) g.out(`tag ${s}\nTagger: ${t.who}\nDate:   ${when(t.at)}\n\n${t.msg}\n\n`);
      g.out(g.show(c, { how, deco: g.x.tty && !f['no-decorate'] }));
      if (f['no-patch'] || f.quiet) return;
      if (c.parents.length > 1) { if (how === 'medium') g.out('\n'); return; }
      const d = changes(r.tree(c.parents[0]), c.tree).filter(e => has(e.p)), b = f.stat ? stat(d) : f.shortstat ? summary(d) : f['name-only'] ? d.map(e => e.p + '\n').join('') : f['name-status'] ? d.map(nameStatus).join('') : d.map(patch).join('');
      if (b) g.out((how === 'oneline' ? '' : '\n') + b);
    });
  },
  diff(g, a) {
    const { f, a: p, paths } = flags(a, 'cached,staged stat name-only name-status shortstat w,ignore-all-space b exit-code quiet p,patch U,unified= color? word-diff? check numstat'), r = g.r, [revs, files] = g.split(p, paths), has = g.spec(files), w = g.work();
    let A, B, un = [];
    const now = () => { const m = new Map(); for (const k of r.index.keys()) if (w.has(k)) m.set(k, w.get(k)); return m; };
    if (revs.length === 1 && revs[0].includes('...')) { const [x, y] = revs[0].split('...').map(s => g.find(s || 'HEAD')); A = r.tree(r.base(x, y)); B = r.tree(y); }
    else if (revs.length === 1 && revs[0].includes('..')) [A, B] = revs[0].split('..').map(s => g.treeAt(s || 'HEAD'));
    else if (revs.length === 2) [A, B] = revs.map(s => g.treeAt(s));
    else if (f.staged) { A = revs.length ? g.treeAt(revs[0]) : r.tree(); B = r.index; }
    else if (revs.length === 1) { A = g.treeAt(revs[0]); B = now(); }
    else { A = new Map(r.index); B = now(); un = [...r.un.keys()].filter(has); for (const k of r.un.keys()) { A.delete(k); B.delete(k); } }
    const d = changes(A, B).filter(e => has(e.p) || e.from && has(e.from));
    if (f.quiet) return d.length ? 1 : 0;
    if (f['name-only']) g.out([...un, ...d.map(e => e.p)].map(s => s + '\n').join(''));
    else if (f['name-status']) g.out(un.map(k => `U\t${k}\n`).join('') + d.map(nameStatus).join(''));
    else if (f.stat) g.out(d.length ? stat(d) : '');
    else if (f.numstat) g.out(d.map(e => counts(e).join('\t') + `\t${e.p}\n`).join(''));
    else if (f.shortstat) g.out(summary(d));
    else g.out(un.map(k => combined(k, r.un.get(k), w.get(k) ?? '')).join('') + d.map(e => patch(e)).join(''));
    return f['exit-code'] && d.length ? 1 : 0;
  },
  branch(g, a) {
    const { f, a: p } = flags(a, 'a,all r,remotes v vv d,delete D m,move M c,copy f,force u,set-upstream-to= unset-upstream show-current merged? no-merged? contains? l,list t,track? no-track q,quiet sort='), r = g.r, H = 'refs/heads/';
    if (a.includes('-vv')) f.v = 2;
    if (f['show-current']) { if (r.branch) g.out(r.branch + '\n'); return; }
    if (f['set-upstream-to']) { const b = p[0] || r.branch, k = 'refs/remotes/' + f['set-upstream-to']; if (!r.refs[k]) throw new Fail(`fatal: the requested upstream branch '${f['set-upstream-to']}' does not exist\nhint:\nhint: If you are planning on basing your work on an upstream\nhint: branch that already exists at the remote, you may need to\nhint: run "git fetch" to retrieve it.\nhint:\nhint: If you are planning to push out a new local branch that\nhint: will track its remote counterpart, you may want to use\nhint: "git push -u" to set the upstream config as you push.\nhint: Disable this message with "git config set advice.setUpstreamFailure false"`, 128); track(g, b, f['set-upstream-to']); return; }
    if (f['unset-upstream']) { const b = p[0] || r.branch; if (!g.upstream(b)) die(`branch '${b}' has no upstream information`); g.dropCfg('branch.' + b); return; }
    if (f.delete || f.D) {
      let code = 0;
      for (const b of p) {
        const k = (f.remotes ? 'refs/remotes/' : H) + b, id = r.refs[k];
        if (!id) { g.err(`error: ${f.remotes ? 'remote-tracking branch' : 'branch'} '${b}' not found\n`); code = 1; continue; }
        const used = f.remotes ? null : worktrees(r).find(w => w.repo.branch === b);
        if (used) { g.err(`error: cannot delete branch '${b}' used by worktree at '${used.path}'\n`); code = 1; continue; }
        const u = g.upstream(b), into = u && r.refs[u.ref] || r.tip;
        if (!f.D && !f.force && !f.remotes && !r.isAncestor(id, into)) { g.err(`error: the branch '${b}' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D ${b}'\nhint: Disable this message with "git config set advice.forceDeleteBranch false"\n`); code = 1; continue; }
        r.setRef(k, null);
        if (!f.remotes) g.dropCfg('branch.' + b);
        g.out(`Deleted ${f.remotes ? 'remote-tracking ' : ''}branch ${b} (was ${short(id)}).\n`);
      }
      return code;
    }
    if (f.move || f.M || f.copy) {
      const [from, to] = p.length > 1 ? p : [r.branch, p[0]];
      checkName(to);
      if (r.tip && !r.refs[H + from]) die(`no branch named '${from}'`);
      if (r.refs[H + to] && !f.M && !f.force) die(`a branch named '${to}' already exists`);
      if (r.refs[H + from]) { r.refs[H + to] = r.refs[H + from]; r.logs[H + to] = [...r.logs[H + from] || []]; }
      if (f.copy) return;
      for (const w of worktrees(r)) if (w.repo.head.ref === from) { w.repo.head = { ref: to }; w.repo.log('HEAD', w.repo.tip, `Branch: renamed ${H}${from} to ${H}${to}`); }
      r.setRef(H + from, null);
      const n = g.dir.c.get('config');
      n.d = writeCfg(readCfg(n.d).map(([k, v]) => [k.startsWith(`branch.${from}.`) ? `branch.${to}.` + k.slice(from.length + 8) : k, v]));
      return;
    }
    if (p.length && !f.list && !f.merged && !f['no-merged'] && !f.contains) {
      const [b, at] = p;
      checkName(b);
      if (r.refs[H + b] && !f.force) die(`a branch named '${b}' already exists`);
      if (!r.tip && !at) die(`not a valid object name: '${r.branch}'`);
      const id = at ? g.find(at, true) || die(`not a valid object name: '${at}'`) : r.tip;
      r.setRef(H + b, id, `branch: Created from ${at || r.branch || 'HEAD'}`);
      if (at && r.refs['refs/remotes/' + at] && !f['no-track']) track(g, b, at);
      return;
    }
    let rows = [];
    const add = (pre, show) => { for (const k of Object.keys(r.refs).filter(k => k.startsWith(pre)).sort(cmp)) rows.push({ k, n: show + k.slice(pre.length), id: r.refs[k] }); };
    if (!f.remotes) { if (!r.branch) rows.push({ k: '', n: r.op?.kind === 'rebase' ? `(no branch, rebasing ${r.op.branch})` : `(HEAD detached ${r.detached === r.tip ? 'at' : 'from'} ${r.detachedName || short(r.tip)})`, id: r.tip, me: true }); add(H, ''); }
    if (f.remotes || f.all) { const bare = f.remotes && !f.all; for (const rem of Object.keys(r.refs).filter(k => /^refs\/remotes\/.*\/HEAD$/.test(k))) rows.push({ k: rem, n: (bare ? '' : 'remotes/') + rem.slice(13), to: `${rem.slice(13, -5)}/${r.remoteHead || 'main'}`, id: r.refs[rem] }); const before = rows.length; add('refs/remotes/', bare ? '' : 'remotes/'); rows = rows.filter((x, i) => i < before || !x.k.endsWith('/HEAD')); }
    const arg = v => v === true ? p[0] ? g.find(p[0]) : r.tip : g.find(v);
    if (f.merged) { const t = arg(f.merged); rows = rows.filter(x => r.isAncestor(x.id, t)); }
    if (f['no-merged']) { const t = arg(f['no-merged']); rows = rows.filter(x => !r.isAncestor(x.id, t)); }
    if (f.contains) { const t = arg(f.contains); rows = rows.filter(x => r.isAncestor(t, x.id)); }
    if (f.list && p.length) rows = rows.filter(x => p.some(q => globRe(q).test(x.n)));
    const wide = Math.max(...rows.map(x => x.n.length)), away = b => worktrees(r).find(w => w.repo !== r && w.repo.branch === b);
    g.out(rows.map(x => {
      const b = x.k.startsWith(H) ? x.k.slice(11) : null, me = x.me || b !== null && b === r.branch, wt = b && !me && away(b);
      let s = (me ? '* ' : wt ? '+ ' : '  ') + (f.v ? x.n.padEnd(wide) : x.n);
      if (x.to) return s + ` -> ${x.to}\n`;
      if (f.v) { const u = b && g.upstream(b), d = u && r.refs[u.ref] ? g.apart(x.id, r.refs[u.ref]) : null, q = d ? [d.ahead && `ahead ${d.ahead}`, d.behind && `behind ${d.behind}`].filter(Boolean).join(', ') : u ? 'gone' : ''; s += ` ${short(x.id)}${wt && f.v === 2 ? ` (${wt.path})` : ''}${u && f.v === 2 ? ` [${u.short}${q ? ': ' + q : ''}]` : q ? ` [${q}]` : ''} ${subject(r.o.get(x.id))}`; }
      return s + '\n';
    }).join(''));
  },
  switch(g, a) {
    const { f, a: p } = flags(a, 'c,create= C,force-create= d,detach f,discard-changes,force q,quiet orphan= t,track? m,merge');
    if (f.orphan) { const r = g.r; g.checkout(NONE, 'checkout', true); r.head = { ref: f.orphan }; g.err(`Switched to a new branch '${f.orphan}'\n`); return; }
    const nb = f.create || f['force-create'];
    if (!nb && !p.length) die('missing branch or commit argument');
    if (!nb && !f.detach && p[0] !== '-' && !g.r.refs['refs/heads/' + p[0]] && g.find(p[0], true) && !remoteGuess(g, p[0])) throw new Fail(`fatal: a branch is expected, got ${g.r.refs['refs/tags/' + p[0]] ? 'tag' : g.r.refs['refs/remotes/' + p[0]] ? 'remote branch' : 'commit'} '${p[0]}'\nhint: If you want to detach HEAD at the commit, try again with the --detach option.`, 128);
    if (!nb && p[0] !== '-' && !g.find(p[0], true) && !remoteGuess(g, p[0]) && p[0] !== g.r.branch) die(`invalid reference: ${p[0]}`);
    return go(g, p[0], { ...f, nb, reset: !!f['force-create'], viaSwitch: true });
  },
  checkout(g, a) {
    const { f, a: p, paths } = flags(a, 'b= B= f,force q,quiet detach ours theirs orphan= t,track? m,merge p,patch'), r = g.r;
    if (f.orphan) return GIT.switch(g, ['--orphan', f.orphan]);
    if (f.b || f.B) return go(g, p[0], { ...f, nb: f.b || f.B, reset: !!f.B });
    if (!p.length && !paths) { g.out(GIT_changes(g)); return; }
    const isRev = p.length && (p[0] === '-' || g.find(p[0], true) || !paths && remoteGuess(g, p[0]) || p[0] === r.branch && !r.tip);
    if (!paths && p.length === 1 && isRev) return go(g, p[0], f);
    const list = paths ? paths : isRev ? p.slice(1) : p, rev = isRev ? p[0] : paths && p[0] ? die(`invalid reference: ${p[0]}`) : null, has = g.spec(list), from = rev ? g.treeAt(rev) : null;
    let n = 0;
    if (f.ours || f.theirs) { for (const [k, v] of r.un) if (has(k)) { g.write(k, v[f.ours ? 1 : 2]); n++; } g.err(`Updated ${n} path${n === 1 ? '' : 's'} from the index\n`); }
    else if (from) { const w = g.work(); for (const [k, d] of from) if (has(k)) { if (w.get(k) !== d || r.index.get(k) !== d) n++; g.write(k, d); r.index.set(k, d); r.un.delete(k); } }
    else { const w = g.work(); for (const [k, d] of r.index) if (has(k)) { if (r.un.has(k)) oops(`path '${k}' is unmerged`); if (w.get(k) !== d) n++; g.write(k, d); } }
    const miss = has.unused();
    if (miss.length) oops(`pathspec '${miss[0]}' did not match any file(s) known to git`);
    if (!f.ours && !f.theirs && !paths) g.err(`Updated ${n} path${n === 1 ? '' : 's'} from ${rev ? short(treeId(from) && r.o.get(g.find(rev)).id) : 'the index'}\n`);
  },
  restore(g, a) {
    g.needTree();
    const { f, a: p, paths } = flags(a, 'S,staged W,worktree s,source= ours theirs q,quiet p,patch'), r = g.r, list = [...p, ...paths || []];
    if (!list.length) die('you must specify path(s) to restore');
    const has = g.spec(list), src = f.source ? g.treeAt(f.source) : f.staged ? r.tree() : r.index, onWork = f.worktree || !f.staged;
    if (f.ours || f.theirs) for (const [k, v] of r.un) if (has(k)) g.write(k, v[f.ours ? 1 : 2]);
    for (const k of new Set([...src.keys(), ...r.index.keys()])) {
      if (!has(k)) continue;
      if (r.un.has(k) && !f.staged && !f.source) { if (f.ours || f.theirs) continue; oops(`path '${k}' is unmerged`); }
      if (f.staged) { r.un.delete(k); if (src.has(k)) r.index.set(k, src.get(k)); else r.index.delete(k); }
      if (onWork) g.write(k, src.get(k));
    }
    const miss = has.unused();
    if (miss.length) oops(`pathspec '${miss[0]}' did not match any file(s) known to git`);
  },
  rm(g, a) {
    g.needTree();
    const { f, a: p, paths } = flags(a, 'cached r f,force n,dry-run q,quiet'), r = g.r, w = g.work(), list = [...p, ...paths || []], has = g.spec(list), hit = [...new Set([...r.index.keys(), ...r.un.keys()])].filter(has).sort(cmp);
    if (!list.length) die('No pathspec was given. Which files should I remove?');
    const miss = has.unused();
    if (miss.length) die(`pathspec '${miss[0]}' did not match any files`);
    for (const s of list) if (!f.r && g.toRepo(s) !== undefined && hit.some(k => k.startsWith(g.toRepo(s) + '/') || g.toRepo(s) === '')) die(`not removing '${s}' recursively without -r`);
    if (!f.force) {
      const both = [], st = [], loc = [];
      for (const k of hit) { const h = r.tree().get(k), i = r.index.get(k), d = w.get(k), a1 = i !== h, b1 = d !== undefined && d !== i; if (a1 && b1) both.push(k); else if (a1 && !f.cached) st.push(k); else if (b1 && !f.cached) loc.push(k); }
      const say = (l, what, use) => l.length ? `error: the following file${l.length > 1 ? 's have' : ' has'} ${what}:\n${l.map(k => `    ${k}\n`).join('')}(use ${use})\n` : '';
      const m = say(both, `staged content different from both the\nfile and the HEAD`, '-f to force removal') + say(st, 'changes staged in the index', '--cached to keep the file, or -f to force removal') + say(loc, 'local modifications', '--cached to keep the file, or -f to force removal');
      if (m) throw new Fail(m.trimEnd(), 1);
    }
    for (const k of hit) { if (!f.quiet) g.out(`rm '${k}'\n`); if (f['dry-run']) continue; r.index.delete(k); r.un.delete(k); if (!f.cached) g.write(k); }
  },
  mv(g, a) {
    g.needTree();
    const { f, a: p } = flags(a, 'f,force n,dry-run v,verbose k'), r = g.r, sh = g.sh, to = p.pop();
    if (!p.length) throw new Fail('usage: git mv [-v] [-f] [-n] [-k] <source> <destination>', 129);
    for (const s of p) {
      const from = g.toRepo(s), dst = g.toRepo(sh.get(to)?.t === 'd' ? join(to, base(s)) : to), hit = [...r.index.keys()].filter(k => k === from || k.startsWith(from + '/'));
      if (!sh.get(s)) die(`bad source, source=${from}, destination=${dst}`);
      if (!hit.length) die(`not under version control, source=${from}, destination=${dst}`);
      if (sh.get(join(g.top, dst)) && !f.force) die(`destination exists, source=${from}, destination=${dst}`);
      if (sh.get(dirOf(join(g.top, dst)))?.t !== 'd') die(`renaming '${from}' failed: No such file or directory`);
      const w = g.work();
      for (const k of hit) { const q = dst + k.slice(from.length); g.write(q, w.get(k)); g.write(k); r.index.set(q, r.index.get(k)); r.index.delete(k); }
    }
  },
  reset(g, a) {
    const { f, a: p, paths } = flags(a, 'soft mixed hard merge keep q,quiet p,patch'), r = g.r, mode = f.soft ? 'soft' : f.hard ? 'hard' : f.keep ? 'keep' : f.merge ? 'merge' : 'mixed', [revs, files] = g.split(p, paths);
    if (files.length) {
      if (f.soft || f.hard) die(`Cannot do ${mode} reset with paths.`);
      const t = revs.length ? g.treeAt(revs[0]) : r.tree(), has = g.spec(files);
      for (const k of new Set([...t.keys(), ...r.index.keys(), ...r.un.keys()])) if (has(k)) { r.un.delete(k); if (t.has(k)) r.index.set(k, t.get(k)); else r.index.delete(k); }
    } else {
      const id = r.tip || revs.length ? g.find(revs[0] || 'HEAD') : null;
      if (mode === 'soft' && r.op?.kind === 'merge') die('Cannot do a soft reset in the middle of a merge.');
      if (mode === 'hard') { const t = r.tree(id), junk = [...r.un.keys()].filter(k => !t.has(k)); junk.forEach(k => g.write(k)); g.checkout(t, 'checkout', true); }
      else if (mode === 'keep' || mode === 'merge') g.checkout(r.tree(id), 'checkout');
      else if (mode === 'mixed') { r.index = new Map(r.tree(id)); r.un.clear(); }
      if (id) { r.orig = r.tip; r.move(id, `reset: moving to ${revs[0] || 'HEAD'}`); }
      if (mode !== 'soft' && r.op?.kind !== 'rebase') { r.op = null; r.pending = null; }
      if (mode === 'hard' && id && !f.quiet) g.out(`HEAD is now at ${short(id)} ${subject(r.o.get(id))}\n`);
    }
    if (mode === 'mixed' && !f.quiet) { const l = g.unstaged(); if (l.length) g.out('Unstaged changes after reset:\n' + l.map(c => `${c.st}\t${c.p}\n`).join('')); }
  },
  revert(g, a) { return sequence(g, 'revert', a); },
  'cherry-pick'(g, a) { return sequence(g, 'cherry-pick', a); },
  merge(g, a) {
    g.needTree();
    const { f, a: p } = flags(a, 'no-ff ff-only ff squash abort continue quit m,message= no-edit e,edit no-commit commit s,strategy= X,strategy-option= q,quiet allow-unrelated-histories stat n v,verbose'), r = g.r;
    if (f.abort) { if (r.op?.kind !== 'merge') die('There is no merge to abort (MERGE_HEAD missing).'); undoTree(g); r.op = null; return; }
    if (f.continue) { if (r.op?.kind !== 'merge') die('There is no merge in progress (MERGE_HEAD missing).'); return GIT.commit(g, ['-m', cleanMsg(r.op.msg)]); }
    if (!p.length) { const u = g.upstream(); if (!u) die('No remote for the current branch.'); p.push(u.short); }
    if (p.length > 1) die('merging more than one branch at once is not available in this practice terminal');
    const n = p[0], id = g.find(n, true), k = g.ref(n), cur = r.branch;
    if (!id) throw new Fail(`merge: ${n} - not something we can merge`, 1);
    const what = k?.startsWith('refs/heads/') ? `branch '${n}'` : k?.startsWith('refs/remotes/') ? `remote-tracking branch '${n}'` : k?.startsWith('refs/tags/') ? `tag '${n}'` : `commit '${n}'`;
    if (f.quiet) g.out = s => { if (/CONFLICT|failed/.test(s)) g.x.out(s); };
    return g.merge(id, n, f.message ?? `Merge ${what}${PLAIN_TARGET.includes(cur) ? '' : ` into ${cur || 'HEAD'}`}`, f);
  },
  rebase(g, a) { return rebase(g, a); },
  stash(g, a) { return stash(g, a); },
  tag(g, a) {
    const { f, a: p } = flags(a, 'a,annotate m,message= d,delete l,list n? f,force v,verify s,sign contains? points-at= sort='), r = g.r, T = 'refs/tags/';
    if (f.delete) { let code = 0; for (const t of p) { const id = r.refs[T + t]; if (!id) { g.err(`error: tag '${t}' not found.\n`); code = 1; continue; } delete r.refs[T + t]; const was = r.tagInfo[t]?.id || id; delete r.tagInfo[t]; g.out(`Deleted tag '${t}' (was ${short(was)})\n`); } return code; }
    if (!p.length || f.list || f.n || f.contains || f['points-at']) {
      let l = Object.keys(r.refs).filter(k => k.startsWith(T)).map(k => k.slice(10)).sort(cmp).filter(t => !p.length || !f.list || p.some(q => globRe(q).test(t)));
      if (f.contains) { const id = g.find(f.contains === true ? p[0] || 'HEAD' : f.contains); l = l.filter(t => r.isAncestor(id, r.refs[T + t])); }
      if (f['points-at']) { const id = g.find(f['points-at']); l = l.filter(t => r.refs[T + t] === id); }
      return void g.out(l.map(t => (f.n ? `${t.padEnd(15)} ${(r.tagInfo[t]?.msg || r.o.get(r.refs[T + t]).msg).split('\n')[0]}` : t) + '\n').join(''));
    }
    checkName(p[0], 'tag');
    if (r.refs[T + p[0]] && !f.force) die(`tag '${p[0]}' already exists`);
    if (!r.tip && !p[1]) die("Failed to resolve 'HEAD' as a valid ref.");
    const id = g.find(p[1] || 'HEAD'), make = msg => {
      const { n, e } = g.who(), who = `${n} <${e}>`, body = `object ${id}\ntype commit\ntag ${p[0]}\ntagger ${who} ${g.now} +0000\n\n${msg}\n`;
      r.refs[T + p[0]] = id;
      r.tagInfo[p[0]] = { msg, who, at: g.now, id: objectId('tag', utf8(body)), body };
    };
    if (f.message !== undefined) return make(tidyMsg(f.message));
    if (f.annotate || f.sign) return g.edit('TAG_EDITMSG', `\n#\n# Write a message for tag:\n#   ${p[0]}\n# Lines starting with '#' will be ignored.\n`, t => { const m = cleanMsg(t); if (!m) die('no tag message?'); make(m); });
    r.refs[T + p[0]] = id;
    delete r.tagInfo[p[0]];
  },
  reflog(g, a) {
    if (a[0] === 'show') a = a.slice(1);
    if (a[0] === 'expire' || a[0] === 'delete') return;
    const { f, a: p } = flags(a, 'n,max-count= all oneline date='), r = g.r, name = p[0] || 'HEAD', ref = name === 'HEAD' ? 'HEAD' : g.ref(name);
    if (!ref) g.find(name);
    const l = [...r.logs[ref] || []].reverse().slice(0, f['max-count'] ?? Infinity);
    g.out(l.map((e, i) => `${short(e.id)}${g.deco(e.id, g.x.tty)} ${name}@{${i}}: ${e.msg}\n`).join(''));
  },
  blame(g, a) {
    const { f, a: p, paths } = flags(a, 'L= s e,show-email w C M'), [revs, files] = g.split(p.slice(0, -1), paths || p.slice(-1)), r = g.r, k = g.toRepo(files[0]), start = revs[0] ? g.find(revs[0]) : r.tip, w = g.work().get(k);
    if (!r.tree(start).has(k)) die(`no such path '${k}' in HEAD`);
    const src = revs[0] ? r.tree(start).get(k) : w ?? r.tree(start).get(k), text = keepLines(src), own = new Array(text.length).fill(null);
    const pass = (id, file, map) => { // map: line in this version -> line in the final text
      const c = r.o.get(id), me = keepLines(c.tree.get(file));
      let left = new Map(map);
      for (const q of c.parents) {
        if (!left.size) break;
        const d = changes(r.tree(q), c.tree).find(e => e.p === file), pf = d?.from || file;
        if (!r.tree(q).has(pf)) continue;
        const m = new Map();
        let i = 0, j = 0;
        for (const [t] of edits(keepLines(r.tree(q).get(pf)), me)) { if (t === ' ') { if (left.has(j)) { m.set(i, left.get(j)); left.delete(j); } i++; j++; } else if (t === '-') i++; else j++; }
        if (m.size) pass(q, pf, m);
      }
      for (const n of left.values()) own[n] = [c, file];
    };
    const m = new Map();
    let i = 0, j = 0;
    for (const [t] of edits(keepLines(r.tree(start).get(k)), text)) { if (t === ' ') m.set(i++, j++); else if (t === '-') i++; else j++; }
    pass(start, k, m);
    let from = 1, to = text.length;
    if (f.L) { const q = /^(\d+)(?:,(\+?)(\d+))?$/.exec(f.L); if (!q) die('-L wants a range such as 2,4'); from = +q[1]; to = q[3] ? q[2] ? from + +q[3] - 1 : +q[3] : to; }
    const names = own.map(o => o ? f['show-email'] ? `<${o[0].ae}>` : o[0].an : 'Not Committed Yet'), moved = new Set(own.slice(from - 1, to).map(o => o?.[1])).size > 1, wide = Math.max(...names.slice(from - 1, to).map(n => n.length)), fw = Math.max(...own.map(o => (o?.[1] || k).length));
    g.out(text.map((l, n) => { const o = own[n], c = o?.[0], id = c ? (c.parents.length ? c.id.slice(0, 8) : '^' + c.id.slice(0, 7)) : '00000000', info = f.s ? '' : `(${names[n].padEnd(wide)} ${when(c ? c.at : g.now, 'iso')} `; return n + 1 < from || n + 1 > to ? '' : `${id} ${moved ? o[1].padEnd(fw) + ' ' : ''}${info}${String(n + 1).padStart(String(to).length)}) ${l.replace(/\n?$/, '\n')}`; }).join(''));
  },
  grep(g, a) {
    const { f, a: p, paths } = flags(a, 'n,line-number i,ignore-case l,files-with-matches c,count w,word-regexp e= E v,invert-match'), pat = f.e ?? p.shift(), [revs, files] = g.split(p, paths), has = g.spec(files), w = g.work(), src = revs.length ? [...g.treeAt(revs[0])] : [...g.r.index.keys()].filter(k => w.has(k)).map(k => [k, w.get(k)]);
    if (pat === undefined) die('no pattern given');
    const re = toRe(f['word-regexp'] ? `\\b(${pat})\\b` : pat, f.E || f['word-regexp'], f['ignore-case'] ? 'i' : '');
    let s = '';
    for (const [k, d] of src.sort((x, y) => cmp(x[0], y[0]))) if (has(k)) { const hit = lines(d).map((l, i) => [l, i + 1]).filter(([l]) => re.test(l) !== !!f['invert-match']), n = (revs.length ? revs[0] + ':' : '') + g.name(k); if (!hit.length) continue; s += f['files-with-matches'] ? n + '\n' : f.count ? `${n}:${hit.length}\n` : hit.map(([l, i]) => `${n}:${f['line-number'] ? i + ':' : ''}${l}\n`).join(''); }
    g.out(s);
    return s ? 0 : 1;
  },
  shortlog(g, a) {
    const { f, a: p } = flags(a, 's,summary n,numbered e,email all'), r = g.r, { tips, not } = g.range(p.length ? p : ['HEAD']), m = new Map();
    if (f.all) tips.push(...Object.values(r.refs));
    for (const c of r.walk(tips, { not }).reverse()) { const k = c.an + (f.email ? ` <${c.ae}>` : ''); if (!m.has(k)) m.set(k, []); m.get(k).push(subject(c)); }
    const l = [...m].sort((x, y) => f.numbered && y[1].length - x[1].length || cmp(x[0], y[0]));
    g.out(l.map(([n, s]) => f.summary ? `${String(s.length).padStart(6)}\t${n}\n` : `${n} (${s.length}):\n${s.map(t => `      ${t}\n`).join('')}\n`).join(''));
  },
  describe(g, a) {
    const { f, a: p } = flags(a, 'tags always abbrev= long dirty? all'), r = g.r, id = g.find(p[0] || 'HEAD');
    const c = Object.keys(r.refs).filter(k => k.startsWith('refs/tags/') && (f.tags || r.tagInfo[k.slice(10)]) && r.isAncestor(r.refs[k], id)).map(k => [k.slice(10), [...r.reach([id])].length - r.reach([r.refs[k]]).size]).sort((x, y) => x[1] - y[1] || cmp(y[0], x[0]))[0];
    if (!c) { if (f.always) return void g.out(short(id) + '\n'); if (Object.keys(r.refs).some(k => k.startsWith('refs/tags/'))) throw new Fail(`fatal: No annotated tags can describe '${id}'.\nHowever, there were unannotated tags: try --tags.`, 128); die('No names found, cannot describe anything.'); }
    g.out((c[1] || f.long ? f.abbrev === '0' ? c[0] : `${c[0]}-${c[1]}-g${short(id)}` : c[0]) + (f.dirty && !g.clean() ? '-dirty' : '') + '\n');
  },
  'rev-parse'(g, a) {
    const { f, a: p } = flags(a, 'short? abbrev-ref show-toplevel git-dir verify is-inside-work-tree symbolic-full-name q,quiet');
    if (f['show-toplevel']) return void g.out(g.top + '\n');
    if (f['git-dir']) return void g.out((g.sh.cwd === g.top ? '.git' : g.top + '/.git') + '\n');
    if (f['is-inside-work-tree']) return void g.out('true\n');
    for (const s of p) {
      if (f['abbrev-ref']) { g.out((s === 'HEAD' ? g.r.branch || 'HEAD' : /@\{u(pstream)?\}/.test(s) ? (g.find(s), g.upstream().short) : s) + '\n'); continue; }
      const id = objectAt(g, s);
      g.out((f.short ? id.slice(0, f.short === true ? 7 : +f.short) : id) + '\n');
    }
  },
  'rev-list'(g, a) {
    const { f, a: p } = flags(a, 'count all n,max-count= no-merges merges reverse left-right'), { tips, not } = g.range(p);
    if (f.all) tips.push(...Object.values(g.r.refs));
    if (!tips.length) throw new Fail('usage: git rev-list [<options>] <commit>...', 129);
    if (f.count && f['left-right']) { const [x, y] = p[0].split('...').map(s => g.find(s || 'HEAD')), d = g.apart(x, y); return void g.out(`${d.ahead}\t${d.behind}\n`); }
    let l = g.r.walk(tips, { not });
    if (f['no-merges']) l = l.filter(c => c.parents.length < 2);
    if (f.merges) l = l.filter(c => c.parents.length > 1);
    if (f['max-count']) l = l.slice(0, +f['max-count']);
    if (f.reverse) l.reverse();
    g.out(f.count ? l.length + '\n' : l.map(c => c.id + '\n').join(''));
  },
  'merge-base'(g, a) {
    const { f, a: p } = flags(a, 'is-ancestor all');
    if (p.length < 2) throw new Fail('usage: git merge-base <commit> <commit>', 129);
    const [x, y] = p.map(s => g.find(s));
    if (f['is-ancestor']) return g.r.isAncestor(x, y) ? 0 : 1;
    const b = g.r.base(x, y);
    if (!b) return 1;
    g.out(b + '\n');
  },
  'ls-files'(g, a) {
    const { f, a: p, paths } = flags(a, 'o,others i,ignored m,modified d,deleted s,stage exclude-standard c,cached u,unmerged'), has = g.spec([...p, ...paths || []]), r = g.r, w = g.work(), ig = ignoreRules(w);
    let l = f.modified ? g.unstaged(w).map(c => c.p) : f.deleted ? g.unstaged(w).filter(c => c.st === 'D').map(c => c.p) : f.unmerged ? [...r.un.keys()] : f.others ? [...w.keys()].filter(k => !r.index.has(k) && (f.ignored ? ig(k) : !f['exclude-standard'] || !ig(k))) : [...new Set([...r.index.keys(), ...r.un.keys()])];
    l = l.filter(k => has(k) && (g.sh.cwd === g.top || join(g.top, k).startsWith(g.sh.cwd + '/'))).sort(cmp);
    g.out(l.map(k => (f.stage ? `100644 ${blobId(r.index.get(k) ?? '')} 0\t` : '') + g.name(k) + '\n').join(''));
  },
  'ls-tree'(g, a) {
    const { f, a: p } = flags(a, 'r name-only'), t = g.treeAt(p[0] || 'HEAD'), has = g.spec(p.slice(1));
    const l = f.r ? [...t].map(([k, d]) => ({ mode: '100644', type: 'blob', id: blobId(d), name: k })).sort((x, y) => cmp(x.name, y.name)) : TREES.get(treeId(t));
    g.out(l.filter(e => has(e.name)).map(e => f['name-only'] ? e.name + '\n' : `${e.mode} ${e.type} ${e.id}\t${e.name}\n`).join(''));
  },
  'cat-file'(g, a) {
    const { f, a: p } = flags(a, 'p t s e'), id = objectAt(g, p[0] || die('no object given')), c = g.r.o.get(id), tag = Object.values(g.r.tagInfo).find(t => t.id === id), tree = TREES.get(id), type = c ? 'commit' : tag ? 'tag' : tree ? 'tree' : 'blob';
    if (f.t) g.out(type + '\n');
    else if (f.p) g.out(c ? c.body : tag ? tag.body : tree ? tree.map(e => `${e.mode} ${e.type} ${e.id}\t${e.name}\n`).join('') : BLOBS.get(id));
    else if (f.s) g.out(utf8(c ? c.body : tag ? tag.body : BLOBS.get(id) || '').length + '\n');
  },
  'hash-object'(g, a) { const { f, a: p } = flags(a, 'w stdin'); g.out((f.stdin ? [g.x.in || ''] : p.map(s => g.sh.read(s))).map(d => blobId(d) + '\n').join('')); },
  'show-ref'(g, a) { const { f } = flags(a, 'heads,branches tags'), R = g.r.refs; g.out(Object.keys(R).sort(cmp).filter(k => !f.branches && !f.tags || f.branches && k.startsWith('refs/heads/') || f.tags && k.startsWith('refs/tags/')).map(k => `${g.r.tagInfo[k.slice(10)]?.id && k.startsWith('refs/tags/') ? g.r.tagInfo[k.slice(10)].id : R[k]} ${k}\n`).join('')); },
  'check-ignore'(g, a) { const { f, a: p } = flags(a, 'v,verbose'), ig = ignoreRules(g.work()); let n = 0; for (const s of p) { const r = !g.r.index.has(g.toRepo(s)) && ig(g.toRepo(s)); if (!r) continue; n++; const ls = lines(g.work().get(r.from)); g.out(f.verbose ? `${r.from}:${ls.indexOf(r.text) + 1}:${r.text}\t${s}\n` : s + '\n'); } return n ? 0 : 1; },
  clean(g, a) {
    g.needTree();
    const { f, a: p, paths } = flags(a, 'n,dry-run f,force d x X q,quiet i'), has = g.spec([...p, ...paths || []]), w = g.work(), ig = ignoreRules(w);
    if (!f.force && !f['dry-run']) die('clean.requireForce is true and -f not given: refusing to clean');
    const all = [...w.keys()].filter(k => !g.r.index.has(k) && !g.r.un.has(k) && has(k) && (f.X ? ig(k) : f.x || !ig(k)));
    for (const k of folders(all, new Map([...g.r.index, ...[...w].filter(([q]) => !g.r.index.has(q) && !all.includes(q))]))) {
      if (k.endsWith('/') && !f.d) continue;
      g.out(`${f['dry-run'] ? 'Would remove' : 'Removing'} ${g.name(k)}\n`);
      if (!f['dry-run']) for (const q of all) if (q === k || k.endsWith('/') && q.startsWith(k)) g.write(q);
    }
  },
  bisect(g, a) { return bisect(g, a); },
  worktree(g, a) {
    const [sub, ...rest] = a, main = mainOf(g.r), list = worktrees(g.r);
    if (sub === 'list') { const w = Math.max(...list.map(t => t.path.length)); return void g.out(list.map(({ path, repo, lost }) => `${path.padEnd(w)} ${short(repo.tip || '0000000')} ${repo.branch ? `[${repo.branch}]` : '(detached HEAD)'}${g.sh.get(path) ? '' : ' prunable'}\n`).join('')); }
    if (sub === 'add') {
      const { f, a: p } = flags(rest, 'b= B= d,detach f,force'), abs = g.sh.abs(p[0] || die('name a directory, for example: git worktree add ../hotfix')), H = 'refs/heads/';
      if (g.sh.get(abs)?.c?.size) die(`'${p[0]}' already exists`);
      let b = f.b || f.B, id = null;
      if (b) { if (g.r.refs[H + b] && !f.B) die(`a branch named '${b}' already exists`); id = g.find(p[1] || 'HEAD'); g.err(`Preparing worktree (new branch '${b}')\n`); main.setRef(H + b, id, `branch: Created from ${p[1] || 'HEAD'}`); }
      else {
        b = p[1] || base(abs);
        if (f.detach || p[1] && !g.r.refs[H + b]) { id = g.find(p[1] || 'HEAD'); b = null; g.err(`Preparing worktree (detached HEAD ${short(id)})\n`); }
        else if (g.r.refs[H + b]) { const used = list.find(t => t.repo.branch === b); g.err(`Preparing worktree (checking out '${b}')\n`); if (used) die(`'${b}' is already used by worktree at '${used.path}'`); id = g.r.refs[H + b]; }
        else { id = g.find('HEAD'); g.err(`Preparing worktree (new branch '${b}')\n`); main.setRef(H + b, id, 'branch: Created from HEAD'); }
      }
      const r = Object.create(main);
      Object.assign(r, { head: b ? { ref: b } : { at: id }, index: new Map(), un: new Map(), op: null, bisect: null, orig: null, pending: null, squash: null, detached: b ? null : id, detachedName: null, logs: Object.create(main.logs), main });
      r.logs.HEAD = [{ id, msg: 'checkout' }];
      const d = g.sh.mkdirs(abs);
      d.c.set('.git', { t: 'f', d: `gitdir: ${main.path}/.git/worktrees/${base(abs)}\n`, m: 0o644, at: 0, repo: r });
      (main.trees ||= []).push({ path: abs, repo: r });
      const h = new Git(g.x); h.top = abs; h.r = r;
      for (const [k, v] of r.tree(id)) { h.write(k, v); r.index.set(k, v); }
      g.out(`HEAD is now at ${short(id)} ${subject(r.o.get(id))}\n`);
      return;
    }
    const { f, a: p } = flags(rest, 'f,force n,dry-run v,verbose'), abs = p[0] && g.sh.abs(p[0]), t = list.slice(1).find(q => q.path === abs || base(q.path) === p[0]);
    if (sub === 'prune') { main.trees = (main.trees || []).filter(q => { const ok = g.sh.get(q.path); if (!ok && (f.verbose || f['dry-run'])) g.err(`Removing worktrees/${base(q.path)}: gitdir file points to non-existent location\n`); return ok || f['dry-run']; }); return; }
    if (!['remove', 'move'].includes(sub)) throw new Fail('usage: git worktree add <path> [<branch>] | list | remove <path> | move <path> <new-path> | prune', 129);
    if (!t) { if (list[0].path === abs) die(`'${p[0]}' is a main working tree`); die(`'${p[0]}' is not a working tree`); }
    if (sub === 'remove') {
      const h = new Git(g.x); h.top = t.path; h.r = t.repo;
      if (!f.force && g.sh.get(t.path) && (!h.clean() || h.untracked().length)) die(`'${p[0]}' contains modified or untracked files, use --force to delete it`);
      if (g.sh.get(t.path)) g.sh.drop(t.path);
      main.trees.splice(main.trees.indexOf(t), 1);
      return;
    }
    const to = g.sh.get(p[1])?.t === 'd' ? join(g.sh.abs(p[1]), base(t.path)) : g.sh.abs(p[1]), n = g.sh.get(t.path);
    g.sh.drop(t.path); g.sh.mkdirs(dirOf(to)); g.sh.get(dirOf(to)).c.set(base(to), n); t.path = to;
  },
  version(g) { g.out('git version 2.53.0\n'); },
  help(g, a) {
    if (a.length && !a[0].startsWith('-')) return CMDS.man(['git ' + a[0]], g.x);
    g.out(`usage: git [-C <path>] [-c <name>=<value>] <command> [<args>]\n\nThese are the Git commands you can practice here:\n\n${HELP.map(([t, l]) => `${t}\n${l.split(' ').map(n => `   ${n.padEnd(14)}${MAN['git ' + n]?.[0] || ''}\n`).join('')}`).join('\n')}\nType "man git COMMAND" or "git help COMMAND" to read about one of them.\n`);
  },
};
const PLAIN_TARGET = ['main', 'master']; // merges into these do not say "into"
const HELP = [
  ['start a repository', 'init clone config'], ['work on the current change', 'add mv restore rm clean'], ['look at the history and state', 'status diff log show blame grep bisect reflog shortlog describe'],
  ['grow, mark and tweak your history', 'branch commit merge rebase reset revert cherry-pick switch checkout tag stash worktree'], ['work with others', 'remote fetch pull push'], ['look inside', 'rev-parse rev-list merge-base ls-files ls-tree cat-file check-ignore'],
];
const nameStatus = e => e.st === 'R' ? `R${String(e.sim).padStart(3, '0')}\t${e.from}\t${e.p}\n` : `${e.st}\t${e.p}\n`;
const GIT_changes = g => { const m = new Map([...g.staged(), ...g.unstaged()].map(c => [c.p, c.st])); return [...m].sort((a, b) => cmp(a[0], b[0])).map(([p, s]) => `${s}\t${p}\n`).join(''); };
const mainOf = r => r.main || r;
const worktrees = r => { const m = mainOf(r); return [{ path: m.path, repo: m }, ...[...m.trees || []].sort((a, b) => cmp(a.path, b.path))]; };

function makeRepo(d, branch, bare, path) { // d: directory node
  const r = new Repo(branch), home = bare ? d : dir();
  if (!bare) d.c.set('.git', home);
  home.repo = r;
  r.home = home;
  r.bare = !!bare;
  r.path = path;
  home.c.set('config', file(bare ? NEW_CFG.replace('bare = false', 'bare = true').replace('\tlogallrefupdates = true\n', '') : NEW_CFG));
  home.c.set('HEAD', file(`ref: refs/heads/${branch}\n`));
  for (const n of ['refs', 'objects', 'hooks']) home.c.set(n, dir());
  home.c.get('refs').c.set('heads', dir());
  home.c.get('refs').c.set('tags', dir());
  return r;
}
function checkName(n, what = 'branch') { if (!n || /[\s~^:?*\\[]|\.\.|^-|^\/|\/$|\.lock$|@\{|\.$|^\./.test(n)) die(`'${n}' is not a valid ${what} name${what === 'branch' ? `\nhint: See 'git help check-ref-format'\nhint: Disable this message with "git config set advice.refSyntax false"` : ''}`); }
function track(g, b, short, quiet) { const i = short.indexOf('/'); g.setCfg(`branch.${b}.remote`, short.slice(0, i)); g.setCfg(`branch.${b}.merge`, 'refs/heads/' + short.slice(i + 1)); if (!quiet) g.out(`branch '${b}' set up to track '${short}'.\n`); }
function remoteGuess(g, n) { const l = Object.keys(g.r.refs).filter(k => k.startsWith('refs/remotes/') && k.split('/').slice(3).join('/') === n && n !== 'HEAD'); return l.length === 1 ? l[0].slice(13) : null; }
function go(g, to, f) { // switch and checkout
  const r = g.r, H = 'refs/heads/', old = r.tip, was = r.branch || r.tip;
  g.needTree();
  if (r.un.size && !f.force) throw new Fail(`${[...r.un.keys()].map(k => `${k}: needs merge\n`).join('')}error: you need to resolve your current index first`, 1);
  if (r.op && f.viaSwitch) die(`cannot switch branch ${{ merge: 'while merging', rebase: 'while rebasing', 'cherry-pick': 'while cherry-picking', revert: 'while reverting' }[r.op.kind]}\nConsider "git ${r.op.kind} --quit" or "git worktree add".`);
  let b = f.nb || null, id, up = null, name = to;
  if (to === '-') { name = g.prev(1) || die("invalid reference: @{-1}"); }
  if (b) {
    checkName(b);
    if (r.refs[H + b] && !f.reset) die(`a branch named '${b}' already exists`);
    if (!r.tip && !to) { r.head = { ref: b }; if (!f.quiet) g.err(`Switched to a new branch '${b}'\n`); return; }
    id = g.find(name || 'HEAD');
    if (name && r.refs['refs/remotes/' + name]) up = name;
  } else if (r.refs[H + name] && !f.detach) { b = name; id = r.refs[H + name]; }
  else if (!g.find(name, true) && remoteGuess(g, name) || !f.detach && !r.refs[H + name] && remoteGuess(g, name)) { up = remoteGuess(g, name); b = name; id = r.refs['refs/remotes/' + up]; f = { ...f, nb: b }; }
  else id = g.find(name);
  if (!f.nb && b === r.branch && b) { g.out(GIT_changes(g)); g.err(`Already on '${b}'\n`); g.out(g.tracking(true)); return; }
  const away = b && !f.nb && worktrees(r).find(w => w.repo !== r && w.repo.branch === b);
  if (away) die(`'${b}' is already used by worktree at '${away.path}'`);
  g.checkout(r.tree(id), 'checkout', f.force);
  if (f.nb) r.setRef(H + b, id, `branch: Created from ${name || 'HEAD'}`);
  r.head = b ? { ref: b } : { at: id };
  r.detached = b ? null : id;
  r.detachedName = !b && (r.refs['refs/tags/' + name] || r.refs['refs/remotes/' + name]) ? name : null;
  r.log('HEAD', id, `checkout: moving from ${was} to ${b || (to === '-' ? id : name)}`);
  if (r.op?.kind !== 'rebase') { r.op = null; }
  if (!f.quiet) g.out(GIT_changes(g));
  if (f.quiet) return void (up && track(g, b, up, true));
  if (/^[0-9a-f]{40}$/.test(was)) { if (!Object.values(r.refs).some(q => r.isAncestor(old, q)) && old !== id && !r.isAncestor(old, id)) { const l = r.walk([old], { not: Object.values(r.refs) }), one = l.length === 1; g.err(`Warning: you are leaving ${l.length} commit${one ? '' : 's'} behind, not connected to\nany of your branches:\n\n${l.slice(0, 4).map(c => `  ${short(c.id)} ${subject(c)}\n`).join('')}\nIf you want to keep ${one ? 'it' : 'them'} by creating a new branch, this may be a good time\nto do so with:\n\n git branch <new-branch-name> ${short(old)}\n\n`); } else if (old !== id) g.err(`Previous HEAD position was ${short(old)} ${subject(r.o.get(old))}\n`); }
  if (b) { if (up) track(g, b, up); g.err(`Switched to ${f.nb ? 'a new ' : ''}branch '${b}'\n`); if (!up && !f.nb) g.out(g.tracking(true)); return; }
  if (!f.detach && r.branch === null && !/^[0-9a-f]{40}$/.test(was)) g.err(`Note: switching to '${name}'.\n\nYou are in 'detached HEAD' state. You can look around, make experimental\nchanges and commit them, and you can discard any commits you make in this\nstate without impacting any branches by switching back to a branch.\n\nIf you want to create a new branch to retain commits you create, you may\ndo so (now or later) by using -c with the switch command. Example:\n\n  git switch -c <new-branch-name>\n\nOr undo this operation with:\n\n  git switch -\n\nTurn off this advice by setting config variable advice.detachedHead to false\n\n`);
  g.err(`HEAD is now at ${short(id)} ${subject(r.o.get(id))}\n`);
}
function undoTree(g) { const r = g.r, t = r.tree(); for (const k of r.un.keys()) if (!t.has(k)) g.write(k); const keep = g.unstaged().filter(c => r.index.get(c.p) === t.get(c.p) && c.st === 'M'); g.checkout(t, 'checkout', true); for (const c of keep) g.write(c.p, c.b); }

function sequence(g, kind, a) { // cherry-pick and revert
  g.needTree();
  const { f, a: p } = flags(a, 'n,no-commit x e,edit no-edit m,mainline= continue abort skip quit s,signoff'), r = g.r, op = r.op;
  const run = todo => {
    while (todo.length) {
      const id = todo.shift(), c = r.o.get(id);
      if (c.parents.length > 1 && !f.mainline && !op?.main) throw new Fail(`error: commit ${id} is a merge but no -m option was given.\nfatal: ${kind} failed`, 128);
      const got = g.pick(id, { undo: kind === 'revert', main: +(f.mainline || 1), how: kind, note: f.x, noCommit: f['no-commit'] });
      if (got === null) {
        r.op = f['no-commit'] ? null : { kind, at: id, todo, start: op?.start || start };
        throw new Fail(`error: could not ${kind === 'revert' ? 'revert' : 'apply'} ${short(id)}... ${subject(c)}\nhint: After resolving the conflicts, mark them with\nhint: "git add/rm <pathspec>", then run\nhint: "git ${kind} --continue".\nhint: You can instead skip this commit with "git ${kind} --skip".\nhint: To abort and get back to the state before "git ${kind}",\nhint: run "git ${kind} --abort".\nhint: Disable this message with "git config set advice.mergeConflict false"`, 1);
      }
      if (got === 'empty') { r.op = { kind, at: id, todo, start: op?.start || start }; r.pending = { at: id, text: c.msg, author: kind === 'revert' ? null : c }; if (kind === 'cherry-pick') g.err(`The previous cherry-pick is now empty, possibly due to conflict resolution.\nIf you wish to commit it anyway, use:\n\n    git commit --allow-empty\n\nOtherwise, please use 'git cherry-pick --skip'\n`); g.out(g.statusText()); return 1; }
      if (!f['no-commit']) g.report(got, { date: true });
    }
    r.op = null;
  };
  const start = r.tip;
  if (f.abort || f.continue || f.skip || f.quit) {
    if (op?.kind !== kind) throw new Fail(`error: no cherry-pick or revert in progress\nfatal: ${kind} failed`, 128);
    if (f.quit) { r.op = null; return; }
    if (f.abort) { r.un.size ? undoTree(g) : g.checkout(r.tree(), 'checkout', true); if (r.tip !== op.start) { g.checkout(r.tree(op.start), 'checkout', true); r.move(op.start, `reset: moving to ${op.start}`); } r.op = r.pending = null; return; }
    if (f.skip) { undoTree(g); r.pending = null; return run(op.todo); }
    if (r.un.size) throw new Fail(`error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.`, 128);
    if (r.pending) { const id = g.finishPick(r.pending, kind); r.pending = null; g.report(id, { date: kind === 'cherry-pick' }); }
    return run(op.todo);
  }
  if (!p.length) throw new Fail(`usage: git ${kind} [--no-commit] [-m <parent-number>] <commit>...`, 129);
  if (!f['no-commit'] && g.staged().length) throw new Fail(`error: your local changes would be overwritten by ${kind}.\nhint: commit your changes or stash them to proceed.\nfatal: ${kind} failed`, 128);
  g.who();
  const many = p.some(s => s.includes('..')), { tips, not } = many ? g.range(p) : {};
  return run(many ? r.walk(tips, { not, topo: true }).map(c => c.id)[kind === 'revert' ? 'slice' : 'reverse']() : p.map(s => { const id = g.find(s, true); if (!id) die(`bad revision '${s}'`); return id; }));
}

function rebase(g, a) {
  g.needTree();
  const { f, a: p } = flags(a, 'i,interactive onto= continue abort skip quit edit-todo autosquash root q,quiet autostash no-ff,force-rebase f v r,rebase-merges? x,exec= k,keep-empty show-current-patch'), r = g.r, op = r.op, H = 'refs/heads/';
  if (f.continue || f.abort || f.skip || f.quit || f['edit-todo']) {
    if (op?.kind !== 'rebase') die('no rebase in progress');
    if (f.abort) { undoTree(g); g.checkout(r.tree(op.orig), 'checkout', true); r.head = op.branch ? { ref: op.branch } : { at: op.orig }; r.log('HEAD', op.orig, `rebase (abort): returning to ${op.branch ? H + op.branch : op.orig}`); r.op = r.pending = null; return; }
    if (f['edit-todo']) return g.edit('git-rebase-todo', todoText(r, op.todo, ''), t => { op.todo = readTodo(g, t); }, true);
    if (f.skip) { undoTree(g); r.pending = null; op.edit = false; return next(); }
    if (r.un.size) throw new Fail(`${[...r.un.keys()].map(k => `${k}: needs merge\n`).join('')}You must edit all merge conflicts and then\nmark them as resolved using git add`, 1);
    if (op.edit && g.staged().length) { const top = r.o.get(r.tip), id = g.commit({ msg: top.msg, parents: top.parents, author: top }); r.move(id, `rebase (continue): ${subject(top)}`); }
    else if (r.pending) { const q = r.pending; r.pending = null; if (g.staged().length || q.squash) { const id = g.finishPick(q, 'rebase (continue)', q.squash); g.report(id, {}); } }
    op.edit = false;
    return next();
  }
  if (op) die(`It seems that there is already a ${op.kind} in progress.`);
  if (r.un.size || g.unstaged().length || g.staged().length) { if (!f.autostash) { const u = g.unstaged().length || r.un.size, s = g.staged().length; throw new Fail(`error: cannot rebase: ${u ? 'You have unstaged changes' : 'Your index contains uncommitted changes'}.\n${u && s ? 'error: additionally, your index contains uncommitted changes.\n' : ''}error: Please commit or stash them.`, 1); } }
  let upName = p[0];
  if (!upName && !f.root) { const u = g.upstream(); if (!u) throw new Fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to rebase against.\nSee git-rebase(1) for details.\n\n    git rebase '<branch>'\n`, 1); upName = u.short; }
  if (p[1] && p[1] !== r.branch) go(g, p[1], { quiet: true });
  const up = f.root ? null : g.find(upName, true) || die(`invalid upstream '${upName}'`), onto = f.onto ? g.find(f.onto) : up, orig = r.tip;
  const key = c => treeKey(r, c), there = new Set(up ? r.walk([up], { not: [orig] }).map(key) : []);
  const list = r.walk([orig], { not: up ? [up] : [], topo: true }).filter(c => c.parents.length < 2 && !there.has(key(c))).reverse().map(c => ({ op: 'pick', id: c.id }));
  const mb = onto && r.base(onto, orig);
  if (!f.interactive && !f['force-rebase'] && !f.root && mb === onto && r.walk([orig], { not: [onto] }).every(c => c.parents.length < 2) && (!f.onto || up === onto || r.base(up, orig) === onto)) { g.out(r.branch ? `Current branch ${r.branch} is up to date.\n` : 'HEAD is up to date.\n'); return; }
  let work = list;
  if (f.autosquash) { work = []; for (const t of list) { const m = /^(fixup|squash)! (.*)$/.exec(subject(r.o.get(t.id))); const i = m ? work.findIndex(q => subject(r.o.get(q.id)).startsWith(m[2])) : -1; if (i >= 0) { let j = i + 1; while (work[j] && work[j].op !== 'pick') j++; work.splice(j, 0, { op: m[1], id: t.id }); } else work.push(t); } }
  const begin = todo => {
    if (!todo.length && f.interactive && list.length) throw new Fail('error: nothing to do', 1);
    r.orig = orig;
    const b = r.branch, done = [];
    let at = onto || orig; // commits that would not change are kept as they are
    while (todo[0]?.op === 'pick' && r.o.get(todo[0].id).parents[0] === at && !f['force-rebase']) { at = todo[0].id; done.push(todo.shift()); }
    g.checkout(r.tree(at), 'checkout');
    r.head = { at };
    r.detached = null;
    r.log('HEAD', at, `rebase (start): checkout ${f.onto || upName}`);
    r.op = { kind: 'rebase', onto: onto || orig, orig, branch: b, todo, done };
    return next();
  };
  if (!f.interactive) return begin(work);
  return g.edit('git-rebase-todo', todoText(r, work, `# Rebase ${up ? short(up) + '..' : ''}${short(orig)} onto ${short(onto || orig)} (${work.length} command${work.length === 1 ? '' : 's'})`), t => begin(readTodo(g, t)), true);

  function next() {
    const op = r.op;
    while (op.todo.length) {
      const t = op.todo.shift(), c = r.o.get(t.id);
      op.done.push(t);
      op.at = t.id;
      if (t.op === 'drop') continue;
      if (t.op === 'squash' || t.op === 'fixup') {
        const top = r.o.get(r.tip), rest = op.todo[0] && ['squash', 'fixup'].includes(op.todo[0].op);
        op.msgs ||= [top.msg];
        if (t.op === 'squash') op.msgs.push(c.msg);
        op.ask ||= t.op === 'squash';
        const text = rest || !op.ask ? op.msgs[0] : op.msgs.join('\n\n'), got = g.pick(t.id, { how: `rebase (${t.op})`, squash: true, msg: text });
        if (got === null) { r.pending.squash = true; r.pending.text = op.msgs.join('\n\n'); return stop(t, c); }
        if (rest) continue;
        const { msgs, ask } = op;
        op.msgs = null; op.ask = false;
        if (!ask) continue;
        return g.edit('COMMIT_EDITMSG', `# This is a combination of ${msgs.length} commits.\n${msgs.map((m, i) => `# ${i ? `This is the commit message #${i + 1}` : 'This is the 1st commit message'}:\n\n${m}\n`).join('\n')}\n# Please enter the commit message for your changes. Lines starting\n# with '#' will be ignored, and an empty message aborts the commit.\n`, m => { r.logs.HEAD.pop(); reword(cleanMsg(m), 'squash'); return next(); });
      }
      const got = g.pick(t.id, { how: 'rebase (pick)' });
      if (got === null) return stop(t, c);
      if (got === 'empty') { g.err(`dropping ${t.id} ${subject(c)} -- patch contents already upstream\n`); continue; }
      if (t.op === 'reword') return g.askMessage(c.msg + '\n', m => { reword(m); return next(); });
      if (t.op === 'edit') { op.edit = true; g.err(`Stopped at ${short(t.id)}...  # ${subject(c)}\nYou can amend the commit now, with\n\n  git commit --amend\n\nOnce you are satisfied with your changes, run\n\n  git rebase --continue\n`); return 0; }
    }
    const tip = r.tip;
    if (op.branch) { r.head = { ref: op.branch }; r.setRef(H + op.branch, tip, `rebase (finish): ${H}${op.branch} onto ${op.onto}`); r.log('HEAD', tip, `rebase (finish): returning to ${H}${op.branch}`); }
    r.op = null;
    if (!f.quiet) g.err(`Successfully rebased and updated ${op.branch ? H + op.branch : 'detached HEAD'}.\n`);
    return 0;
  }
  function reword(msg, how = 'reword') { if (!msg) throw new Fail('Aborting commit due to empty commit message.', 1); const top = r.o.get(r.tip), id = g.commit({ msg, parents: top.parents, tree: top.tree, author: top }); r.move(id, `rebase (${how}): ${subject(r.o.get(id))}`); g.report(id, { date: true }); }
  function stop(t, c) { throw new Fail(`error: could not apply ${short(t.id)}... ${subject(c)}\nhint: Resolve all conflicts manually, mark them as resolved with\nhint: "git add/rm <conflicted_files>", then run "git rebase --continue".\nhint: You can instead skip this commit: run "git rebase --skip".\nhint: To abort and get back to the state before "git rebase", run "git rebase --abort".\nhint: Disable this message with "git config set advice.mergeConflict false"\nCould not apply ${short(t.id)}... # ${subject(c)}`, 1); }
}
const treeKey = (r, c) => changes(r.tree(c.parents[0]), c.tree, false).map(e => patch(e).replace(/^index .*$/m, '').replace(/^@@.*$/gm, '@@')).join('');
const todoText = (r, l, head) => l.map(t => `${t.op} ${short(t.id)} # ${subject(r.o.get(t.id))}\n`).join('') + `\n${head ? head + '\n#\n' : ''}# Commands:\n# p, pick <commit> = use commit\n# r, reword <commit> = use commit, but edit the commit message\n# e, edit <commit> = use commit, but stop for amending\n# s, squash <commit> = use commit, but meld into previous commit\n# f, fixup <commit> = like "squash" but keep only the previous\n#                    commit's log message\n# d, drop <commit> = remove commit\n#\n# These lines can be re-ordered; they are executed from top to bottom.\n#\n# If you remove a line here THAT COMMIT WILL BE LOST.\n#\n# However, if you remove everything, the rebase will be aborted.\n#\n`;
function readTodo(g, t) {
  const word = { p: 'pick', r: 'reword', e: 'edit', s: 'squash', f: 'fixup', d: 'drop' };
  return lines(t).map(l => l.trim()).filter(l => l && l[0] !== '#').map((l, i) => { const [o, id] = l.split(/\s+/), k = word[o] || o; if (!Object.values(word).includes(k)) throw new Fail(`error: invalid command '${o}'\nerror: invalid line ${i + 1}: ${l}`, 1); if (!i && /squash|fixup/.test(k)) throw new Fail(`error: cannot '${k}' without a previous commit`, 1); return { op: k, id: g.find(id, true) || oops(`could not parse '${id}'`) }; });
}

function stash(g, a) {
  g.needTree();
  const r = g.r, sub = !a.length || a[0][0] === '-' ? 'push' : a[0], rest = sub === 'push' && a[0] !== 'push' ? a : a.slice(1), at = s => { const n = s === undefined ? 0 : /^\d+$/.test(s) ? +s : +(/^stash@\{(\d+)\}$/.exec(s)?.[1] ?? NaN); if (isNaN(n)) die(`'${s}' is not a stash-like commit`); if (!r.stash.length) throw new Fail(s === undefined ? 'No stash entries found.' : `error: ${s} is not a valid reference`, 1); return r.stash[n] ? n : oops(`stash@{${n}} is not a valid reference`); };
  if (sub === 'list') return void g.out(r.stash.map((s, i) => `stash@{${i}}: ${s.msg}\n`).join(''));
  if (sub === 'clear') { r.stash.length = 0; return; }
  if (sub === 'push' || sub === 'save') {
    const { f, a: p, paths } = flags(rest, 'm,message= u,include-untracked a,all k,keep-index S,staged q,quiet p,patch'), list = sub === 'save' ? [] : [...p, ...paths || []], has = g.spec(list), w = g.work();
    if (!r.tip) oops('You do not have the initial commit yet');
    if (r.un.size) throw new Fail(`${[...r.un.keys()].map(k => `${k}: needs merge\n`).join('')}error: could not write index`, 1);
    const nw = f['include-untracked'] || f.all ? g.untracked(w).filter(has) : [], touched = [...g.staged().flatMap(c => [c.p, c.from]), ...g.unstaged(w).map(c => c.p)].filter(k => k && has(k));
    if (!touched.length && !nw.length) { g.out('No local changes to save\n'); return; }
    const on = r.branch || '(no branch)', head = `${on}: ${short(r.tip)} ${subject(r.o.get(r.tip))}`, text = f.message ?? (sub === 'save' ? p.join(' ') : undefined), msg = text ? `On ${on}: ${text}` : `WIP on ${head}`;
    const now = new Map(r.tree());
    for (const k of new Set([...now.keys(), ...r.index.keys()])) if (has(k)) if (w.has(k) && r.index.has(k)) now.set(k, w.get(k)); else now.delete(k);
    const base = r.tip, idx = g.commit({ msg: `index on ${head}`, parents: [base], tree: r.index }), extra = nw.length ? g.commit({ msg: `untracked files on ${head}`, parents: [], tree: new Map(nw.map(k => [k, w.get(k)])) }) : null;
    r.stash.unshift({ id: g.commit({ msg, parents: [base, idx, ...(extra ? [extra] : [])], tree: now, raw: true }), base, index: new Map(r.index), work: now, extra, msg });
    for (const k of touched) { const v = f['keep-index'] ? r.index.get(k) : r.tree().get(k); if (v === undefined) r.index.delete(k); else r.index.set(k, v); g.write(k, v); }
    nw.forEach(k => g.write(k));
    if (!f.quiet) g.out(`Saved working directory and index state ${msg}\n`);
    return;
  }
  if (sub === 'show') { const { f, a: p } = flags(rest, 'p,patch stat name-only u,include-untracked'), s = r.stash[at(p[0])], d = changes(r.tree(s.base), s.work); g.out(f.patch ? d.map(patch).join('') : f['name-only'] ? d.map(e => e.p + '\n').join('') : stat(d)); return; }
  const drop = n => { const [s] = r.stash.splice(n, 1); g.out(`Dropped ${rest.some(q => q.startsWith('stash@')) ? '' : 'refs/'}stash@{${n}} (${s.id})\n`); };
  if (sub === 'drop') return drop(at(rest.find(q => q[0] !== '-')));
  if (sub === 'apply' || sub === 'pop') {
    const { f, a: p } = flags(rest, 'index q,quiet'), n = at(p[0]), s = r.stash[n];
    if (r.un.size) throw new Fail('error: could not write index', 1);
    const w = g.work(), ex = s.extra ? r.tree(s.extra) : NONE, block = [...ex.keys()].filter(k => w.has(k));
    if (block.length) throw new Fail(`${block.map(k => `${k} already exists, no checkout\n`).join('')}error: could not restore untracked files from stash`, 1);
    const res = mergeTrees(r.tree(s.base), r.index, s.work, 'Updated upstream', 'Stashed changes'), touch = [...new Set([...r.index.keys(), ...res.files.keys()])].filter(k => r.index.get(k) !== res.files.get(k) || res.un.has(k)), dirty = touch.filter(k => r.index.has(k) ? w.get(k) !== r.index.get(k) : w.has(k));
    if (dirty.length) throw new Fail(`error: Your local changes to the following files would be overwritten by merge:\n${dirty.map(k => `\t${k}\n`).join('')}Please commit your changes or stash them before you merge.\nAborting${sub === 'pop' ? '\nThe stash entry is kept in case you need it again.' : ''}`, 1);
    for (const k of touch) { g.write(k, res.files.get(k)); if (res.un.has(k)) { r.un.set(k, res.un.get(k)); } else if (!r.index.has(k)) r.index.set(k, res.files.get(k)); else if (res.un.size) { if (res.files.has(k)) r.index.set(k, res.files.get(k)); else r.index.delete(k); } }
    if (f.index && !res.un.size) for (const k of new Set([...s.index.keys(), ...r.tree(s.base).keys()])) if (s.index.get(k) !== r.tree(s.base).get(k)) if (s.index.has(k)) r.index.set(k, s.index.get(k)); else r.index.delete(k);
    for (const [k, v] of ex) g.write(k, v);
    if (res.msgs.length) g.out(res.msgs.map(m => m + '\n').join(''));
    if (!f.quiet) g.out(g.statusText());
    if (res.un.size) { if (sub === 'pop') g.err('The stash entry is kept in case you need it again.\n'); return 1; }
    if (sub === 'pop') drop(n);
    return;
  }
  if (sub === 'branch') { const n = at(rest[1]), s = r.stash[n]; go(g, s.base, { nb: rest[0] }); return stash(g, ['pop', '--index', ...(rest[1] ? [rest[1]] : [])]); }
  throw new Fail(`fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${sub}'`, 128);
}

function bisect(g, a) {
  const r = g.r, [sub, ...rest] = a, need = () => { if (!r.bisect) throw new Fail('You need to start by "git bisect start"\n', 1); };
  const jump = id => { g.checkout(r.tree(id), 'checkout'); const was = r.branch || r.tip; r.head = { at: id }; r.detached = id; r.detachedName = null; r.log('HEAD', id, `checkout: moving from ${was} to ${id}`); };
  const step = () => {
    const b = r.bisect;
    if (!b.bad || !b.good.length) { g.out(`status: waiting for ${b.bad ? 'good commit(s), bad commit known' : b.good.length ? `bad commit, ${b.good.length} good commit${b.good.length > 1 ? 's' : ''} known` : 'both good and bad commits'}\n`); return 0; }
    const l = r.walk([b.bad], { not: b.good }), all = l.length;
    if (all === 1) {
      const c = l[0];
      g.out(`${c.id} is the first bad commit\n${g.show(c)}\n${stat(changes(r.tree(c.parents[0]), c.tree))}${modes(changes(r.tree(c.parents[0]), c.tree))}`);
      b.found = c.id;
      return 0;
    }
    const s = l.filter(c => !b.skip.has(c.id)).map(c => { const n = l.filter(d => r.isAncestor(d.id, c.id)).length; return [Math.min(n, all - n), n, c]; }).sort((x, y) => y[0] - x[0] || x[1] - y[1])[0];
    const n = all - Math.floor(all / 2) - 1, e = Math.floor(Math.log2(all)), steps = all < 3 ? 0 : 2 ** e < 3 * (all - 2 ** e) ? e : e - 1;
    g.out(`Bisecting: ${n} revision${n === 1 ? '' : 's'} left to test after this (roughly ${steps} step${steps === 1 ? '' : 's'})\n[${s[2].id}] ${subject(s[2])}\n`);
    jump(s[2].id);
    return 0;
  };
  if (sub === 'start') { r.bisect = { start: r.branch || r.tip, bad: null, good: [], skip: new Set(), log: [] }; const p = rest.filter(q => q[0] !== '-'); if (p[0]) r.bisect.bad = g.find(p[0]); for (const q of p.slice(1)) r.bisect.good.push(g.find(q)); return step(); }
  if (sub === 'reset') { if (!r.bisect) { g.err('We are not bisecting.\n'); return 0; } const to = r.bisect.start; r.bisect = null; go(g, to, {}); return 0; }
  if (sub === 'log') { need(); g.out(r.bisect.log.join('')); return 0; }
  need();
  const mark = (k, ids) => { for (const id of ids) { if (k === 'bad') r.bisect.bad = id; else if (k === 'good') r.bisect.good.push(id); else r.bisect.skip.add(id); r.bisect.log.push(`# ${k}: [${id}] ${subject(r.o.get(id))}\ngit bisect ${k} ${id}\n`); } return step(); };
  if (['bad', 'good', 'skip', 'new', 'old'].includes(sub)) return mark({ new: 'bad', old: 'good' }[sub] || sub, rest.length ? rest.map(s => g.find(s)) : [g.find('HEAD')]);
  if (sub === 'run') {
    if (!r.bisect.bad || !r.bisect.good.length) throw new Fail('error: bisect run failed: tell me one bad and one good commit first', 1);
    for (let n = 0; n < 30 && !r.bisect.found; n++) {
      const line = rest.map(s => /[\s$"'*;|&]/.test(s) ? `'${s.replace(/'/g, "'\\''")}'` : s).join(' ');
      g.out(`running ${rest.map(s => `'${s}'`).join(' ')}\n`);
      const code = g.sh.runList(line, (fd, s) => (fd === 1 ? g.x.out : g.x.err)(s), false);
      if (code === 126 || code === 127) throw new Fail(`error: bisect run failed: exit code ${code} from ${rest.join(' ')} is < 0 or >= 128`, 1);
      mark(code === 0 ? 'good' : code === 125 ? 'skip' : 'bad', [r.tip]);
    }
    g.out('bisect found first bad commit\n');
    return 0;
  }
  throw new Fail('usage: git bisect start | bad | good | skip | run <command> | log | reset', 129);
}

function objectAt(g, s) { // the id of anything: commit, tree, file or tag
  if (/^[^:]*:/.test(s)) { const [rev, p] = s.split(/:(.*)/s), t = g.treeAt(rev || 'HEAD'), k = p.replace(/\/$/, ''); if (t.has(k)) return blobId(t.get(k)); const sub = new Map([...t].filter(([q]) => !k || q.startsWith(k + '/')).map(([q, d]) => [k ? q.slice(k.length + 1) : q, d])); if (sub.size) return treeId(sub); die(`path '${p}' does not exist in '${rev}'`); }
  const m = /^(.*)\^\{tree\}$/.exec(s);
  if (m) return treeId(g.treeAt(m[1]));
  if (g.r.tagInfo[s]) return g.r.tagInfo[s].id;
  const id = g.find(s, true);
  if (id) return id;
  if (/^[0-9a-f]{4,40}$/.test(s)) for (const k of [...BLOBS.keys(), ...TREES.keys()]) if (k.startsWith(s)) return k;
  return g.find(s);
}
function blobAt(g, s) { // "revision:path" -> contents
  const [rev, q] = s.split(/:(.*)/s), t = rev ? g.treeAt(rev) : g.r.index, p = q.startsWith('./') ? g.toRepo(q) : q;
  if (t.has(p)) return t.get(p);
  const l = [...new Set([...t.keys()].filter(k => p === '' || k.startsWith(p.replace(/\/?$/, '/'))).map(k => k.slice(p ? p.replace(/\/?$/, '/').length : 0).replace(/\/.*/, '/')))];
  if (l.length) return `tree ${s}\n\n${l.sort(cmp).join('\n')}\n`;
  die(`path '${p}' ${g.work().has(p) ? `exists on disk, but not in '${rev}'` : `does not exist in '${rev}'`}`);
}
function combined(k, [b, o, t], w) { // git diff during a conflict
  const id = d => d === undefined ? '0000000' : short(blobId(d)), W = keepLines(w), flag = x => { const f = []; for (const [c] of edits(keepLines(x ?? ''), W)) if (c !== '-') f.push(c); return f; }, fo = flag(o), ft = flag(t), n = x => keepLines(x ?? '').length;
  return `diff --cc ${k}\nindex ${id(o)},${id(t)}..0000000\n--- a/${k}\n+++ b/${k}\n@@@ -1,${n(o)} -1,${n(t)} +1,${W.length} @@@\n${W.map((l, i) => (fo[i] === '+' ? '+' : ' ') + (ft[i] === '+' ? '+' : ' ') + l.replace(/\n?$/, '\n')).join('')}`;
}

// ---------- the command itself ----------
function near(w, list) { // closest known word, for typing mistakes
  const d = (a, b) => { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; };
  return list.map(n => [d(w, n), n]).filter(([k]) => k <= Math.max(1, Math.min(3, w.length / 2))).sort((x, y) => x[0] - y[0])[0]?.[1];
}
const NO_REPO = ['init', 'clone', 'config', 'help', 'version', 'ls-remote', 'hash-object'];
CMDS.git = (a, x) => {
  const sh = x.sh, over = {}, cwd = sh.cwd;
  let moved = false;
  a = [...a];
  sh.gitClock ||= { t: START };
  sh.gitClock.t += TICK;
  try {
    while (a[0]?.[0] === '-') {
      if (a[0] === '-C') { const n = sh.get(a[1] || ''); if (n?.t !== 'd') die(`cannot change to '${a[1]}': No such file or directory`); sh.cwd = sh.abs(a[1]); moved = true; a.splice(0, 2); }
      else if (a[0] === '-c') { const [k, v] = (a[1] || '').split(/=(.*)/s); over[cfgKey(k)] = v ?? 'true'; a.splice(0, 2); }
      else if (['--no-pager', '-P', '--paginate', '-p'].includes(a[0])) a.shift();
      else if (a[0] === '--version' || a[0] === '-v') a = ['version'];
      else if (a[0] === '--help' || a[0] === '-h') a = ['help'];
      else throw new Fail(`unknown option: ${a[0]}\nusage: git [-C <path>] [-c <name>=<value>] <command> [<args>]`, 129);
    }
    if (!a.length) { GIT.help(new Git(x), []); return 1; }
    const g = new Git(x, over);
    let [name, ...rest] = a;
    if (!Object.hasOwn(GIT, name)) {
      const al = g.open(false).cfg('alias.' + name);
      if (al?.[0] === '!') return sh.runList(al.slice(1) + ' ' + rest.join(' '), (fd, s) => (fd === 1 ? x.out : x.err)(s), x.tty);
      if (al) { [name, ...rest] = [...lex(al).flatMap(t => sh.expandWord(t.w).map(f => f.s)), ...rest]; }
      if (!Object.hasOwn(GIT, name)) { const n = near(name, Object.keys(GIT)); throw new Fail(`git: '${name}' is not a git command. See 'git --help'.${n ? `\n\nThe most similar command is\n\t${n}` : ''}`, 1); }
    }
    if (rest.includes('--help') || rest[0] === '-h') return CMDS.man(['git ' + name], x);
    if (!NO_REPO.includes(name)) g.open(); else g.open(false);
    const code = GIT[name](g, rest) ?? x.code;
    sync(sh);
    return code;
  } catch (e) {
    if (!(e instanceof Fail)) throw e;
    if (e.message) x.err(e.message + '\n');
    sync(sh);
    return e.code;
  } finally { if (moved) sh.cwd = cwd; if (sh.gitHook) sh.gitHook(a); }
};
function sync(sh) { // keep .git/HEAD and the branch files readable with cat
  const r = new Git({ sh }).open(false).r;
  if (!r || r.main) return;
  r.home.c.get('HEAD').d = r.head.at ? r.head.at + '\n' : `ref: refs/heads/${r.head.ref}\n`;
  const refs = r.home.c.get('refs');
  refs.c.clear();
  for (const k of ['heads', 'tags']) refs.c.set(k, dir());
  for (const [k, id] of Object.entries(r.refs)) { let n = r.home; const p = k.split('/'); for (const d of p.slice(0, -1)) { if (!n.c.has(d)) n.c.set(d, dir()); n = n.c.get(d); } n.c.set(p[p.length - 1], file(id + '\n')); }
}
delete NOPE.git;
