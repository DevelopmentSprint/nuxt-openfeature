import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const useStateImpl = vi.fn<(key: string, init: () => unknown) => { value: unknown }>()
const defineNuxtPlugin = vi.fn(<T>(fn: T) => fn)
const buildOpenFeatureContextHeaders = vi.fn()
const runtimeConfig = vi.fn<() => Record<string, unknown>>(() => ({ public: {} }))

vi.mock('#imports', () => ({
  defineNuxtPlugin: (fn: unknown) => defineNuxtPlugin(fn),
  useState: (key: string, init: () => unknown) => useStateImpl(key, init),
  useRuntimeConfig: () => runtimeConfig()
}))

vi.mock('../../src/runtime/utils/contextHeaders', () => ({
  buildOpenFeatureContextHeaders: (...args: unknown[]) => buildOpenFeatureContextHeaders(...args),
  OPENFEATURE_HEADER_LIMITS: {
    SINGLE_HEADER_LIMIT: 4096,
    CHUNK_SIZE: 2048,
    MAX_CHUNKS: 32,
    ENCODING: 'json+gzip+base64url'
  }
}))

const stubNavigator = (overrides?: { language?: string, platform?: string, userAgent?: string }) => {
  Object.defineProperty(globalThis, 'navigator', {
    value: {
      language: overrides?.language ?? 'en-US',
      platform: overrides?.platform ?? 'MacIntel',
      userAgent: overrides?.userAgent ?? 'vitest'
    },
    configurable: true
  })
}

let originalFetch: typeof globalThis.$fetch

beforeEach(() => {
  defineNuxtPlugin.mockClear()
  useStateImpl.mockReset().mockReturnValue({ value: null })
  buildOpenFeatureContextHeaders.mockReset()
  stubNavigator()
  runtimeConfig.mockReset().mockReturnValue({ public: {} })
  originalFetch = globalThis.$fetch
})

afterEach(() => {
  globalThis.$fetch = originalFetch
  vi.unstubAllGlobals()
})

const runPlugin = async () => {
  const mod = await import('../../src/runtime/plugins/openfeature-context.client')
  return (mod.default as () => { provide: { featureFlagContext: () => unknown } })()
}

describe('openfeature-context.client plugin', () => {
  it('registers defineNuxtPlugin with a setup function', async () => {
    buildOpenFeatureContextHeaders.mockResolvedValue({
      headers: [['x-of-ctx', 'small']] as [string, string][],
      encodedLength: 5
    })

    await runPlugin()
    expect(defineNuxtPlugin).toHaveBeenCalled()
  })

  it('exposes the buildContext function under provide.featureFlagContext', async () => {
    buildOpenFeatureContextHeaders.mockResolvedValue({ headers: [], encodedLength: 0 })

    const result = await runPlugin()
    expect(typeof result.provide.featureFlagContext).toBe('function')
  })

  it('builds anonymous context (no targetingKey) when no user is signed in', async () => {
    useStateImpl.mockReturnValue({ value: null })
    buildOpenFeatureContextHeaders.mockResolvedValue({ headers: [], encodedLength: 0 })

    const { provide } = await runPlugin()
    const ctx = provide.featureFlagContext() as { targetingKey?: string, traits: Record<string, unknown> }
    expect(ctx.targetingKey).toBeUndefined()
    expect(ctx.traits.userId).toBeUndefined()
    expect(ctx.traits.locale).toBe('en-US')
    expect(ctx.traits.platform).toBe('MacIntel')
  })

  it('includes user traits when an auth user is signed in', async () => {
    const createdAt = new Date('2024-01-15T12:00:00Z')
    useStateImpl.mockReturnValue({
      value: { id: 'u-1', email: 'a@b.com', emailVerifiedAt: new Date(), createdAt }
    })
    buildOpenFeatureContextHeaders.mockResolvedValue({ headers: [], encodedLength: 0 })

    const { provide } = await runPlugin()
    const ctx = provide.featureFlagContext() as { targetingKey?: string, traits: Record<string, unknown> }
    expect(ctx.targetingKey).toBe('u-1')
    expect(ctx.traits.userId).toBe('u-1')
    expect(ctx.traits.email).toBe('a@b.com')
    expect(ctx.traits.emailVerified).toBe(true)
    expect(ctx.traits.userCreatedAt).toBe(createdAt.toISOString())
  })

  it('sets emailVerified=false when emailVerifiedAt is null', async () => {
    useStateImpl.mockReturnValue({
      value: { id: 'u-2', email: 'b@c.com', emailVerifiedAt: null, createdAt: new Date() }
    })
    buildOpenFeatureContextHeaders.mockResolvedValue({ headers: [], encodedLength: 0 })

    const { provide } = await runPlugin()
    const ctx = provide.featureFlagContext() as { traits: { emailVerified: boolean } }
    expect(ctx.traits.emailVerified).toBe(false)
  })

  it('passes through non-Date createdAt values as-is', async () => {
    const isoString = '2024-02-01T00:00:00Z'
    useStateImpl.mockReturnValue({
      value: { id: 'u-3', email: 'c@d.com', emailVerifiedAt: null, createdAt: isoString as unknown as Date }
    })
    buildOpenFeatureContextHeaders.mockResolvedValue({ headers: [], encodedLength: 0 })

    const { provide } = await runPlugin()
    const ctx = provide.featureFlagContext() as { traits: { userCreatedAt: string } }
    expect(ctx.traits.userCreatedAt).toBe(isoString)
  })

  it('wraps globalThis.$fetch so subsequent calls attach the encoded context headers', async () => {
    const inner = vi.fn(async () => ({ ok: true }))
    globalThis.$fetch = inner as unknown as typeof globalThis.$fetch
    buildOpenFeatureContextHeaders.mockResolvedValue({
      headers: [['x-of-ctx-enc', 'json+gzip+base64url'], ['x-of-ctx', 'abc']] as [string, string][],
      encodedLength: 3
    })

    await runPlugin()
    expect(globalThis.$fetch).not.toBe(inner)

    await globalThis.$fetch('/api/something', { headers: { 'x-custom': 'keep' } } as Parameters<typeof globalThis.$fetch>[1])

    expect(inner).toHaveBeenCalledTimes(1)
    const call = inner.mock.calls[0] as unknown as [string, { headers: Headers }]
    const sentHeaders = call[1].headers
    expect(sentHeaders.get('x-of-ctx-enc')).toBe('json+gzip+base64url')
    expect(sentHeaders.get('x-of-ctx')).toBe('abc')
    expect(sentHeaders.get('x-custom')).toBe('keep')
  })

  it('skips attaching headers but warns when payload exceeds MAX_CHUNKS', async () => {
    const inner = vi.fn(async () => ({ ok: true }))
    globalThis.$fetch = inner as unknown as typeof globalThis.$fetch
    buildOpenFeatureContextHeaders.mockResolvedValue({
      headers: [['x-of-ctx-enc', 'json+gzip+base64url']] as [string, string][],
      encodedLength: 1000000,
      chunkCount: 100
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await runPlugin()
    await globalThis.$fetch('/api/huge')
    const sent = (inner.mock.calls[0] as unknown as [string, { headers: Headers }])[1].headers
    expect(sent.get('x-of-ctx-enc')).toBeNull()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('warns and still calls the underlying fetch when encoding throws', async () => {
    const inner = vi.fn(async () => ({ ok: true }))
    globalThis.$fetch = inner as unknown as typeof globalThis.$fetch
    buildOpenFeatureContextHeaders.mockRejectedValue(new Error('encode failed'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await runPlugin()
    await globalThis.$fetch('/api/anything')

    expect(inner).toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  describe('origin scoping', () => {
    const setup = async () => {
      vi.stubGlobal('location', { origin: 'https://app.example.com', href: 'https://app.example.com/page' })
      const inner = vi.fn(async () => ({ ok: true }))
      globalThis.$fetch = inner as unknown as typeof globalThis.$fetch
      useStateImpl.mockReturnValue({
        value: { id: 'u-1', email: 'private@example.com', emailVerifiedAt: null, createdAt: new Date() }
      })
      buildOpenFeatureContextHeaders.mockResolvedValue({
        headers: [['x-of-ctx', 'abc']] as [string, string][],
        encodedLength: 3
      })
      await runPlugin()
      return inner
    }

    const sentHeaders = (inner: ReturnType<typeof vi.fn>) =>
      new Headers((inner.mock.calls[0] as unknown as [string, { headers?: HeadersInit } | undefined])[1]?.headers)

    it.each([
      ['https://api.third-party.com/v1/data'],
      ['//cdn.third-party.com/x.json'],
      ['http://app.example.com/insecure']
    ])('sends no context headers to a different origin (%s)', async (url) => {
      const inner = await setup()
      await globalThis.$fetch(url)
      expect(sentHeaders(inner).get('x-of-ctx')).toBeNull()
      expect(buildOpenFeatureContextHeaders).not.toHaveBeenCalled()
    })

    it('sends no context headers when baseURL points at another origin', async () => {
      const inner = await setup()
      await globalThis.$fetch('/v1/data', { baseURL: 'https://api.third-party.com' } as Parameters<typeof globalThis.$fetch>[1])
      expect(sentHeaders(inner).get('x-of-ctx')).toBeNull()
    })

    it.each([
      ['/api/feature-flags'],
      ['https://app.example.com/api/orders'],
      [new URL('https://app.example.com/api/x')]
    ])('attaches context headers to same-origin requests (%s)', async (url) => {
      const inner = await setup()
      await globalThis.$fetch(url as string)
      expect(sentHeaders(inner).get('x-of-ctx')).toBe('abc')
    })

    it('treats absolute URLs as cross-origin when location is unavailable', async () => {
      const { isSameOriginRequest } = await import('../../src/runtime/plugins/openfeature-context.client')
      expect(isSameOriginRequest('https://anywhere.example.com')).toBe(false)
      expect(isSameOriginRequest('/relative')).toBe(true)
      expect(isSameOriginRequest({ url: '/relative' } as Request)).toBe(true)
    })

    it('treats an unparsable absolute URL as cross-origin', async () => {
      vi.stubGlobal('location', { origin: 'https://app.example.com' })
      const { isSameOriginRequest } = await import('../../src/runtime/plugins/openfeature-context.client')
      expect(isSameOriginRequest('http://[bad')).toBe(false)
    })
  })

  describe('trait allowlist', () => {
    it('sends only the configured traits', async () => {
      runtimeConfig.mockReturnValue({ public: { openFeature: { clientContext: { traits: ['locale', 'userId'] } } } })
      useStateImpl.mockReturnValue({
        value: { id: 'u-9', email: 'private@example.com', emailVerifiedAt: null, createdAt: new Date() }
      })

      const { provide } = await runPlugin()
      const ctx = provide.featureFlagContext() as { targetingKey?: string, traits: Record<string, unknown> }
      expect(ctx.targetingKey).toBe('u-9')
      expect(ctx.traits).toEqual({ locale: 'en-US', userId: 'u-9' })
    })

    it('sends no traits for an empty allowlist', async () => {
      runtimeConfig.mockReturnValue({ public: { openFeature: { clientContext: { traits: [] } } } })
      const { provide } = await runPlugin()
      expect((provide.featureFlagContext() as { traits: object }).traits).toEqual({})
    })
  })
})
