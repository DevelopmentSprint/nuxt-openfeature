import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import {
  ErrorCode,
  FirstMatchStrategy,
  InMemoryProvider,
  MultiProvider,
  OpenFeature,
  ProviderStatus,
  type Logger
} from '@openfeature/server-sdk'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { buildOctopusProvider } from '../../../src/runtime/server/plugins/octopus'
import { registerProviders } from '../../../src/runtime/server/utils/providerRegistration'

// Real @octopusdeploy/openfeature-server against a local stand-in for the
// Feature Flags service, so the contract (wire format, error codes, lifecycle)
// is the SDK's own rather than a mock's.

const SENTINEL = 'eyJhbGciOiJIUzI1NiJ9.contract-sentinel.sig'

const EVALUATIONS = [
  { slug: 'new-checkout', value: true, reason: 'Enabled' },
  { slug: 'dark-mode', value: false, reason: 'Disabled' },
  {
    slug: 'beta-banner',
    evaluationKey: 'beta-banner-key',
    rules: [{
      name: 'Staff',
      conditions: [{ type: 'context-attribute-is-one-of', key: 'email', values: ['Staff@Example.com'] }]
    }]
  },
  {
    slug: 'everyone-rollout',
    evaluationKey: 'everyone-rollout-key',
    rules: [{ name: 'All', conditions: [{ type: 'percentage-by-context', percentage: 100 }] }]
  }
]

type Mode = 'ok' | 'unavailable'

let server: Server
let baseUrl: string
let mode: Mode = 'ok'
const requests: Array<{ url?: string, headers: IncomingHttpHeaders }> = []

beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push({ url: req.url, headers: req.headers })
    if (mode === 'unavailable') {
      res.writeHead(503).end()
      return
    }
    if (req.url?.startsWith('/api/feature-flags/evaluations/v4')) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'ContentHash': 'aGFzaA==' })
      res.end(JSON.stringify(EVALUATIONS))
      return
    }
    if (req.url?.startsWith('/api/feature-flags/check/v4')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ contentHash: 'aGFzaA==' }))
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

afterEach(async () => {
  mode = 'ok'
  requests.length = 0
  await OpenFeature.close()
  await OpenFeature.clearProviders()
})

const recordingLogger = () => {
  const lines: string[] = []
  const record = (...args: unknown[]) => {
    lines.push(args.map(arg => typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' '))
  }
  const logger: Logger = { error: record, warn: record, info: record, debug: record }
  return { logger, lines }
}

const octopus = (logger?: Logger) => buildOctopusProvider({
  options: { clientIdentifier: SENTINEL, serverUri: baseUrl },
  providerOptions: logger ? { logger } : {},
  appMetadata: { name: 'my-org-web-app', version: '1.4.0' }
})

const fallback = () => new InMemoryProvider({
  'welcome-copy': { variants: { on: 'Hello from fallback' }, defaultVariant: 'on', disabled: false },
  'unknown-to-octopus': { variants: { on: true }, defaultVariant: 'on', disabled: false },
  // Reached only if a TYPE_MISMATCH from Octopus wrongly fell through.
  'new-checkout': { variants: { on: 'fallback-string' }, defaultVariant: 'on', disabled: false }
})

describe('Octopus provider contract (real SDK)', () => {
  it('sends the identifier only as a bearer token, with the detected app in X-Octopus-Client', async () => {
    await OpenFeature.setProviderAndWait(await octopus())

    const evaluationRequest = requests.find(request => request.url?.includes('evaluations/v4'))
    expect(evaluationRequest?.headers.authorization).toBe(`Bearer ${SENTINEL}`)
    expect(evaluationRequest?.headers['x-octopus-client']).toMatch(/^my-org-web-app\/1\.4\.0 openfeature-provider-ts-server\//)
  })

  it('resolves boolean flags, including client-side rules with case-insensitive attributes', async () => {
    await OpenFeature.setProviderAndWait(await octopus())
    const client = OpenFeature.getClient()

    expect(await client.getBooleanValue('new-checkout', false)).toBe(true)
    expect(await client.getBooleanValue('dark-mode', true)).toBe(false)
    expect(await client.getBooleanValue('beta-banner', false, { targetingKey: 'u1', email: 'staff@example.com' })).toBe(true)
    expect(await client.getBooleanValue('beta-banner', true, { targetingKey: 'u2', email: 'someone@example.com' })).toBe(false)
    expect(await client.getBooleanValue('everyone-rollout', false, { targetingKey: 'u3' })).toBe(true)
  })

  it('falls through FLAG_NOT_FOUND to the next provider for every value type under FirstMatchStrategy', async () => {
    const multi = new MultiProvider([{ provider: await octopus() }, { provider: fallback() }], new FirstMatchStrategy())
    await OpenFeature.setProviderAndWait(multi)
    const client = OpenFeature.getClient()

    expect(await client.getBooleanValue('new-checkout', false)).toBe(true)
    expect(await client.getBooleanValue('unknown-to-octopus', false)).toBe(true)
    expect(await client.getStringValue('welcome-copy', 'default')).toBe('Hello from fallback')

    const missingEverywhere = await client.getNumberDetails('missing-everywhere', 7)
    expect(missingEverywhere.value).toBe(7)
    expect(missingEverywhere.reason).toBe('ERROR')
  })

  it('stops the chain with TYPE_MISMATCH when a known Octopus flag is read as non-boolean', async () => {
    const multi = new MultiProvider([{ provider: await octopus() }, { provider: fallback() }], new FirstMatchStrategy())
    await OpenFeature.setProviderAndWait(multi)

    const details = await OpenFeature.getClient().getStringDetails('new-checkout', 'caller-default')

    // The fallback holds a string for this key, so reaching it would return
    // 'fallback-string'. MultiProvider reports the stopping error as GENERAL
    // and carries Octopus's TYPE_MISMATCH in the message.
    expect(details.value).toBe('caller-default')
    expect(details.errorCode).toBe(ErrorCode.GENERAL)
    expect(details.errorMessage).toMatch(/Octopus only supports boolean flags/)
  })

  it('survives an unreachable service at startup, returns defaults, and never logs the identifier', async () => {
    mode = 'unavailable'
    const sdkLog = recordingLogger()

    await expect(OpenFeature.setProviderAndWait(await octopus(sdkLog.logger))).rejects.toThrow()
    const details = await OpenFeature.getClient().getBooleanDetails('new-checkout', false)

    expect(details.value).toBe(false)
    expect(details.errorCode).toBe(ErrorCode.PROVIDER_NOT_READY)
    // The SDK retried and logged each failure; none of it carries the identifier.
    expect(sdkLog.lines.length).toBeGreaterThan(0)
    expect(sdkLog.lines.join('\n')).toContain('[REDACTED]')
    expect(sdkLog.lines.join('\n')).not.toContain(SENTINEL)
  })

  it('logs a warning instead of throwing when registration meets an unreachable service', async () => {
    mode = 'unavailable'
    const warnings: Array<{ message: string, context?: Record<string, unknown> }> = []

    await registerProviders(
      [{ type: 'octopus', options: { clientIdentifier: SENTINEL, serverUri: baseUrl }, providerOptions: { logger: recordingLogger().logger } }],
      { warn: (message, context) => warnings.push({ message, context }) },
      { appMetadata: { name: 'my-org-web-app' } }
    )

    expect(warnings.map(warning => warning.message)).toContain('OpenFeature provider registration failed; flag evaluations will return defaults.')
    expect(JSON.stringify(warnings)).not.toContain(SENTINEL)
  })

  it('closes cleanly through OpenFeature.close()', async () => {
    await OpenFeature.setProviderAndWait(await octopus())
    expect(OpenFeature.getClient().providerStatus).toBe(ProviderStatus.READY)

    await expect(OpenFeature.close()).resolves.toBeUndefined()
  })
})
