import type { Logger } from '@openfeature/server-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A `function`, not an arrow: the builder calls `new OctopusFeatureProvider(...)`,
// and Vitest 4 mocks only support `new` when their implementation is constructible.
const OctopusFeatureProviderCtor = vi.fn(function (configuration: Record<string, unknown>) {
  return { __octopus: true, configuration }
})

vi.mock('@octopusdeploy/openfeature-server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@octopusdeploy/openfeature-server')>()
  return {
    // The real ProductMetadata, so its sanitization and validation are covered.
    ProductMetadata: actual.ProductMetadata,
    OctopusFeatureProvider: OctopusFeatureProviderCtor
  }
})

const SENTINEL = 'eyJhbGciOiJIUzI1NiJ9.sentinel-client-identifier.sig'

const ENV_KEYS = [
  'OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER',
  'OCTOPUS_FEATUREFLAGS_CLIENTIDENTIFIER',
  'OCTOPUS_CLIENT_IDENTIFIER',
  'OCTOPUS_FEATURE_FLAGS_SERVER_URI',
  'OCTOPUS_SERVER_URI',
  'OCTOPUS_FEATURE_FLAGS_RELEASE_VERSION',
  'OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME',
  'OCTOPUS_FEATURE_FLAGS_PRODUCT_VERSION'
]

const load = () => import('../../../src/runtime/server/plugins/octopus')

type Captured = {
  clientIdentifier: string
  productMetadata: { name: string, version?: string }
  serverUri?: string
  releaseVersionOverride?: string
  cacheDurationMs?: number
  logger: Logger
}

const lastConfiguration = (): Captured =>
  OctopusFeatureProviderCtor.mock.calls.at(-1)?.[0] as unknown as Captured

const recordingLogger = () => {
  const calls: unknown[][] = []
  const record = (...args: unknown[]) => {
    calls.push(args)
  }
  const logger: Logger = { error: record, warn: record, info: record, debug: record }
  return { logger, calls, text: () => calls.map(args => args.map(arg => typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' ')).join('\n') }
}

describe('Octopus provider builder', () => {
  beforeEach(() => {
    OctopusFeatureProviderCtor.mockClear()
    for (const key of ENV_KEYS) vi.stubEnv(key, undefined as unknown as string)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  describe('client identifier', () => {
    it('prefers options.clientIdentifier over every environment variable', async () => {
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER', 'from-env')
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({ options: { clientIdentifier: '  from-options  ' } })

      expect(lastConfiguration().clientIdentifier).toBe('from-options')
    })

    it.each([
      ['OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER', []],
      ['OCTOPUS_FEATUREFLAGS_CLIENTIDENTIFIER', ['OCTOPUS_CLIENT_IDENTIFIER']],
      ['OCTOPUS_CLIENT_IDENTIFIER', []]
    ])('reads %s, ahead of lower-precedence names', async (name, lower) => {
      vi.stubEnv(name, `value-of-${name}`)
      for (const other of lower) vi.stubEnv(other, 'lower')
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider()

      expect(lastConfiguration().clientIdentifier).toBe(`value-of-${name}`)
    })

    it('treats a blank option as missing and falls through to the environment', async () => {
      vi.stubEnv('OCTOPUS_CLIENT_IDENTIFIER', 'from-env')
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({ options: { clientIdentifier: '   ' } })

      expect(lastConfiguration().clientIdentifier).toBe('from-env')
    })

    it('throws an actionable error when no identifier is configured, before loading the SDK', async () => {
      const { buildOctopusProvider } = await load()

      await expect(buildOctopusProvider({ options: { clientIdentifier: '' } }))
        .rejects.toThrow(/OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER or options\.clientIdentifier/)
      expect(OctopusFeatureProviderCtor).not.toHaveBeenCalled()
    })
  })

  describe('connection settings', () => {
    it('forwards serverUri, releaseVersionOverride and cacheDurationMs from options', async () => {
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_SERVER_URI', 'https://env.example')
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_RELEASE_VERSION', '9.9.9')
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({
        options: { clientIdentifier: SENTINEL, serverUri: 'https://options.example', releaseVersionOverride: '1.2.3' },
        providerOptions: { cacheDurationMs: 30_000 }
      })

      expect(lastConfiguration()).toMatchObject({
        serverUri: 'https://options.example',
        releaseVersionOverride: '1.2.3',
        cacheDurationMs: 30_000
      })
    })

    it('falls back to OCTOPUS_FEATURE_FLAGS_SERVER_URI and OCTOPUS_FEATURE_FLAGS_RELEASE_VERSION', async () => {
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_SERVER_URI', 'https://flags.example')
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_RELEASE_VERSION', '4.5.6')
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({ options: { clientIdentifier: SENTINEL } })

      expect(lastConfiguration()).toMatchObject({ serverUri: 'https://flags.example', releaseVersionOverride: '4.5.6' })
    })

    it('ignores the generic OCTOPUS_SERVER_URI, so the token never goes to the Octopus Deploy server', async () => {
      vi.stubEnv('OCTOPUS_SERVER_URI', 'https://octopus-deploy.example')
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({ options: { clientIdentifier: SENTINEL } })

      expect('serverUri' in lastConfiguration()).toBe(false)
    })

    it('omits unset optional settings so the SDK defaults apply', async () => {
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({ options: { clientIdentifier: SENTINEL } })

      const configuration = lastConfiguration()
      expect('serverUri' in configuration).toBe(false)
      expect('releaseVersionOverride' in configuration).toBe(false)
      expect('cacheDurationMs' in configuration).toBe(false)
    })

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, '30000'])('rejects cacheDurationMs %s', async (value) => {
      const { buildOctopusProvider } = await load()

      await expect(buildOctopusProvider({
        options: { clientIdentifier: SENTINEL },
        providerOptions: { cacheDurationMs: value as number }
      })).rejects.toThrow(/cacheDurationMs must be a finite number greater than 0/)
      expect(OctopusFeatureProviderCtor).not.toHaveBeenCalled()
    })

    it('never echoes the identifier in a construction error', async () => {
      OctopusFeatureProviderCtor.mockImplementationOnce(function () {
        throw new Error(`bad identifier ${SENTINEL}`)
      })
      const { buildOctopusProvider } = await load()

      const error = await buildOctopusProvider({ options: { clientIdentifier: SENTINEL } }).catch((e: unknown) => e)

      expect(String(error)).toMatch(/Octopus provider construction failed: bad identifier \[REDACTED\]/)
      expect(String(error)).not.toContain(SENTINEL)
      expect((error as Error).cause).toBeUndefined()
    })
  })

  describe('product metadata', () => {
    const build = async (options: Parameters<Awaited<ReturnType<typeof load>>['buildOctopusProvider']>[0]) => {
      const { buildOctopusProvider } = await load()
      await buildOctopusProvider({ ...options, options: { clientIdentifier: SENTINEL, ...options?.options } })
      return lastConfiguration().productMetadata
    }

    it('uses options.productMetadata first', async () => {
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME', 'env-name')
      const metadata = await build({
        options: { productMetadata: { name: 'explicit', version: '1.0.0' }, productName: 'ignored' },
        appMetadata: { name: 'app' }
      })

      expect(metadata).toMatchObject({ name: 'explicit', version: '1.0.0' })
    })

    it('uses options.productName and productVersion next', async () => {
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME', 'env-name')
      const metadata = await build({ options: { productName: 'storefront-web', productVersion: '2.4.0' } })

      expect(metadata).toMatchObject({ name: 'storefront-web', version: '2.4.0' })
    })

    it('uses the product environment variables before the detected app', async () => {
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME', 'env-name')
      vi.stubEnv('OCTOPUS_FEATURE_FLAGS_PRODUCT_VERSION', '3.0.0')
      const metadata = await build({ appMetadata: { name: 'app', version: '1.0.0' } })

      expect(metadata).toMatchObject({ name: 'env-name', version: '3.0.0' })
    })

    it('uses the host app detected at build time when nothing explicit is set', async () => {
      const metadata = await build({ appMetadata: { name: 'my-org-web-app', version: '0.7.1' } })

      expect(metadata).toMatchObject({ name: 'my-org-web-app', version: '0.7.1' })
    })

    it('falls back to nuxt-openfeature with no version', async () => {
      const metadata = await build({})

      expect(metadata.name).toBe('nuxt-openfeature')
      expect(metadata.version).toBeUndefined()
    })

    it('rejects an explicit name with no valid token characters, loudly', async () => {
      const { buildOctopusProvider } = await load()

      await expect(buildOctopusProvider({ options: { clientIdentifier: SENTINEL, productName: '///' } }))
        .rejects.toThrow(/Product name must contain at least one valid token character/)
    })
  })

  describe('credential-redacting logger', () => {
    it('is always installed, wrapping the supplied logger', async () => {
      const sink = recordingLogger()
      const { buildOctopusProvider } = await load()

      await buildOctopusProvider({ options: { clientIdentifier: SENTINEL }, providerOptions: { logger: sink.logger } })
      const { logger } = lastConfiguration()
      logger.warn(`Failed to retrieve feature flags 1 time(s) for client identifier ${SENTINEL} from https://features.octopus.com`)

      expect(logger).not.toBe(sink.logger)
      expect(sink.text()).toContain('client identifier [REDACTED] from')
      expect(sink.text()).not.toContain(SENTINEL)
    })

    it('wraps the OpenFeature DefaultLogger when none is supplied', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const { buildOctopusProvider } = await load()
        await buildOctopusProvider({ options: { clientIdentifier: SENTINEL } })
        lastConfiguration().logger.warn(`token ${SENTINEL}`)

        expect(warn).toHaveBeenCalledWith('token [REDACTED]')
      }
      finally {
        warn.mockRestore()
      }
    })

    it.each(['error', 'warn', 'info', 'debug'] as const)('redacts every argument of %s', async (method) => {
      const { createRedactingLogger } = await load()
      const sink = recordingLogger()
      const logger = createRedactingLogger(sink.logger, SENTINEL)

      const axiosLikeError = Object.assign(new Error(`Request failed for ${SENTINEL}`), {
        config: { headers: { Authorization: `Bearer ${SENTINEL}` } }
      })
      logger[method](
        `message ${SENTINEL}`,
        axiosLikeError,
        { headers: { Authorization: `Bearer ${SENTINEL}` } },
        JSON.stringify({ Authorization: `Bearer ${SENTINEL}` })
      )

      expect(sink.calls).toHaveLength(1)
      expect(sink.text()).not.toContain(SENTINEL)
      expect(sink.text()).toContain('Bearer [REDACTED]')
    })

    it('redacts the identifier carried only in a non-enumerable Error property', async () => {
      const { createRedactingLogger } = await load()
      const sink = recordingLogger()
      const logger = createRedactingLogger(sink.logger, SENTINEL)

      logger.error('Failed to retrieve updated feature flag evaluations.', new Error(`stack-only ${SENTINEL}`))

      expect(sink.text()).not.toContain(SENTINEL)
      expect(String(sink.calls[0]?.[1])).toContain('stack-only [REDACTED]')
    })

    it('redacts objects that hold the identifier in a cycle or a nested Error', async () => {
      const { createRedactingLogger } = await load()
      const sink = recordingLogger()
      const logger = createRedactingLogger(sink.logger, SENTINEL)
      const cyclic: Record<string, unknown> = { token: SENTINEL }
      cyclic.self = cyclic

      logger.warn('failed', cyclic, { cause: new Error(`nested ${SENTINEL}`) }, { big: 1n, token: SENTINEL })

      expect(sink.calls[0]?.slice(1).every(arg => typeof arg === 'string')).toBe(true)
      expect(sink.text()).not.toContain(SENTINEL)
      expect(sink.text()).toContain('[Circular]')
    })

    it('replaces an argument it cannot inspect instead of forwarding it', async () => {
      const { createRedactingLogger } = await load()
      const sink = recordingLogger()
      const logger = createRedactingLogger(sink.logger, SENTINEL)
      const hostile = { toJSON: () => { throw new Error('no') }, toString: () => SENTINEL }

      logger.error('failed', hostile)

      expect(sink.calls[0]).toEqual(['failed', '[Unserializable]'])
    })

    it('forwards arguments without the identifier unchanged', async () => {
      const { createRedactingLogger } = await load()
      const sink = recordingLogger()
      const logger = createRedactingLogger(sink.logger, SENTINEL)
      const detail = { slug: 'new-checkout' }
      const cyclic: Record<string, unknown> = {}
      cyclic.self = cyclic

      logger.info('plain', detail, 42, null, undefined, cyclic)

      expect(sink.calls[0]).toEqual(['plain', detail, 42, null, undefined, cyclic])
      expect(sink.calls[0]?.[1]).toBe(detail)
    })
  })
})
