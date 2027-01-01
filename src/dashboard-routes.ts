// Use the same imports for React.lazy and navigation intent, so a focused
// sidebar link can start loading its page before a click.
export const dashboardRoutes = {
  '/app': () => import('./pages/dashboard/Setup').then((m) => ({ default: m.Setup })),
  '/app/time': () => import('./pages/dashboard/TimePage').then((m) => ({ default: m.TimePage })),
  '/app/spaces': () => import('./pages/dashboard/SpacesPage').then((m) => ({ default: m.SpacesPage })),
  '/app/week': () => import('./pages/dashboard/WeekPage').then((m) => ({ default: m.WeekPage })),
  '/app/lab': () => import('./pages/dashboard/PolicyLab').then((m) => ({ default: m.PolicyLab })),
  '/app/devices': () => import('./pages/dashboard/Devices').then((m) => ({ default: m.Devices })),
  '/app/planner': () => import('./pages/dashboard/PlannerPage').then((m) => ({ default: m.PlannerPage })),
  '/app/setup': () => import('./pages/dashboard/GuidedSetup').then((m) => ({ default: m.GuidedSetup })),
  '/app/impact': () => import('./pages/dashboard/Impact').then((m) => ({ default: m.Impact })),
  '/app/protection': () =>
    import('./pages/dashboard/Protection').then((m) => ({ default: m.Protection })),
  '/app/blocklists': () =>
    import('./pages/dashboard/Blocklists').then((m) => ({ default: m.Blocklists })),
  '/app/library': () => import('./pages/dashboard/Library').then((m) => ({ default: m.Library })),
  ...(import.meta.env.VITE_AEGIS_PILOT_ENABLED === 'true' && {
    '/app/pilot': () => import('./pages/dashboard/Pilot').then((m) => ({ default: m.Pilot })),
  }),
  '/app/account': () => import('./pages/dashboard/Account').then((m) => ({ default: m.Account })),
}

export function preloadDashboardPage(to: string) {
  if (!Object.hasOwn(dashboardRoutes, to) || !navigator.onLine) return
  void dashboardRoutes[to as keyof typeof dashboardRoutes]?.().catch(() => {
    // The route boundary handles a failed import if the user navigates.
  })
}
