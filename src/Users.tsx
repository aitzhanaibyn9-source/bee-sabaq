import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

type Row = Record<string, any>

export default function Users({ done }: { done: () => void }) {
  const [users, setUsers] = useState<Row[]>([])
  const [links, setLinks] = useState<Row[]>([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [u, l] = await Promise.all([
      supabase.from('profiles').select('id,full_name,role').neq('role', 'teacher').order('id'),
      supabase.from('parent_student_links').select('parent_id,student_id'),
    ])
    setUsers(u.data ?? []); setLinks(l.data ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function run(request: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await request
    setError(error?.message ?? '')
    await load()
    done()
  }
  const students = users.filter(u => u.role === 'student')
  const label = (u: Row) => u.full_name || 'Без имени ' + u.id.slice(0, 4)

  return (
    <section className="bg-white border rounded-lg p-4 mb-4">
      <h2 className="font-bold mb-2">Ученики и родители</h2>
      {error && <p className="text-red-700">{error}</p>}
      {users.map(u => (
        <div key={u.id} className="border-t py-2">
          <div className="flex flex-wrap gap-2 items-center">
            <code className="text-sm">{u.id.slice(0, 4)}</code>
            <input className="border rounded-lg p-2" placeholder="Имя (Enter — сохранить)" defaultValue={u.full_name ?? ''}
              onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={e => e.target.value !== (u.full_name ?? '') && run(supabase.from('profiles').update({ full_name: e.target.value }).eq('id', u.id))} />
            <select className="border rounded-lg p-2" value={u.role}
              onChange={e => run(supabase.from('profiles').update({ role: e.target.value }).eq('id', u.id))}>
              <option value="student">Ученик</option><option value="parent">Родитель</option>
            </select>
          </div>
          {u.role === 'parent' && <div className="flex flex-wrap gap-3 mt-1">
            <span>Дети:</span>
            {students.map(s => (
              <label key={s.id} className="flex gap-1">
                <input type="checkbox" checked={links.some(l => l.parent_id === u.id && l.student_id === s.id)}
                  onChange={e => run(e.target.checked
                    ? supabase.from('parent_student_links').insert({ parent_id: u.id, student_id: s.id })
                    : supabase.from('parent_student_links').delete().match({ parent_id: u.id, student_id: s.id }))} />
                {label(s)}
              </label>
            ))}
          </div>}
        </div>
      ))}
    </section>
  )
}
