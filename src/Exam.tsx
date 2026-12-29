import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { supabase } from './supabase'

const LETTERS = ['A', 'B', 'C', 'D'] as const
type Question = { id: string; section: string; ord: number; question: string; image_path: string | null; options: Record<string, string> }
type Attempt = { id: string; block: number; block_started_at: string; submitted_at: string | null; score: number | null; total: number | null }
type Material = { title: string; sections: string[]; limits: number[] | null }

function Tex({ text }: { text: string }) {
  return <>{text.split(/(\$\$[^$]+\$\$|\$[^$]+\$)/).map((p, i) => {
    if (!p.startsWith('$') || p.length < 3) return <span key={i}>{p}</span>
    const display = p.startsWith('$$')
    const html = katex.renderToString(p.slice(display ? 2 : 1, display ? -2 : -1), { throwOnError: false, displayMode: display })
    return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />
  })}</>
}

function Picture({ path }: { path: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    supabase.storage.from('question-images').createSignedUrl(path, 7200)
      .then(({ data }) => setUrl(data?.signedUrl ?? ''))
  }, [path])
  return url ? <img src={url} alt="Рисунок к вопросу" className="max-w-full my-2" /> : null
}

export default function Exam() {
  const { id } = useParams()
  const [material, setMaterial] = useState<Material>()
  const [attempt, setAttempt] = useState<Attempt>()
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [correct, setCorrect] = useState<Record<string, string>>({})
  const [left, setLeft] = useState<number | null>(null)
  const [error, setError] = useState('')
  const busy = useRef(false)

  const load = useCallback(async () => {
    const m = await supabase.from('materials').select('title,sections,limits').eq('id', id).single()
    const a = await supabase.rpc('start_attempt', { m: id })
    if (m.error || a.error) return setError('Не удалось открыть задание. Обновите страницу.')
    const att = a.data as Attempt
    const q = await supabase.from('questions').select('id,section,ord,question,image_path,options').eq('material_id', id)
    const saved = await supabase.from('attempt_answers').select('question_id,choice').eq('attempt_id', att.id)
    if (q.error || saved.error) return setError('Не удалось загрузить вопросы. Обновите страницу.')
    const order = (s: string) => m.data.sections.indexOf(s)
    setQuestions((q.data as Question[]).sort((x, y) => order(x.section) - order(y.section) || x.ord - y.ord))
    setAnswers(Object.fromEntries(saved.data.map(r => [r.question_id, r.choice])))
    if (att.submitted_at) {
      const r = await supabase.rpc('review_attempt', { att: att.id })
      setCorrect(Object.fromEntries((r.data ?? []).map((x: { question_id: string; correct_answer: string }) => [x.question_id, x.correct_answer])))
    }
    setLeft(null)
    setMaterial(m.data)
    setAttempt(att)
  }, [id])

  useEffect(() => { load() }, [load])

  const done = !!attempt?.submitted_at
  const hasNext = !!attempt && !!material?.limits && attempt.block < material.limits.length

  const finishBlock = useCallback(async () => {
    if (!attempt || busy.current) return
    busy.current = true
    const { error } = await supabase.rpc(hasNext ? 'next_block' : 'submit_attempt', { att: attempt.id })
    if (error) setError('Не удалось отправить. Проверьте интернет и нажмите кнопку ещё раз.')
    else { setError(''); await load(); window.scrollTo(0, 0) }
    busy.current = false
  }, [attempt, hasNext, load])

  useEffect(() => {
    if (!attempt || done || !material?.limits) return
    const end = Date.parse(attempt.block_started_at) + material.limits[attempt.block - 1] * 60000
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)))
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [attempt, done, material])

  useEffect(() => { if (left === 0 && !done) finishBlock() }, [left, done, finishBlock])

  async function choose(q: string, ch: string) {
    const previous = answers[q]
    setAnswers(a => ({ ...a, [q]: ch }))
    const { error } = await supabase.rpc('save_answer', { att: attempt!.id, q, ch })
    if (error) {
      setAnswers(a => ({ ...a, [q]: previous }))
      setError('Ответ не сохранён. Проверьте интернет или время.')
    } else setError('')
  }

  if (!attempt || !material) return <p className="p-6">{error || 'Загрузка…'}</p>

  const bubble = (q: Question, l: string) => {
    const mine = answers[q.id] === l
    const color = done && correct[q.id] === l ? 'bg-green-600 text-white'
      : done && mine ? 'bg-red-600 text-white' : mine ? 'bg-slate-900 text-white' : 'bg-white'
    return (
      <button key={l} disabled={done} onClick={() => choose(q.id, l)} aria-pressed={mine}
        className={`w-7 h-7 shrink-0 rounded-full border border-slate-500 text-xs [print-color-adjust:exact] ${color}`}>{l}</button>
    )
  }

  return (
    <main className="max-w-5xl mx-auto p-4">
      <header className="sticky top-0 bg-[#f6f7f9] py-2 flex flex-wrap items-center gap-3 border-b print:static">
        <Link to="/app" className="underline print:hidden">Назад</Link>
        <h1 className="font-bold flex-1">{material.title}</h1>
        {done ? <span>Результат: {attempt.score} из {attempt.total}</span>
          : left !== null && <span className="text-xl tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}
        {done ? <button className="btn print:hidden" onClick={() => window.print()}>Бланк в PDF</button>
          : <button className="btn" onClick={() => confirm(hasNext ? 'Перейти дальше? Вернуться будет нельзя.' : 'Сдать работу?') && finishBlock()}>
              {hasNext ? 'Следующий блок' : 'Сдать'}</button>}
      </header>
      {error && <p className="text-red-700 py-2">{error}</p>}
      <div className="md:flex gap-6 mt-4">
        <section className="flex-1 min-w-0 print:hidden">
          {questions.map((q, i) => (
            <article key={q.id} id={q.id} className="bg-white border rounded-lg p-4 mb-3 scroll-mt-24">
              <p className="mb-2"><b>{i + 1}.</b> <Tex text={q.question} /></p>
              {q.image_path && <Picture path={q.image_path} />}
              {LETTERS.map(l => (
                <div key={l} className="flex gap-2 items-center mb-1">{bubble(q, l)}<Tex text={q.options[l]} /></div>
              ))}
            </article>
          ))}
        </section>
        <aside className="md:w-60 md:sticky md:top-20 md:max-h-[80vh] md:overflow-auto self-start bg-white border-2 border-amber-400 rounded-lg p-3">
          <h2 className="font-bold mb-2">Бланк ответов</h2>
          {questions.map((q, i) => (
            <div key={q.id} className="flex gap-1 items-center mb-1 break-inside-avoid">
              <a href={`#${q.id}`} className="w-8 text-sm">{i + 1}</a>
              {LETTERS.map(l => bubble(q, l))}
            </div>
          ))}
        </aside>
      </div>
    </main>
  )
}
