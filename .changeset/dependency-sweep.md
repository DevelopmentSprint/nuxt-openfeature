---
"@developmentsprint/nuxt-openfeature": patch
---

Verified against current vendor releases. No runtime or API changes.

The module is now built and tested on Nuxt 4.7 with Vite 8, and its test suite runs against the latest provider SDKs: `posthog-node` 5.74, `@vercel/flags-core` 1.12 and `@tanstack/vue-query` 5.108. All of them fall inside the existing peer ranges, so no install changes are needed. The `@nuxt/kit` dependency range stays `^4.0.0`.
