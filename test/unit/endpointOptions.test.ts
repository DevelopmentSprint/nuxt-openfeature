import { describe, expect, it } from 'vitest'
import { mergeOpenFeatureLayerOptions, normalizeOpenFeatureOptions } from '../../src/utils/options'

describe('endpoint hardening options', () => {
  it('defaults to secure settings outside development', () => {
    const normalized = normalizeOpenFeatureOptions({})
    expect(normalized.runtime.diagnostics).toEqual({ enabled: false })
    expect(normalized.runtime.restrictKeyEndpoint).toBe(true)
  })

  it('serves diagnostics by default in development only', () => {
    expect(normalizeOpenFeatureOptions({}, undefined, undefined, { dev: true }).runtime.diagnostics).toEqual({ enabled: true })
    expect(normalizeOpenFeatureOptions({}, undefined, undefined, { dev: false }).runtime.diagnostics).toEqual({ enabled: false })
    // The key endpoint stays restricted in development too.
    expect(normalizeOpenFeatureOptions({}, undefined, undefined, { dev: true }).runtime.restrictKeyEndpoint).toBe(true)
  })

  it('honours explicit settings over the defaults, in either direction', () => {
    const opened = normalizeOpenFeatureOptions({ diagnostics: { enabled: true }, restrictKeyEndpoint: false })
    expect(opened.runtime.diagnostics).toEqual({ enabled: true })
    expect(opened.runtime.restrictKeyEndpoint).toBe(false)

    const closed = normalizeOpenFeatureOptions({ diagnostics: { enabled: false } }, undefined, undefined, { dev: true })
    expect(closed.runtime.diagnostics).toEqual({ enabled: false })
  })

  it('falls back to programmatic runtime config', () => {
    const normalized = normalizeOpenFeatureOptions({}, { diagnostics: { enabled: true }, restrictKeyEndpoint: false })
    expect(normalized.runtime.diagnostics).toEqual({ enabled: true })
    expect(normalized.runtime.restrictKeyEndpoint).toBe(false)
  })

  it('merges both options first-defined across layers (app wins)', () => {
    const merged = mergeOpenFeatureLayerOptions([
      { restrictKeyEndpoint: false },
      { diagnostics: { enabled: false }, restrictKeyEndpoint: true },
      { diagnostics: { enabled: true } }
    ])
    expect(merged.diagnostics).toEqual({ enabled: false })
    expect(merged.restrictKeyEndpoint).toBe(false)
  })
})
