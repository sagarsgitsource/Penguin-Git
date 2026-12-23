// The real git on this machine is the source of truth: run the same script in both and compare every line,
// including the SHA-1 names of commits. Each case starts in an empty folder; the clock moves ten minutes per git command.
const { describe, test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const { Shell, newHub, START } = require('./load')(require('./load').ALL, 'Shell, newHub, START');
const CFG = '[user]\n\tname = Penguin\n\temail = penguin@ice.example\n[init]\n\tdefaultBranch = main\n';
const cases = fs.readFileSync(path.join(__dirname, 'git-cases.txt'), 'utf8').split(/^=== /m).slice(1).map(s => { const i = s.indexOf('\n'); return [s.slice(0, i), s.slice(i + 1).trim().split('\n')]; });
const tidy = s => s.replace(/Rebasing \(\d+\/\d+\)\r/g, '').replace(/\r\x1b\[K/g, '').replace(/\x1b\[K/g, '').replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
// Newer versions of git (seen in 2.56) word a few messages differently. The game uses the words of 2.53.
const older = s => s.replace(/^(status: waiting for .*|[0-9a-f]{40} is the first '\w+' commit|bisect found first '\w+' commit)$/gm, l => l.replace(/'(good|bad)'/g, '$1'))
  .replace(/\n+To push to multiple remotes at once, configure a remote group using\n[^]*?\n +git push <groupname>(?=\n|$)/g, '');

async function real(steps) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-')), home = top + '/home/penguin';
  try {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(home + '/.gitconfig', CFG);
    fs.writeFileSync(top + '/clock', String(START));
    const wrap = `git() { local t=$(($(cat "$TOP/clock") + 600)); echo $t > "$TOP/clock"; GIT_AUTHOR_DATE="$t +0000" GIT_COMMITTER_DATE="$t +0000" command stdbuf -oL git "$@"; }\n`;
    const sh = steps.map(s => `echo '@~@'\n${s}\n`).join('');
    const out = await new Promise(done => execFile('bash', ['-c', `exec 2>&1\numask 022\nmkdir w; cd w\n${wrap}${sh}`], { cwd: home, env: { PATH: process.env.PATH, HOME: home, TOP: top, LC_ALL: 'C', TZ: 'UTC', GIT_EDITOR: 'true', GIT_CONFIG_NOSYSTEM: '1', GIT_MERGE_AUTOEDIT: 'no' }, encoding: 'utf8' }, (e, s) => done(s)));
    return out.split('@~@\n').slice(1).map(s => tidy(older(s.replaceAll(top, ''))));
  } finally { fs.rmSync(top, { recursive: true, force: true }); }
}
function ours(steps) {
  const sh = new Shell({ '.gitconfig': CFG });
  sh.hub = newHub();
  sh.env.GIT_EDITOR = 'true';
  sh.cwd = sh.old = '/home/penguin/w';
  sh.mkdirs(sh.cwd);
  return steps.map(s => { let out = ''; sh.steps = 0; sh.depth = 0; sh.termErr = t => { out += t; }; sh.runList(s, (fd, t) => { out += t; }, false); return tidy(out); });
}
describe('same as real git', { concurrency: Math.max(1, Math.min(4, os.cpus().length - 1)) }, () => { for (const [name, steps] of cases) test(name, async () => {
  const a = ours(steps), b = await real(steps);
  steps.forEach((s, i) => assert.equal(a[i], b[i], `after: ${steps.slice(0, i + 1).join('\n')}`));
}); });
