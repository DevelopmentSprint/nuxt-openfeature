import {
  addComponentsDir,
  addImportsDir,
  addPlugin,
  addServerHandler,
  addServerImportsDir,
  addServerPlugin,
  createResolver,
  defineNuxtModule,
  useLogger
} from '@nuxt/kit'
import {
  mergeOpenFeatureLayerOptions,
  normalizeOpenFeatureOptions,
  readLayerOpenFeatureOptions,
  warnDeprecatedEndpointDefaults
} from './utils/options'
import { readAppMetadata } from './utils/appMetadata'
import type { OpenFeatureModuleOptions, OpenFeatureProviderConfig } from './types'

export type {
  OpenFeatureClientContextOptions,
  OpenFeatureDiagnosticsOptions,
  OpenFeatureFlagDefinition,
  OpenFeatureFlagValue,
  OpenFeatureModuleOptions,
  OpenFeatureProviderConfig,
  OpenFeatureProviderType
} from './types'

const MODULE_NAME = '@developmentsprint/nuxt-openfeature'

const OpenFeatureModule = defineNuxtModule<OpenFeatureModuleOptions>({
  meta: {
    name: MODULE_NAME,
    configKey: 'openFeature',
    compatibility: {
      nuxt: '>=4.0.0'
    }
  },
  defaults: {
    providers: [],
    flagRouteBase: '/api/feature-flags',
    publicFlags: {}
  },
  setup(moduleOptions, nuxt) {
    const resolver = createResolver(import.meta.url)
    const existingRuntime = (nuxt.options.runtimeConfig.openFeature || {}) as OpenFeatureModuleOptions
    const existingPublic = (nuxt.options.runtimeConfig.public?.openFeature || {}) as { flagRouteBase?: string }

    // Layer chain: nuxt.options._layers is app-first (c12 loads the project's
    // own config, then each extended layer). moduleOptions is already defu-merged
    // across layers, so it cannot tell the app's values from a parent's; read
    // each layer's raw config (config key plus inline module options) instead.
    const isOwnModule = (entry: unknown) => entry === MODULE_NAME || entry === OpenFeatureModule
    const layers = nuxt.options._layers ?? []
    const layered = layers.map(layer => readLayerOpenFeatureOptions(layer, isOwnModule))
    const layerMerged = mergeOpenFeatureLayerOptions(layers.length > 0 ? layered : [moduleOptions])

    const normalized = normalizeOpenFeatureOptions(layerMerged, existingRuntime, existingPublic)
    const flagRouteBase = normalized.public.flagRouteBase

    warnDeprecatedEndpointDefaults(layerMerged, existingRuntime, flagRouteBase, useLogger('nuxt-openfeature'))

    addImportsDir(resolver.resolve('./runtime/composables'))
    addServerImportsDir(resolver.resolve('./runtime/server/utils'))
    addComponentsDir({
      path: resolver.resolve('./runtime/components'),
      pathPrefix: false
    })

    addPlugin({
      src: resolver.resolve('./runtime/plugins/openfeature-context.client'),
      mode: 'client'
    })

    addServerHandler({
      route: flagRouteBase,
      handler: resolver.resolve('./runtime/server/api/feature-flags/index.get')
    })
    addServerHandler({
      route: `${flagRouteBase}/:key`,
      handler: resolver.resolve('./runtime/server/api/feature-flags/[key].get')
    })
    addServerHandler({
      route: `${flagRouteBase}/diagnostics`,
      handler: resolver.resolve('./runtime/server/api/feature-flags/diagnostics.get')
    })

    addServerPlugin(resolver.resolve('./runtime/server/plugins/openfeature.server'))

    nuxt.options.runtimeConfig.openFeature = {
      ...(existingRuntime as Record<string, unknown>),
      ...(normalized.runtime as unknown as Record<string, unknown>),
      providers: normalized.runtime.providers as OpenFeatureProviderConfig[],
      // Server-only: identifies the host app to providers that report it
      // (Octopus's X-Octopus-Client header). Never copied to public config.
      appMetadata: readAppMetadata(nuxt.options.rootDir)
    }

    nuxt.options.runtimeConfig.public = {
      ...(nuxt.options.runtimeConfig.public ?? {}),
      openFeature: {
        ...existingPublic,
        ...normalized.public
      }
    }
  }
})

export default OpenFeatureModule
