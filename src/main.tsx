import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import { CampusAlertsProvider } from './features/notifications/CampusAlerts'
// 样式按导入顺序层叠：base 是设计令牌与基础版式，其余为各端/主题覆盖层，
// student-purple 必须排在 student 之后才能生效。
import './styles/base.css'
import './styles/student.css'
import './styles/student-purple.css'
import './styles/counselor.css'
import './styles/dorm.css'
import './features/contract-demo/contract-demo.css'
import './styles/counselor-workspace.css'
import './styles/counselor-dashboard.css'
import './styles/counselor-surfaces.css'

import './features/c/portal.css'
import './styles/staff-theme.css'
import './styles/counselor-purple.css'
import './styles/student-campus.css'
import './styles/student-mobile.css'
import './styles/student-system.css'
import './styles/counselor-design-system.css'

async function bootstrap() {
  if (import.meta.env.VITE_USE_MOCK === 'true') {
    try {
      const { worker } = await import('./mocks/browser')
      await worker.start({
        onUnhandledFrame: 'bypass',
        serviceWorker: { url: '/mockServiceWorker.js' },
      })
      console.info('[MSW] Mock 已启动，仅接管带 X-Contract-Demo 标记的请求。')
    } catch (error) {
      console.warn('[MSW] Mock 启动失败，应用将继续使用真实后端。', error)
    }
  } else if ('serviceWorker' in navigator) {
    // 从 Mock 切回真实后端时，清掉上一次注册的 MSW worker，避免旧缓存继续拦截。
    try {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(
        registrations
          .filter((registration) => registration.active?.scriptURL.includes('mockServiceWorker'))
          .map((registration) => registration.unregister()),
      )
    } catch (error) {
      console.warn('[MSW] 清理旧 worker 失败，请手动在 DevTools > Application 中注销。', error)
    }
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <CampusAlertsProvider>
              <App />
            </CampusAlertsProvider>
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  )
}

bootstrap()
