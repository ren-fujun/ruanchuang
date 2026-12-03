import { execFileSync } from 'node:child_process'

// Capture once at startup: a running process must not advertise a later checkout.
export function runtimeVersion(root, env = process.env) {
  let commit = null
  let dirty = null
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    dirty = Boolean(execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd: root, encoding: 'utf8', timeout: 2000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim())
  } catch { /* Packaged deployments can supply APP_VERSION without a .git directory. */ }
  const declaredVersion = env.APP_VERSION?.trim() || null
  return Object.freeze({ commit, declaredVersion, dirty, startedAt: new Date().toISOString(), buildTime: env.APP_BUILD_TIME || null, versionMismatch: Boolean(commit && declaredVersion && !commit.startsWith(declaredVersion)) })
}
