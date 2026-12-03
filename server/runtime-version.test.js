import test from 'node:test'
import assert from 'node:assert/strict'
import { runtimeVersion } from './runtime-version.js'

test('runtime version distinguishes declared version from checkout and remains a startup snapshot', () => {
  const version = runtimeVersion(process.cwd(), { APP_VERSION: 'not-this-commit' })
  assert.match(version.commit, /^[a-f0-9]{40}$/)
  assert.equal(version.versionMismatch, true)
  assert.equal(typeof version.dirty, 'boolean')
  assert.equal(Object.isFrozen(version), true)
})
