---
"@developmentsprint/nuxt-openfeature": minor
---

Add an Octopus Deploy feature flags provider (`type: 'octopus'`), backed by the optional peer `@octopusdeploy/openfeature-server`. The client identifier is read from `OCTOPUS_FEATURE_FLAGS_CLIENT_IDENTIFIER` (or `options.clientIdentifier`), is redacted from every SDK log line, and never reaches public config or diagnostics. The host app's `package.json` name and version are captured at build time and reported to Octopus as product metadata.

**Breaking:** `engines.node` is now `>=22.0.0` (was `>=20.19.0`). Node 20 is end of life, and the Octopus SDK requires Node 22.
