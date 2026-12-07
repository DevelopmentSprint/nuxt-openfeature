import { defineNuxtPlugin, useRuntimeConfig, useState } from '#imports'
import {
  OPENFEATURE_HEADER_LIMITS,
  buildOpenFeatureContextHeaders
} from '../utils/contextHeaders'

type FeatureFlagContext = {
  targetingKey?: string
  traits: Record<string, unknown>
}

type FetchRequest = Parameters<typeof globalThis.$fetch>[0]

type ClientContextOptions = {
  traits?: string[]
}

const ABSOLUTE_URL_PATTERN = /^[a-z][a-z\d+\-.]*:|^\/\//i

const requestUrl = (request: FetchRequest): string => {
  if (typeof request === 'string') return request
  if (request instanceof URL) return request.href
  return (request as Request).url
}

/**
 * Context headers carry user identifiers, so they go only to this app's own
 * origin. Requests to third-party origins (absolute URLs on another origin,
 * including through `baseURL`) are sent without them.
 */
export const isSameOriginRequest = (request: FetchRequest, baseURL?: string): boolean => {
  const raw = requestUrl(request)
  // ofetch ignores baseURL when the request is already absolute.
  const target = ABSOLUTE_URL_PATTERN.test(raw) || !baseURL ? raw : baseURL
  if (!ABSOLUTE_URL_PATTERN.test(target)) {
    return true
  }
  const origin = globalThis.location?.origin
  if (!origin) {
    return false
  }
  try {
    return new URL(target, origin).origin === origin
  }
  catch {
    return false
  }
}

const pickTraits = (traits: Record<string, unknown>, allowlist?: string[]): Record<string, unknown> => {
  if (!allowlist) return traits
  const allowed = new Set(allowlist)
  return Object.fromEntries(Object.entries(traits).filter(([key]) => allowed.has(key)))
}

export default defineNuxtPlugin(() => {
  const user = useState('auth-user', () => null) as {
    value: {
      id: string
      email: string
      emailVerifiedAt: Date | null
      createdAt: Date
    } | null
  }
  const clientContextOptions = (useRuntimeConfig().public?.openFeature as { clientContext?: ClientContextOptions } | undefined)
    ?.clientContext

  const buildContext = (): FeatureFlagContext => {
    const traits: Record<string, unknown> = {
      locale: navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      platform: navigator.platform,
      userAgent: navigator.userAgent
    }

    if (user.value) {
      traits.userId = user.value.id
      traits.email = user.value.email
      traits.emailVerified = user.value.emailVerifiedAt !== null
      traits.userCreatedAt = user.value.createdAt instanceof Date
        ? user.value.createdAt.toISOString()
        : user.value.createdAt
    }

    return {
      targetingKey: user.value?.id,
      traits: pickTraits(traits, clientContextOptions?.traits)
    }
  }

  const originalFetch = globalThis.$fetch

  globalThis.$fetch = Object.assign(
    async (request: Parameters<typeof originalFetch>[0], options?: Parameters<typeof originalFetch>[1]) => {
      if (!isSameOriginRequest(request, options?.baseURL)) {
        return originalFetch(request, options)
      }

      const context = buildContext()
      const headers = new Headers(options?.headers as HeadersInit | undefined)

      try {
        const encoded = await buildOpenFeatureContextHeaders(context)
        const { MAX_CHUNKS } = OPENFEATURE_HEADER_LIMITS

        // Skip sending headers if context is too large to fit in safe chunks.
        if (encoded.chunkCount && encoded.chunkCount > MAX_CHUNKS) {
          console.warn('[openfeature] Feature flag context too large for headers')
        }
        else {
          encoded.headers.forEach(([name, value]) => {
            headers.set(name, value)
          })
        }
      }
      catch (error) {
        console.warn('[openfeature] Failed to encode feature flag context', error)
      }

      return originalFetch(request, {
        ...options,
        headers
      })
    },
    originalFetch
  ) as typeof originalFetch

  return {
    provide: {
      featureFlagContext: buildContext
    }
  }
})
