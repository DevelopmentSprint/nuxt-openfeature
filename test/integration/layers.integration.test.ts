import { describe, expect, it } from 'vitest'
import { buildNuxt, loadNuxt } from '@nuxt/kit'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const currentDir = dirname(fileURLToPath(import.meta.url))
const fixtureDir = resolve(currentDir, '../fixtures/layered')
const conflictFixtureDir = resolve(currentDir, '../fixtures/layered-conflict')

describe('nuxt-openfeature layered config integration', () => {
  it('inherits openFeature config from a parent layer when the app declares none', async () => {
    const nuxt = await loadNuxt({
      cwd: fixtureDir,
      dev: false,
      ready: true
    })

    try {
      await buildNuxt(nuxt)

      const openFeatureRuntime = nuxt.options.runtimeConfig.openFeature as {
        providers?: Array<{ type: string }>
        publicFlags?: Record<string, unknown>
      }
      const publicRuntime = nuxt.options.runtimeConfig.public?.openFeature as {
        flagRouteBase?: string
      }

      // Parent layer's providers must come through — the bug was that this silently dropped to []
      expect(openFeatureRuntime.providers?.length).toBeGreaterThan(0)
      expect(openFeatureRuntime.providers?.[0]?.type).toBe('in-memory')

      // Parent layer's publicFlags must come through
      expect(openFeatureRuntime.publicFlags?.['notifications-enabled']).toBe(false)
      expect(openFeatureRuntime.publicFlags?.['layer-only-flag']).toBe('fallback')

      // Parent layer's flagRouteBase must come through
      expect(publicRuntime.flagRouteBase).toBe('/api/layered-flags')
    }
    finally {
      await nuxt.close()
    }
  }, 120000)

  it('gives the app precedence over a parent layer and keeps inline module options', async () => {
    const nuxt = await loadNuxt({
      cwd: conflictFixtureDir,
      dev: false,
      ready: true
    })

    try {
      // Nuxt orders _layers app-first; the merge depends on it.
      expect(nuxt.options._layers[0]?.cwd).toBe(conflictFixtureDir)

      const openFeatureRuntime = nuxt.options.runtimeConfig.openFeature as {
        providers?: Array<{ type: string }>
        publicFlags?: Record<string, unknown>
      }
      const publicRuntime = nuxt.options.runtimeConfig.public?.openFeature as {
        flagRouteBase?: string
      }

      // App provider first, so it wins under FirstMatchStrategy.
      expect(openFeatureRuntime.providers?.map(provider => provider.type)).toEqual(['env', 'in-memory'])

      // App wins the collision; parent-only and inline flags are kept.
      expect(openFeatureRuntime.publicFlags).toEqual({
        'inline-flag': true,
        'shared-flag': 'app-default',
        'parent-only-flag': false
      })

      // App route base wins.
      expect(publicRuntime.flagRouteBase).toBe('/api/app-flags')
    }
    finally {
      await nuxt.close()
    }
  }, 120000)
})
