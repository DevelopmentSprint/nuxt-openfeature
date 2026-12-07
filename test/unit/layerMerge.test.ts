import { describe, expect, it } from 'vitest'
import {
  mergeOpenFeatureLayerOptions,
  normalizeFlagRouteBase,
  normalizeOpenFeatureOptions,
  readLayerOpenFeatureOptions
} from '../../src/utils/options'

// Input order mirrors nuxt.options._layers: the app first, then extended
// layers nearest-parent first (c12 loads [main config, ...extended layers]).

describe('mergeOpenFeatureLayerOptions', () => {
  it('returns empty providers and undefined publicFlags when no layers configured', () => {
    const result = mergeOpenFeatureLayerOptions([undefined, undefined])
    expect(result).toEqual({
      providers: [],
      publicFlags: undefined,
      flagRouteBase: undefined
    })
  })

  it('passes through a single layer unchanged', () => {
    const result = mergeOpenFeatureLayerOptions([
      {
        providers: [{ type: 'in-memory', flags: {} }],
        publicFlags: { 'flag-a': true },
        flagRouteBase: '/api/x',
        clientContext: { traits: ['locale'] }
      }
    ])
    expect(result).toEqual({
      providers: [{ type: 'in-memory', flags: {} }],
      publicFlags: { 'flag-a': true },
      flagRouteBase: '/api/x',
      clientContext: { traits: ['locale'] }
    })
  })

  it('keeps providers in layer order so the app wins under FirstMatchStrategy', () => {
    const result = mergeOpenFeatureLayerOptions([
      { providers: [{ type: 'vercel' }] }, // app
      { providers: [{ type: 'in-memory', flags: {} }] }, // mid
      { providers: [{ type: 'flagsmith' }] } // root
    ])
    expect(result.providers).toEqual([
      { type: 'vercel' },
      { type: 'in-memory', flags: {} },
      { type: 'flagsmith' }
    ])
  })

  it('preserves provider order within each layer', () => {
    const result = mergeOpenFeatureLayerOptions([
      { providers: [{ type: 'vercel' }, { type: 'in-memory', flags: {} }] }, // app
      { providers: [{ type: 'flagsmith' }, { type: 'env' }] } // root
    ])
    expect(result.providers).toEqual([
      { type: 'vercel' },
      { type: 'in-memory', flags: {} },
      { type: 'flagsmith' },
      { type: 'env' }
    ])
  })

  it('merges publicFlags with the app winning on key collision', () => {
    const result = mergeOpenFeatureLayerOptions([
      { publicFlags: { 'shared': true, 'app-only': 42 } }, // app
      { publicFlags: { 'shared': false, 'parent-only': 'a', 'mid-and-root': 'mid' } }, // mid
      { publicFlags: { 'mid-and-root': 'root' } } // root
    ])
    expect(result.publicFlags).toEqual({
      'shared': true,
      'app-only': 42,
      'parent-only': 'a',
      'mid-and-root': 'mid'
    })
  })

  it('uses the first-defined flagRouteBase (the app overrides parents)', () => {
    expect(
      mergeOpenFeatureLayerOptions([
        { flagRouteBase: '/api/app' },
        {},
        { flagRouteBase: '/api/parent' }
      ]).flagRouteBase
    ).toBe('/api/app')
  })

  it('inherits flagRouteBase from a parent when the app does not set one', () => {
    expect(
      mergeOpenFeatureLayerOptions([
        { providers: [{ type: 'in-memory', flags: {} }] },
        { flagRouteBase: '/api/parent' }
      ]).flagRouteBase
    ).toBe('/api/parent')
  })

  it('uses the first-defined clientContext', () => {
    expect(
      mergeOpenFeatureLayerOptions([
        undefined,
        { clientContext: { traits: ['userId'] } },
        { clientContext: { traits: ['email'] } }
      ]).clientContext
    ).toEqual({ traits: ['userId'] })
  })

  it('ignores undefined layers and empty providers arrays', () => {
    const result = mergeOpenFeatureLayerOptions([
      undefined,
      { providers: [] },
      { providers: [{ type: 'in-memory', flags: {} }] }
    ])
    expect(result.providers).toEqual([{ type: 'in-memory', flags: {} }])
  })

  it('picks up a parent layer when the app defines no openFeature config', () => {
    const result = mergeOpenFeatureLayerOptions([
      undefined, // app has no openFeature key
      {
        providers: [{ type: 'vercel', options: { connectionString: 'vf_server_x' } }],
        publicFlags: { 'notifications-enabled': false }
      }
    ])
    expect(result.providers).toHaveLength(1)
    expect(result.providers?.[0]?.type).toBe('vercel')
    expect(result.publicFlags).toEqual({ 'notifications-enabled': false })
  })
})

describe('readLayerOpenFeatureOptions', () => {
  const isOwnModule = (entry: unknown) => entry === '@developmentsprint/nuxt-openfeature'

  it('returns the config key when there are no inline options', () => {
    const keyed = { flagRouteBase: '/api/keyed' }
    expect(readLayerOpenFeatureOptions({ config: { openFeature: keyed } }, isOwnModule)).toBe(keyed)
    expect(readLayerOpenFeatureOptions({}, isOwnModule)).toBeUndefined()
  })

  it('reads inline module options when there is no config key', () => {
    const result = readLayerOpenFeatureOptions({
      config: {
        modules: [
          '@nuxt/ui',
          ['@other/module', { publicFlags: { ignored: true } }],
          ['@developmentsprint/nuxt-openfeature', { publicFlags: { inline: true }, flagRouteBase: '/api/inline' }]
        ]
      }
    }, isOwnModule)
    expect(result).toEqual({ providers: [], publicFlags: { inline: true }, flagRouteBase: '/api/inline' })
  })

  it('gives inline options precedence over the config key within a layer', () => {
    const result = readLayerOpenFeatureOptions({
      config: {
        modules: [['@developmentsprint/nuxt-openfeature', {
          providers: [{ type: 'env' }],
          publicFlags: { shared: 'inline' },
          flagRouteBase: '/api/inline'
        }]],
        openFeature: {
          providers: [{ type: 'in-memory', flags: {} }],
          publicFlags: { shared: 'keyed', keyedOnly: 1 },
          flagRouteBase: '/api/keyed'
        }
      }
    }, isOwnModule)
    expect(result).toEqual({
      providers: [{ type: 'env' }, { type: 'in-memory', flags: {} }],
      publicFlags: { shared: 'inline', keyedOnly: 1 },
      flagRouteBase: '/api/inline'
    })
  })

  it('ignores a module entry without an options object', () => {
    expect(readLayerOpenFeatureOptions({
      config: { modules: [['@developmentsprint/nuxt-openfeature']] }
    }, isOwnModule)).toBeUndefined()
  })
})

describe('publicFlags preservation', () => {
  it('keeps existing runtime publicFlags when no layer defines publicFlags', () => {
    const merged = mergeOpenFeatureLayerOptions([{ providers: [] }])
    const normalized = normalizeOpenFeatureOptions(merged, { publicFlags: { programmatic: true } })
    expect(normalized.runtime.publicFlags).toEqual({ programmatic: true })
  })
})

describe('normalizeFlagRouteBase trailing slashes', () => {
  it.each([
    ['/api/flags///', '/api/flags'],
    ['api/flags//', '/api/flags'],
    ['/', '/api/feature-flags'],
    ['///', '/api/feature-flags']
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeFlagRouteBase(input)).toBe(expected)
  })
})
