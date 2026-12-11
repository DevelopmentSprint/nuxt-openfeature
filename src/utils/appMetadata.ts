import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export type AppMetadata = {
  name?: string
  version?: string
}

// RFC 9110 token characters, the set Octopus's ProductMetadata keeps.
const NON_TCHAR = /[^a-zA-Z0-9!#$%&'*+\-.^_`|~]/g

/** `@my-org/web-app` becomes `my-org-web-app`; nothing usable becomes undefined. */
export const sanitizeAppName = (name: unknown): string | undefined => {
  if (typeof name !== 'string') return undefined
  const cleaned = name.trim().replace(/^@/, '').replace(/\//g, '-').replace(NON_TCHAR, '')
  return cleaned || undefined
}

export const sanitizeAppVersion = (version: unknown): string | undefined => {
  if (typeof version !== 'string') return undefined
  const cleaned = version.replace(NON_TCHAR, '')
  return cleaned || undefined
}

/**
 * Read the host application's name and version from `<rootDir>/package.json`.
 * Production server bundles have neither `npm_package_name` nor a package.json
 * to read at runtime, so the values are captured at build time. A missing or
 * malformed file yields `{}`; it never fails the build.
 */
export const readAppMetadata = (rootDir: string): AppMetadata => {
  let pkg: unknown
  try {
    pkg = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))
  }
  catch {
    return {}
  }
  if (!pkg || typeof pkg !== 'object') return {}

  const { name, version } = pkg as Record<string, unknown>
  const sanitizedName = sanitizeAppName(name)
  const sanitizedVersion = sanitizeAppVersion(version)
  return {
    ...(sanitizedName ? { name: sanitizedName } : {}),
    // A version without a name is never used, so it is dropped with it.
    ...(sanitizedName && sanitizedVersion ? { version: sanitizedVersion } : {})
  }
}
