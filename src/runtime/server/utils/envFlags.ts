// Variant values a flag definition may hold (in-memory flags allow numbers).
type FlagValue = boolean | string | number

// Env values are booleans ('true'/'1', 'false'/'0') or strings. Numbers stay
// strings: read them with a string default, or use another provider for
// numeric flags.
type EnvFlagValue = boolean | string

type FlagDefinition = {
  variants: Record<string, FlagValue>
  defaultVariant: string
  disabled: boolean
}

const normalizeEnvFlagValue = (rawValue: string): EnvFlagValue => {
  const normalized = rawValue.trim().toLowerCase()

  if (normalized === 'true' || normalized === '1') {
    return true
  }

  if (normalized === 'false' || normalized === '0') {
    return false
  }

  return rawValue
}

const normalizeEnvFlagKey = (rawKey: string): string =>
  rawKey
    .trim()
    .toLowerCase()
    // TODO: revisit normalization rules once flag naming conventions are finalized.
    .replace(/__/g, '-')
    .replace(/_/g, '-')

const toFlagDefinition = (value: EnvFlagValue): FlagDefinition => {
  if (typeof value === 'boolean') {
    return {
      variants: {
        on: true,
        off: false
      },
      defaultVariant: value ? 'on' : 'off',
      disabled: false
    }
  }

  return {
    variants: {
      value
    },
    defaultVariant: 'value',
    disabled: false
  }
}

export const buildEnvFlags = (envPrefix: string): Record<string, FlagDefinition> => {
  const flags: Record<string, FlagDefinition> = {}

  for (const [key, rawValue] of Object.entries(process.env)) {
    if (!key.startsWith(envPrefix) || rawValue === undefined) {
      continue
    }

    const flagKey = normalizeEnvFlagKey(key.slice(envPrefix.length))
    if (!flagKey) {
      continue
    }
    flags[flagKey] = toFlagDefinition(normalizeEnvFlagValue(rawValue))
  }

  return flags
}

export type { EnvFlagValue, FlagDefinition, FlagValue }
