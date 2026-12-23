// Manual pages for git and gh. name: [summary, usage, [[option, meaning]...], example, what the example does]
Object.assign(MAN, {
  'git init': ['make a new repository', 'git init [DIRECTORY]', [['-b NAME', 'name of the first branch'], ['--bare', 'a repository without files, for a server']], 'git init', 'makes this directory a repository'],
  'git clone': ['copy a repository from somewhere else', 'git clone URL [DIRECTORY]', [['-b NAME', 'start on this branch']], 'git clone https://github.com/penguin/igloo.git', 'makes a directory igloo with the files and the whole history'],
  'git config': ['read and change settings', 'git config [--global] NAME [VALUE]', [['--global', 'for all your repositories'], ['--list', 'show all settings'], ['--unset', 'remove a setting']], 'git config --global user.name "Penguin"', 'sets the name on your commits'],
  'git status': ['what changed, and what is staged', 'git status [-s]', [['-s', 'short form'], ['-b', 'with -s, also show the branch'], ['--ignored', 'list ignored files too']], 'git status', 'shows staged, changed and new files'],
  'git add': ['put changes in the staging area', 'git add FILE...', [['.', 'everything below this directory'], ['-A', 'everything in the repository'], ['-u', 'only files Git already knows'], ['-f', 'also ignored files']], 'git add notes.txt', 'stages notes.txt for the next commit'],
  'git commit': ['save what is staged as a new commit', 'git commit -m MESSAGE', [['-m TEXT', 'the message'], ['-a', 'stage all changed known files first'], ['--amend', 'replace the last commit'], ['--no-edit', 'keep the message'], ['--fixup C', 'mark as a fix for commit C']], 'git commit -m "Add notes"', 'makes a commit with that message'],
  'git log': ['show the history', 'git log [OPTIONS] [RANGE] [FILE]', [['--oneline', 'one line per commit'], ['--graph', 'draw the branches'], ['--all', 'every branch, not only this one'], ['-n 5', 'only the last five'], ['-p', 'with the changes'], ['--stat', 'with changed files'], ['--author=X', 'only commits by X'], ['--grep=X', 'only messages with X'], ['-S TEXT', 'commits that add or remove TEXT'], ['A..B', 'commits in B but not in A']], 'git log --oneline --graph --all', 'draws the whole history'],
  'git show': ['show one commit, or a file in a commit', 'git show [COMMIT] | git show COMMIT:FILE', [['--stat', 'only names and sizes of changes']], 'git show HEAD~1:notes.txt', 'prints notes.txt as it was one commit ago'],
  'git diff': ['show changes line by line', 'git diff [--staged] [COMMIT] [COMMIT] [FILE]', [['(nothing)', 'working directory against staging area'], ['--staged', 'staging area against last commit'], ['A B', 'commit A against commit B'], ['A...B', 'what B did since it left A'], ['--stat', 'a summary']], 'git diff --staged', 'shows what the next commit will contain'],
  'git branch': ['list, make, rename and delete branches', 'git branch [NAME [START]]', [['-d NAME', 'delete, if merged'], ['-D NAME', 'delete anyway'], ['-m OLD NEW', 'rename'], ['-a', 'list remote ones too'], ['-vv', 'with last commit and upstream'], ['-f NAME C', 'move a branch to commit C'], ['--merged', 'only branches that are merged']], 'git branch pool', 'makes a branch pool here'],
  'git switch': ['go to another branch', 'git switch BRANCH', [['-c NAME', 'create it first'], ['-', 'the branch you were on before'], ['--detach C', 'look at a commit without a branch']], 'git switch -c pool', 'makes the branch pool and goes there'],
  'git checkout': ['the older command for switch and restore', 'git checkout BRANCH | git checkout [COMMIT] -- FILE', [['-b NAME', 'create a branch and go there'], ['-- FILE', 'throw away changes in FILE'], ['--ours / --theirs', 'in a conflict, take one side']], 'git checkout main', 'goes to main'],
  'git restore': ['bring back files', 'git restore [--staged] [--source=COMMIT] FILE...', [['(nothing)', 'throw away changes in the file'], ['--staged', 'unstage, and keep the changes'], ['--source=C', 'take the file from commit C']], 'git restore --staged notes.txt', 'unstages notes.txt'],
  'git rm': ['delete a file and stage the deletion', 'git rm FILE...', [['--cached', 'stop tracking, but keep the file'], ['-r', 'directories too']], 'git rm old.txt', 'removes old.txt from the next commit'],
  'git mv': ['rename or move a tracked file', 'git mv FROM TO', [], 'git mv a.txt b.txt', 'renames a.txt and stages that'],
  'git reset': ['move the branch to another commit, or unstage', 'git reset [--soft|--mixed|--hard] COMMIT', [['--soft', 'keep changes staged'], ['--mixed', 'keep changes in your files (default)'], ['--hard', 'throw the changes away'], ['FILE', 'only unstage this file']], 'git reset --soft HEAD~1', 'undoes the last commit and keeps its changes staged'],
  'git revert': ['undo a commit by making a new, opposite one', 'git revert COMMIT', [['--no-edit', 'accept the ready-made message'], ['-n', 'do not commit yet'], ['-m 1', 'for merge commits: keep parent 1'], ['--abort', 'give up']], 'git revert HEAD', 'undoes the last commit, safely for shared branches'],
  'git merge': ['bring another branch into this one', 'git merge BRANCH', [['--no-ff', 'always make a merge commit'], ['--ff-only', 'refuse if a merge commit is needed'], ['--squash', 'stage everything as one change'], ['--abort', 'go back to before the merge'], ['-X theirs', 'in conflicts, take their side']], 'git merge pool', 'brings pool into the current branch'],
  'git rebase': ['put your commits on top of another branch', 'git rebase [-i] BASE', [['-i', 'choose what happens to each commit'], ['--onto NEW OLD', 'move the commits after OLD onto NEW'], ['--continue', 'go on after a conflict'], ['--skip', 'leave this commit out'], ['--abort', 'go back to before'], ['--autosquash', 'sort fixup! commits into place']], 'git rebase main', 'replays your branch on top of main'],
  'git cherry-pick': ['copy single commits to this branch', 'git cherry-pick COMMIT...', [['A..B', 'a range, without A'], ['-x', 'note where it came from'], ['-n', 'do not commit yet'], ['--continue', 'go on after a conflict'], ['--abort', 'give up']], 'git cherry-pick a1b2c3d', 'copies that commit here'],
  'git stash': ['put changes aside for later', 'git stash [push|pop|apply|list|show|drop|branch|clear]', [['push -m TEXT', 'with a label'], ['-u', 'new files too'], ['pop', 'bring back and remove'], ['apply', 'bring back and keep'], ['list', 'show all entries'], ['drop', 'delete an entry']], 'git stash', 'hides your changes and cleans the directory'],
  'git tag': ['name a commit for good', 'git tag [-a] NAME [COMMIT]', [['-a -m TEXT', 'annotated, with a message'], ['-d NAME', 'delete'], ['-l PATTERN', 'list matching tags'], ['-n', 'list with messages']], 'git tag -a v1.0 -m "First release"', 'marks this commit as v1.0'],
  'git remote': ['manage the addresses of other copies', 'git remote [-v]', [['add NAME URL', 'add one'], ['remove NAME', 'remove one'], ['rename A B', 'rename one'], ['set-url NAME URL', 'change the address'], ['show NAME', 'details'], ['prune NAME', 'drop branches that are gone']], 'git remote add origin URL', 'remembers URL as origin'],
  'git fetch': ['download news, change nothing of yours', 'git fetch [REMOTE]', [['--prune', 'forget branches that were deleted there'], ['--all', 'from all remotes'], ['--tags', 'all tags too']], 'git fetch', 'updates origin/main and friends'],
  'git pull': ['fetch, then merge or rebase', 'git pull [--rebase] [REMOTE BRANCH]', [['--rebase', 'put your commits on top'], ['--no-rebase', 'make a merge commit if needed'], ['--ff-only', 'only if it is simple']], 'git pull --rebase', 'gets the news and puts your work on top'],
  'git push': ['upload your commits', 'git push [REMOTE BRANCH]', [['-u', 'remember this as the upstream'], ['--delete', 'delete a branch or tag there'], ['--tags', 'all tags'], ['--force-with-lease', 'overwrite, if nobody else pushed'], ['--force', 'overwrite, whatever is there']], 'git push -u origin pool', 'uploads pool and remembers where it goes'],
  'git ls-remote': ['list the branches and tags on a remote', 'git ls-remote [REMOTE]', [], 'git ls-remote origin', 'asks the server without fetching'],
  'git reflog': ['everywhere HEAD has been', 'git reflog [BRANCH]', [['-n 5', 'only the last five']], 'git reflog', 'finds commits you thought were lost'],
  'git blame': ['who last changed each line', 'git blame [-L 2,5] FILE', [['-L A,B', 'only lines A to B']], 'git blame notes.txt', 'shows commit, person and date per line'],
  'git grep': ['search in tracked files', 'git grep [-n] [-i] PATTERN', [['-n', 'line numbers'], ['-i', 'ignore upper and lower case'], ['-l', 'only file names'], ['-c', 'count']], 'git grep -n TODO', 'finds every TODO'],
  'git bisect': ['find the commit that broke something', 'git bisect start|bad|good|run|reset', [['start', 'begin (you may add BAD GOOD)'], ['bad', 'this commit is broken'], ['good', 'this commit works'], ['run COMMAND', 'let a test decide'], ['reset', 'stop and go back']], 'git bisect start HEAD v1.0', 'searches between v1.0 and now'],
  'git clean': ['delete untracked files', 'git clean -n | -f', [['-n', 'only say what would go'], ['-f', 'really delete'], ['-d', 'directories too'], ['-x', 'ignored files too']], 'git clean -n', 'a dry run'],
  'git describe': ['name a commit by its nearest tag', 'git describe [--tags]', [['--tags', 'use simple tags too']], 'git describe', 'prints something like v1.0-2-g1a2b3c4'],
  'git shortlog': ['commits grouped by person', 'git shortlog [-sn]', [['-s', 'only numbers'], ['-n', 'most active first']], 'git shortlog -sn', 'counts commits per person'],
  'git worktree': ['several working directories for one repository', 'git worktree add|list|remove|move|prune', [['add PATH BRANCH', 'open a branch in another directory'], ['-b NAME', 'with add: make a new branch'], ['list', 'show all'], ['remove PATH', 'close one'], ['prune', 'forget deleted ones']], 'git worktree add ../fix fix', 'opens the branch fix in ../fix'],
  'git rev-parse': ['turn a name into a hash', 'git rev-parse NAME', [['--short', 'seven characters'], ['--abbrev-ref HEAD', 'the name of the branch'], ['--show-toplevel', 'the top directory']], 'git rev-parse HEAD', 'prints the full hash'],
  'git rev-list': ['list or count commits', 'git rev-list [--count] RANGE', [['--count', 'only the number']], 'git rev-list --count HEAD', 'counts the commits'],
  'git merge-base': ['where two branches split', 'git merge-base A B', [['--is-ancestor', 'only answer with the exit code']], 'git merge-base main pool', 'prints their last common commit'],
  'git ls-files': ['list tracked files', 'git ls-files', [['-o --exclude-standard', 'untracked files'], ['-m', 'changed files'], ['-s', 'with hashes']], 'git ls-files', 'lists what Git tracks'],
  'git ls-tree': ['list the files in a commit', 'git ls-tree [-r] COMMIT', [['-r', 'go into directories'], ['--name-only', 'only names']], 'git ls-tree HEAD', 'lists the top directory of the last commit'],
  'git cat-file': ['look at raw objects', 'git cat-file -p|-t OBJECT', [['-p', 'print it'], ['-t', 'print its type']], 'git cat-file -p HEAD', 'prints the commit itself'],
  'git check-ignore': ['which rule ignores a file', 'git check-ignore [-v] FILE', [['-v', 'show the file, line and rule']], 'git check-ignore -v a.log', 'explains why a.log is ignored'],
  'git help': ['read about a command', 'git help COMMAND', [], 'git help commit', 'opens the page for git commit'],
  'gh auth': ['log in to GitHub', 'gh auth status|login', [], 'gh auth status', 'shows which account is used'],
  'gh repo': ['work with GitHub repositories', 'gh repo create|clone|fork|view|list|sync|edit', [['create NAME --public', 'make one'], ['--source=. --push', 'with create: use this directory'], ['clone NAME', 'copy it here'], ['fork OWNER/NAME --clone', 'your own copy of a project'], ['sync', 'update your fork on GitHub']], 'gh repo create igloo --public --source=. --push', 'publishes this repository'],
  'gh issue': ['bugs, ideas and questions', 'gh issue create|list|view|close|comment', [['create -t T -b B', 'title and body'], ['list --state all', 'closed ones too'], ['view N', 'read one'], ['close N', 'close one']], 'gh issue create -t "Leak" -b "It drips"', 'opens an issue'],
  'gh pr': ['pull requests', 'gh pr create|list|view|diff|checkout|review|merge|close', [['create -t T -b B', 'from the current branch'], ['create --fill', 'title from the commits'], ['checkout N', 'try it here'], ['diff N', 'see the changes'], ['review N --approve', 'say yes'], ['merge N --squash', 'also --merge, --rebase'], ['--delete-branch', 'with merge: clean up']], 'gh pr create --fill', 'opens a pull request for this branch'],
  'gh release': ['publish versions', 'gh release create|list|view|delete', [['create TAG -t T -n N', 'title and notes'], ['--generate-notes', 'write the notes for me']], 'gh release create v1.0 -n "First"', 'publishes v1.0'],
  'gh browse': ['open the repository in a browser', 'gh browse', [], 'gh browse', 'opens the page on github.com'],
});
// `man git add`, `man git-add` and `man git` all work.
{
  const man = CMDS.man;
  CMDS.man = (a, x) => {
    const n = a.join(' ').replace(/^(git|gh)-/, '$1 ');
    if (n === 'git') return CMDS.git(['help'], x);
    if (n === 'gh') return CMDS.gh([], x);
    return man([n], x);
  };
  CMDS.help = (a, x) => {
    if (a.length) return CMDS.man(a, x);
    x.out('Practice Git and GitHub here. Useful starting points:\n\n  git status         what is going on\n  git help           all git commands you can use here\n  gh                 the GitHub commands\n  man git commit     read about one command\n  ls, cat, echo      normal shell commands work too\n  nano FILE          edit a file\n\nGame commands: hint, answer, undo, reset, next\nKeys: Tab completes names, Up and Down recall commands, Ctrl+L clears the screen.\n');
  };
  // Tab completes subcommands, branches and tags as well as files.
  const files = Shell.prototype.complete;
  Shell.prototype.complete = function (text) {
    const m = /(?:^|[|&;]\s*)(git|gh)\s+(?:(\S+)\s+)?(?:.*\s)?(\S*)$/.exec(text);
    if (!m) return files.call(this, text);
    const [, tool, sub, w] = m, cut = text.slice(0, text.length - w.length), done = l => { if (!l.length) return { text, list: l }; let p = l[0]; for (const s of l) while (!s.startsWith(p)) p = p.slice(0, -1); return { text: cut + (l.length === 1 ? l[0] + ' ' : p), list: l }; };
    if (!sub) return done(Object.keys(tool === 'git' ? GIT : GH).filter(k => k.startsWith(w)).sort());
    const r = tool === 'git' && !/^(add|rm|mv)$/.test(sub) ? new Git({ sh: this }).open(false).r : null, names = r ? [...new Set(Object.keys(r.refs).map(k => k.replace(/^refs\/(heads|tags|remotes)\//, '')))].filter(k => w && k.startsWith(w)).sort() : [];
    return names.length ? done(names) : files.call(this, text);
  };
}
