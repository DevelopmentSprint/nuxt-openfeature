import { OpenFeature, type EvaluationContext, type JsonValue } from '@openfeature/server-sdk'
import type { H3Event } from 'h3'
import { readOpenFeatureContextHeaders, sanitizeTraits, type OpenFeatureClientContextPayload } from './contextHeaders'

export type FeatureFlagValue = boolean | string | number | JsonValue

type FeatureFlagContextInput = OpenFeatureClientContextPayload

/**
 * Get feature flag context from the X-OF-CTX header (sent by client plugin).
 * Optionally merges with additional server-side context.
 */
export const getFeatureFlagContext = (
  event: H3Event,
  serverContext?: FeatureFlagContextInput
): EvaluationContext | undefined => {
  const clientContext = readOpenFeatureContextHeaders(event)

  if (!clientContext && !serverContext) {
    return undefined
  }

  // Server values win: trusted server targetingKey first, then client's.
  const targetingKey = serverContext?.targetingKey ?? clientContext?.targetingKey

  // Server traits override client traits. Client traits are already stripped
  // of reserved keys; strip server traits too so `targetingKey` has exactly
  // one source.
  const mergedTraits = {
    ...(clientContext?.traits ?? {}),
    ...sanitizeTraits(serverContext?.traits ?? {})
  }

  // targetingKey goes last so no trait can overwrite it.
  return (targetingKey
    ? { ...mergedTraits, targetingKey }
    : mergedTraits) as EvaluationContext
}

type FeatureFlagClient = ReturnType<typeof OpenFeature.getClient>

const withTimeout = async <T>(
  evaluation: Promise<T>,
  defaultValue: T,
  flagKey: string,
  timeoutMs?: number
): Promise<T> => {
  if (!timeoutMs || timeoutMs <= 0) {
    return evaluation
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      console.warn('[openfeature] Feature flag evaluation timed out; using default value', { flagKey, timeoutMs })
      resolve(defaultValue)
    }, timeoutMs)
  })
  try {
    // Promise.race subscribes to `evaluation`, so a rejection after the
    // timeout is handled (and ignored) rather than left unhandled.
    return await Promise.race([evaluation, timeout])
  }
  finally {
    clearTimeout(timer)
  }
}

const evaluateBooleanFlag = (
  client: FeatureFlagClient,
  flagKey: string,
  defaultValue: boolean,
  context?: EvaluationContext,
  timeoutMs?: number
): Promise<boolean> =>
  withTimeout(client.getBooleanValue(flagKey, defaultValue, context), defaultValue, flagKey, timeoutMs)

const evaluateNumberFlag = (
  client: FeatureFlagClient,
  flagKey: string,
  defaultValue: number,
  context?: EvaluationContext,
  timeoutMs?: number
): Promise<number> =>
  withTimeout(client.getNumberValue(flagKey, defaultValue, context), defaultValue, flagKey, timeoutMs)

const evaluateStringFlag = (
  client: FeatureFlagClient,
  flagKey: string,
  defaultValue: string,
  context?: EvaluationContext,
  timeoutMs?: number
): Promise<string> =>
  withTimeout(client.getStringValue(flagKey, defaultValue, context), defaultValue, flagKey, timeoutMs)

const evaluateObjectFlag = (
  client: FeatureFlagClient,
  flagKey: string,
  defaultValue: JsonValue,
  context?: EvaluationContext,
  timeoutMs?: number
): Promise<JsonValue> =>
  withTimeout(client.getObjectValue(flagKey, defaultValue, context), defaultValue, flagKey, timeoutMs)

export const evaluateFeatureFlag = async (
  flagKey: string,
  defaultValue: FeatureFlagValue,
  context?: EvaluationContext,
  options?: { timeoutMs?: number }
): Promise<FeatureFlagValue> => {
  const client = OpenFeature.getClient()
  const timeoutMs = options?.timeoutMs

  try {
    switch (typeof defaultValue) {
      case 'boolean':
        return await evaluateBooleanFlag(client, flagKey, defaultValue, context, timeoutMs)
      case 'number':
        return await evaluateNumberFlag(client, flagKey, defaultValue, context, timeoutMs)
      case 'string':
        return await evaluateStringFlag(client, flagKey, defaultValue, context, timeoutMs)
      case 'object':
        return await evaluateObjectFlag(client, flagKey, defaultValue, context, timeoutMs)
      default:
        console.warn(`Unsupported feature flag type for key "${flagKey}". Expected boolean, number, string, or object but received ${typeof defaultValue}.`)
        return defaultValue
    }
  } catch (error) {
    console.error('[evaluateFeatureFlag] Feature flag evaluation failed', { flagKey, error })
    return defaultValue
  }
}
