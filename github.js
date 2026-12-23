// A pretend GitHub: repositories other people can push to, issues, pull requests, releases, and the `gh` command.
// sh.hub is shared by you and your simulated teammates. Nothing here reaches the real github.com.
const HUB_URL = 'https://github.com/';
const newHub = () => ({ repos: {} });
const hubKey = u => /^(?:https?:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(u)?.[1];
function hubMake(sh, name, o = {}) {
  const r = makeRepo(dir(), 'main', true, name);
  return sh.hub.repos[name] = Object.assign(r, { full: name, desc: '', private: false, prs: [], issues: [], releases: [], stars: 0, fork: null, count: 0, protect: false, ...o });
}
const me = sh => sh.env.USER;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// The repository behind an address: on the pretend GitHub, or a folder on this computer.
function farRepo(g, url) {
  const k = hubKey(url);
  if (k) { const r = g.sh.hub.repos[k]; if (!r || r.private && k.split('/')[0] !== me(g.sh)) throw new Fail(`remote: Repository not found.\nfatal: repository '${url.replace(/\/?$/, '/')}' not found`, 128); return r; }
  if (/^\w+:\/\/|^git@/.test(url)) die(`unable to access '${url}': the practice network only has github.com`);
  const n = g.sh.get(url[0] === '/' ? url : g.top ? join(g.top, url) : url), r = n?.repo || n?.c?.get('.git')?.repo;
  if (!r) throw new Fail(`fatal: '${url}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`, 128);
  return r;
}
const canPush = (sh, r) => !r.full || r.full.split('/')[0] === me(sh) || me(sh) !== 'penguin' || r.team?.includes(me(sh));
const remotes = g => [...new Set(g.cfgAll().filter(([k]) => /^remote\..*\.url$/.test(k)).map(([k]) => k.slice(7, -4)))].sort(cmp);
const remoteUrl = (g, n) => g.cfg(`remote.${n}.url`);
const needRemote = (g, n) => remoteUrl(g, n) || (/[/:]/.test(n) ? n : null) || (() => { throw new Fail(`fatal: '${n}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`, 128); })();
const pushRows = (g, far, H) => { // which local branches `git push` could update
  const l = H.filter(b => g.r.refs['refs/heads/' + b]), w = Math.max(...l.map(b => b.length)), how = b => { const x = g.r.refs['refs/heads/' + b], y = far.refs['refs/heads/' + b]; return x === y ? 'up to date' : g.r.o.has(y) && g.r.isAncestor(y, x) ? 'fast-forwardable' : 'local out of date'; };
  return l.length ? `  Local ref${l.length > 1 ? 's' : ''} configured for 'git push':\n${l.map(b => `    ${b.padEnd(w)} pushes to ${b.padEnd(w)} (${how(b)})\n`).join('')}` : '';
};
const refRow = (mark, sum, from, to, w, note = '') => ` ${mark} ${sum.padEnd(17)} ${from.padEnd(w)} -> ${to}${note ? '  ' + note : ''}\n`;

function fetchFrom(g, name, { prune, tags, only, quiet } = {}) { // copies commits and moves origin/*
  const url = needRemote(g, name), far = farRepo(g, url), r = g.r, P = `refs/remotes/${name}/`, rows = [], named = !!remoteUrl(g, name);
  let heads = Object.keys(far.refs).filter(k => k.startsWith('refs/heads/')).sort(cmp);
  if (only) { heads = heads.filter(k => k.slice(11) === only); if (!heads.length) throw new Fail(`fatal: couldn't find remote ref ${only}`, 128); }
  if (prune) for (const k of Object.keys(r.refs).filter(k => k.startsWith(P) && !k.endsWith('/HEAD')).sort(cmp)) if (!far.refs['refs/heads/' + k.slice(P.length)]) { r.setRef(k, null); rows.push(['-', '[deleted]', '(none)', `${name}/${k.slice(P.length)}`]); }
  for (const h of heads) {
    const id = far.refs[h], b = h.slice(11), k = P + b, old = r.refs[k];
    r.copyFrom(far, [id]);
    if (only || !r.fetched) r.fetched = id;
    if (!named) { rows.push(['*', 'branch', b, 'FETCH_HEAD']); continue; }
    if (only) rows.push(['*', 'branch', b, 'FETCH_HEAD']);
    if (old === id) continue;
    const ok = !old || r.isAncestor(old, id);
    r.setRef(k, id, `fetch: ${old ? ok ? 'fast-forward' : 'forced-update' : 'storing head'}`);
    rows.push(!old ? ['*', '[new branch]', b, `${name}/${b}`] : ok ? [' ', `${short(old)}..${short(id)}`, b, `${name}/${b}`] : ['+', `${short(old)}...${short(id)}`, b, `${name}/${b}`, '(forced update)']);
  }
  for (const k of Object.keys(far.refs).filter(k => k.startsWith('refs/tags/')).sort(cmp)) if (!r.refs[k] && (tags || !only && r.o.has(far.refs[k]))) { r.copyFrom(far, [far.refs[k]]); r.refs[k] = far.refs[k]; const t = k.slice(10); if (far.tagInfo[t]) r.tagInfo[t] = far.tagInfo[t]; rows.push(['*', '[new tag]', t, t]); }
  if (named) { const k = P + 'HEAD'; if (!r.refs[k] && far.refs['refs/heads/' + far.head.ref]) r.remoteHead = far.head.ref; if (r.remoteHead && r.refs[P + r.remoteHead]) r.refs[k] = r.refs[P + r.remoteHead]; }
  if (rows.length && !quiet) { const w = Math.max(10, ...rows.map(q => q[2].length)); g.err(`From ${url.replace(/\/$/, '').replace(/\.git$/, '')}\n${rows.map(q => refRow(q[0], q[1], q[2], q[3], w, q[4])).join('')}`); }
  return far;
}

Object.assign(GIT, {
  clone(g, a) {
    const { f, a: [url, to] } = flags(a, 'b,branch= depth= q,quiet bare single-branch recurse-submodules o,origin='), sh = g.sh;
    if (!url) die('You must specify a repository to clone.', 129);
    const name = to || url.replace(/\/$/, '').replace(/\.git$/, '').replace(/^.*[/:]/, ''), at = sh.abs(name);
    if (sh.get(at)?.c?.size) die(`destination path '${name}' already exists and is not an empty directory.`);
    g.top = null;
    if (!f.quiet) g.err(`Cloning into '${name}'...\n`);
    const far = farRepo(g, url), d = sh.mkdirs(at), r = makeRepo(d, far.head.ref, false, at), n = f.origin || 'origin';
    g.top = at; g.r = r;
    g.setCfg(`remote.${n}.url`, hubKey(url) || url[0] === '/' ? url : sh.abs(url));
    g.setCfg(`remote.${n}.fetch`, `+refs/heads/*:refs/remotes/${n}/*`);
    if (!Object.keys(far.refs).length) { g.err('warning: You appear to have cloned an empty repository.\n'); g.setCfg(`branch.${far.head.ref}.remote`, n); g.setCfg(`branch.${far.head.ref}.merge`, 'refs/heads/' + far.head.ref); if (!f.quiet) g.err('done.\n'); return; }
    fetchFrom(g, n, { quiet: true, tags: true });
    const b = f.branch || far.head.ref, id = r.refs[`refs/remotes/${n}/${b}`];
    if (!id) die(`Remote branch ${b} not found in upstream ${n}`);
    r.refs[`refs/remotes/${n}/HEAD`] = r.refs[`refs/remotes/${n}/${far.head.ref}`];
    r.remoteHead = far.head.ref;
    r.head = { ref: b };
    r.setRef('refs/heads/' + b, id, `clone: from ${url}`);
    r.log('HEAD', id, `clone: from ${url}`);
    for (const [k, v] of r.tree()) { g.write(k, v); r.index.set(k, v); }
    track(g, b, `${n}/${b}`, true);
    if (!f.quiet && hubKey(url)) g.err(`Receiving objects: 100% (${r.o.size * 3}/${r.o.size * 3}), done.\n`); else if (!f.quiet) g.err('done.\n');
  },
  remote(g, a) {
    const v = a[0] === '-v' || a[0] === '--verbose', [sub, ...p] = v ? a.slice(1) : a, has = n => { if (!remoteUrl(g, n)) throw new Fail(`error: No such remote '${n}'`, 2); };
    if (!sub) return void g.out(remotes(g).map(n => v ? `${n}\t${remoteUrl(g, n)} (fetch)\n${n}\t${g.cfg(`remote.${n}.pushurl`) || remoteUrl(g, n)} (push)\n` : n + '\n').join(''));
    if (sub === 'add') { const fetch = p[0] === '-f' && p.shift(); if (p.length !== 2) throw new Fail('usage: git remote add [<options>] <name> <url>', 129); if (remoteUrl(g, p[0])) throw new Fail(`error: remote ${p[0]} already exists.`, 3); g.setCfg(`remote.${p[0]}.url`, p[1]); g.setCfg(`remote.${p[0]}.fetch`, `+refs/heads/*:refs/remotes/${p[0]}/*`); if (fetch) fetchFrom(g, p[0]); return; }
    if (sub === 'remove' || sub === 'rm') { if (!remoteUrl(g, p[0])) throw new Fail(`error: No such remote: '${p[0]}'`, 2); g.dropCfg('remote.' + p[0]); for (const [k, x] of g.cfgAll()) if (/^branch\..*\.remote$/.test(k) && x === p[0]) g.dropCfg(k.slice(0, -7)); for (const k of Object.keys(g.r.refs)) if (k.startsWith(`refs/remotes/${p[0]}/`)) g.r.setRef(k, null); return; }
    if (sub === 'rename') { has(p[0]); const n = g.dir.c.get('config'), [x, y] = p; if (remoteUrl(g, y)) throw new Fail(`fatal: remote ${y} already exists.`, 128); n.d = writeCfg(readCfg(n.d).map(([k, q]) => [k.startsWith(`remote.${x}.`) ? `remote.${y}.` + k.slice(x.length + 8) : k, /^branch\..*\.remote$/.test(k) && q === x ? y : q.replace(`refs/remotes/${x}/`, `refs/remotes/${y}/`)])); for (const k of Object.keys(g.r.refs)) if (k.startsWith(`refs/remotes/${x}/`)) { g.r.refs[k.replace(`remotes/${x}/`, `remotes/${y}/`)] = g.r.refs[k]; g.r.setRef(k, null); } return; }
    if (sub === 'get-url') { has(p[0]); return void g.out(remoteUrl(g, p[0]) + '\n'); }
    if (sub === 'set-url') { has(p[0]); g.setCfg(`remote.${p[0]}.url`, p[1]); return; }
    if (sub === 'prune') { has(p[0]); fetchFrom(g, p[0], { prune: true }); return; }
    if (sub === 'show') {
      if (!p[0]) return GIT.remote(g, []);
      has(p[0]);
      const u = remoteUrl(g, p[0]), far = farRepo(g, u), H = Object.keys(far.refs).filter(k => k.startsWith('refs/heads/')).map(k => k.slice(11)).sort(cmp), l = Object.keys(g.r.refs).filter(k => k.startsWith('refs/heads/')).map(k => k.slice(11)).filter(b => g.upstream(b)?.remote === p[0]), w = Math.max(...H.map(b => b.length), 1);
      return void g.out(`* remote ${p[0]}\n  Fetch URL: ${u}\n  Push  URL: ${u}\n  HEAD branch: ${far.head.ref}\n  Remote branch${H.length > 1 ? 'es' : ''}:\n${H.map(b => `    ${b.padEnd(w)} ${g.r.refs[`refs/remotes/${p[0]}/${b}`] ? 'tracked' : `new (next fetch will store in remotes/${p[0]})`}\n`).join('')}${l.length ? `  Local branch${l.length > 1 ? 'es' : ''} configured for 'git pull':\n${l.map(b => `    ${b.padEnd(Math.max(...l.map(s => s.length)))} merges with remote ${g.upstream(b).name}\n`).join('')}` : ''}${pushRows(g, far, H)}`);
    }
    throw new Fail(`error: unknown subcommand: \`${sub}'\nusage: git remote [-v] | add <name> <url> | remove <name> | rename <old> <new> | set-url <name> <url> | show <name> | prune <name>`, 129);
  },
  fetch(g, a) {
    const { f, a: p } = flags(a, 'all p,prune t,tags q,quiet v,verbose f,force depth= dry-run'), prune = f.prune || g.cfg('fetch.prune') === 'true';
    if (f.all) { for (const n of remotes(g)) { if (remotes(g).length > 1) g.out(`Fetching ${n}\n`); fetchFrom(g, n, { ...f, prune }); } return; }
    if (!p.length && !remotes(g).length) return;
    g.r.fetched = null;
    fetchFrom(g, p[0] || g.upstream()?.remote || 'origin', { ...f, prune, only: p[1] });
  },
  pull(g, a) {
    g.needTree();
    const { f, a: p } = flags(a, 'r,rebase? no-rebase ff-only ff no-ff q,quiet p,prune autostash no-edit t,tags all allow-unrelated-histories squash v'), r = g.r, u = g.upstream();
    if (r.op || r.un.size) throw new Fail(r.un.size ? "error: Pulling is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict." : 'fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.', 128);
    const wantRebase = f.rebase ? f.rebase !== 'false' : f['no-rebase'] ? false : /^(true|merges|interactive)$/.test(g.cfg('pull.rebase') || '') , said = f.rebase || f['no-rebase'] || g.cfg('pull.rebase') !== undefined || f['ff-only'] || f['no-ff'] || f.ff || g.cfg('pull.ff') || f.squash;
    if (wantRebase && !f.autostash && (g.unstaged().length || g.staged().length)) throw new Fail(`error: cannot pull with rebase: ${g.unstaged().length ? 'You have unstaged changes' : 'Your index contains uncommitted changes'}.\nerror: Please commit or stash them.`, 128);
    if (!p.length && !u) { if (!remotes(g).length || !r.branch) throw new Fail(r.branch ? `There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\nSee git-pull(1) for details.\n\n    git pull <remote> <branch>\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=<remote>/<branch> ${r.branch}\n` : 'You are not currently on a branch.\nPlease specify which branch you want to merge with.\nSee git-pull(1) for details.\n\n    git pull <remote> <branch>\n', 1); fetchFrom(g, 'origin', f); throw new Fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to ${wantRebase ? 'rebase against' : 'merge with'}.\nSee git-pull(1) for details.\n\n    git pull <remote> <branch>\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=origin/<branch> ${r.branch}\n`, 1); }
    const n = p[0] || u.remote, b = p[1] || u?.name || r.branch, far = fetchFrom(g, n, { ...f, only: p[1], prune: f.prune || g.cfg('fetch.prune') === 'true' }), id = far.refs['refs/heads/' + b];
    if (!id) throw new Fail(`Your configuration specifies to merge with the ref 'refs/heads/${b}'\nfrom the remote, but no such ref was fetched.`, 1);
    r.fetched = id;
    if (r.tip && !r.isAncestor(id, r.tip) && !r.isAncestor(r.tip, id)) {
      if (!said) throw new Fail(`hint: You have divergent branches and need to specify how to reconcile them.\nhint: You can do so by running one of the following commands sometime before\nhint: your next pull:\nhint:\nhint:   git config pull.rebase false  # merge\nhint:   git config pull.rebase true   # rebase\nhint:   git config pull.ff only       # fast-forward only\nhint:\nhint: You can replace "git config" with "git config --global" to set a default\nhint: preference for all repositories. You can also pass --rebase, --no-rebase,\nhint: or --ff-only on the command line to override the configured default per\nhint: invocation.\nfatal: Need to specify how to reconcile divergent branches.`, 128);
      if (f['ff-only'] || g.cfg('pull.ff') === 'only' && !f.rebase && !f['no-rebase']) throw new Fail("hint: Diverging branches can't be fast-forwarded, you need to either:\nhint:\nhint: \tgit merge --no-ff\nhint:\nhint: or:\nhint:\nhint: \tgit rebase\nhint:\nhint: Disable this message with \"git config set advice.diverging false\"\nfatal: Not possible to fast-forward, aborting.", 128);
      if (wantRebase) return rebase(g, [id, ...(f.autostash ? ['--autostash'] : [])]);
    }
    if (wantRebase && r.isAncestor(id, r.tip)) { g.out(id === r.tip ? 'Already up to date.\n' : `Current branch ${r.branch} is up to date.\n`); return; }
    const url = needRemote(g, n).replace(/\.git$/, '');
    if (f.quiet) g.out = s => { if (/CONFLICT|failed/.test(s)) g.x.out(s); };
    return g.merge(id, id, `Merge branch '${b}' of ${url}${r.branch === b || PLAIN_TARGET.includes(r.branch) ? '' : ` into ${r.branch}`}`, { ...f, how: 'pull' + (a.length ? ' ' + a.join(' ') : ''), 'ff-only': false });
  },
  push(g, a) {
    const { f, a: p } = flags(a, 'u,set-upstream f,force force-with-lease? tags d,delete branches,all q,quiet n,dry-run follow-tags no-verify v,verbose'), r = g.r, u = g.upstream(), H = 'refs/heads/', T = 'refs/tags/';
    const n = p[0] || (r.branch && g.cfg(`branch.${r.branch}.remote`)) || (remotes(g).length === 1 ? remotes(g)[0] : 'origin');
    if (!p.length && !remotes(g).length) die('No configured push destination.\nEither specify the URL from the command-line or configure a remote repository using\n\n    git remote add <name> <url>\n\nand then push using the remote name\n\n    git push <name>\n');
    const url = needRemote(g, n), jobs = []; // {src id or null, dst ref, label, force}
    const full = s => s.startsWith('refs/') ? s : r.refs[T + s] && !r.refs[H + s] ? T + s : H + s;
    if (f.delete) { if (p.length < 2) die("--delete doesn't make sense without any refs"); for (const s of p.slice(1)) jobs.push({ id: null, dst: s }); }
    else if (p.length > 1) for (let s of p.slice(1)) {
      const force = s[0] === '+';
      if (force) s = s.slice(1);
      const [from, to] = s.split(':'), src = from === 'HEAD' ? r.branch || 'HEAD' : from;
      if (from === '') { jobs.push({ id: null, dst: to }); continue; }
      const id = r.refs[full(src)] || g.find(src, true);
      if (!id) throw new Fail(`error: src refspec ${from} does not match any\nerror: failed to push some refs to '${url}'`, 1);
      jobs.push({ id, dst: to ? full(r.refs[T + to] ? T + to : to) : full(src), src, force });
    }
    else if (f.all) for (const k of Object.keys(r.refs).filter(k => k.startsWith(H))) jobs.push({ id: r.refs[k], dst: k, src: k.slice(11) });
    else if (!f.tags) {
      if (!r.branch) throw new Fail(`fatal: You are not currently on a branch.\nTo push the history leading to the current (detached HEAD)\nstate now, use\n\n    git push ${n} HEAD:<name-of-remote-branch>\n`, 128);
      if (!r.tip) throw new Fail(`error: src refspec ${r.branch} does not match any\nerror: failed to push some refs to '${url}'`, 1);
      if (!u && !f['set-upstream'] && g.cfg('push.autoSetupRemote') !== 'true' && g.cfg('push.default') !== 'current') throw new Fail(`fatal: The current branch ${r.branch} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream ${n} ${r.branch}\n\nTo have this happen automatically for branches without a tracking\nupstream, see 'push.autoSetupRemote' in 'git help config'.\n`, 128);
      if (u && u.name !== r.branch && !f['set-upstream']) throw new Fail(`fatal: The upstream branch of your current branch does not match\nthe name of your current branch.  To push to the upstream branch\non the remote, use\n\n    git push ${n} HEAD:${u.name}\n\nTo push to the branch of the same name on the remote, use\n\n    git push ${n} HEAD\n`, 128);
      if (!u && g.cfg('push.autoSetupRemote') === 'true') f['set-upstream'] = true;
      jobs.push({ id: r.tip, dst: H + r.branch, src: r.branch });
    }
    if (f.tags || f['follow-tags']) for (const k of Object.keys(r.refs).filter(k => k.startsWith(T) && (f.tags || r.tagInfo[k.slice(10)]))) jobs.push({ id: r.refs[k], dst: k, src: k.slice(10) });
    const far = farRepo(g, url);
    if (!canPush(g.sh, far)) throw new Fail(`remote: Permission to ${far.full}.git denied to ${me(g.sh)}.\nfatal: unable to access '${url}': The requested URL returned error: 403`, 128);
    const rows = [], extra = [];
    let bad = null;
    const say = k => k.replace(/^refs\/(heads|tags)\//, '');
    for (const j of jobs) {
      if (j.id === null) {
        const k = [full(j.dst), H + j.dst, T + j.dst].find(k => far.refs[k]);
        if (!k) { g.err(`error: unable to delete '${j.dst}': remote ref does not exist\n`); bad ||= 'none'; continue; }
        if (k === H + far.head.ref && far.full) { rows.push(` ! [remote rejected] ${say(k)} (refusing to delete the current branch: ${k})\n`); bad ||= 'none'; continue; }
        if (!f['dry-run']) { far.setRef(k, null); r.setRef(`refs/remotes/${n}/${say(k)}`, null); }
        rows.push(` - ${'[deleted]'.padEnd(17)} ${say(k)}\n`);
        continue;
      }
      const old = far.refs[j.dst], tag = j.dst.startsWith(T), arrow = `${j.src} -> ${say(j.dst)}`, mine = r.refs[`refs/remotes/${n}/${say(j.dst)}`];
      const done = () => { if (f['dry-run']) return; far.copyFrom(r, [j.id]); far.setRef(j.dst, j.id, 'push'); if (tag && r.tagInfo[say(j.dst)]) far.tagInfo[say(j.dst)] = r.tagInfo[say(j.dst)]; if (!tag && remoteUrl(g, n)) r.setRef(`refs/remotes/${n}/${say(j.dst)}`, j.id, 'update by push'); if (r.refs[`refs/remotes/${n}/HEAD`] && say(j.dst) === r.remoteHead) r.refs[`refs/remotes/${n}/HEAD`] = j.id; };
      if (old === j.id) { if (!tag && remoteUrl(g, n)) r.refs[`refs/remotes/${n}/${say(j.dst)}`] = j.id; continue; }
      if (far.protect && !tag && say(j.dst) === far.head.ref && old && me(g.sh) === 'penguin') { rows.push(` ! [remote rejected] ${arrow} (protected branch hook declined)\n`); extra.push(`remote: error: GH006: Protected branch update failed for ${j.dst}.\nremote: error: Changes must be made through a pull request.\n`); bad ||= 'none'; continue; }
      if (!old) { done(); rows.push(` * ${(tag ? '[new tag]' : '[new branch]').padEnd(17)} ${arrow}\n`); if (far.full && !tag && Object.keys(far.refs).filter(k => k.startsWith(H)).length > 1) extra.push(`remote: \nremote: Create a pull request for '${say(j.dst)}' on GitHub by visiting:\nremote:      ${HUB_URL}${far.full}/pull/new/${say(j.dst)}\nremote: \n`); continue; }
      if (tag && !f.force && !j.force) { rows.push(` ! ${'[rejected]'.padEnd(17)} ${arrow} (already exists)\n`); bad ||= 'tag'; continue; }
      const known = r.o.has(old), ff = known && r.isAncestor(old, j.id);
      if (!ff && f['force-with-lease'] && !f.force && mine !== old) { rows.push(` ! ${'[rejected]'.padEnd(17)} ${arrow} (stale info)\n`); bad ||= 'none'; continue; }
      if (!ff && !f.force && !j.force && !f['force-with-lease']) { rows.push(` ! ${'[rejected]'.padEnd(17)} ${arrow} (${known ? 'non-fast-forward' : 'fetch first'})\n`); bad = known ? j.src === r.branch ? 'behind' : 'other' : 'first'; continue; }
      done();
      rows.push(ff ? `   ${short(old)}..${short(j.id)}  ${arrow}\n` : ` + ${short(old)}...${short(j.id)} ${arrow} (forced update)\n`);
    }
    if (extra.length) g.err(extra.join(''));
    if (rows.length && !f.quiet) g.err(`To ${url}\n${rows.join('')}`);
    if (!rows.length && !bad) g.err('Everything up-to-date\n');
    if (bad) g.err(`error: failed to push some refs to '${url}'\n${{
      first: "hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. This is usually caused by another repository pushing to\nhint: the same ref. If you want to integrate the remote changes, use\nhint: 'git pull' before pushing again.\nhint: See the 'Note about fast-forwards' in 'git push --help' for details.\n",
      behind: "hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. If you want to integrate the remote changes,\nhint: use 'git pull' before pushing again.\nhint: See the 'Note about fast-forwards' in 'git push --help' for details.\n",
      other: "hint: Updates were rejected because a pushed branch tip is behind its remote\nhint: counterpart. If you want to integrate the remote changes, use 'git pull'\nhint: before pushing again.\nhint: See the 'Note about fast-forwards' in 'git push --help' for details.\n",
      tag: 'hint: Updates were rejected because the tag already exists in the remote.\n' }[bad] || ''}`);
    if (f['set-upstream'] && !f['dry-run']) for (const j of jobs) if (j.id && j.dst.startsWith(H) && far.refs[j.dst] === j.id && remoteUrl(g, n)) track(g, j.src, `${n}/${say(j.dst)}`, f.quiet);
    if (far.full) syncPrs(far);
    return bad ? 1 : 0;
  },
  'ls-remote'(g, a) { const { f, a: p } = flags(a, 'heads,branches tags'), n = p[0] || 'origin', far = farRepo(g, g.r ? needRemote(g, n) : n); g.out((f.branches || f.tags ? '' : `${far.tip}\tHEAD\n`) + Object.keys(far.refs).sort(cmp).filter(k => !f.branches && !f.tags || f.branches && k.startsWith('refs/heads/') || f.tags && k.startsWith('refs/tags/')).map(k => `${far.refs[k]}\t${k}\n`).join('')); },
});

// ---------- pull requests ----------
function prHead(sh, repo, pr) { const from = pr.from === repo.full ? repo : sh.hub.repos[pr.from]; return from?.refs['refs/heads/' + pr.head] || pr.last; }
function syncPrs(repo) { for (const p of repo.prs) if (p.state === 'OPEN' && p.from === repo.full) { const id = repo.refs['refs/heads/' + p.head]; if (id) p.last = id; else p.state = 'CLOSED'; } }
function prCommits(sh, repo, pr) { const src = pr.from === repo.full ? repo : sh.hub.repos[pr.from]; if (src && src !== repo) repo.copyFrom(src, [prHead(sh, repo, pr)]); const h = prHead(sh, repo, pr), b = repo.refs['refs/heads/' + pr.base]; return { h, b, mb: repo.base(h, b), list: repo.walk([h], { not: [b] }) }; }
function hubMerge(sh, repo, pr, how, who, t) {
  const { h, b, mb, list } = prCommits(sh, repo, pr), res = mergeTrees(repo.tree(mb), repo.tree(b), repo.tree(h), 'base', 'head'), sig = { an: who.n, ae: who.e, at: t, cn: 'GitHub', ce: 'noreply@github.com', ct: t };
  if (res.un.size) return null;
  let id = b;
  if (how === 'merge') id = repo.add({ ...sig, tree: res.files, parents: [b, h], msg: `Merge pull request #${pr.n} from ${pr.from.split('/')[0]}/${pr.head}\n\n${pr.title}` });
  else if (how === 'squash') id = repo.add({ ...sig, tree: res.files, parents: [b], msg: `${pr.title} (#${pr.n})` });
  else for (const c of [...list].reverse().filter(c => c.parents.length < 2)) { const m = mergeTrees(repo.tree(c.parents[0]), repo.tree(id), c.tree, 'a', 'b'); if (m.un.size) return null; id = repo.add({ ...sig, an: c.an, ae: c.ae, at: c.at, tree: m.files, parents: [id], msg: c.msg }); }
  repo.setRef('refs/heads/' + pr.base, id, 'merge');
  Object.assign(pr, { state: 'MERGED', last: h, merged: id });
  return id;
}

const GH = {
  auth(c, a) { if (a[0] === 'status') c.out(`github.com\n  ✓ Logged in to github.com account ${me(c.sh)} (keyring)\n  - Active account: true\n  - Git operations protocol: https\n`); else if (a[0] === 'login') c.out(`✓ Logged in as ${me(c.sh)}\n(In real life this opens your browser to sign in.)\n`); else c.usage('gh auth status | login'); },
  repo(c, [sub, ...a]) {
    const { sh, g } = c, H = sh.hub.repos;
    if (sub === 'create') {
      const { f, a: p } = c.flags(a, 'public private internal clone source=,s d,description= remote= push add-readme'), here = f.source ? g.open() : null, name = p[0] || here && base(g.top);
      if (!name) c.usage('gh repo create NAME --public [--source=. --push] [--clone]');
      if (!f.public && !f.private && !f.internal) throw new Fail('`--public`, `--private`, or `--internal` required when not running interactively', 1);
      const full = name.includes('/') ? name : `${me(sh)}/${name}`;
      if (H[full]) throw new Fail(`GraphQL: Name already exists on this account (createRepository)`, 1);
      const r = hubMake(sh, full, { desc: f.description || '', private: !!f.private });
      if (f['add-readme']) { const { n, e } = c.who(), id = r.add({ tree: new Map([['README.md', `# ${base(full)}\n`]]), parents: [], an: n, ae: e, at: c.now, cn: n, ce: e, ct: c.now, msg: 'Initial commit' }); r.setRef('refs/heads/main', id, 'create'); }
      c.out(`✓ Created repository ${full} on github.com\n  ${HUB_URL}${full}\n`);
      if (here) { const n = f.remote || 'origin'; c.git(['remote', 'add', n, `${HUB_URL}${full}.git`]); c.out(`✓ Added remote ${HUB_URL}${full}.git\n`); if (f.push) { r.head = { ref: g.r.branch }; const code = c.git(['push', '-u', n, 'HEAD']); if (!code) c.out(`✓ Pushed commits to ${HUB_URL}${full}.git\n`); return code; } }
      if (f.clone) return c.git(['clone', `${HUB_URL}${full}.git`]);
      return;
    }
    if (sub === 'clone') { const full = a[0]?.includes('/') ? hubKey(a[0]) || a[0] : `${me(sh)}/${a[0]}`, code = c.git(['clone', `${HUB_URL}${full}.git`, ...a.slice(1)]); const up = H[full]?.fork; if (!code && up) { const cwd = sh.cwd; sh.cwd = sh.abs(a[1] || base(full)); c.git(['remote', 'add', 'upstream', `${HUB_URL}${up}.git`]); c.git(['fetch', '-q', 'upstream']); sh.cwd = cwd; } return code; }
    if (sub === 'fork') {
      const { f, a: p } = c.flags(a, 'clone remote'), src = c.repo(p[0]), full = `${me(sh)}/${base(src.full)}`;
      if (H[full]) c.err(`${full} already exists\n`);
      else { const r = hubMake(sh, full, { fork: src.full, desc: src.desc }); r.copyFrom(src, Object.values(src.refs)); Object.assign(r.refs, src.refs); Object.assign(r.tagInfo, src.tagInfo); r.head = { ...src.head }; c.out(`✓ Created fork ${full}\n`); }
      if (f.clone) return GH.repo(c, ['clone', full]);
      if (f.remote || !p[0]) { c.git(['remote', 'rename', 'origin', 'upstream']); c.git(['remote', 'add', 'origin', `${HUB_URL}${full}.git`]); c.out('✓ Added remote origin\n'); }
      return;
    }
    if (sub === 'list') { const w = a[0] && a[0][0] !== '-' ? a[0] : me(sh), l = Object.values(H).filter(r => r.full.startsWith(w + '/')); return void c.out(`\nShowing ${l.length} of ${plural(l.length, 'repositor').replace(/repositors?/, l.length === 1 ? 'repository' : 'repositories')} in @${w}\n\n` + l.map(r => `${r.full.padEnd(24)}  ${r.desc.padEnd(30)}  ${r.private ? 'private' : 'public'}${r.fork ? ', fork' : ''}\n`).join('')); }
    if (sub === 'view') { const { f, a: p } = c.flags(a, 'web,w b,branch= json='), r = c.repo(p[0]); if (f.web) return void c.out(`Opening ${HUB_URL}${r.full} in your browser.\n`); return void c.out(`${r.full}\n${r.desc || 'No description provided'}\n\n${r.tree().get('README.md') || 'This repository does not have a README'}\n\nView this repository on GitHub: ${HUB_URL}${r.full}\n`); }
    if (sub === 'sync') { const { f, a: p } = c.flags(a, 'b,branch= source= force'), r = c.repo(p[0]), up = H[r.fork], b = f.branch || r.head.ref; if (!up) throw new Fail('can\'t determine source repository for this repository: it is not a fork', 1); const id = up.refs['refs/heads/' + b]; r.copyFrom(up, [id]); if (!r.isAncestor(r.refs['refs/heads/' + b], id) && !f.force) throw new Fail("can't sync because there are diverging changes; use `--force` to overwrite the destination branch", 1); r.refs['refs/heads/' + b] = id; c.out(`✓ Synced the "${r.full}:${b}" branch from "${up.full}:${b}"\n`); return; }
    if (sub === 'delete') { const { a: p } = c.flags(a, 'yes confirm'), r = c.repo(p[0]); if (r.full.split('/')[0] !== me(sh)) throw new Fail('HTTP 403: Must have admin rights to Repository.', 1); if (!a.includes('--yes')) throw new Fail('--yes required when not running interactively', 1); delete H[r.full]; c.out(`✓ Deleted repository ${r.full}\n`); return; }
    if (sub === 'edit') { const { f, a: p } = c.flags(a, 'd,description= default-branch= visibility='), r = c.repo(p[0]); if (f.description !== undefined) r.desc = f.description; if (f['default-branch']) r.head = { ref: f['default-branch'] }; if (f.visibility) r.private = f.visibility === 'private'; c.out(`✓ Edited repository ${r.full}\n`); return; }
    c.usage('gh repo create | clone | fork | list | view | sync | edit | delete');
  },
  issue(c, [sub, ...a]) {
    const { f, a: p } = c.flags(a, 't,title= b,body= l,label= a,assignee= s,state= R,repo= c,comment= r,reason= comments w,web L,limit='), r = c.repo(f.repo), one = () => r.issues.find(i => i.n === +String(p[0]).replace('#', '')) || (() => { throw new Fail(`GraphQL: Could not resolve to an issue or pull request with the number of ${p[0]}. (repository.issue)`, 1); })();
    if (sub === 'create') { if (!f.title) throw new Fail('must provide `--title` and `--body` when not running interactively', 1); const i = { n: ++r.count, title: f.title, body: f.body || '', state: 'OPEN', who: me(c.sh), labels: f.label ? f.label.split(',') : [], to: f.assignee?.replace('@me', me(c.sh)) || '', talk: [] }; r.issues.push(i); return void c.out(`Creating issue in ${r.full}\n\n${HUB_URL}${r.full}/issues/${i.n}\n`); }
    if (sub === 'list') { const s = (f.state || 'open').toUpperCase(), l = r.issues.filter(i => (s === 'ALL' || i.state === s) && (!f.label || i.labels.includes(f.label)) && (!f.assignee || i.to === f.assignee.replace('@me', me(c.sh)))).reverse(); return void c.out(l.length ? `\nShowing ${l.length} of ${plural(l.length, `${s === 'ALL' ? '' : s.toLowerCase() + ' '}issue`)} in ${r.full}\n\nID  TITLE\n${l.map(i => `#${String(i.n).padEnd(2)} ${i.title}${i.labels.length ? `  (${i.labels.join(', ')})` : ''}${s !== 'OPEN' ? `  ${i.state}` : ''}\n`).join('')}` : `no ${s === 'ALL' ? '' : s.toLowerCase() + ' '}issues match your search in ${r.full}\n`); }
    if (sub === 'view') { const i = one(); return void c.out(`${i.title} ${r.full}#${i.n}\n${i.state[0] + i.state.slice(1).toLowerCase()} • ${i.who} opened this issue • ${plural(i.talk.length, 'comment')}\n${i.labels.length ? `Labels: ${i.labels.join(', ')}\n` : ''}${i.to ? `Assignees: ${i.to}\n` : ''}\n  ${i.body || 'No description provided'}\n\n${i.talk.map(t => `${t[0]}: ${t[1]}\n`).join('')}`); }
    if (sub === 'close' || sub === 'reopen') { const i = one(); if (f.comment) i.talk.push([me(c.sh), f.comment]); i.state = sub === 'close' ? 'CLOSED' : 'OPEN'; return void c.out(`✓ ${sub === 'close' ? 'Closed' : 'Reopened'} issue ${r.full}#${i.n} (${i.title})\n`); }
    if (sub === 'comment') { const i = one(); i.talk.push([me(c.sh), f.body || '']); return void c.out(`${HUB_URL}${r.full}/issues/${i.n}#issuecomment-${1000 + i.talk.length}\n`); }
    if (sub === 'edit') { const i = one(); if (f.title) i.title = f.title; if (f.body) i.body = f.body; return void c.out(`${HUB_URL}${r.full}/issues/${i.n}\n`); }
    if (sub === 'develop') { const i = one(), b = `${i.n}-${i.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`; r.setRef('refs/heads/' + b, r.tip, 'branch'); return void c.out(`github.com/${r.full}/tree/${b}\n`); }
    c.usage('gh issue create | list | view | close | reopen | comment | edit');
  },
  pr(c, [sub, ...a]) {
    const { sh, g } = c, { f, a: p } = c.flags(a, 't,title= b,body= B,base= H,head= d,draft fill s,state= R,repo= m,merge squash r,rebase delete-branch approve request-changes c,comment w,web name-only comments merged a,assignee= L,limit= l,label= reviewer=');
    g.open(false);
    const r = c.repo(f.repo, true), own = r.home0 || r, cur = g.r?.branch, one = () => { const n = p[0] ?? cur, q = r.prs.find(q => String(q.n) === String(n).replace('#', '')) || [...r.prs].reverse().find(q => q.head === n); if (!q) throw new Fail(p[0] ? `GraphQL: Could not resolve to a PullRequest with the number of ${p[0]}. (repository.pullRequest)` : `no pull requests found for branch "${cur}"`, 1); return q; };
    if (sub === 'create') {
      const [ho, hb] = f.head?.includes(':') ? f.head.split(':') : [null, f.head || cur], from = ho ? `${ho}/${base(r.full)}` : c.origin()?.full || r.full, src = sh.hub.repos[from], b = f.base || r.head.ref;
      if (!g.r && !f.head) throw new Fail('could not determine the current branch: not on any branch', 1);
      if (hb === b && from === r.full) throw new Fail(`head branch "${hb}" is the same as base branch "${b}", cannot create a pull request`, 1);
      if (!src?.refs['refs/heads/' + hb]) throw new Fail(`must first push the current branch to a remote, or use the --head flag\n(run: git push -u origin ${hb})`, 1);
      const open = r.prs.find(q => q.state === 'OPEN' && q.head === hb && q.from === from);
      if (open) throw new Fail(`a pull request for branch "${hb}" into branch "${b}" already exists:\n${HUB_URL}${r.full}/pull/${open.n}`, 1);
      const pr = { head: hb, base: b, from, state: 'OPEN', who: me(sh), draft: !!f.draft, body: f.body || '', reviews: [], last: src.refs['refs/heads/' + hb] }, list = prCommits(sh, r, pr).list;
      if (!list.length) throw new Fail(`GraphQL: No commits between ${b} and ${hb} (createPullRequest)`, 1);
      if (!f.title && !f.fill) throw new Fail('must provide `--title` and `--body` (or `--fill` or `fill-first` or `--fillverbose`) when not running interactively', 1);
      pr.title = f.title || (list.length === 1 ? subject(list[0]) : hb);
      pr.n = ++r.count;
      r.prs.push(pr);
      return void c.out(`\nCreating ${f.draft ? 'draft ' : ''}pull request for ${from === r.full ? hb : `${from.split('/')[0]}:${hb}`} into ${b} in ${r.full}\n\n${HUB_URL}${r.full}/pull/${pr.n}\n`);
    }
    if (sub === 'list') { const s = (f.state || 'open').toUpperCase(), l = r.prs.filter(q => s === 'ALL' || q.state === s).reverse(); return void c.out(l.length ? `\nShowing ${l.length} of ${plural(l.length, `${s === 'ALL' ? '' : s.toLowerCase() + ' '}pull request`)} in ${r.full}\n\nID  TITLE                           BRANCH\n${l.map(q => `#${String(q.n).padEnd(2)} ${q.title.padEnd(30)}  ${q.from === r.full ? '' : q.from.split('/')[0] + ':'}${q.head}${s !== 'OPEN' ? `  ${q.state}` : ''}\n`).join('')}` : `no ${s === 'ALL' ? '' : s.toLowerCase() + ' '}pull requests match your search in ${r.full}\n`); }
    if (sub === 'status') { const l = r.prs.filter(q => q.state === 'OPEN'); return void c.out(`\nRelevant pull requests in ${r.full}\n\nCurrent branch\n${l.filter(q => q.head === cur).map(q => `  #${q.n}  ${q.title} [${q.head}]\n`).join('') || `  There is no pull request associated with [${cur}]\n`}\nCreated by you\n${l.filter(q => q.who === me(sh)).map(q => `  #${q.n}  ${q.title} [${q.head}]\n`).join('') || '  You have no open pull requests\n'}`); }
    if (sub === 'view') { const q = one(), { list } = prCommits(sh, r, q); if (f.web) return void c.out(`Opening ${HUB_URL}${r.full}/pull/${q.n} in your browser.\n`); return void c.out(`${q.title} ${r.full}#${q.n}\n${q.draft ? 'Draft' : q.state[0] + q.state.slice(1).toLowerCase()} • ${q.who} wants to merge ${q.state === 'OPEN' ? plural(list.length, 'commit') : 'commits'} into ${q.base} from ${q.head}\n${q.reviews.map(v => `Reviewer ${v[0]}: ${v[1]}${v[2] ? ` "${v[2]}"` : ''}\n`).join('')}\n  ${q.body || 'No description provided'}\n\nView this pull request on GitHub: ${HUB_URL}${r.full}/pull/${q.n}\n`); }
    if (sub === 'diff') { const q = one(), { h, mb } = prCommits(sh, r, q), d = changes(r.tree(mb), r.tree(h)); return void c.out(f['name-only'] ? d.map(e => e.p + '\n').join('') : d.map(patch).join('')); }
    if (sub === 'checkout') { const q = one(), b = q.head; g.open(); r.copyFrom(sh.hub.repos[q.from] || r, [q.last]); prCommits(sh, r, q); g.r.copyFrom(r, [prHead(sh, r, q)]); if (q.from === own.full || q.from === c.origin()?.full) { c.git(['fetch', '-q', 'origin']); return c.git(['switch', b]); } g.r.setRef('refs/heads/' + b, prHead(sh, r, q), 'gh pr checkout'); return c.git(['switch', b]); }
    if (sub === 'review') { const q = one(), k = f.approve ? 'APPROVED' : f['request-changes'] ? 'CHANGES REQUESTED' : f.comment ? 'COMMENTED' : null; if (!k) throw new Fail('--approve, --request-changes, or --comment required when not running interactively', 1); if (k !== 'APPROVED' && !f.body) throw new Fail(`body cannot be blank for ${k === 'COMMENTED' ? 'comment' : 'request-changes'} review`, 1); if (q.who === me(sh) && k !== 'COMMENTED') throw new Fail(`failed to create review: GraphQL: Can not ${k === 'APPROVED' ? 'approve' : 'request changes on'} your own pull request (addPullRequestReview)`, 1); q.reviews.push([me(sh), k, f.body || '']); return void c.out(`${{ APPROVED: '✓ Approved', 'CHANGES REQUESTED': '+ Requested changes to', COMMENTED: '- Reviewed' }[k]} pull request ${r.full}#${q.n}\n`); }
    if (sub === 'comment') { const q = one(); q.reviews.push([me(sh), 'COMMENTED', f.body || '']); return void c.out(`${HUB_URL}${r.full}/pull/${q.n}#issuecomment-${2000 + q.reviews.length}\n`); }
    if (sub === 'ready') { const q = one(); q.draft = false; return void c.out(`✓ Pull request ${r.full}#${q.n} is marked as "ready for review"\n`); }
    if (sub === 'edit') { const q = one(); if (f.title) q.title = f.title; if (f.body) q.body = f.body; if (f.base) q.base = f.base; return void c.out(`${HUB_URL}${r.full}/pull/${q.n}\n`); }
    if (sub === 'close' || sub === 'reopen') { const q = one(); if (q.state === 'MERGED') throw new Fail(`Pull request ${r.full}#${q.n} (${q.title}) can't be ${sub === 'close' ? 'closed' : 'reopened'} because it was already merged`, 1); q.state = sub === 'close' ? 'CLOSED' : 'OPEN'; if (sub === 'close' && f['delete-branch']) r.setRef('refs/heads/' + q.head, null); return void c.out(`✓ ${sub === 'close' ? 'Closed' : 'Reopened'} pull request ${r.full}#${q.n} (${q.title})\n`); }
    if (sub === 'merge') {
      const q = one(), how = f.squash ? 'squash' : f.rebase ? 'rebase' : f.merge ? 'merge' : null;
      if (q.state !== 'OPEN') throw new Fail(`Pull request ${r.full}#${q.n} was already ${q.state.toLowerCase()}`, 1);
      if (!how) throw new Fail('--merge, --rebase, or --squash required when not running interactively', 1);
      if (!canPush(sh, r)) throw new Fail(`GraphQL: ${me(sh)} does not have the correct permissions to execute \`MergePullRequest\` (mergePullRequest)`, 1);
      if (q.draft) throw new Fail(`X Pull request ${r.full}#${q.n} is not mergeable: still a draft. Run gh pr ready first`, 1);
      if (!hubMerge(sh, r, q, how, c.who(), c.now)) throw new Fail(`X Pull request ${r.full}#${q.n} is not mergeable: the merge commit cannot be cleanly created.\nTo have the pull request merged after all the requirements have been met, bring ${q.base} into ${q.head}, fix the conflict and push.`, 1);
      c.out(`✓ ${{ merge: 'Merged', squash: 'Squashed and merged', rebase: 'Rebased and merged' }[how]} pull request ${r.full}#${q.n} (${q.title})\n`);
      if (f['delete-branch'] && q.from === r.full) {
        if (g.r?.refs['refs/heads/' + q.head]) { if (g.r.branch === q.head) { const code = c.git(['switch', '-q', q.base]); if (code) return code; c.git(['pull', '-q', '--ff-only']); } c.git(['branch', '-q', '-D', q.head], true); c.out(`✓ Deleted local branch ${q.head}${g.r.branch === q.base ? ` and switched to branch ${q.base}` : ''}\n`); }
        r.setRef('refs/heads/' + q.head, null);
        if (g.r) g.r.setRef(`refs/remotes/origin/${q.head}`, null);
        c.out(`✓ Deleted remote branch ${q.head}\n`);
      }
      return;
    }
    c.usage('gh pr create | list | status | view | diff | checkout | review | comment | ready | merge | close');
  },
  release(c, [sub, ...a]) {
    const { f, a: p } = c.flags(a, 't,title= n,notes= generate-notes target= d,draft p,prerelease R,repo= yes cleanup-tag latest'), r = c.repo(f.repo), T = 'refs/tags/' + p[0];
    if (sub === 'create') { if (!p[0]) c.usage('gh release create TAG --title TITLE --notes TEXT'); if (f.notes === undefined && !f['generate-notes']) throw new Fail('`--notes`, `--notes-file`, or `--generate-notes` required when not running interactively', 1); if (r.releases.some(x => x.tag === p[0])) throw new Fail(`HTTP 422: Validation Failed\nRelease.tag_name already exists`, 1); if (!r.refs[T] && c.g.open(false).r?.refs[T]) throw new Fail(`tag ${p[0]} exists locally but has not been pushed to ${r.full}, please push it before continuing or specify the \`--target\` flag to create a new tag`, 1); r.refs[T] ||= f.target ? r.refs['refs/heads/' + f.target] : r.tip; r.releases.push({ tag: p[0], title: f.title || p[0], notes: f.notes || 'Generated from pull requests', draft: !!f.draft, pre: !!f.prerelease }); return void c.out(`${HUB_URL}${r.full}/releases/tag/${p[0]}\n`); }
    if (sub === 'list') return void c.out(r.releases.length ? 'TITLE                 TYPE         TAG NAME\n' + [...r.releases].reverse().map((x, i) => `${x.title.padEnd(20)}  ${(x.draft ? 'Draft' : x.pre ? 'Pre-release' : i ? '' : 'Latest').padEnd(11)}  ${x.tag}\n`).join('') : 'no releases found\n');
    const x = r.releases.find(q => q.tag === p[0]) || (p[0] ? null : r.releases[r.releases.length - 1]);
    if (['view', 'delete', 'edit'].includes(sub) && !x) throw new Fail('release not found', 1);
    if (sub === 'view') return void c.out(`${x.title}\n${x.tag}\n\n  ${x.notes}\n\nView on GitHub: ${HUB_URL}${r.full}/releases/tag/${x.tag}\n`);
    if (sub === 'edit') { if (f.title) x.title = f.title; if (f.notes) x.notes = f.notes; return void c.out(`${HUB_URL}${r.full}/releases/tag/${x.tag}\n`); }
    if (sub === 'delete') { r.releases.splice(r.releases.indexOf(x), 1); if (f['cleanup-tag']) delete r.refs[T]; return void c.out(`✓ Deleted release ${x.tag}\n`); }
    c.usage('gh release create | list | view | edit | delete');
  },
  browse(c) { c.out(`Opening ${HUB_URL}${c.repo().full} in your browser.\n`); },
};
CMDS.gh = (a, x) => {
  const sh = x.sh, g = new Git(x), [name, ...rest] = a;
  sh.gitClock ||= { t: START };
  sh.gitClock.t += TICK;
  const c = { sh, g, out: s => x.out(s), err: s => x.err(s), get now() { return sh.gitClock.t; },
    who: () => g.open(false).who(), usage: s => { throw new Fail('Usage:  ' + s, 1); },
    flags: (l, spec) => { try { return flags(l, spec.replace(/(\w+)=,(\w)/g, '$2,$1=')); } catch (e) { throw new Fail(e.message.replace(/^error: unknown (option|switch) `(.*)'$/, (m, k, n) => `unknown flag: ${n.length > 1 ? '--' : '-'}${n}`), 1); } },
    git: (l, quiet) => CMDS.git(l, quiet ? { ...x, out() {}, err() {} } : x),
    origin: () => { g.open(false); const u = g.r && remoteUrl(g, 'origin'); return u ? sh.hub.repos[hubKey(u)] : null; },
    repo(n, base1) {
      if (n) { const r = sh.hub.repos[hubKey(n) || (n.includes('/') ? n : `${me(sh)}/${n}`)]; if (!r) throw new Fail(`GraphQL: Could not resolve to a Repository with the name '${n}'. (repository)`, 1); return r; }
      g.open();
      const up = base1 && remoteUrl(g, 'upstream'), r = up ? sh.hub.repos[hubKey(up)] : c.origin();
      if (!r) throw new Fail(remotes(g).length ? 'none of the git remotes configured for this repository point to a known GitHub host' : 'no git remotes found', 1);
      return r;
    } };
  try {
    if (!name || name === 'help' || name === '--help') { x.out(`Work seamlessly with GitHub from the command line.\n\nUSAGE\n  gh <command> <subcommand> [flags]\n\nCOMMANDS YOU CAN PRACTICE HERE\n${Object.keys(GH).map(n => `  ${(n + ':').padEnd(12)}${MAN['gh ' + n]?.[0] || ''}\n`).join('')}\nType "man gh pr" (or issue, repo, release) for examples.\n`); return 0; }
    if (name === '--version' || name === 'version') { x.out('gh version 2.83.0\n'); return 0; }
    if (!Object.hasOwn(GH, name)) throw new Fail(`unknown command "${name}" for "gh"${near(name, Object.keys(GH)) ? `\n\nDid you mean this?\n\t${near(name, Object.keys(GH))}` : ''}`, 1);
    if (rest.includes('--help') || rest.includes('-h')) return CMDS.man(['gh ' + name], x);
    return GH[name](c, rest) ?? 0;
  } catch (e) { if (!(e instanceof Fail)) throw e; x.err(e.message.replace(/\n?$/, '\n')); return e.code; }
};

// ---------- simulated teammates ----------
// Each has a computer of their own that shares this GitHub and this clock.
function teammate(sh, name) {
  sh.mates ||= {};
  if (!sh.mates[name]) {
    const m = new Shell(), full = name[0].toUpperCase() + name.slice(1);
    Object.assign(m, { user: name, hub: sh.hub, gitClock: sh.gitClock });
    m.env.USER = name;
    m.put(HOME + '/.gitconfig', `[user]\n\tname = ${full}\n\temail = ${name}@ice.example\n[init]\n\tdefaultBranch = main\n[pull]\n\trebase = true\n`);
    sh.mates[name] = m;
  }
  return sh.mates[name];
}
// A teammate commits one file on a branch and pushes it. Used by the GitHub panel of the page.
function mateCommit(sh, full, { who = 'pip', branch, file: p, text, msg }) {
  const m = teammate(sh, who), d = full.replace('/', '-'), q = s => `'${String(s).replace(/'/g, "'\\''")}'`, repo = sh.hub.repos[full], b = branch || repo.head.ref, steps = m.get(HOME + '/' + d) ? [] : [`git clone -q ${HUB_URL}${full}.git ${d}`];
  m.cwd = HOME;
  steps.push(`cd ${d} && git fetch -q && git checkout -q -B ${q(b)} ${repo.refs['refs/heads/' + b] ? q('origin/' + b) : ''}`);
  for (const s of steps) { const r = m.run(s); if (r.code) { m.cwd = HOME; return r.err; } }
  if (dirOf(p) !== '.') m.run(`mkdir -p ${q(dirOf(p))}`);
  m.write(p, text.endsWith('\n') || !text ? text : text + '\n');
  const r = m.run(`git add -A && git commit -qm ${q(msg)} && git push -q -u origin ${q(b)}`);
  m.cwd = HOME;
  return r.code ? r.err + r.out : '';
}
