import { beforeEach, describe, expect, it, vi } from 'vitest'

const registerProviders = vi.fn(async (_configs: unknown) => {})
const useRuntimeConfig = vi.fn()
const defineNitroPlugin = vi.fn<(fn: unknown) => unknown>(fn => fn)
const openFeatureClose = vi.fn(async () => {})

type CloseHandler = () => Promise<void>
const makeNitroApp = () => {
  const handlers: Record<string, CloseHandler[]> = {}
  return {
    handlers,
    hooks: {
      hook: (name: string, handler: CloseHandler) => {
        (handlers[name] ??= []).push(handler)
      }
    }
  }
}
type Plugin = (nitroApp: ReturnType<typeof makeNitroApp>) => Promise<void>

vi.mock('@openfeature/server-sdk', () => ({
  OpenFeature: { close: () => openFeatureClose() }
}))

vi.mock('nitropack/runtime', () => ({
  defineNitroPlugin: (fn: unknown) => defineNitroPlugin(fn),
  useRuntimeConfig: () => useRuntimeConfig()
}))

vi.mock('../../src/runtime/server/utils/providerRegistration', () => ({
  registerProviders: (configs: unknown) => registerProviders(configs as never)
}))

beforeEach(() => {
  registerProviders.mockClear()
  useRuntimeConfig.mockReset()
  defineNitroPlugin.mockClear()
  openFeatureClose.mockReset().mockResolvedValue(undefined)
})

describe('openfeature.server Nitro plugin', () => {
  it('registers providers from runtimeConfig.openFeature.providers', async () => {
    const providers = [{ type: 'in-memory', flags: {} }]
    useRuntimeConfig.mockReturnValueOnce({ openFeature: { providers } })

    const plugin = (await import('../../src/runtime/server/plugins/openfeature.server')).default
    await (plugin as Plugin)(makeNitroApp())

    expect(defineNitroPlugin).toHaveBeenCalled()
    expect(registerProviders).toHaveBeenCalledWith(providers)
  })

  it('registers an empty list when runtimeConfig.openFeature is undefined', async () => {
    useRuntimeConfig.mockReturnValueOnce({})

    const plugin = (await import('../../src/runtime/server/plugins/openfeature.server')).default
    await (plugin as Plugin)(makeNitroApp())

    expect(registerProviders).toHaveBeenCalledWith([])
  })

  it('registers an empty list when providers field is missing', async () => {
    useRuntimeConfig.mockReturnValueOnce({ openFeature: {} })

    const plugin = (await import('../../src/runtime/server/plugins/openfeature.server')).default
    await (plugin as Plugin)(makeNitroApp())

    expect(registerProviders).toHaveBeenCalledWith([])
  })

  it('closes OpenFeature providers on the Nitro close hook', async () => {
    useRuntimeConfig.mockReturnValueOnce({})
    const nitroApp = makeNitroApp()

    const plugin = (await import('../../src/runtime/server/plugins/openfeature.server')).default
    await (plugin as Plugin)(nitroApp)

    expect(openFeatureClose).not.toHaveBeenCalled()
    await Promise.all((nitroApp.handlers.close ?? []).map(handler => handler()))
    expect(openFeatureClose).toHaveBeenCalledTimes(1)
  })

  it('logs instead of throwing when closing providers fails', async () => {
    useRuntimeConfig.mockReturnValueOnce({})
    openFeatureClose.mockRejectedValueOnce(new Error('flush failed'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const nitroApp = makeNitroApp()

    const plugin = (await import('../../src/runtime/server/plugins/openfeature.server')).default
    await (plugin as Plugin)(nitroApp)
    await Promise.all((nitroApp.handlers.close ?? []).map(handler => handler()))

    expect(warn).toHaveBeenCalledWith('[openfeature] Closing providers failed', { error: 'flush failed' })
    warn.mockRestore()
  })
})
