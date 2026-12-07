// Parent layer — configures openFeature but does not install the module; the
// app installs it. Every value here conflicts with the app's on purpose.
export default defineNuxtConfig({
  openFeature: {
    providers: [
      {
        type: 'in-memory',
        flags: { 'shared-flag': { variants: { on: 'parent', off: 'off' }, defaultVariant: 'on' } }
      }
    ],
    publicFlags: {
      'shared-flag': 'parent-default',
      'parent-only-flag': false
    },
    flagRouteBase: '/api/parent-flags'
  }
})
