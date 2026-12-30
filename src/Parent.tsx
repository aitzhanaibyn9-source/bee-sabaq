import { useEffect, useState } from 'react'
import { supabase } from './supabase'

type Row = Record<string, any>
const SUBJECTS: Record<string, string> = {
  math: 'Математика',
  quantitative: 'Количественные характеристики',
  natural_science: 'Естествознание',
  russian: 'Русский язык',
  kazakh: 'Казахский язык',
  english: 'Английский язык',
}

export default function Parent() {
  const [children, setChildren] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    async function load() {
      const links = await supabase.from('parent_student_links').select('student_id')
      if (links.error) return setError('Не удалось загрузить данные. Обновите страницу.')
      const list = await Promise.all(
        links.data.map(async ({ student_id }) => {
          const [p, a, s] = await Promise.all([
            supabase.from('profiles').select('full_name').eq('id', student_id).single(),
            supabase
              .from('attempts')
              .select('id,score,total,submitted_at,materials(title)')
              .eq('student_id', student_id)
              .order('started_at', { ascending: false }),
            supabase.rpc('student_stats', { s: student_id }),
          ])
          if (a.error || s.error) setError('Часть результатов не загрузилась. Обновите страницу.')
          return {
            id: student_id,
            name: p.data?.full_name || 'Ваш ребёнок',
            attempts: a.data ?? [],
            stats: s.data ?? [],
          }
        }),
      )
      setChildren(list)
    }
    load()
  }, [])

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400 text-lg shadow-xs">
              🐝
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-950">
                bee-sabaq · Кабинет родителя
              </h1>
              <p className="text-xs text-slate-500">Успеваемость, предметы и зоны роста</p>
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

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6">
        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {error}
          </div>
        )}

        {children?.length === 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Ребёнок ещё не привязан. Напишите учителю.
          </div>
        )}

        {children?.map(c => {
          const subjects: Record<string, [number, number]> = {}
          for (const r of c.stats as Row[]) {
            const t = (subjects[r.section] ??= [0, 0])
            t[0] += Number(r.correct)
            t[1] += Number(r.total)
          }
          const weak = (c.stats as Row[]).filter(r => r.topic && r.correct / r.total < 0.6)
          const submitted = (c.attempts as Row[]).filter(a => a.submitted_at && a.total)
          const avgPct = submitted.length
            ? Math.round(
                submitted.reduce((acc, a) => acc + (Number(a.score) / Number(a.total)) * 100, 0) /
                  submitted.length,
              )
            : null

          return (
            <section key={c.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-950">{c.name}</h2>
                  <p className="text-xs text-slate-500">Сдано вариантов: {submitted.length}</p>
                </div>
                <span className="rounded-full bg-amber-50 px-3.5 py-1 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                  Средний балл: {avgPct === null ? '—' : `${avgPct}%`}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <h3 className="mb-3 text-sm font-bold text-slate-900">Попытки</h3>
                  {c.attempts.length === 0 && (
                    <p className="text-sm text-slate-500">Заданий ещё не решал.</p>
                  )}
                  <div className="space-y-3">
                    {c.attempts.map((a: Row) => {
                      const done = Boolean(a.submitted_at)
                      const total = Number(a.total) || 0
                      const pct = done && total ? Math.round((Number(a.score) / total) * 100) : 0
                      const bar =
                        pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-400' : 'bg-rose-400'
                      return (
                        <div key={a.id}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-800">
                              {a.materials?.title ?? 'Задание'}
                            </span>
                            <span className="font-medium text-slate-600">
                              {done ? `${a.score} из ${a.total} (${pct}%)` : 'ещё не сдано'}
                            </span>
                          </div>
                          {done && (
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                              <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <h3 className="mb-3 text-sm font-bold text-slate-900">По предметам</h3>
                  {Object.keys(subjects).length === 0 ? (
                    <p className="text-sm text-slate-500">Статистика по предметам появится после сдачи.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {Object.entries(subjects).map(([s, [ok, all]]) => {
                        const pct = all ? Math.round((ok / all) * 100) : 0
                        return (
                          <div key={s}>
                            <div className="flex justify-between text-xs">
                              <span className="font-medium text-slate-700">{SUBJECTS[s] ?? s}</span>
                              <span className="font-bold text-slate-900">
                                {ok} из {all} ({pct}%)
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                              <div
                                className="h-full rounded-full bg-amber-400"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {weak.length > 0 && (
                    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                      <span className="font-bold">Слабые темы:</span>{' '}
                      {weak.map((r: Row) => r.topic).join(', ')}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )
        })}
      </main>
    </div>
  )
}