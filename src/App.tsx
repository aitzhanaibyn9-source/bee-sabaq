import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom'
import { supabase } from './supabase'
import Exam from './Exam'
import Teacher from './Teacher'
import Parent from './Parent'

function normalizePhoneToEmail(raw: string) {
  let digits = raw.replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('8')) {
    digits = '7' + digits.slice(1)
  }
  return digits ? `${digits}@phone.bee-sabaq.local` : ''
}

function Login() {
  const [mode, setMode] = useState<'email' | 'phone'>('email')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)

    const f = new FormData(e.currentTarget)
    const rawLogin = String(f.get('login') ?? '').trim()
    const password = String(f.get('password') ?? '')

    const email = mode === 'phone' ? normalizePhoneToEmail(rawLogin) : rawLogin
    if (!email || (mode === 'phone' && email.split('@')[0].length < 10)) {
      setLoading(false)
      setError('Введите корректный номер телефона (например, +7 701 123 45 67).')
      return
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setLoading(false)
    if (error) {
      setError(
        mode === 'phone'
          ? 'Не удалось войти. Проверьте номер телефона и пароль.'
          : 'Не удалось войти. Проверьте почту и пароль.',
      )
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 text-slate-900">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400 text-2xl shadow-xs">
            🐝
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight text-slate-950">bee-sabaq</h1>
            <p className="text-xs font-medium text-slate-500">Подготовка к НИШ · PWA</p>
          </div>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('email')
              setError('')
            }}
            className={`rounded-lg py-1.5 text-xs font-bold transition ${
              mode === 'email'
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Почта
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('phone')
              setError('')
            }}
            className={`rounded-lg py-1.5 text-xs font-bold transition ${
              mode === 'phone'
                ? 'bg-white text-slate-950 shadow-xs'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Телефон
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3.5">
          <label className="space-y-1 text-xs font-semibold text-slate-600">
            <span>{mode === 'phone' ? 'Номер телефона' : 'Почта'}</span>
            <input
              key={mode}
              name="login"
              type={mode === 'phone' ? 'tel' : 'email'}
              required
              autoComplete={mode === 'phone' ? 'tel' : 'email'}
              placeholder={mode === 'phone' ? '+7 701 123 45 67' : 'name@example.com'}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 transition focus:border-amber-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-400/30"
            />
          </label>

          <label className="space-y-1 text-xs font-semibold text-slate-600">
            <span>Пароль</span>
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 transition focus:border-amber-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-400/30"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="mt-1 inline-flex w-full items-center justify-center rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-xs transition hover:bg-amber-500 active:scale-[0.99] disabled:opacity-60"
          >
            {loading ? 'Входим…' : 'Войти'}
          </button>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}
        </form>

        <p className="mt-5 text-center text-[11px] text-slate-400">
          Доступ выдаёт учитель · можно установить на экран телефона
        </p>
      </div>
    </div>
  )
}

function toDayKey(dateInput?: string | null) {
  if (!dateInput) return null
  const d = new Date(dateInput)
  if (Number.isNaN(d.getTime())) return null
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function StudentActivityCard({
  attempts,
}: {
  attempts: { score: number | null; total: number | null; submitted_at: string | null }[]
}) {
  const { streak, activeDays, avgPct, cells } = useMemo(() => {
    const counts = new Map<string, number>()
    const submitted = attempts.filter(a => a.submitted_at)
    for (const a of submitted) {
      const k = toDayKey(a.submitted_at)
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1)
    }

    let current = 0
    const cursor = new Date()
    cursor.setHours(0, 0, 0, 0)
    const todayKey = toDayKey(cursor.toISOString())
    if (todayKey && !counts.has(todayKey)) cursor.setDate(cursor.getDate() - 1)
    while (true) {
      const k = toDayKey(cursor.toISOString())
      if (k && counts.has(k)) {
        current += 1
        cursor.setDate(cursor.getDate() - 1)
      } else break
    }

    const withScore = submitted.filter(a => a.total)
    const avg = withScore.length
      ? Math.round(
          withScore.reduce((acc, a) => acc + (Number(a.score) / Number(a.total)) * 100, 0) /
            withScore.length,
        )
      : null

    const list: { key: string; count: number; label: string }[] = []
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    for (let i = 27; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const key = toDayKey(d.toISOString())!
      list.push({
        key,
        count: counts.get(key) ?? 0,
        label: d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
      })
    }

    return { streak: current, activeDays: counts.size, avgPct: avg, cells: list }
  }, [attempts])

  return (
    <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Твой ритм занятий</h2>
          <p className="text-xs text-slate-500">Последние 4 недели по сданным вариантам</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
            🔥 Серия: {streak} дн.
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            Средний: {avgPct === null ? '—' : `${avgPct}%`}
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            Дней: {activeDays}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-14 gap-1.5">
        {cells.map(c => (
          <div
            key={c.key}
            title={`${c.label}: сдано ${c.count}`}
            className={`h-6 rounded-md border ${
              c.count === 0
                ? 'border-slate-200/70 bg-slate-100'
                : c.count === 1
                  ? 'border-amber-300 bg-amber-300'
                  : 'border-emerald-600 bg-emerald-500'
            }`}
          />
        ))}
      </div>
    </section>
  )
}

function List() {
  const [items, setItems] = useState<{ id: string; title: string }[] | null>(null)
  const [attempts, setAttempts] = useState<
    { material_id?: string; score: number | null; total: number | null; submitted_at: string | null }[]
  >([])

  useEffect(() => {
    supabase
      .from('materials')
      .select('id,title')
      .order('created_at')
      .then(({ data }) => setItems(data ?? []))

    supabase.auth.getUser().then(({ data }) => {
      const uid = data.user?.id
      if (!uid) return
      supabase
        .from('attempts')
        .select('material_id,score,total,submitted_at')
        .eq('student_id', uid)
        .then(({ data: rows }) => setAttempts(rows ?? []))
    })
  }, [])

  const bestByMaterial = useMemo(() => {
    const map = new Map<string, { score: number; total: number }>()
    for (const a of attempts) {
      if (!a.submitted_at || !a.material_id || !a.total) continue
      const prev = map.get(a.material_id)
      const ratio = Number(a.score) / Number(a.total)
      const prevRatio = prev ? prev.score / prev.total : -1
      if (ratio > prevRatio) map.set(a.material_id, { score: Number(a.score), total: Number(a.total) })
    }
    return map
  }, [attempts])

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400 text-lg shadow-xs">
              🐝
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-950">Мои задания</h1>
              <p className="text-xs text-slate-500">Выбери вариант и начни тренировку</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Выйти
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6">
        <StudentActivityCard attempts={attempts} />

        {items === null && (
          <div className="space-y-2.5">
            <div className="h-16 animate-pulse rounded-2xl border border-slate-200 bg-white" />
            <div className="h-16 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
        )}

        {items?.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Заданий пока нет. Учитель ещё не назначил их.
          </div>
        )}

        <div className="space-y-3">
          {items?.map(m => {
            const best = bestByMaterial.get(m.id)
            const pct = best ? Math.round((best.score / best.total) * 100) : null
            return (
              <Link
                key={m.id}
                to={`/app/${m.id}`}
                className="group flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-sm"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-slate-900 group-hover:text-amber-700">
                    {m.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {best ? `Лучший результат: ${best.score} из ${best.total} (${pct}%)` : 'Ещё не пройдено'}
                  </p>
                </div>
                <span className="shrink-0 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition group-hover:bg-amber-500">
                  {best ? 'Повторить' : 'Начать'}
                </span>
              </Link>
            )
          })}
        </div>
      </main>
    </div>
  )
}

export default function App() {
  const [userId, setUserId] = useState<string | null | undefined>(undefined)
  const [role, setRole] = useState('')

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setUserId(s?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    setRole('')
    if (userId)
      supabase
        .from('profiles')
        .select('role')
        .eq('id', userId)
        .single()
        .then(({ data }) => setRole(data?.role ?? ''))
  }, [userId])

  if (userId === null) return <Login />
  if (!role)
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-medium text-slate-600">
        Загрузка…
      </div>
    )
  if (role === 'teacher') return <Teacher />
  if (role === 'parent') return <Parent />
  if (role !== 'student')
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <p className="text-sm text-slate-700">Кабинет для роли «{role}» ещё не готов.</p>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="mt-4 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Выйти
          </button>
        </div>
      </div>
    )
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/app" element={<List />} />
        <Route path="/app/:id" element={<Exam />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </BrowserRouter>
  )
}