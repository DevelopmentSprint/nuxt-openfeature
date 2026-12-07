---
"@developmentsprint/nuxt-openfeature": minor
---

> [!WARNING]
> **Deprecated: open endpoint defaults. They change in the next minor release.**
>
> - `GET {flagRouteBase}/:key` evaluates **any** flag your providers know, not only `publicFlags`.
> - `GET {flagRouteBase}/diagnostics` lists every provider's flags **without authentication**.
>
> This release keeps both defaults so nothing breaks, adds options to lock them down, and logs a `DEPRECATED` warning on every build that relies on them. In the next minor release `restrictKeyEndpoint` defaults to `true` and diagnostics are off outside development. Set both now:
>
> ```ts
> openFeature: {
>   restrictKeyEndpoint: true,
>   diagnostics: { enabled: false } // or true, behind your own auth middleware
> }
> ```
>
> See https://developmentsprint.github.io/nuxt-openfeature/getting-started/upgrading

### Security

- Client traits can no longer override the trusted `targetingKey` passed to `getFeatureFlagContext`; `targetingKey` and prototype keys are stripped from traits.
- Context decompression is capped at 128 KB, closing a gzip-bomb denial of service, and malformed headers are rejected earlier with a reason-coded warning log.
- The client plugin sends context headers only to same-origin requests, so user ids and emails no longer reach third-party APIs called through `$fetch`. New `clientContext.traits` option limits which traits are sent.
- New opt-in `restrictKeyEndpoint` and `diagnostics.enabled` options (see above). `/:key` now has the same 750 ms timeout as the batch endpoint.

### Fixes

- Nuxt layers merge app-first as documented: the app's providers, `publicFlags` and `flagRouteBase` win over parent layers. Previously the parent won.
- Inline module options (`modules: [['@developmentsprint/nuxt-openfeature', { ... }]]`) are read instead of silently dropped, and programmatic `runtimeConfig.openFeature.publicFlags` is no longer wiped.
- PostHog reports `FLAG_NOT_FOUND` for unknown flags so fallback chains such as `[posthog, env]` reach the next provider.
- Providers are closed when the Nitro server shuts down, flushing PostHog events.
- An unknown provider `type` logs a warning and is skipped instead of becoming an empty provider.
- Evaluation timeouts clear their timer and log a warning naming the flag.
- `useFeatureFlag` accepts a ref or getter key and default, so `<FeatureFlag :name>` follows prop changes; `Object.prototype` names no longer read as enabled flags; `useFeatureFlags` has a typed flags map.
- Flagsmith diagnostics no longer leaves a client and polling timer per request.
- `flagRouteBase` strips every trailing slash; `'/'` falls back to the default.
- Env flags: a bare prefix is ignored; values are documented as boolean or string.

### Packaging

- `@nuxt/kit` is a dependency, fixing `Cannot find package '@nuxt/kit'` under strict installs.
- `engines.node` is `>=20.19.0`.
