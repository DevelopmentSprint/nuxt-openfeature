import type { H3Event } from 'h3'
import { createError, getHeader } from 'h3'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

export type OpenFeatureClientContextPayload = {
  targetingKey?: string
  traits?: Record<string, unknown>
}

// Must match client-side encoding settings.
const MAX_CHUNKS = 32
const CHUNK_SIZE = 2048
const ENCODING = 'json+gzip+base64url'
// Upper bound on the decompressed JSON. A legitimate context is a few KB; the
// cap stops a small gzip bomb from expanding into a large synchronous buffer.
const MAX_DECOMPRESSED_BYTES = 128 * 1024
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/
const CHUNK_COUNT_PATTERN = /^\d+$/
// Keys a client may not set through traits: the trusted targeting key and
// keys that could alter object prototypes downstream.
const RESERVED_TRAIT_KEYS = new Set(['targetingKey', '__proto__', 'constructor', 'prototype'])

type RejectionReason =
  | 'invalid-encoding'
  | 'invalid-chunks'
  | 'missing-chunk'
  | 'too-large'
  | 'invalid-characters'
  | 'decompressed-too-large'
  | 'hash-mismatch'
  | 'invalid-payload'

/**
 * Log a secret-free warning (reason code only, never header contents) and
 * build the 400 error for a rejected context payload.
 */
const reject = (reason: RejectionReason, statusMessage: string) => {
  console.warn('[openfeature] Rejected feature flag context headers', { reason })
  return createError({ statusCode: 400, statusMessage, data: { reason } })
}

const decodeBase64Url = (value: string): Buffer => {
  // Convert base64url (RFC 4648) into standard base64 for Node's decoder.
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (normalized.length % 4)) % 4
  const padded = normalized + '='.repeat(padLength)
  return Buffer.from(padded, 'base64')
}

const sha256Hex = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

/**
 * Read OpenFeature context from request headers.
 *
 * Accepted formats:
 * - Single header: x-of-ctx (base64url(gzip(json)))
 * - Chunked headers: x-of-ctx-chunks + x-of-ctx-0..N-1
 *
 * Integrity:
 * - x-of-ctx-sha256 must match the SHA-256 of the raw JSON string
 * - x-of-ctx-enc must be json+gzip+base64url
 */
export const readOpenFeatureContextHeaders = (
  event: H3Event
): OpenFeatureClientContextPayload | undefined => {
  const encoding = getHeader(event, 'x-of-ctx-enc')
  const shaHeader = getHeader(event, 'x-of-ctx-sha256')
  const chunkCountHeader = getHeader(event, 'x-of-ctx-chunks')
  const singleHeader = getHeader(event, 'x-of-ctx')

  if (!chunkCountHeader && !singleHeader) {
    return undefined
  }

  if (encoding !== ENCODING || !shaHeader) {
    throw reject('invalid-encoding', 'Invalid feature flag context encoding')
  }

  let encoded = ''
  if (chunkCountHeader) {
    const chunkCount = CHUNK_COUNT_PATTERN.test(chunkCountHeader)
      ? Number.parseInt(chunkCountHeader, 10)
      : Number.NaN
    if (!Number.isInteger(chunkCount) || chunkCount <= 0 || chunkCount > MAX_CHUNKS) {
      throw reject('invalid-chunks', 'Invalid feature flag context chunks')
    }

    const parts: string[] = []
    for (let index = 0; index < chunkCount; index += 1) {
      const part = getHeader(event, `x-of-ctx-${index}`)
      if (!part) {
        throw reject('missing-chunk', 'Missing feature flag context chunk')
      }
      parts.push(part)
    }
    encoded = parts.join('')
  } else if (singleHeader) {
    encoded = singleHeader
  }

  // Defense-in-depth: avoid extreme header sizes even if the client is buggy.
  if (encoded.length > CHUNK_SIZE * MAX_CHUNKS) {
    throw reject('too-large', 'Feature flag context too large')
  }

  if (!BASE64URL_PATTERN.test(encoded)) {
    throw reject('invalid-characters', 'Invalid feature flag context payload')
  }

  let rawJson: string
  try {
    rawJson = gunzipSync(decodeBase64Url(encoded), { maxOutputLength: MAX_DECOMPRESSED_BYTES }).toString('utf-8')
  } catch (error) {
    if (error instanceof RangeError) {
      throw reject('decompressed-too-large', 'Feature flag context too large')
    }
    throw reject('invalid-payload', 'Invalid feature flag context payload')
  }

  if (shaHeader.toLowerCase() !== sha256Hex(rawJson)) {
    throw reject('hash-mismatch', 'Feature flag context hash mismatch')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw reject('invalid-payload', 'Invalid feature flag context payload')
  }
  return validateContextPayload(parsed)
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Copy traits into a fresh object, dropping reserved keys so a client cannot
 * override the trusted targeting key or smuggle prototype keys.
 */
export const sanitizeTraits = (traits: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = {}
  for (const [key, traitValue] of Object.entries(traits)) {
    if (RESERVED_TRAIT_KEYS.has(key)) continue
    result[key] = traitValue
  }
  return result
}

const validateContextPayload = (value: unknown): OpenFeatureClientContextPayload => {
  if (!isPlainObject(value)) {
    throw reject('invalid-payload', 'Invalid feature flag context payload')
  }
  const { targetingKey, traits } = value
  if (targetingKey !== undefined && typeof targetingKey !== 'string') {
    throw reject('invalid-payload', 'Invalid feature flag context payload')
  }
  if (traits !== undefined && !isPlainObject(traits)) {
    throw reject('invalid-payload', 'Invalid feature flag context payload')
  }
  return {
    ...(targetingKey !== undefined ? { targetingKey } : {}),
    ...(traits !== undefined ? { traits: sanitizeTraits(traits) } : {})
  }
}

export const OPENFEATURE_CONTEXT_HEADER_LIMITS = {
  MAX_CHUNKS,
  CHUNK_SIZE,
  ENCODING,
  MAX_DECOMPRESSED_BYTES
}
