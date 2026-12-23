const test = require('node:test'), assert = require('node:assert/strict');
const load = require('./load'), { LEVELS, CHAPTERS, AGAIN, MAN, GIT, GH, newShell, runAll, judge, reviewOf } = load(load.ALL, 'LEVELS, CHAPTERS, AGAIN, MAN, GIT, GH, newShell, runAll, judge, reviewOf');

test('level ids are unique and every review belongs to a level', () => {
  const ids = LEVELS.map(l => l.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of Object.keys(AGAIN)) assert.ok(ids.includes(id), id);
});
for (const l of LEVELS) for (const [kind, v] of [['level', l], ...(AGAIN[l.id] ? [['review', reviewOf(l)]] : [])]) test(`${kind} ${l.id}`, () => {
  assert.deepEqual([...newShell(v).setupErrors], [], 'setup must work');
  for (const cmd of [v.sol, ...(v.alt || [])]) {
    const sh = newShell(v), steps = cmd.split('\n');
    let r;
    steps.forEach((s, i) => { // solved at the last step, never before
      r = runAll(sh, v, s);
      const j = judge(v, r, sh);
      if (i < steps.length - 1) assert.ok(!j.ok, `solved too early, after: ${s}`); else assert.ok(j.ok, `${cmd}\n${j.why}\n${r.out}${r.err}`);
    });
  }
  for (const cmd of ['true', 'ls', 'git frobnicate', ...(v.sol === 'git status' || v.id === 'status' ? [] : ['git status'])]) { const sh = newShell(v), r = sh.run(cmd); assert.ok(!judge(v, r, sh).ok, `should not pass: ${cmd}`); }
});
test('every command named by a level has a manual page', () => {
  for (const l of LEVELS) for (const u of l.use) assert.ok(MAN[u.startsWith('gh ') ? u : 'git ' + u], `${l.id}: ${u}`);
  for (const k of Object.keys(MAN)) if (/^(git|gh) /.test(k)) { const [t, n] = k.split(' '); assert.ok((t === 'git' ? GIT : GH)[n], k); }
});
