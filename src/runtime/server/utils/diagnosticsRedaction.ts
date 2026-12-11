import type { FlagDefinition } from './envFlags'

export type DiagnosticFlagDefinition = FlagDefinition & { disabled?: boolean }

export type DiagnosticProviderConfig = {
  type: 'in-memory' | 'env' | 'flagsmith' | 'posthog' | 'vercel' | 'octopus'
  envPrefix?: string
  flags?: Record<string, DiagnosticFlagDefinition>
  options?: Record<string, unknown>
  providerOptions?: Record<string, unknown>
}

export type SanitizedProvider = {
  type: DiagnosticProviderConfig['type']
  envPrefix?: string
  flags?: Record<string, DiagnosticFlagDefinition>
  configured: boolean
}

const hasKeys = (value?: Record<string, unknown>): boolean =>
  value !== undefined && value !== null && Object.keys(value).length > 0

/**
 * `configured` means inline options were supplied. Providers configured only
 * through environment variables (the recommended setup) report `false`, as do
 * empty option objects.
 */
export const sanitizeProvider = (provider: DiagnosticProviderConfig): SanitizedProvider => ({
  type: provider.type,
  ...(provider.envPrefix !== undefined ? { envPrefix: provider.envPrefix } : {}),
  ...(provider.flags !== undefined ? { flags: provider.flags } : {}),
  configured: hasKeys(provider.options) || hasKeys(provider.providerOptions)
})
