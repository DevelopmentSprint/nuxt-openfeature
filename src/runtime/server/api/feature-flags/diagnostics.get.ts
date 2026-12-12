import { createError, defineEventHandler } from 'h3'
import { useRuntimeConfig } from 'nitropack/runtime'

import { getAdapter, type ProviderConfig } from '../../utils/providerAdapters'
import { sanitizeProvider } from '../../utils/diagnosticsRedaction'

type DiagnosticsRuntimeConfig = {
  providers?: unknown
  diagnostics?: { enabled?: boolean }
}

export default defineEventHandler(async (event) => {
  const runtimeConfig = useRuntimeConfig(event)
  const moduleConfig = runtimeConfig.openFeature as DiagnosticsRuntimeConfig | undefined

  // Checked per request (not only at build time) so a runtime override such as
  // NUXT_OPEN_FEATURE_DIAGNOSTICS_ENABLED=false turns the route off. Served only
  // when explicitly enabled, even if runtime config lacks the value.
  if (moduleConfig?.diagnostics?.enabled !== true) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const rawProviders = moduleConfig?.providers
  const providers = Array.isArray(rawProviders) ? (rawProviders as ProviderConfig[]) : []
  const flagsByProvider = await Promise.all(
    providers.map(async (provider) => {
      const adapter = getAdapter(provider.type)
      if (!adapter) {
        return { type: provider.type, flags: [] }
      }
      return adapter.getDiagnostics(provider)
    })
  )

  return {
    config: {
      flagRouteBase: runtimeConfig.public?.openFeature?.flagRouteBase ?? '/api/feature-flags',
      providers: providers.map(sanitizeProvider)
    },
    flagsByProvider
  }
})
