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
    setUsers(u.data ?? [])
    setLinks(l.data ?? [])
  }, [])
  useEffect(() => {
    load()
  }, [load])

  async function run(request: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await request
    setError(error?.message ?? '')
    await load()
    done()
  }

  const students = users.filter(u => u.role === 'student')
  const label = (u: Row) => u.full_name || 'Без имени ' + u.id.slice(0, 4)

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">Ученики и родители</h2>
          <p className="text-xs text-slate-500">Имя сохраняется по Enter или при выходе из поля</p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          Всего: {users.length}
        </span>
      </div>

      {error && (
        <p className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      <div className="divide-y divide-slate-100">
        {users.map(u => (
          <div key={u.id} className="space-y-2 py-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <code className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                {u.id.slice(0, 4)}
              </code>
              <input
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 transition focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                placeholder="Имя (Enter — сохранить)"
                defaultValue={u.full_name ?? ''}
                onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={e =>
                  e.target.value !== (u.full_name ?? '') &&
                  run(supabase.from('profiles').update({ full_name: e.target.value }).eq('id', u.id))
                }
              />
              <select
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                value={u.role}
                onChange={e =>
                  run(supabase.from('profiles').update({ role: e.target.value }).eq('id', u.id))
                }
              >
                <option value="student">Ученик</option>
                <option value="parent">Родитель</option>
              </select>
            </div>

            {u.role === 'parent' && (
              <div className="flex flex-wrap items-center gap-3 pl-1 text-xs text-slate-600">
                <span className="font-semibold text-slate-500">Дети:</span>
                {students.map(s => (
                  <label
                    key={s.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-800"
                  >
                    <input
                      type="checkbox"
                      className="rounded accent-amber-500"
                      checked={links.some(l => l.parent_id === u.id && l.student_id === s.id)}
                      onChange={e =>
                        run(
                          e.target.checked
                            ? supabase
                                .from('parent_student_links')
                                .insert({ parent_id: u.id, student_id: s.id })
                            : supabase
                                .from('parent_student_links')
                                .delete()
                                .match({ parent_id: u.id, student_id: s.id }),
                        )
                      }
                    />
                    {label(s)}
                  </label>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}