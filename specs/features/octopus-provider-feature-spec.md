# Feature Spec: Octopus Deploy Feature Flags Provider

## Document Control

- Feature: Octopus Deploy OpenFeature Provider (`type: 'octopus'`)
- Module: `@developmentsprint/nuxt-openfeature`
- Status: Proposed
- Epic / Design Bead: `nuxt-openfeature-5fn` / `nuxt-openfeature-5fn.1`

## References

- PRD: `specs/prd/nuxt-openfeature-module-prd.md` (FR4: Provider support, Security and Privacy Requirements, Reliability Requirements)
- Architecture: `specs/architecture/nuxt-openfeature-module-architecture.md` (System Boundaries, Runtime Configuration Model, Provider Strategy, Failure Semantics, Security Constraints)
- Baseline Feature Spec: `specs/features/nuxt-openfeature-module-feature-spec.md`
- Policy: `policies/development/openfeature.md`

## Purpose and Business Intent

Allow Nuxt 4 applications deployed with Octopus Deploy to evaluate Octopus Feature Flags server-side through `@developmentsprint/nuxt-openfeature` using the official `@octopusdeploy/openfeature-server` provider, while keeping bearer credentials off the client, preserving deterministic multi-provider fallback behavior, and minimizing consumer boilerplate.

## Upstream SDK Contract

- **Package:** `@octopusdeploy/openfeature-server` (`^6.2.0`, Apache-2.0, dual ESM/CJS)
- **Dependency placement:** Optional peer dependency in `package.json` (`peerDependencies` + `peerDependenciesMeta.optional = true`) and external in `build.config.ts`, matching `flagsmith-nodejs`, `@openfeature/flagsmith-provider`, `posthog-node`, and `@vercel/flags-core`.
- **Lazy loading:** Loaded dynamically in `src/runtime/server/plugins/octopus/index.ts` using variable-indirected `import()` so consumer Vite/Rollup builds emit no missing-module warnings when the peer is not installed. If configured without the package installed, construction throws an actionable error:
  - `"Octopus provider configured but '@octopusdeploy/openfeature-server' is not installed. Run: pnpm add @octopusdeploy/openfeature-server"`
- **Public SDK exports used:** `OctopusFeatureProvider`, `OctopusFeatureConfiguration`, `ProductMetadata`.
- **Node.js requirement:** `@octopusdeploy/openfeature-server` requires Node `>=22`. This feature bumps `@developmentsprint/nuxt-openfeature`'s `engines.node` from `>=20.19.0` to `>=22.0.0` (matching existing CI on Node 22 and 24).

## Configuration Contract

### Provider Type Registration

Extend the provider type discriminator union with `'octopus'` in:

- `src/types.ts` (`OpenFeatureProviderType`)
- `src/runtime/server/utils/providerAdapters.ts` (`ProviderType` and `adapters.octopus`)
- `src/runtime/server/utils/diagnosticsRedaction.ts` (`DiagnosticProviderConfig['type']`)

### Options Shape

Because Nuxt/Nitro serializes `runtimeConfig.openFeature` to JSON, consumers configure plain serializable values rather than instantiating `ProductMetadata` in `nuxt.config.ts`:

```ts
type OctopusProviderBuilderOptions = {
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
  appMetadata?: {
    name?: string
    version?: string
  }
}
```

### Resolution Precedence

| Setting | Resolution Order | Required | Notes |
| --- | --- | --- | --- |
| `clientIdentifier` | `options.clientIdentifier` -> `OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER` -> `OCTOPUS_FEATUREFLAGS_CLIENTIDENTIFIER` -> `OCTOPUS_CLIENT_IDENTIFIER` | Yes | Trimmed; empty or missing throws during provider construction. Maps cleanly from Octopus Deploy's `Octopus.FeatureFlags.ClientIdentifier` system variable. |
| `serverUri` | `options.serverUri` -> `OCTOPUS_FEATURE_FLAGS_SERVER_URI` -> SDK default (`https://features.octopus.com`) | No | Forwarded when non-empty. The generic `OCTOPUS_SERVER_URI` is deliberately not read: in an Octopus deployment it can hold the Octopus Deploy server's address, which must never receive the bearer `clientIdentifier` (decision 2026-12-11, `nuxt-openfeature-5fn.2`). |
| `releaseVersionOverride` | `options.releaseVersionOverride` -> `OCTOPUS_FEATURE_FLAGS_RELEASE_VERSION` -> `undefined` | No | Overrides the release version embedded in the client identifier. |
| `productMetadata` | `options.productMetadata` -> `options.productName` (+ `options.productVersion`) -> `OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME` (+ `OCTOPUS_FEATURE_FLAGS_PRODUCT_VERSION`) -> auto-detected host app `package.json` (`name` + `version`) -> `'nuxt-openfeature'` | Derived | Instantiated server-side via `new ProductMetadata(name, version?)`. |
| `cacheDurationMs` | `providerOptions.cacheDurationMs` -> SDK default (`60_000`) | No | Must be a finite number `> 0`; invalid values throw during provider construction. |
| `logger` | Redacting wrapper around `providerOptions.logger` or `DefaultLogger` | No | Always wrapped to prevent credential leakage (see Security Controls). |

### Host-App `ProductMetadata` Auto-Detection

`OctopusFeatureProvider` requires a `ProductMetadata` instance for the `X-Octopus-Client` telemetry header. To allow zero-boilerplate `{ type: 'octopus' }` setups while reporting accurate application identity:

1. During Nuxt module `setup()` in `src/module.ts`, read `name` and `version` from `<nuxt.options.rootDir>/package.json` using Node's `node:fs` (no new runtime dependency). `nuxt.options.rootDir` resolves to the consuming application's root even when Nuxt layers are active.
2. Store the discovered `{ name, version }` in **server-only** `runtimeConfig.openFeature` (never `runtimeConfig.public`) so the values persist into production `.output/server` bundles where `npm_package_name` is unset and `package.json` may not exist at runtime.
3. Normalize scoped npm package names before passing to `ProductMetadata` (which strips characters outside RFC 9110 `tchar` `[^a-zA-Z0-9!#$%&'*+\-.^_`|~]`):
   - Strip a leading `@` and replace `/` with `-` (for example, `@my-org/web-app` becomes `my-org-web-app`).
   - Strip any remaining non-`tchar` characters; if the sanitized name is empty, fall back to `'nuxt-openfeature'`.
   - Omit `version` if missing or empty after RFC 9110 `tchar` sanitization (so an unparseable version never crashes provider construction).
4. Explicit `options.productMetadata` / `options.productName` / `OCTOPUS_FEATURE_FLAGS_PRODUCT_NAME` always override auto-detection. If an explicit user-supplied name contains no valid RFC 9110 token characters, allow `ProductMetadata` validation to throw loudly so misconfiguration surfaces clearly.

### Example Consumer Configuration

Recommended environment-variable setup:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@developmentsprint/nuxt-openfeature'],
  openFeature: {
    providers: [
      { type: 'octopus' }
    ],
    publicFlags: {
      'new-checkout': false
    }
  }
})
```

Explicit configuration example:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@developmentsprint/nuxt-openfeature'],
  openFeature: {
    providers: [
      {
        type: 'octopus',
        options: {
          clientIdentifier: process.env.MY_OCTOPUS_CLIENT_ID,
          serverUri: 'https://features.octopus.com',
          productName: 'storefront-web',
          productVersion: '2.4.0'
        },
        providerOptions: {
          cacheDurationMs: 30_000
        }
      }
    ]
  }
})
```

## Security and Privacy Controls

1. **Server-only credential boundary:** `clientIdentifier` is a JWT sent by `@octopusdeploy/openfeature-core` as `Authorization: Bearer <clientIdentifier>`. It must remain exclusively in server-only `runtimeConfig.openFeature` or server environment variables and must never appear in `runtimeConfig.public` or flag API responses.
2. **Diagnostics redaction:** `sanitizeProvider()` in `src/runtime/server/utils/diagnosticsRedaction.ts` strips `options` and `providerOptions` and reports only `{ type: 'octopus', configured: boolean }`.
3. **Upstream retry-log redaction (Mandatory):** `@octopusdeploy/openfeature-core`'s `FeatureFlagApiClient` interpolates `this.clientIdentifier` directly into `axios-retry`'s `onRetry` warning message (`Failed to retrieve feature flags ... for client identifier ${this.clientIdentifier} ...`).
   - `buildOctopusProvider` MUST pass a redacting `Logger` wrapper (wrapping `providerOptions.logger` if supplied, or `DefaultLogger` otherwise) to `OctopusFeatureProvider`.
   - The wrapper intercepts `error`, `warn`, `info`, and `debug` calls and replaces all occurrences of the resolved `clientIdentifier` with `'[REDACTED]'` in the message string and in string/Error/serializable arguments before forwarding.
   - Any construction error thrown by `buildOctopusProvider` must never include the `clientIdentifier` value.

## Evaluation, Multi-Provider, and Failure Semantics

### Evaluation and Context Mapping

- **Boolean flags:** Evaluated locally against the provider's cached server-side evaluation payload (`check/v4` polling + `evaluations/v4` fetch).
- **Context attributes:**
  - `context.targetingKey` drives Octopus percentage rollouts (`PercentageByContextCondition`). When `targetingKey` is absent, only 100% rollouts match.
  - String context attributes (such as `email`, `userId`, `locale`) match Octopus attribute conditions case-insensitively. Non-string values are ignored by Octopus rules.

### Multi-Provider (`FirstMatchStrategy`) Behavior

- **Unknown flag slug (any flag value type):** `OctopusFeatureProvider` throws `FlagNotFoundError` (`ErrorCode.FLAG_NOT_FOUND`) for `boolean`, `string`, `number`, and `object` evaluations when the slug does not exist in Octopus. `FirstMatchStrategy` falls through cleanly to the next configured provider (allowing Octopus to coexist with `env`, `in-memory`, PostHog, or Flagsmith for non-boolean or fallback flags).
- **Known flag slug evaluated as non-boolean:** `OctopusFeatureProvider` throws `TypeMismatchError` (`ErrorCode.TYPE_MISMATCH`), stopping the chain and returning the caller's default value.

### Failure Semantics and Lifecycle

| Failure / Lifecycle Case | Expected Behavior |
| --- | --- |
| Missing `@octopusdeploy/openfeature-server` peer | `buildOctopusProvider` throws install hint; `tryBuildProvider` logs warning and skips provider; server continues running. |
| Missing/blank `clientIdentifier` or invalid `cacheDurationMs` | `buildOctopusProvider` throws validation error (never echoing credentials); `tryBuildProvider` logs warning and skips provider. |
| Octopus server unreachable at Nitro startup | `OctopusFeatureProvider.initialize()` throws `ProviderNotReadyError`; `registerProviders()` catches and logs a warning without crashing Nitro. The provider remains registered, keeps polling in the background (`.unref()` timer), and emits `ProviderEvents.Ready` once Octopus responds. |
| Multi-provider chain while Octopus is `ProviderNotReadyError` | `FirstMatchStrategy` only falls through on `FLAG_NOT_FOUND`, not `PROVIDER_NOT_READY`; evaluations return caller defaults until Octopus recovers. This behavior is documented for operators. |
| Transient network failure during background refresh | Upstream provider retains previously cached evaluations and retries on the next interval; retry logs have `clientIdentifier` redacted. |
| Evaluation timeout | Handled by existing `withTimeout` budget (`750ms` on API endpoints) returning the caller's safe default. |
| Nitro server shutdown | Existing Nitro `close` hook invokes `OpenFeature.close()`, which calls `OctopusFeatureProvider.onClose()` to abort in-flight requests and stop the polling timer. |
| Diagnostics endpoint (`GET {flagRouteBase}/diagnostics`) | `adapters.octopus.getDiagnostics` returns `{ type: 'octopus', flags: [] }` because `@octopusdeploy/openfeature-server` exposes no public flag-enumeration API. |

## Implementation, Packaging, and Documentation Scope

### Code Changes

- `src/types.ts` — add `'octopus'` to `OpenFeatureProviderType`.
- `src/utils/options.ts` & `src/module.ts` — read and sanitize host app `{ name, version }` from `<rootDir>/package.json` into server-only `runtimeConfig.openFeature` (`appMetadata`).
- `src/runtime/server/plugins/octopus/index.ts` — new provider builder (`buildOctopusProvider`), lazy SDK loader, env/option resolution, `ProductMetadata` builder, and credential-redacting `Logger` wrapper.
- `src/runtime/server/utils/providerAdapters.ts` — add `'octopus'` to `ProviderType` and `adapters.octopus` (passing `appMetadata` through from runtime config).
- `src/runtime/server/plugins/openfeature.server.ts` — pass server-only `appMetadata` to provider registration/adapters.
- `src/runtime/server/utils/diagnosticsRedaction.ts` — add `'octopus'` to `DiagnosticProviderConfig['type']`.

### Packaging and Engine Bump

- `package.json`:
  - Bump `"engines": { "node": ">=22.0.0" }`.
  - Add `"@octopusdeploy/openfeature-server": "^6.2.0"` to `peerDependencies` and mark `optional: true` in `peerDependenciesMeta`.
  - Add `"@octopusdeploy/openfeature-server"` to `devDependencies` for typechecking and contract testing.
  - Update `description` and `keywords` to include Octopus.
- `build.config.ts` — add `'@octopusdeploy/openfeature-server'` to `externals`.
- `.changeset/` — add release changeset noting the new `octopus` provider and the `engines.node >= 22.0.0` bump.

### Documentation

- New guide: `docs/content/2.guide/08.octopus.md` (with subsequent guide numbers adjusted cleanly so `/guide/octopus` sits alongside Flagsmith, PostHog, and Vercel, covering Octopus setup, env vars, `ProductMetadata` auto-detection, boolean-only & `MultiProvider` caveats, Node 22 requirement, and failure behavior).
- Update `docs/content/2.guide/04.providers.md` (provider summary table and links).
- Update `docs/content/3.reference/1.configuration.md` (`type` union, Octopus `options`/`providerOptions`, and Octopus env vars).
- Update `docs/content/3.reference/6.typescript.md` (`OpenFeatureProviderType`).
- Update `docs/content/1.getting-started/2.installation.md` and `docs/content/1.getting-started/4.upgrading.md` (Node.js `>=22` requirement).
- Update `docs/content/1.getting-started/3.quick-start.md` and `README.md`.

## Verification Plan and Acceptance Signals

### Automated Tests

1. **Octopus provider unit tests (`test/unit/providers/octopus.test.ts`):**
   - `clientIdentifier` precedence (`options.clientIdentifier` > `OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER` > `OCTOPUS_FEATUREFLAGS_CLIENTIDENTIFIER` > `OCTOPUS_CLIENT_IDENTIFIER`) and missing/blank error.
   - `ProductMetadata` precedence (`options.productMetadata` > `options.productName`/`productVersion` > env vars > auto-detected `appMetadata` > `'nuxt-openfeature'`), scoped package sanitization (`@org/app` -> `org-app`), and invalid explicit name rejection.
   - Forwarding of `serverUri`, `releaseVersionOverride`, `cacheDurationMs`, and rejection of non-positive/non-finite `cacheDurationMs`.
   - **Credential redaction test:** simulate `logger.warn` / `logger.error` containing the sentinel `clientIdentifier` (including inside serialized Error/object args) and assert the sentinel never reaches the underlying logger.
   - **SDK & `MultiProvider` contract tests:** verify real `OctopusFeatureProvider` (with mocked HTTP responses) resolves boolean flags with `targetingKey` and case-insensitive traits, falls through via `FLAG_NOT_FOUND` on unknown slugs (including string/number/object lookups) in `MultiProvider` + `FirstMatchStrategy`, returns `TYPE_MISMATCH` on non-boolean lookup of an existing Octopus flag, survives startup `ProviderNotReadyError` without crashing registration, and shuts down cleanly via `OpenFeature.close()`.
2. **Host-app metadata unit/integration tests:**
   - Verify `setup()` extracts and sanitizes `name`/`version` from `<rootDir>/package.json` into server-only `runtimeConfig.openFeature`, handles missing/malformed `package.json`, and never leaks `appMetadata` into `runtimeConfig.public`.
3. **Adapter, dynamic-import, and redaction suites:**
   - Update `test/unit/providerAdapters.test.ts` for `'octopus'` adapter registration, build delegation, and empty diagnostics.
   - Update `test/unit/providers/dynamicSdkImport.test.ts` to verify missing `@octopusdeploy/openfeature-server` throws the install hint without breaking module import.
   - Verify `diagnosticsRedaction` strips `options` and `providerOptions` for `type: 'octopus'`.

### Required Quality Gates

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test:coverage`
- `pnpm build`
- `pnpm docs:generate`
- `bash scripts/check-private-tracker.sh`

## Non-Goals / Out of Scope

- Supporting the browser SDK (`@octopusdeploy/openfeature`); all flag evaluation remains server-only per architecture.
- Querying Octopus Deploy management APIs to enumerate flags for `/diagnostics`.
- Changing `MultiProvider`'s `FirstMatchStrategy` semantics.
