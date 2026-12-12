---
"@developmentsprint/nuxt-openfeature": minor
---

**Breaking:** the endpoint defaults deprecated in 0.3 are now secure.

- `restrictKeyEndpoint` defaults to `true`: `GET {flagRouteBase}/:key` returns `404` for keys outside `publicFlags`. Set `restrictKeyEndpoint: false` to evaluate any key again.
- `diagnostics.enabled` defaults to `true` under `nuxt dev` and `false` in production builds. Set it to `true` (behind your own auth) to keep the route in production.
- Both handlers stay closed when runtime config lacks the setting, and the `DEPRECATED` build warnings are removed.

`useFeatureFlag`, `useFeatureFlags` and `<FeatureFlag>` read the batch endpoint and are unaffected.
