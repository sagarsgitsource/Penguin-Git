# Penguin git

A browser game for learning Git and GitHub. Type real commands into a simulated terminal and watch the commit graph change.
The sister of [Penguin shell](https://github.com/sagarsgitsource/Penguin-shell), which teaches Linux commands.

- 154 challenges in 16 chapters, from `git init` to rebasing, bisecting, pull requests and a hard final exam
- A live picture of your repository: commits, branches, tags, and the pale commits that no branch reaches any more
- Panels for files and staging (with diffs), the pretend GitHub, and the goal of the challenge
- A free playground that is still there tomorrow, where you can also push as your teammate Pip
- Undo for every command
- Over 40 `git` commands, plus `gh` for repositories, issues, pull requests and releases
- Working `nano` and `vi`, for commit messages, conflicts and interactive rebases
- Solved commands come back for review from memory: after 10 minutes, then 1, 3, 7, 16 and 35 days
- Nothing you type can touch your real files or your GitHub account

## Play

Open `index.html` in a browser. There is nothing to install. Progress is saved in your own browser.

## How it is built

| File | What it does |
| --- | --- |
| `gitcore.js` | objects with real SHA-1 names, diffs, merges, history, the text graph |
| `git.js`, `gitcmds.js` | the `git` command |
| `github.js` | clone, fetch, pull, push, the pretend GitHub, `gh`, teammates |
| `manual.js` | manual pages and Tab completion |
| `levels.js` | the challenges and how they are judged |
| `graph.js`, `game.js`, `index.html` | the picture and the page |
| `shell.js`, `system.js`, `editor.js`, `review.js` | shared with Penguin shell |

Not included: `git add -p`, submodules, hooks and merging more than two branches at once.

## Add a challenge

Copy a block in `levels.js`, give it a new `id`, and change the task, setup and answer.

## Run the tests

    node --test test/*.test.js

Needs Node 22 or newer. `git.test.js` runs the same scripts in the real `git` and compares every line, including commit hashes.
It was written against Git 2.53. Other versions may word some messages differently.
# Penguin-Git
