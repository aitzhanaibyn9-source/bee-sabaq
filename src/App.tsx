import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom'
import { supabase } from './supabase'
import Exam from './Exam'
import Teacher from './Teacher'
import Parent from './Parent'

function Login() {
  const [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const { error } = await supabase.auth.signInWithPassword({
      email: String(f.get('email')), password: String(f.get('password')),
    })
    if (error) setError('Не удалось войти. Проверьте почту и пароль.')
  }
  return (
    <form onSubmit={submit} className="max-w-xs mx-auto p-6 mt-16 flex flex-col gap-3">
      <h1 className="text-3xl font-bold">bee-sabaq</h1>
      <input name="email" type="email" required placeholder="Почта" className="border rounded-lg p-3 bg-white" />
      <input name="password" type="password" required placeholder="Пароль" className="border rounded-lg p-3 bg-white" />
      <button className="btn">Войти</button>
      {error && <p className="text-red-700">{error}</p>}
    </form>
  )
}

function List() {
  const [items, setItems] = useState<{ id: string; title: string }[] | null>(null)
  useEffect(() => {
    supabase.from('materials').select('id,title').order('created_at')
      .then(({ data }) => setItems(data ?? []))
  }, [])
  return (
    <main className="max-w-xl mx-auto p-4">
      <header className="flex justify-between mb-4">
        <h1 className="text-2xl font-bold">Мои задания</h1>
        <button onClick={() => supabase.auth.signOut()} className="underline">Выйти</button>
      </header>
      {items?.length === 0 && <p>Заданий пока нет. Учитель ещё не назначил их.</p>}
      {items?.map(m => (
        <Link key={m.id} to={`/app/${m.id}`} className="block bg-white border rounded-lg p-4 mb-2">{m.title}</Link>
      ))}
    </main>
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
    if (userId) supabase.from('profiles').select('role').eq('id', userId).single()
      .then(({ data }) => setRole(data?.role ?? ''))
  }, [userId])

  if (userId === null) return <Login />
  if (!role) return <p className="p-6">Загрузка…</p>
  if (role === 'teacher') return <Teacher />
  if (role === 'parent') return <Parent />
  if (role !== 'student') return (
    <div className="p-6">
      <p>Кабинет для роли «{role}» ещё не готов.</p>
      <button onClick={() => supabase.auth.signOut()} className="underline">Выйти</button>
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
