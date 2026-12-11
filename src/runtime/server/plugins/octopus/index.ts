import { DefaultLogger, type Logger, type Provider } from '@openfeature/server-sdk'

const FALLBACK_PRODUCT_NAME = 'nuxt-openfeature'
const REDACTED = '[REDACTED]'

const CLIENT_IDENTIFIER_ENV = [
  'OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER',
  'OCTOPUS_FEATUREFLAGS_CLIENTIDENTIFIER',
  'OCTOPUS_CLIENT_IDENTIFIER'
] as const
// Deliberately not the generic OCTOPUS_SERVER_URI: in an Octopus deployment that
// name can point at the Octopus Deploy server, which must never receive the
// feature flags bearer token.
const SERVER_URI_ENV = ['OCTOPUS_FEATURE_FLAGS_SERVER_URI'] as const
const RELEASE_VERSION_ENV = ['OCTOPUS_FEATURE_FLAGS_RELEASE_VERSION'] as const

export type OctopusAppMetadata = {
  name?: string
  version?: string
}

export type OctopusProviderOptions = {
  options?: {
    clientIdentifier?: string
    serverUri?: string
    releaseVersionOverride?: string
    productName?: string
    productVersion?: string
    productMetadata?: {
      name: string
      version?: string
    }
  }
  providerOptions?: {
    cacheDurationMs?: number
    logger?: Logger
  }
  /** Host application identity, read from its package.json at build time. */
  appMetadata?: OctopusAppMetadata
}

/** First value that is a non-blank string, trimmed. */
const firstNonBlank = (...values: unknown[]): string | undefined => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return undefined
}

const fromEnv = (names: readonly string[]): string | undefined =>
  firstNonBlank(...names.map(name => process.env[name]))

const loadOctopusSdk = async () => {
  // Variable indirection defeats bundler static analysis so consumer Vite/Rollup
  // builds don't emit "could not be resolved" warnings for the optional peer.
  const sdkSpecifier = '@octopusdeploy/openfeature-server'
  return (await import(sdkSpecifier).catch(() => {
    throw new Error("Octopus provider configured but '@octopusdeploy/openfeature-server' is not installed. Run: pnpm add @octopusdeploy/openfeature-server")
  })) as typeof import('@octopusdeploy/openfeature-server')
}

/**
 * Product name and version for the `X-Octopus-Client` telemetry header.
 * Explicit settings are passed through untouched, so an invalid one fails
 * loudly in `ProductMetadata`. The build-time app metadata is already
 * sanitized by the module.
 */
export const resolveProductMetadataInput = (options?: OctopusProviderOptions): { name: string, version?: string } => {
  const explicit = options?.options?.productMetadata
  if (explicit) {
    return { name: explicit.name, version: explicit.version }
  }

  const optionName = options?.options?.productName
  if (optionName !== undefined) {
    return { name: optionName, version: options?.options?.productVersion }
  }

  const envName = firstNonBlank(process.env.OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME)
  if (envName) {
    return { name: envName, version: firstNonBlank(process.env.OCTOPUS_FEATURE_FLAGS_PRODUCT_VERSION) }
  }

  const appName = firstNonBlank(options?.appMetadata?.name)
  if (appName) {
    return { name: appName, version: firstNonBlank(options?.appMetadata?.version) }
  }

  return { name: FALLBACK_PRODUCT_NAME }
}

/**
 * Text that covers everything a logger could print for `value`: Errors are
 * expanded (their own properties are not enumerable, so JSON would drop them),
 * at any depth, and cycles or BigInts cannot make serialization fail.
 */
const serialize = (value: unknown): string => {
  const seen = new WeakSet<object>()
  try {
    return JSON.stringify(value, (_key, current: unknown) => {
      if (typeof current === 'bigint') return current.toString()
      if (current !== null && typeof current === 'object') {
        if (seen.has(current)) return '[Circular]'
        seen.add(current)
        if (current instanceof Error) {
          return { ...current, name: current.name, message: current.message, stack: current.stack, cause: current.cause }
        }
      }
      return current
    }) ?? String(value)
  }
  catch {
    // A throwing getter or toJSON: report the value as unknowable rather than forward it.
    return '[Unserializable]'
  }
}

/**
 * The Octopus SDK writes its client identifier (a bearer JWT) into log output:
 * the retry warning interpolates it, and failed-request warnings serialize the
 * axios error, request headers included. Every log call passes through here so
 * the identifier is replaced before it reaches the underlying logger.
 */
export const createRedactingLogger = (base: Logger, secret: string): Logger => {
  const redactString = (value: string): string => value.split(secret).join(REDACTED)
  const redactArg = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return redactString(value)
    }
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) {
      return value
    }
    const serialized = serialize(value)
    if (serialized === '[Unserializable]') {
      return serialized
    }
    // Objects without the secret are forwarded as they are, keeping their
    // structure for the logger; anything carrying it is replaced by text.
    return serialized.includes(secret) ? redactString(serialized) : value
  }
  const wrap = (method: keyof Logger) => (...args: unknown[]) => {
    base[method](...args.map(redactArg))
  }

  return {
    error: wrap('error'),
    warn: wrap('warn'),
    info: wrap('info'),
    debug: wrap('debug')
  }
}

export const buildOctopusProvider = async (options?: OctopusProviderOptions): Promise<Provider> => {
  const clientIdentifier = firstNonBlank(options?.options?.clientIdentifier) ?? fromEnv(CLIENT_IDENTIFIER_ENV)
  if (!clientIdentifier) {
    throw new Error(`Octopus provider requires a client identifier: set ${CLIENT_IDENTIFIER_ENV[0]} or options.clientIdentifier`)
  }

  const cacheDurationMs = options?.providerOptions?.cacheDurationMs
  if (cacheDurationMs !== undefined && (typeof cacheDurationMs !== 'number' || !Number.isFinite(cacheDurationMs) || cacheDurationMs <= 0)) {
    throw new Error('Octopus provider providerOptions.cacheDurationMs must be a finite number greater than 0')
  }

  const { OctopusFeatureProvider, ProductMetadata } = await loadOctopusSdk()

  const product = resolveProductMetadataInput(options)
  // The constructor is overloaded: passing an undefined version is a type error.
  const productMetadata = product.version === undefined
    ? new ProductMetadata(product.name)
    : new ProductMetadata(product.name, product.version)
  const serverUri = firstNonBlank(options?.options?.serverUri) ?? fromEnv(SERVER_URI_ENV)
  const releaseVersionOverride = firstNonBlank(options?.options?.releaseVersionOverride) ?? fromEnv(RELEASE_VERSION_ENV)
  const logger = createRedactingLogger(options?.providerOptions?.logger ?? new DefaultLogger(), clientIdentifier)

  try {
    return new OctopusFeatureProvider({
      clientIdentifier,
      productMetadata,
      logger,
      ...(serverUri ? { serverUri } : {}),
      ...(releaseVersionOverride ? { releaseVersionOverride } : {}),
      ...(cacheDurationMs !== undefined ? { cacheDurationMs } : {})
    })
  }
  catch (error) {
    // Construction errors are surfaced in logs; never let one carry the identifier.
    const message = error instanceof Error ? error.message : String(error)
    // No `cause`: the original error is exactly what could carry the identifier.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(`Octopus provider construction failed: ${message.split(clientIdentifier).join(REDACTED)}`)
  }
}
