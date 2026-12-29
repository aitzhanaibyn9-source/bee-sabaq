import { useEffect, useState } from 'react'
import { supabase } from './supabase'

type Row = Record<string, any>
const SUBJECTS: Record<string, string> = {
  math: 'Математика', quantitative: 'Количественные характеристики', natural_science: 'Естествознание',
  russian: 'Русский язык', kazakh: 'Казахский язык', english: 'Английский язык',
}

export default function Parent() {
  const [children, setChildren] = useState<Row[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    async function load() {
      const links = await supabase.from('parent_student_links').select('student_id')
      if (links.error) return setError('Не удалось загрузить данные. Обновите страницу.')
      const list = await Promise.all(links.data.map(async ({ student_id }) => {
        const [p, a, s] = await Promise.all([
          supabase.from('profiles').select('full_name').eq('id', student_id).single(),
          supabase.from('attempts').select('id,score,total,submitted_at,materials(title)').eq('student_id', student_id).order('started_at', { ascending: false }),
          supabase.rpc('student_stats', { s: student_id }),
        ])
        if (a.error || s.error) setError('Часть результатов не загрузилась. Обновите страницу.')
        return { id: student_id, name: p.data?.full_name || 'Ваш ребёнок', attempts: a.data ?? [], stats: s.data ?? [] }
      }))
      setChildren(list)
    }
    load()
  }, [])

  return (
    <main className="max-w-xl mx-auto p-4">
      <header className="flex justify-between mb-4">
        <h1 className="text-2xl font-bold">Результаты</h1>
        <button className="underline" onClick={() => supabase.auth.signOut()}>Выйти</button>
      </header>
      {error && <p className="text-red-700">{error}</p>}
      {children?.length === 0 && <p>Ребёнок ещё не привязан. Напишите учителю.</p>}
      {children?.map(c => {
        const subjects: Record<string, [number, number]> = {}
        for (const r of c.stats as Row[]) {
          const t = subjects[r.section] ??= [0, 0]
          t[0] += Number(r.correct); t[1] += Number(r.total)
        }
        const weak = (c.stats as Row[]).filter(r => r.topic && r.correct / r.total < 0.6)
        return (
          <section key={c.id} className="bg-white border rounded-lg p-4 mb-4">
            <h2 className="font-bold mb-2">{c.name}</h2>
            {c.attempts.length === 0 && <p>Заданий ещё не решал.</p>}
            {c.attempts.map((a: Row) => (
              <p key={a.id}>{a.materials?.title ?? 'Задание'}: {a.submitted_at ? `${a.score} из ${a.total}` : 'ещё не сдано'}</p>
            ))}
            {Object.keys(subjects).length > 0 && <h3 className="font-semibold mt-3">По предметам</h3>}
            {Object.entries(subjects).map(([s, [ok, all]]) => <p key={s}>{SUBJECTS[s] ?? s}: {ok} из {all}</p>)}
            {weak.length > 0 && <p className="mt-3"><b>Слабые темы:</b> {weak.map(r => r.topic).join(', ')}</p>}
          </section>
        )
      })}
    </main>
  )
}
