import { useCallback, useEffect, useState } from 'react'
import Papa from 'papaparse'
import { supabase } from './supabase'
import Users from './Users'

type Row = Record<string, any>
const SECTIONS: Record<string, string[]> = {
  '1': ['math', 'quantitative', 'natural_science'],
  '2': ['russian', 'kazakh', 'english'],
}
const field = 'border rounded-lg p-2 bg-white'

function fromCsv(text: string, day: string, title: string, subject: string) {
  const { data } = Papa.parse<Row>(text, { header: true, skipEmptyLines: true })
  const rows = data.map(r => ({
    ...r, order: r.order ? Number(r.order) : null,
    options: { A: r.A, B: r.B, C: r.C, D: r.D },
    needs_review: String(r.needs_review).toLowerCase() === 'true',
  }))
  if (!day) return { title, subject, questions: rows }
  return { title, day: Number(day), sections: Object.fromEntries(SECTIONS[day].map(s => [s, rows.filter((r: Row) => r.section === s)])) }
}

function Import({ done }: { done: () => void }) {
  const [day, setDay] = useState('')
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('math')
  const [file, setFile] = useState<{ name: string; text: string }>()
  const [message, setMessage] = useState('')

  let data: Row | undefined
  let bad = ''
  if (file) try {
    data = file.name.endsWith('.csv') ? fromCsv(file.text, day, title || file.name, subject) : JSON.parse(file.text)
  } catch { bad = 'Файл не читается. Проверьте формат.' }
  const questions: Row[] = data ? (data.sections ? Object.values(data.sections).flat() as Row[] : data.questions ?? []) : []

  async function save() {
    const { error } = await supabase.rpc('import_material', { p: data })
    if (error) return setMessage('Не импортировано: ' + error.message)
    setMessage('Вариант импортирован. Теперь назначьте его ученику.')
    setFile(undefined)
    done()
  }

  return (
    <section className="bg-white border rounded-lg p-4 mb-4">
      <h2 className="font-bold mb-2">Импорт варианта</h2>
      <p className="text-sm mb-2">Для CSV заполните поля ниже. В JSON всё это уже внутри файла.</p>
      <div className="flex flex-wrap gap-2">
        <select className={field} value={day} onChange={e => setDay(e.target.value)}>
          <option value="">Практика</option><option value="1">Экзамен, день 1</option><option value="2">Экзамен, день 2</option>
        </select>
        <input className={field} placeholder="Название" value={title} onChange={e => setTitle(e.target.value)} />
        {!day && <input className={field} placeholder="Предмет" value={subject} onChange={e => setSubject(e.target.value)} />}
        <input type="file" accept=".json,.csv" onChange={async e => {
          const f = e.target.files?.[0]
          setMessage('')
          if (f) setFile({ name: f.name.toLowerCase(), text: await f.text() })
        }} />
      </div>
      {bad && <p className="text-red-700">{bad}</p>}
      {data && <>
        <p className="mt-3 font-semibold">{data.title}: вопросов {questions.length}</p>
        <ol className="max-h-64 overflow-auto list-decimal pl-6 text-sm my-2">
          {questions.map((q, i) => <li key={i}>{q.question} <b>({q.correct_answer})</b></li>)}
        </ol>
        <button className="btn" onClick={save}>Импортировать</button>
      </>}
      {message && <p className="mt-2">{message}</p>}
    </section>
  )
}

export default function Teacher() {
  const [materials, setMaterials] = useState<Row[]>([])
  const [students, setStudents] = useState<Row[]>([])
  const [attempts, setAttempts] = useState<Row[]>([])
  const [review, setReview] = useState<Row[]>([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [m, s, a, r] = await Promise.all([
      supabase.from('materials').select('id,title,published,assignments(student_id)').order('created_at'),
      supabase.from('profiles').select('id,full_name').eq('role', 'student'),
      supabase.from('attempts').select('id,score,total,submitted_at,profiles(id,full_name),materials(title)').order('started_at', { ascending: false }),
      supabase.from('answer_keys').select('question_id,correct_answer,questions(question,options)').eq('needs_review', true),
    ])
    const failed = m.error || s.error || a.error || r.error
    setError(failed ? failed.message : '')
    setMaterials(m.data ?? []); setStudents(s.data ?? []); setAttempts(a.data ?? []); setReview(r.data ?? [])
  }, [])
  useEffect(() => { load() }, [load])

  async function run(request: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await request
    await load()
    if (error) setError(error.message)
  }
  const name = (p: Row) => p.full_name || 'Ученик ' + p.id.slice(0, 4)

  return (
    <main className="max-w-3xl mx-auto p-4">
      <header className="flex justify-between mb-4">
        <h1 className="text-2xl font-bold">Кабинет учителя</h1>
        <button className="underline" onClick={() => supabase.auth.signOut()}>Выйти</button>
      </header>
      {error && <p className="text-red-700 mb-2">{error}</p>}
      <Import done={load} />
      <Users done={load} />

      <section className="bg-white border rounded-lg p-4 mb-4">
        <h2 className="font-bold mb-2">Варианты и назначения</h2>
        {materials.map(m => (
          <div key={m.id} className="border-t py-2">
            <label className="flex gap-2 font-semibold">
              <input type="checkbox" checked={m.published}
                onChange={e => run(supabase.from('materials').update({ published: e.target.checked }).eq('id', m.id))} />
              {m.title} (галочка: опубликован)
            </label>
            <div className="flex flex-wrap gap-4 pl-6 text-sm">
              {students.map(s => (
                <label key={s.id} className="flex gap-1">
                  <input type="checkbox" checked={m.assignments.some((a: Row) => a.student_id === s.id)}
                    onChange={e => run(e.target.checked
                      ? supabase.from('assignments').insert({ material_id: m.id, student_id: s.id })
                      : supabase.from('assignments').delete().match({ material_id: m.id, student_id: s.id }))} />
                  {name(s)}
                </label>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="bg-white border rounded-lg p-4 mb-4">
        <h2 className="font-bold mb-2">Результаты</h2>
        {attempts.length === 0 && <p>Пока никто не начинал.</p>}
        {attempts.map(a => (
          <p key={a.id} className="border-t py-1">
            {name(a.profiles)}, {a.materials.title}: {a.submitted_at ? `${a.score} из ${a.total}` : 'ещё не сдано'}
          </p>
        ))}
      </section>

      <section className="bg-white border rounded-lg p-4">
        <h2 className="font-bold mb-2">Требуют проверки: {review.length}</h2>
        {review.map(r => (
          <div key={r.question_id} className="border-t py-2">
            <p>{r.questions.question}</p>
            {['A', 'B', 'C', 'D'].map(l => <p key={l} className="text-sm">{l}) {r.questions.options[l]}</p>)}
            <select className={field} value={r.correct_answer}
              onChange={e => run(supabase.from('answer_keys').update({ correct_answer: e.target.value }).eq('question_id', r.question_id))}>
              {['A', 'B', 'C', 'D'].map(l => <option key={l}>{l}</option>)}
            </select>
            <button className="btn ml-2" onClick={() => run(supabase.from('answer_keys')
              .update({ needs_review: false, answer_source: 'teacher' }).eq('question_id', r.question_id))}>Проверено</button>
          </div>
        ))}
      </section>
    </main>
  )
}
