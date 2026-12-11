import { OpenFeature } from '@openfeature/server-sdk'
import { defineNitroPlugin, useRuntimeConfig } from 'nitropack/runtime'

import { registerProviders, type ProviderRegistrationConfig } from '../utils/providerRegistration'

type OpenFeatureRuntimeConfig = {
  providers?: ProviderRegistrationConfig[]
  appMetadata?: { name?: string, version?: string }
}

export default defineNitroPlugin(async (nitroApp) => {
  // Close providers on shutdown so background flushers and pollers (for
  // example PostHog's event queue) finish and release their handles.
  nitroApp.hooks.hook('close', async () => {
    try {
      await OpenFeature.close()
    }
    catch (error) {
      console.warn('[openfeature] Closing providers failed', {
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })

  const runtimeConfig = useRuntimeConfig()
  const moduleConfig = runtimeConfig.openFeature as OpenFeatureRuntimeConfig | undefined
  const providers = moduleConfig?.providers ?? []

  await registerProviders(providers, undefined, { appMetadata: moduleConfig?.appMetadata })
})
