import OpenFeatureModule from '../../../src/module'

// App — extends the base layer and conflicts with it on providers,
// publicFlags and flagRouteBase. Also passes inline module options, which
// must be treated as app-level config rather than dropped.
export default defineNuxtConfig({
  extends: ['./base-layer'],
  modules: [
    [OpenFeatureModule, { publicFlags: { 'inline-flag': true } }]
  ],
  openFeature: {
    providers: [
      { type: 'env', envPrefix: 'APP_FLAG_' }
    ],
    publicFlags: {
      'shared-flag': 'app-default'
    },
    flagRouteBase: '/api/app-flags'
  }
})
