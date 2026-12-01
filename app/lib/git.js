// Thin wrapper over the git command line (bundled with Git for Windows / system git).
const { execFile } = require('child_process');

function run(cwd, args, { allowFail = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 32 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, stdout, stderr) => {
        if (err && !allowFail) {
          const msg = (stderr || stdout || err.message).trim();
          return reject(new Error(msg || `git ${args[0]} failed`));
        }
        resolve({ ok: !err, stdout: stdout.toString(), stderr: stderr.toString() });
      });
  });
}

const CLAUDE_TAG = '[claude]';
const CHECKPOINT_TAG = '[checkpoint]';

class Git {
  constructor(root) { this.root = root; }

  async isRepo() {
    const r = await run(this.root, ['rev-parse', '--is-inside-work-tree'], { allowFail: true });
    return r.ok && r.stdout.trim() === 'true';
  }

  async init() {
    await run(this.root, ['init', '-b', 'main']);
    await run(this.root, ['lfs', 'install', '--local'], { allowFail: true });
    await this.commitAll('Create project with BlackShark Engine');
  }

  async hasCommits() {
    return (await run(this.root, ['rev-parse', '--verify', 'HEAD'], { allowFail: true })).ok;
  }

  async status() {
    if (!(await this.isRepo())) return { repo: false };
    const branch = (await run(this.root, ['branch', '--show-current'], { allowFail: true })).stdout.trim() || '(detached)';
    const st = await run(this.root, ['status', '--porcelain=v1', '-uall']);
    const files = st.stdout.split('\n').filter(Boolean).map((l) => {
      let p = l.slice(3);
      if (p.includes(' -> ')) p = p.split(' -> ')[1];
      return { code: l.slice(0, 2).trim() || '?', path: p.replace(/^"|"$/g, '') };
    });
    const remote = (await run(this.root, ['remote', 'get-url', 'origin'], { allowFail: true })).stdout.trim();
    let ahead = 0, behind = 0;
    const ab = await run(this.root, ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], { allowFail: true });
    if (ab.ok) [behind, ahead] = ab.stdout.trim().split(/\s+/).map(Number);
    return { repo: true, branch, files, remote, ahead, behind, hasUpstream: ab.ok };
  }

  async log(limit = 60) {
    if (!(await this.hasCommits())) return [];
    const r = await run(this.root, ['log', `-n${limit}`, '--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s']);
    return r.stdout.split('\n').filter(Boolean).map((l) => {
      const [hash, short, author, when, subject] = l.split('\x1f');
      return { hash, short, author, when, subject, claude: subject.startsWith(CLAUDE_TAG), checkpoint: subject.startsWith(CHECKPOINT_TAG) };
    });
  }

  async diff(file) {
    const args = file ? ['diff', 'HEAD', '--', file] : ['diff', 'HEAD', '--stat'];
    if (!(await this.hasCommits())) return '(no commits yet)';
    let out = (await run(this.root, args, { allowFail: true })).stdout;
    if (file && !out) {
      const untracked = await run(this.root, ['ls-files', '--others', '--exclude-standard', '--', file], { allowFail: true });
      if (untracked.stdout.trim()) out = `New file: ${file} (not in git yet)`;
    }
    return out || '(no changes)';
  }

  async show(hash) {
    return (await run(this.root, ['show', '--stat', '--pretty=format:%H%n%an  %ad%n%n%s%n%n%b', hash])).stdout;
  }

  async commitAll(message) {
    await run(this.root, ['add', '-A']);
    const staged = await run(this.root, ['diff', '--cached', '--quiet'], { allowFail: true });
    if (staged.ok && (await this.hasCommits())) return { committed: false };
    await run(this.root, ['commit', '-m', message]);
    const hash = (await run(this.root, ['rev-parse', 'HEAD'])).stdout.trim();
    return { committed: true, hash };
  }

  // Before Claude works: save the user's current state, so Claude's change is its own commit.
  async checkpoint(task) {
    if (!(await this.isRepo())) return { committed: false };
    return this.commitAll(`${CHECKPOINT_TAG} Before Claude: ${task.slice(0, 72)}`);
  }

  async commitClaude(task) {
    if (!(await this.isRepo())) return { committed: false };
    return this.commitAll(`${CLAUDE_TAG} ${task.slice(0, 72)}`);
  }

  // Undo a commit by adding a new commit that reverses it (history is kept).
  async revert(hash) {
    await this.commitAll('Save work before undo');
    await run(this.root, ['revert', '--no-edit', hash]);
  }

  // Put every file back to how it was at a commit, as a new commit.
  async restoreTo(hash) {
    await this.commitAll('Save work before restore');
    await run(this.root, ['restore', `--source=${hash}`, '--staged', '--worktree', '--', '.']);
    return this.commitAll(`Restore project to ${hash.slice(0, 7)}`);
  }

  async discardFile(file) {
    const tracked = await run(this.root, ['ls-files', '--error-unmatch', '--', file], { allowFail: true });
    if (tracked.ok) await run(this.root, ['restore', '--staged', '--worktree', '--', file]);
    else await run(this.root, ['clean', '-f', '--', file]);
  }

  async branches() {
    const r = await run(this.root, ['branch', '--format=%(refname:short)'], { allowFail: true });
    return r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  }

  async createBranch(name) {
    await this.commitAll('Save work before new branch');
    await run(this.root, ['switch', '-c', name]);
  }

  async switchBranch(name) {
    await this.commitAll(`Save work before switching to ${name}`);
    await run(this.root, ['switch', name]);
  }

  async setRemote(url) {
    const has = (await run(this.root, ['remote'], { allowFail: true })).stdout.split('\n').includes('origin');
    await run(this.root, has ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url]);
  }

  async push() {
    const st = await this.status();
    const args = st.hasUpstream ? ['push'] : ['push', '-u', 'origin', st.branch];
    const r = await run(this.root, args);
    return (r.stdout + r.stderr).trim();
  }

  async pull() {
    const r = await run(this.root, ['pull', '--ff-only']);
    return (r.stdout + r.stderr).trim();
  }
}

module.exports = { Git, CLAUDE_TAG, CHECKPOINT_TAG };
