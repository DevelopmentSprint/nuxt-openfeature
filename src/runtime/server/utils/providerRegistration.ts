import { FirstMatchStrategy, MultiProvider, OpenFeature, type Provider } from '@openfeature/server-sdk'

import { adapters, getAdapter, type ProviderBuildContext, type ProviderConfig } from './providerAdapters'

export type ProviderRegistrationConfig = ProviderConfig

export type ProviderLogger = {
  warn: (message: string, context?: Record<string, unknown>) => void
}

const consoleLogger: ProviderLogger = {
  warn: (message, context) => {
    if (context) {
      console.warn(message, context)
    }
    else {
      console.warn(message)
    }
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const buildProvider = async (
  config: ProviderRegistrationConfig,
  context: ProviderBuildContext = {}
): Promise<Provider> => {
  const adapter = getAdapter(config.type)
  if (!adapter) {
    // Fail loudly: a typo such as 'flagsmth' must not pass as an empty provider.
    throw new Error(`Unknown OpenFeature provider type "${String(config.type)}". Expected one of: ${Object.keys(adapters).join(', ')}.`)
  }
  return adapter.build(config, context)
}

const tryBuildProvider = async (
  config: ProviderRegistrationConfig,
  logger: ProviderLogger,
  context: ProviderBuildContext
): Promise<Provider | null> => {
  try {
    return await buildProvider(config, context)
  }
  catch (error) {
    logger.warn('OpenFeature provider construction failed; provider will be skipped.', {
      providerType: config.type,
      error: errorMessage(error)
    })
    return null
  }
}

export const registerProviders = async (
  configs: ProviderRegistrationConfig[],
  logger: ProviderLogger = consoleLogger,
  context: ProviderBuildContext = {}
): Promise<void> => {
  if (configs.length === 0) {
    return
  }

  const built: Provider[] = []
  for (const config of configs) {
    const provider = await tryBuildProvider(config, logger, context)
    if (provider) {
      built.push(provider)
    }
  }

  if (built.length === 0) {
    logger.warn('OpenFeature: all configured providers failed to construct; no provider registered. Flag evaluations will return defaults.')
    return
  }

  try {
    if (built.length === 1) {
      const [single] = built
      if (single) {
        await OpenFeature.setProviderAndWait(single)
      }
      return
    }

    const providerEntries = built.map(provider => ({ provider }))
    const multiProviderInput = providerEntries as unknown as ConstructorParameters<typeof MultiProvider>[0]
    await OpenFeature.setProviderAndWait(new MultiProvider(multiProviderInput, new FirstMatchStrategy()))
  }
  catch (error) {
    logger.warn('OpenFeature provider registration failed; flag evaluations will return defaults.', {
      error: errorMessage(error)
    })
  }
}
