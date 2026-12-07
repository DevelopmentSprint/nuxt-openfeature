import type { OpenFeatureClientContextOptions, OpenFeatureModuleOptions, OpenFeatureProviderConfig } from '../types'

const DEFAULT_FLAG_ROUTE_BASE = '/api/feature-flags'

const trimSlashes = (value: string): string => value.replace(/\/+$/, '')

/**
 * Normalize the route base: leading slash enforced, every trailing slash
 * removed. A root mount (`'/'`) would make `/:key` swallow every app page, so
 * it falls back to the default.
 */
export const normalizeFlagRouteBase = (value?: string): string => {
  const trimmed = trimSlashes(value?.trim() ?? '')
  if (!trimmed) {
    return DEFAULT_FLAG_ROUTE_BASE
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

export type NormalizedOpenFeatureOptions = {
  runtime: Required<Pick<OpenFeatureModuleOptions, 'providers' | 'publicFlags'>> & {
    flagRouteBase: string
    diagnostics: { enabled: boolean }
    restrictKeyEndpoint: boolean
  }
  public: {
    flagRouteBase: string
    clientContext?: OpenFeatureClientContextOptions
  }
}

export const normalizeOpenFeatureOptions = (
  moduleOptions: OpenFeatureModuleOptions,
  existingRuntimeOptions?: OpenFeatureModuleOptions,
  existingPublicOptions?: { flagRouteBase?: string }
): NormalizedOpenFeatureOptions => {
  const flagRouteBase = normalizeFlagRouteBase(moduleOptions.flagRouteBase || existingPublicOptions?.flagRouteBase)
  const existingProviders = existingRuntimeOptions?.providers ?? []
  const incomingProviders = moduleOptions.providers ?? []
  const providers: OpenFeatureProviderConfig[] = [...existingProviders, ...incomingProviders]

  return {
    runtime: {
      providers,
      publicFlags: moduleOptions.publicFlags ?? existingRuntimeOptions?.publicFlags ?? {},
      flagRouteBase,
      // Deprecated open defaults; the next minor release flips both.
      diagnostics: {
        enabled: moduleOptions.diagnostics?.enabled ?? existingRuntimeOptions?.diagnostics?.enabled ?? true
      },
      restrictKeyEndpoint: moduleOptions.restrictKeyEndpoint ?? existingRuntimeOptions?.restrictKeyEndpoint ?? false
    },
    public: {
      flagRouteBase,
      ...(moduleOptions.clientContext ? { clientContext: moduleOptions.clientContext } : {})
    }
  }
}

/**
 * Merge `openFeature` config from a layered Nuxt config chain into a single
 * `OpenFeatureModuleOptions`. Input follows `nuxt.options._layers` order:
 * the app first (index 0), then each extended layer, nearest parent first.
 *
 * Semantics:
 * - `providers`: concatenated in layer order, so the app's providers come
 *   FIRST and win under `FirstMatchStrategy`. Parent layers act as fallbacks.
 * - `publicFlags`: merged; on a key collision the layer nearer the app wins.
 *   `undefined` when no layer defines any, so existing runtime config is kept.
 * - `flagRouteBase`, `clientContext`, `diagnostics.enabled`,
 *   `restrictKeyEndpoint`: the first layer that defines one wins.
 */
export const mergeOpenFeatureLayerOptions = (
  layered: ReadonlyArray<OpenFeatureModuleOptions | undefined>
): OpenFeatureModuleOptions => {
  const providers: OpenFeatureProviderConfig[] = []
  let mergedPublicFlags: OpenFeatureModuleOptions['publicFlags']
  let mergedFlagRouteBase: string | undefined
  let mergedClientContext: OpenFeatureClientContextOptions | undefined
  let mergedDiagnosticsEnabled: boolean | undefined
  let mergedRestrictKeyEndpoint: boolean | undefined

  for (const layer of layered) {
    if (!layer) continue
    if (Array.isArray(layer.providers)) {
      providers.push(...layer.providers)
    }
    if (layer.publicFlags) {
      // Earlier (app-nearer) layers win: spread their values last.
      mergedPublicFlags = { ...layer.publicFlags, ...mergedPublicFlags }
    }
    mergedFlagRouteBase ??= layer.flagRouteBase || undefined
    mergedClientContext ??= layer.clientContext
    mergedDiagnosticsEnabled ??= layer.diagnostics?.enabled
    mergedRestrictKeyEndpoint ??= layer.restrictKeyEndpoint
  }

  return {
    providers,
    publicFlags: mergedPublicFlags,
    flagRouteBase: mergedFlagRouteBase,
    ...(mergedClientContext ? { clientContext: mergedClientContext } : {}),
    ...(mergedDiagnosticsEnabled !== undefined ? { diagnostics: { enabled: mergedDiagnosticsEnabled } } : {}),
    ...(mergedRestrictKeyEndpoint !== undefined ? { restrictKeyEndpoint: mergedRestrictKeyEndpoint } : {})
  }
}

type LayerLike = {
  config?: {
    openFeature?: OpenFeatureModuleOptions
    modules?: unknown[]
  }
}

/**
 * Read one layer's `openFeature` config, including options passed inline in
 * that layer's `modules` array (`[['@developmentsprint/nuxt-openfeature', {...}]]`).
 * As in Nuxt's own option resolution, inline options take precedence over the
 * config key within the same layer.
 */
export const readLayerOpenFeatureOptions = (
  layer: LayerLike,
  isOwnModule: (entry: unknown) => boolean
): OpenFeatureModuleOptions | undefined => {
  const keyed = layer.config?.openFeature
  const inline = (layer.config?.modules ?? [])
    .filter((entry): entry is [unknown, OpenFeatureModuleOptions] =>
      Array.isArray(entry) && isOwnModule(entry[0]) && typeof entry[1] === 'object' && entry[1] !== null)
    .map(entry => entry[1])

  if (inline.length === 0) {
    return keyed
  }
  return mergeOpenFeatureLayerOptions([...inline, keyed])
}

/**
 * The open endpoint defaults are deprecated and flip to secure defaults in the
 * next minor release. Warn on every build that relies on them so the change
 * is never a surprise.
 */
export const warnDeprecatedEndpointDefaults = (
  options: OpenFeatureModuleOptions,
  existingRuntime: OpenFeatureModuleOptions,
  flagRouteBase: string,
  logger: { warn: (message: string) => void }
): void => {
  if ((options.diagnostics?.enabled ?? existingRuntime.diagnostics?.enabled) === undefined) {
    logger.warn(
      `DEPRECATED: ${flagRouteBase}/diagnostics is served without authentication because `
      + '`openFeature.diagnostics.enabled` is not set. The next minor release disables it outside '
      + 'development by default. Set `diagnostics: { enabled: false }` (recommended for production) '
      + 'or `true` to keep it, and protect it with your own middleware.'
    )
  }
  if ((options.restrictKeyEndpoint ?? existingRuntime.restrictKeyEndpoint) === undefined) {
    logger.warn(
      `DEPRECATED: ${flagRouteBase}/:key evaluates any flag your providers know, including ones `
      + 'not in `publicFlags`, because `openFeature.restrictKeyEndpoint` is not set. The next minor '
      + 'release defaults it to `true`. Set `restrictKeyEndpoint: true` (recommended) or `false` to keep '
      + 'the current behaviour.'
    )
  }
}

export { DEFAULT_FLAG_ROUTE_BASE }
