import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Runs the module's setup() directly against a stubbed @nuxt/kit. The
// integration tests cover the same code through loadNuxt, but Nuxt loads the
// module with its own loader, which Vitest 4's coverage does not attribute;
// these tests keep setup's branches measured and pin its observable effects.
const kit = vi.hoisted(() => ({
  addComponentsDir: vi.fn(),
  addImportsDir: vi.fn(),
  addPlugin: vi.fn(),
  addServerHandler: vi.fn(),
  addServerImportsDir: vi.fn(),
  addServerPlugin: vi.fn(),
  warn: vi.fn()
}))

vi.mock('@nuxt/kit', () => ({
  ...kit,
  createResolver: () => ({ resolve: (path: string) => path }),
  defineNuxtModule: (definition: unknown) => definition,
  useLogger: () => ({ warn: kit.warn })
}))

type FakeNuxt = {
  options: {
    rootDir?: string
    dev?: boolean
    _layers?: Array<{ config?: Record<string, unknown> }>
    runtimeConfig: Record<string, unknown> & { public?: Record<string, unknown> }
  }
}

type ModuleDefinition = {
  setup: (options: Record<string, unknown>, nuxt: FakeNuxt) => void
}

const loadModule = async () => (await import('../../src/module')).default as unknown as ModuleDefinition

const handlerRoutes = () => kit.addServerHandler.mock.calls.map(([handler]) => (handler as { route: string }).route)

describe('module setup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('uses the module options when Nuxt reports no layers, and creates public runtime config', async () => {
    const mod = await loadModule()
    const nuxt: FakeNuxt = { options: { runtimeConfig: {} } }

    mod.setup({ providers: [{ type: 'env' }], flagRouteBase: '/flags/', publicFlags: { beta: true } }, nuxt)

    expect(handlerRoutes()).toEqual(['/flags', '/flags/:key', '/flags/diagnostics'])
    expect(nuxt.options.runtimeConfig.openFeature).toMatchObject({ providers: [{ type: 'env' }], publicFlags: { beta: true } })
    // publicFlags is server-only runtime config; the client sees the route base.
    expect(nuxt.options.runtimeConfig.public).toEqual({ openFeature: { flagRouteBase: '/flags' } })
  })

  it('captures the host app identity into server-only runtime config', async () => {
    const rootDir = mkdtempSync(path.join(tmpdir(), 'module-setup-'))
    try {
      writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: '@acme/storefront', version: '3.1.0' }))
      const mod = await loadModule()
      const nuxt: FakeNuxt = { options: { rootDir, runtimeConfig: {} } }

      mod.setup({ providers: [{ type: 'octopus' }] }, nuxt)

      expect(nuxt.options.runtimeConfig.openFeature).toMatchObject({ appMetadata: { name: 'acme-storefront', version: '3.1.0' } })
      expect(JSON.stringify(nuxt.options.runtimeConfig.public)).not.toContain('acme-storefront')
    }
    finally {
      rmSync(rootDir, { recursive: true, force: true })
    }
  })

  it('records empty app metadata when the root has no package.json', async () => {
    const mod = await loadModule()
    const nuxt: FakeNuxt = { options: { runtimeConfig: {} } }

    mod.setup({ providers: [] }, nuxt)

    expect(nuxt.options.runtimeConfig.openFeature).toMatchObject({ appMetadata: {} })
  })

  it('merges layers app-first, matching inline entries by module name or module object', async () => {
    const mod = await loadModule()
    const nuxt: FakeNuxt = {
      options: {
        _layers: [
          { config: { modules: [[mod, { publicFlags: { shared: 'app' }, restrictKeyEndpoint: true }]] } },
          {
            config: {
              modules: [['@developmentsprint/nuxt-openfeature', {
                publicFlags: { shared: 'parent', parentOnly: 1 },
                diagnostics: { enabled: false }
              }]]
            }
          }
        ],
        runtimeConfig: {
          openFeature: { secretFromRuntime: 'kept' },
          public: { other: 'kept', openFeature: { flagRouteBase: '/from-runtime' } }
        }
      }
    }

    mod.setup({}, nuxt)

    expect(handlerRoutes()[0]).toBe('/from-runtime')
    expect(nuxt.options.runtimeConfig.openFeature).toMatchObject({
      secretFromRuntime: 'kept',
      restrictKeyEndpoint: true,
      diagnostics: { enabled: false },
      publicFlags: { shared: 'app', parentOnly: 1 }
    })
    expect(nuxt.options.runtimeConfig.public).toMatchObject({
      other: 'kept',
      openFeature: { flagRouteBase: '/from-runtime' }
    })
    // The module no longer warns about endpoint defaults.
    expect(kit.warn).not.toHaveBeenCalled()
  })

  it('applies the secure endpoint defaults in a production build, without warnings', async () => {
    const mod = await loadModule()
    const nuxt: FakeNuxt = { options: { dev: false, _layers: [{ config: {} }], runtimeConfig: {} } }

    mod.setup({}, nuxt)

    expect(nuxt.options.runtimeConfig.openFeature).toMatchObject({ restrictKeyEndpoint: true, diagnostics: { enabled: false } })
    expect(kit.warn).not.toHaveBeenCalled()
  })

  it('serves diagnostics by default under nuxt dev', async () => {
    const mod = await loadModule()
    const nuxt: FakeNuxt = { options: { dev: true, _layers: [{ config: {} }], runtimeConfig: {} } }

    mod.setup({}, nuxt)

    expect(nuxt.options.runtimeConfig.openFeature).toMatchObject({ restrictKeyEndpoint: true, diagnostics: { enabled: true } })
  })
})
