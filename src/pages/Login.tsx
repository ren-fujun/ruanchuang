import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, GraduationCap, LockKeyhole, ShieldCheck, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Landing, LandingSkeleton, transitionLanding } from '../features/landing/Landing'
import { ApiError } from '../lib/api'
import type { Role } from '../types'

const demoAccounts = {
  student: { account: '20230118', password: '123456' },
  counselor: { account: 'chenyuan', password: '123456' },
}

const roleNames = { student: '学生端', counselor: '辅导员端' }

export function LoginPage({ portalRole }: { portalRole?: Role }) {
  const { user, loading: restoringSession, signIn, demoSignIn, signOut } = useAuth()
  const navigate = useNavigate()
  const redirecting = useRef(false)
  const [role, setRole] = useState<Role>(portalRole ?? 'student')
  const [account, setAccount] = useState(portalRole ? '' : demoAccounts.student.account)
  const [password, setPassword] = useState(portalRole ? '' : demoAccounts.student.password)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!user || (portalRole && user.role !== portalRole) || redirecting.current) return
    redirecting.current = true
    const destination = user.role === 'student' ? '/student/home' : '/counselor/home'
    transitionLanding(() => navigate(destination, { replace: true }))
  }, [user, navigate, portalRole])

  function chooseRole(next: Role) {
    setRole(next)
    setAccount(demoAccounts[next].account)
    setPassword(demoAccounts[next].password)
    setError('')
  }

  async function authenticate(action: () => Promise<unknown>) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(portalRole && err instanceof ApiError && err.status === 401
        ? '账号或密码不正确，请检查后重试。'
        : err instanceof Error ? err.message : '登录失败，请稍后再试。')
      setPending(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void authenticate(() => signIn(account.trim(), password, role))
  }

  return (
    <Landing student={portalRole === 'student'}>
      <section className="landing-signin" id="sign-in" tabIndex={-1} aria-labelledby="sign-in-title">
        <header className="landing-signin-header">
          <span className="landing-login-icon"><GraduationCap size={21} /></span>
          <div>
            <h2 id="sign-in-title">{portalRole ? roleNames[portalRole] : '选择身份'}登录</h2>
            <p>{portalRole ? '使用分配给你的试用账号' : '选择要体验的工作台'}</p>
          </div>
        </header>

        {restoringSession ? <LandingSkeleton label="正在检查登录状态" /> : (
          portalRole && user && user.role !== portalRole ? (
            <div className="landing-signin-switch">
              <p role="status">当前身份不适用于此入口。</p>
              <button className="landing-button landing-button-outline" onClick={() => void signOut()}>
                退出当前账号
              </button>
            </div>
          ) : (
            <>
              {!portalRole && (
                <div className="landing-roles" aria-label="选择身份">
                  {(['student', 'counselor'] as const).map((item) => (
                    <button key={item} type="button" aria-pressed={role === item} disabled={pending} onClick={() => chooseRole(item)}>
                      {roleNames[item]}
                    </button>
                  ))}
                </div>
              )}
              <form className="landing-signin-form" onSubmit={submit} aria-busy={pending}>
                <label>
                  <span>{portalRole ? '账号' : role === 'student' ? '学号' : '辅导员账号'}</span>
                  <span className="landing-input">
                    <UserRound size={17} aria-hidden="true" />
                    <input
                      value={account}
                      onChange={(event) => setAccount(event.target.value)}
                      placeholder={portalRole === 'student' ? '请输入试用账号' : role === 'student' ? '请输入学号' : '请输入账号'}
                      autoComplete="username"
                      readOnly={pending}
                      required
                    />
                  </span>
                </label>
                <label>
                  <span>密码</span>
                  <span className="landing-input">
                    <LockKeyhole size={17} aria-hidden="true" />
                    <input
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="请输入密码"
                      autoComplete="current-password"
                      readOnly={pending}
                      required
                    />
                  </span>
                </label>
                {error && <p className="landing-error" role="alert">{error}</p>}
                <button className="landing-button landing-button-primary" type="submit" disabled={pending}>
                  {pending ? '登录中…' : portalRole ? '登录' : `进入${roleNames[role]}`}
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
                {pending && <LandingSkeleton label="正在验证试用账号" />}
              </form>
              {!portalRole && (
                <div className="landing-demo-actions">
                  <button type="button" disabled={pending} onClick={() => void authenticate(() => demoSignIn('student'))}>学生视角</button>
                  <button type="button" disabled={pending} onClick={() => void authenticate(() => demoSignIn('counselor'))}>辅导员视角</button>
                </div>
              )}
            </>
          )
        )}

        <p className="landing-signin-note">
          <ShieldCheck size={15} aria-hidden="true" />
          {portalRole ? '试用测试系统，非学校正式办理入口' : '演示账号已预填 · 数据仅用于产品体验'}
        </p>
      </section>
    </Landing>
  )
}
