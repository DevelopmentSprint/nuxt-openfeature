import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useState, useRuntimeConfig } from '#imports'

export type UseFeatureFlagOptions = {
  /** Value used when the flag is missing. Refs and getters stay reactive. */
  defaultValue?: MaybeRefOrGetter<FeatureFlagValue | undefined>
}

type JsonPrimitive = string | number | boolean | null
type JsonObject = { [key: string]: JsonValue }
type JsonArray = JsonValue[]
type JsonValue = JsonPrimitive | JsonObject | JsonArray

export type FeatureFlagValue = boolean | string | number | JsonValue

type FeatureFlagsResponse = {
  flags: Record<string, FeatureFlagValue>
}

export const useFeatureFlags = (_options: UseFeatureFlagOptions = {}) => {
  const runtimeConfig = useRuntimeConfig()
  const flagRouteBase = runtimeConfig.public?.openFeature?.flagRouteBase ?? '/api/feature-flags'

  // Get user ID for query key (so flags refetch when user changes)
  const user = useState('auth-user', () => null) as { value: { id: string } | null }

  // Query key includes user ID so flags refetch on login/logout
  const queryKey = computed(() => ['feature-flags', user.value?.id ?? 'anonymous'])

  return useQuery<Record<string, FeatureFlagValue>>({
    queryKey: queryKey as unknown as readonly unknown[],
    queryFn: async () => {
      // Context is automatically added via X-OF-CTX header by the plugin
      const response = await $fetch<FeatureFlagsResponse>(flagRouteBase.replace(/\/$/, ''), {
        credentials: 'include'
      })
      return response.flags ?? {}
    },
    enabled: import.meta.client
  })
}

/**
 * Read one flag. `flagKey` may be a ref or getter (for example
 * `() => props.name`), so the result follows key changes.
 */
export const useFeatureFlag = (flagKey: MaybeRefOrGetter<string>, options: UseFeatureFlagOptions = {}) => {
  const query = useFeatureFlags(options)
  const value = computed<FeatureFlagValue | undefined>(() => {
    const flags = query.data.value ?? {}
    const key = toValue(flagKey)
    // Own properties only: 'toString' or 'constructor' must not read as a flag.
    return Object.hasOwn(flags, key) ? flags[key] : undefined
  })
  const enabled = computed(() => {
    const defaultValue = toValue(options.defaultValue) ?? false
    const v = value.value
    // If flag exists and is boolean, use it
    if (typeof v === 'boolean') {
      return v
    }
    // If flag exists but is non-boolean, evaluate truthiness
    if (v !== undefined) {
      return Boolean(v)
    }
    // Flag doesn't exist - use default
    if (typeof defaultValue === 'boolean') {
      return defaultValue
    }
    return Boolean(defaultValue)
  })

  return {
    value,
    enabled,
    pending: query.isPending,
    error: query.error,
    refresh: query.refetch
  }
}
