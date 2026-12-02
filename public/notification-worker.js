function safePath(path) {
  return typeof path === 'string' && (
    /^\/counselor\/tickets\/ZX[\w-]+$/.test(path) ||
    /^\/(?:student\/progress\/appointments|counselor\/appointments)\?chat=[\w-]+$/.test(path)
  )
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let alert
    try { alert = event.data?.json() } catch { return }
    if (!alert || !safePath(alert.path) || !['student_high_risk', 'appointment_message'].includes(alert.kind)) return
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const foreground = windows.find(client => client.focused && client.visibilityState === 'visible')
    // The visible page plays its own tone. A background notification uses the Android system sound.
    if (foreground?.url.startsWith(self.location.origin + '/')) {
      foreground.postMessage({ type: 'zhixingqiao:check-alerts' })
      return
    }
    const urgent = alert.kind === 'student_high_risk'
    await self.registration.showNotification(urgent ? '知行桥 · 高优先级提醒' : '知行桥 · 新消息', {
      body: '打开知行桥查看详情。',
      icon: '/app-icon-192.png',
      tag: 'zhixingqiao-' + alert.id,
      data: { path: alert.path },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data?.path
  if (!safePath(path)) return
  const target = new URL(path, self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin)
    if (existing) {
      const next = await existing.navigate(target)
      if (next) return next.focus()
    }
    return self.clients.openWindow(target)
  })())
})
