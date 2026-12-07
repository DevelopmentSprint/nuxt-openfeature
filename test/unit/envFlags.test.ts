import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildEnvFlags } from '../../src/runtime/server/utils/envFlags'

describe('buildEnvFlags', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('maps prefixed env vars to flags', () => {
    vi.stubEnv('OPENFEATURE_FLAG_BENEFICIARIES_ENABLED', 'true')
    vi.stubEnv('OPENFEATURE_FLAG_EXPERIMENT_NAME', 'rollover-v2')

    const flags = buildEnvFlags('OPENFEATURE_FLAG_')

    expect(flags['beneficiaries-enabled']).toBeDefined()
    expect(flags['beneficiaries-enabled']?.defaultVariant).toBe('on')
    expect(flags['experiment-name']?.variants.value).toBe('rollover-v2')
  })

  it('skips a prefixed variable with an empty suffix', () => {
    vi.stubEnv('TESTPFX_', 'true')
    vi.stubEnv('TESTPFX_REAL', 'true')
    const flags = buildEnvFlags('TESTPFX_')
    expect(Object.keys(flags)).toEqual(['real'])
  })

  it('keeps numeric-looking values as strings', () => {
    vi.stubEnv('TESTNUM_MAX_ITEMS', '25')
    const flags = buildEnvFlags('TESTNUM_')
    expect(flags['max-items']?.variants.value).toBe('25')
  })
})
