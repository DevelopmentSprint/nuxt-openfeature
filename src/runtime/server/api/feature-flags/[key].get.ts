import { createError, defineEventHandler, getQuery, getRouterParam } from 'h3'
import { useRuntimeConfig } from 'nitropack/runtime'

import { evaluateFeatureFlag, getFeatureFlagContext, type FeatureFlagValue } from '../../utils/featureFlags'

// Same budget as the batch endpoint, so a slow provider cannot hold a worker.
const EVALUATION_TIMEOUT_MS = 750

type KeyEndpointRuntimeConfig = {
  publicFlags?: Record<string, FeatureFlagValue>
  restrictKeyEndpoint?: boolean
}

const normalizeBoolean = (value: unknown): boolean | undefined => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()

    if (normalized === 'true' || normalized === '1') {
      return true
    }

    if (normalized === 'false' || normalized === '0') {
      return false
    }
  }

  if (typeof value === 'boolean') {
    return value
  }

  return undefined
}

export default defineEventHandler(async (event) => {
  const flagKey = getRouterParam(event, 'key')

  if (!flagKey) {
    return {
      enabled: false
    }
  }

  const config = useRuntimeConfig(event).openFeature as KeyEndpointRuntimeConfig | undefined
  // Restricted unless explicitly opened, even if runtime config lacks the value.
  if (config?.restrictKeyEndpoint !== false && !Object.hasOwn(config?.publicFlags ?? {}, flagKey)) {
    throw createError({ statusCode: 404, statusMessage: 'Feature flag not found' })
  }

  const query = getQuery(event)
  const defaultValue = normalizeBoolean(query.default) ?? false

  const context = getFeatureFlagContext(event)
  const enabled = await evaluateFeatureFlag(flagKey, defaultValue, context, { timeoutMs: EVALUATION_TIMEOUT_MS })

  return {
    enabled
  }
})
