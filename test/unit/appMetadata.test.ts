import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { readAppMetadata, sanitizeAppName, sanitizeAppVersion } from '../../src/utils/appMetadata'

const directories: string[] = []
const appWith = (contents: string | undefined) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'app-metadata-'))
  directories.push(dir)
  if (contents !== undefined) writeFileSync(path.join(dir, 'package.json'), contents)
  return dir
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('host app metadata', () => {
  it('reads name and version from the app package.json', () => {
    expect(readAppMetadata(appWith(JSON.stringify({ name: 'storefront', version: '2.4.0' }))))
      .toEqual({ name: 'storefront', version: '2.4.0' })
  })

  it('turns a scoped name into a header token', () => {
    expect(readAppMetadata(appWith(JSON.stringify({ name: '@my-org/web-app', version: '1.0.0' }))))
      .toEqual({ name: 'my-org-web-app', version: '1.0.0' })
  })

  it('drops a version with no token characters, and a version without a name', () => {
    expect(readAppMetadata(appWith(JSON.stringify({ name: 'app', version: '()' })))).toEqual({ name: 'app' })
    expect(readAppMetadata(appWith(JSON.stringify({ version: '1.0.0' })))).toEqual({})
    expect(readAppMetadata(appWith(JSON.stringify({ name: '()', version: '1.0.0' })))).toEqual({})
  })

  it.each([
    ['missing', undefined],
    ['malformed', '{ not json'],
    ['not an object', '"just a string"'],
    ['null', 'null']
  ])('returns {} for a %s package.json', (_label, contents) => {
    expect(readAppMetadata(appWith(contents))).toEqual({})
  })

  it('sanitizes only strings', () => {
    expect(sanitizeAppName(42)).toBeUndefined()
    expect(sanitizeAppVersion({})).toBeUndefined()
    expect(sanitizeAppName('  spaced name  ')).toBe('spacedname')
    expect(sanitizeAppVersion('1.0.0 (beta)')).toBe('1.0.0beta')
  })
})
