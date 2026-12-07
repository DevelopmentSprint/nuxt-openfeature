type RuntimeConfigShape = {
  openFeature?: Record<string, unknown>
  public?: {
    openFeature?: {
      flagRouteBase?: string
    }
    [key: string]: unknown
  }
  [key: string]: unknown
}

declare module '#imports' {
  export const defineNuxtPlugin: (plugin: () => unknown) => unknown
  export const useRuntimeConfig: () => RuntimeConfigShape
  export const useState: <T>(key: string, init?: () => T) => { value: T }
  export const useFeatureFlag: (
    flagKey: string | (() => string),
    options?: { defaultValue?: unknown }
  ) => {
    enabled: { value: boolean }
    pending: { value: boolean }
  }
}

declare module 'nitropack/runtime' {
  export type NitroAppShape = {
    hooks: { hook: (name: 'close', handler: () => void | Promise<void>) => unknown }
  }
  export const defineNitroPlugin: (plugin: (nitroApp: NitroAppShape) => unknown) => unknown
  // Pass the request event so request-scoped runtime config overrides apply.
  export const useRuntimeConfig: (event?: import('h3').H3Event) => RuntimeConfigShape
}

declare function defineNuxtConfig(config: Record<string, unknown>): Record<string, unknown>
