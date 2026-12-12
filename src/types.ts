import type { JsonValue } from '@openfeature/server-sdk'

export type OpenFeatureFlagValue = boolean | string | number | JsonValue

export type OpenFeatureFlagDefinition = {
  variants: Record<string, OpenFeatureFlagValue>
  defaultVariant: string
  disabled?: boolean
}

export type OpenFeatureProviderType = 'in-memory' | 'env' | 'flagsmith' | 'posthog' | 'vercel' | 'octopus'

export type OpenFeatureProviderConfig = {
  type: OpenFeatureProviderType
  envPrefix?: string
  flags?: Record<string, OpenFeatureFlagDefinition>
  options?: Record<string, unknown>
  providerOptions?: Record<string, unknown>
}

/**
 * Controls the evaluation context the browser sends with same-origin requests.
 * Exposed in public runtime config, so it must contain no secrets.
 */
export type OpenFeatureClientContextOptions = {
  /**
   * Allowlist of trait names to send (for example `['locale', 'userId']`).
   * Omit to send every built-in trait: locale, timezone, platform, userAgent,
   * and for signed-in users userId, email, emailVerified and userCreatedAt.
   * `targetingKey` is always sent when a user is signed in.
   */
  traits?: string[]
}

export type OpenFeatureDiagnosticsOptions = {
  /**
   * Serve `GET {flagRouteBase}/diagnostics`. Defaults to `true` in development
   * (`nuxt dev`) and `false` in production builds. The route has no
   * authentication of its own: protect it before enabling it in production.
   */
  enabled?: boolean
}

export type OpenFeatureModuleOptions = {
  providers?: OpenFeatureProviderConfig[]
  flagRouteBase?: string
  publicFlags?: Record<string, OpenFeatureFlagValue>
  clientContext?: OpenFeatureClientContextOptions
  diagnostics?: OpenFeatureDiagnosticsOptions
  /**
   * Limit `GET {flagRouteBase}/:key` to keys listed in `publicFlags`; other
   * keys return 404. Defaults to `true`. Set `false` to let the endpoint
   * evaluate any key your providers know.
   */
  restrictKeyEndpoint?: boolean
}
