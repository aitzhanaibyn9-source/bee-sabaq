import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { supabase } from './supabase'

const LETTERS = ['A', 'B', 'C', 'D'] as const
type Question = {
  id: string
  section: string
  ord: number
  question: string
  image_path: string | null
  options: Record<string, string>
}
type Attempt = {
  id: string
  block: number
  block_started_at: string
  submitted_at: string | null
  score: number | null
  total: number | null
}
type Material = { title: string; sections: string[]; limits: number[] | null }

const SECTION_LABELS: Record<string, string> = {
  math: 'Математика',
  quantitative: 'Количественные характеристики',
  natural_science: 'Естествознание',
  russian: 'Русский язык',
  kazakh: 'Казахский язык',
  english: 'Английский язык',
}

function Tex({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\$\$[^$]+\$\$|\$[^$]+\$)/).map((p, i) => {
        if (!p.startsWith('$') || p.length < 3) return <span key={i}>{p}</span>
        const display = p.startsWith('$$')
        const html = katex.renderToString(
          p.slice(display ? 2 : 1, display ? -2 : -1),
          { throwOnError: false, displayMode: display },
        )
        return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />
      })}
    </>
  )
}

function Picture({ path }: { path: string }) {
  const [url, setUrl] = useState('')

  useEffect(() => {
    let active = true
    const trimmed = path.trim()

    if (
      trimmed.startsWith('data:image/') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('/')
    ) {
      setUrl(trimmed)
      return () => {
        active = false
      }
    }

    const normalized = trimmed.replace(/^\/+/, '')
    supabase.storage
      .from('question-images')
      .createSignedUrl(normalized, 7200)
      .then(({ data }) => {
        if (active) setUrl(data?.signedUrl ?? '')
      })

    return () => {
      active = false
    }
  }, [path])

  return url ? (
    <img
      src={url}
      alt="Рисунок к вопросу"
      className="my-3 max-h-80 max-w-full rounded-xl border border-slate-200 bg-slate-50 object-contain p-2"
    />
  ) : null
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
    const m = await supabase
      .from('materials')
      .select('title,sections,limits')
      .eq('id', id)
      .single()
    const a = await supabase.rpc('start_attempt', { m: id })
    if (m.error || a.error) {
      return setError('Не удалось открыть задание. Обновите страницу.')
    }
    const att = a.data as Attempt
    const q = await supabase
      .from('questions')
      .select('id,section,ord,question,image_path,options')
      .eq('material_id', id)
    const saved = await supabase
      .from('attempt_answers')
      .select('question_id,choice')
      .eq('attempt_id', att.id)
    if (q.error || saved.error) {
      return setError('Не удалось загрузить вопросы. Обновите страницу.')
    }
    const order = (s: string) => m.data.sections.indexOf(s)
    setQuestions(
      (q.data as Question[]).sort(
        (x, y) => order(x.section) - order(y.section) || x.ord - y.ord,
      ),
    )
    setAnswers(Object.fromEntries(saved.data.map(r => [r.question_id, r.choice])))
    if (att.submitted_at) {
      const r = await supabase.rpc('review_attempt', { att: att.id })
      setCorrect(
        Object.fromEntries(
          (r.data ?? []).map(
            (x: { question_id: string; correct_answer: string }) => [
              x.question_id,
              x.correct_answer,
            ],
          ),
        ),
      )
    }
    setLeft(null)
    setMaterial(m.data)
    setAttempt(att)
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const done = !!attempt?.submitted_at
  const hasNext =
    !!attempt && !!material?.limits && attempt.block < material.limits.length

  const finishBlock = useCallback(async () => {
    if (!attempt || busy.current) return
    busy.current = true
    const { error } = await supabase.rpc(
      hasNext ? 'next_block' : 'submit_attempt',
      { att: attempt.id },
    )
    if (error) {
      setError('Не удалось отправить. Проверьте интернет и нажмите кнопку ещё раз.')
    } else {
      setError('')
      await load()
      window.scrollTo(0, 0)
    }
    busy.current = false
  }, [attempt, hasNext, load])

  useEffect(() => {
    if (!attempt || done || !material?.limits) return
    const end =
      Date.parse(attempt.block_started_at) +
      material.limits[attempt.block - 1] * 60000
    const tick = () => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000)))
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [attempt, done, material])

  useEffect(() => {
    if (left === 0 && !done) finishBlock()
  }, [left, done, finishBlock])

  async function choose(q: string, ch: string) {
    const previous = answers[q]
    setAnswers(a => ({ ...a, [q]: ch }))
    const { error } = await supabase.rpc('save_answer', {
      att: attempt!.id,
      q,
      ch,
    })
    if (error) {
      setAnswers(a => ({ ...a, [q]: previous }))
      setError('Ответ не сохранён. Проверьте интернет или время.')
    } else setError('')
  }

  const summary = useMemo(() => {
    const answeredCount = questions.filter(q => Boolean(answers[q.id])).length
    const totalCount = questions.length
    const pct = totalCount ? Math.round((answeredCount / totalCount) * 100) : 0

    let bestStreak = 0
    let currentStreak = 0
    if (done) {
      for (const q of questions) {
        if (correct[q.id] && answers[q.id] === correct[q.id]) {
          currentStreak += 1
          if (currentStreak > bestStreak) bestStreak = currentStreak
        } else {
          currentStreak = 0
        }
      }
    }
    return { answeredCount, totalCount, pct, bestStreak }
  }, [questions, answers, correct, done])

  if (!attempt || !material) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-sm font-medium text-slate-600">
        {error || 'Загрузка…'}
      </div>
    )
  }

  const urgentTimer = left !== null && left <= 120
  const scorePct =
    done && attempt.total
      ? Math.round((Number(attempt.score) / Number(attempt.total)) * 100)
      : null

  const bubble = (q: Question, l: string) => {
    const mine = answers[q.id] === l
    const isRight = done && correct[q.id] === l
    const isWrong = done && mine && correct[q.id] && correct[q.id] !== l
    const color = isRight
      ? 'border-emerald-600 bg-emerald-600 text-white'
      : isWrong
        ? 'border-rose-600 bg-rose-600 text-white'
        : mine
          ? 'border-slate-900 bg-slate-900 text-white'
          : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50'

    return (
      <button
        key={l}
        type="button"
        disabled={done}
        onClick={() => choose(q.id, l)}
        aria-pressed={mine}
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold transition [print-color-adjust:exact] disabled:cursor-default ${color}`}
      >
        {l}
      </button>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 print:bg-white">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur print:static">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link
            to="/app"
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 print:hidden"
          >
            ← Назад
          </Link>

          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold text-slate-950">
              {material.title}
            </h1>
            <p className="text-xs text-slate-500">
              {done
                ? `Разбор завершён · серия верных подряд: ${summary.bestStreak}`
                : `Блок ${attempt.block} · отвечено ${summary.answeredCount} из ${summary.totalCount}`}
            </p>
          </div>

          {done ? (
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-200">
                Результат: {attempt.score} из {attempt.total}
                {scorePct !== null ? ` (${scorePct}%)` : ''}
              </span>
              <button
                type="button"
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-500 print:hidden"
                onClick={() => window.print()}
              >
                Бланк в PDF
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              {left !== null && (
                <span
                  className={`rounded-xl px-3 py-1.5 text-sm font-extrabold tabular-nums ring-1 ${
                    urgentTimer
                      ? 'bg-rose-50 text-rose-700 ring-rose-200'
                      : 'bg-amber-50 text-amber-950 ring-amber-200'
                  }`}
                >
                  ⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
                </span>
              )}
              <button
                type="button"
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 shadow-xs transition hover:bg-amber-500"
                onClick={() =>
                  confirm(
                    hasNext
                      ? 'Перейти дальше? Вернуться будет нельзя.'
                      : 'Сдать работу?',
                  ) && finishBlock()
                }
              >
                {hasNext ? 'Следующий блок' : 'Сдать'}
              </button>
            </div>
          )}
        </div>

        <div className="h-1 w-full bg-slate-100 print:hidden">
          <div
            className="h-full bg-amber-400 transition-all duration-300"
            style={{ width: `${summary.pct}%` }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-5">
        {error && (
          <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-6 md:flex-row">
          <section className="min-w-0 flex-1 space-y-3.5 print:hidden">
            {questions.map((q, i) => {
              const chosen = answers[q.id]
              const right = correct[q.id]
              const statusBadge = done
                ? right && chosen === right
                  ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                  : 'bg-rose-50 text-rose-700 ring-rose-200'
                : chosen
                  ? 'bg-amber-50 text-amber-900 ring-amber-200'
                  : 'bg-slate-100 text-slate-500 ring-slate-200'

              return (
                <article
                  key={q.id}
                  id={q.id}
                  className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                      {SECTION_LABELS[q.section] ?? q.section}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${statusBadge}`}
                    >
                      {done
                        ? right && chosen === right
                          ? 'Верно'
                          : `Ответ: ${right || '—'}`
                        : chosen
                          ? `Выбрано: ${chosen}`
                          : 'Без ответа'}
                    </span>
                  </div>

                  <p className="mb-3 text-sm leading-relaxed text-slate-900 sm:text-base">
                    <b className="mr-1.5 text-slate-950">{i + 1}.</b>
                    <Tex text={q.question} />
                  </p>

                  {q.image_path && <Picture path={q.image_path} />}

                  <div className="mt-3 space-y-2">
                    {LETTERS.map(l => {
                      const active = chosen === l
                      const rowStyle =
                        done && right === l
                          ? 'border-emerald-300 bg-emerald-50/70'
                          : done && active && right !== l
                            ? 'border-rose-300 bg-rose-50/70'
                            : active
                              ? 'border-amber-300 bg-amber-50/60'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                      return (
                        <div
                          key={l}
                          className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm transition ${rowStyle}`}
                        >
                          {bubble(q, l)}
                          <div className="min-w-0 flex-1 text-slate-800">
                            <Tex text={q.options[l]} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </article>
              )
            })}
          </section>

          <aside className="self-start rounded-2xl border-2 border-amber-400 bg-white p-4 shadow-xs md:sticky md:top-20 md:max-h-[80vh] md:w-64 md:overflow-auto">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-950">Бланк ответов</h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                {summary.answeredCount}/{summary.totalCount}
              </span>
            </div>

            <div className="space-y-1.5">
              {questions.map((q, i) => (
                <div
                  key={q.id}
                  className="flex items-center gap-1.5 break-inside-avoid rounded-lg py-0.5"
                >
                  <a
                    href={`#${q.id}`}
                    className="w-7 text-xs font-bold text-slate-600 hover:text-amber-700"
                  >
                    {i + 1}
                  </a>
                  {LETTERS.map(l => bubble(q, l))}
                </div>
              ))}
            </div>
          </aside>
        </div>
      </main>
    </div>
  )
}