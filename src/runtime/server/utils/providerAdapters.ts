import { InMemoryProvider, type Provider } from '@openfeature/server-sdk'

import { buildEnvFlags, type FlagDefinition } from './envFlags'

export type ProviderType = 'in-memory' | 'env' | 'flagsmith' | 'posthog' | 'vercel' | 'octopus'

export type ProviderConfig = {
  type: ProviderType
  envPrefix?: string
  flags?: Record<string, FlagDefinition>
  options?: Record<string, unknown>
  providerOptions?: Record<string, unknown>
}

export type DiagnosticFlag = {
  key: string
  enabled: boolean
  value: unknown
}

export type DiagnosticEntry = {
  type: ProviderType
  flags: DiagnosticFlag[]
}

/** Server-only values the module resolved at build time. */
export type ProviderBuildContext = {
  appMetadata?: {
    name?: string
    version?: string
  }
}

export type ProviderAdapter = {
  build: (config: ProviderConfig, context?: ProviderBuildContext) => Promise<Provider>
  getDiagnostics: (config: ProviderConfig) => Promise<DiagnosticEntry>
}

const DEFAULT_ENV_PREFIX = 'OPENFEATURE_FLAG_'

const flagDefinitionsToDiagnostics = (
  flags: Record<string, FlagDefinition> | undefined
): DiagnosticFlag[] =>
  Object.entries(flags ?? {}).map(([key, definition]) => ({
    key,
    enabled: definition.disabled ? false : true,
    value: definition.variants?.[definition.defaultVariant] ?? null
  }))

export const adapters: Record<ProviderType, ProviderAdapter> = {
  'in-memory': {
    build: async config => new InMemoryProvider(config.flags ?? {}),
    getDiagnostics: async config => ({
      type: 'in-memory',
      flags: flagDefinitionsToDiagnostics(config.flags)
    })
  },

  env: {
    build: async (config) => {
      const envPrefix = config.envPrefix ?? DEFAULT_ENV_PREFIX
      return new InMemoryProvider(buildEnvFlags(envPrefix))
    },
    getDiagnostics: async (config) => {
      const envPrefix = config.envPrefix ?? DEFAULT_ENV_PREFIX
      return {
        type: 'env',
        flags: flagDefinitionsToDiagnostics(buildEnvFlags(envPrefix))
      }
    }
  },

  flagsmith: {
    build: async (config) => {
      const { buildFlagsmithProvider } = await import('../plugins/flagsmith')
      return buildFlagsmithProvider({
        flagsmith: config.options,
        provider: config.providerOptions
      })
    },
    getDiagnostics: async (config) => {
      try {
        const { fetchFlagsmithEnvironmentFlags } = await import('../plugins/flagsmith')
        const flags = await fetchFlagsmithEnvironmentFlags({ flagsmith: config.options })
        return { type: 'flagsmith', flags }
      }
      catch {
        return { type: 'flagsmith', flags: [] }
      }
    }
  },

  posthog: {
    build: async (config) => {
      const { buildPosthogProvider } = await import('../plugins/posthog')
      return buildPosthogProvider({
        posthog: config.options as Parameters<typeof buildPosthogProvider>[0] extends infer T ? T extends { posthog?: infer P } ? P : never : never,
        sendFeatureFlagEvents: (config.providerOptions as { sendFeatureFlagEvents?: boolean } | undefined)?.sendFeatureFlagEvents
      })
    },
    getDiagnostics: async () => ({ type: 'posthog', flags: [] })
  },

  vercel: {
    build: async (config) => {
      const { buildVercelProvider } = await import('../plugins/vercel')
      return buildVercelProvider({
        options: config.options as Parameters<typeof buildVercelProvider>[0] extends infer T ? T extends { options?: infer P } ? P : never : never,
        providerOptions: config.providerOptions as Parameters<typeof buildVercelProvider>[0] extends infer T ? T extends { providerOptions?: infer P } ? P : never : never
      })
    },
    getDiagnostics: async () => ({ type: 'vercel', flags: [] })
  },

  octopus: {
    build: async (config, context) => {
      const { buildOctopusProvider } = await import('../plugins/octopus')
      type OctopusOptions = NonNullable<Parameters<typeof buildOctopusProvider>[0]>
      return buildOctopusProvider({
        options: config.options as OctopusOptions['options'],
        providerOptions: config.providerOptions as OctopusOptions['providerOptions'],
        appMetadata: context?.appMetadata
      })
    },
    // The Octopus SDK has no flag-enumeration API.
    getDiagnostics: async () => ({ type: 'octopus', flags: [] })
  }
}

export const getAdapter = (type: string): ProviderAdapter | undefined =>
  (adapters as Record<string, ProviderAdapter>)[type]
