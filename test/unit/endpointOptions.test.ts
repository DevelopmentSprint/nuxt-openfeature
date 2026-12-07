import { describe, expect, it, vi } from 'vitest'
import {
  mergeOpenFeatureLayerOptions,
  normalizeOpenFeatureOptions,
  warnDeprecatedEndpointDefaults
} from '../../src/utils/options'

describe('endpoint hardening options', () => {
  it('keeps the deprecated open defaults when unset', () => {
    const normalized = normalizeOpenFeatureOptions({})
    expect(normalized.runtime.diagnostics).toEqual({ enabled: true })
    expect(normalized.runtime.restrictKeyEndpoint).toBe(false)
  })

  it('honours explicit settings', () => {
    const normalized = normalizeOpenFeatureOptions({ diagnostics: { enabled: false }, restrictKeyEndpoint: true })
    expect(normalized.runtime.diagnostics).toEqual({ enabled: false })
    expect(normalized.runtime.restrictKeyEndpoint).toBe(true)
  })

  it('falls back to programmatic runtime config', () => {
    const normalized = normalizeOpenFeatureOptions({}, { diagnostics: { enabled: false }, restrictKeyEndpoint: true })
    expect(normalized.runtime.diagnostics).toEqual({ enabled: false })
    expect(normalized.runtime.restrictKeyEndpoint).toBe(true)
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

describe('warnDeprecatedEndpointDefaults', () => {
  it('warns about both endpoints when neither option is set', () => {
    const logger = { warn: vi.fn() }
    warnDeprecatedEndpointDefaults({}, {}, '/api/flags', logger)
    expect(logger.warn).toHaveBeenCalledTimes(2)
    expect(logger.warn.mock.calls[0]?.[0]).toMatch(/DEPRECATED: \/api\/flags\/diagnostics/)
    expect(logger.warn.mock.calls[1]?.[0]).toMatch(/DEPRECATED: \/api\/flags\/:key/)
  })

  it('stays quiet once both options are set explicitly, either way', () => {
    const logger = { warn: vi.fn() }
    warnDeprecatedEndpointDefaults({ diagnostics: { enabled: true }, restrictKeyEndpoint: false }, {}, '/x', logger)
    warnDeprecatedEndpointDefaults({}, { diagnostics: { enabled: false }, restrictKeyEndpoint: true }, '/x', logger)
    expect(logger.warn).not.toHaveBeenCalled()
  })
})
