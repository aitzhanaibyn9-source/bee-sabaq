import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Papa from 'papaparse'
import { supabase } from './supabase'
import Users from './Users'

type Row = Record<string, any>
type Tab = 'overview' | 'materials' | 'users' | 'review'

const SECTIONS: Record<string, string[]> = {
  '1': ['math', 'quantitative', 'natural_science'],
  '2': ['russian', 'kazakh', 'english'],
}

const field =
  'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs transition focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30'

const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 shadow-xs transition hover:bg-amber-500 active:scale-[0.99] disabled:opacity-50'

const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50'

const btnDanger =
  'inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50'

function toDayKey(dateInput?: string | null) {
  if (!dateInput) return null
  const d = new Date(dateInput)
  if (Number.isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function computeStreak(attempts: Row[]) {
  const days = new Set<string>()
  for (const a of attempts) {
    const key = toDayKey(a.submitted_at || a.started_at)
    if (key) days.add(key)
  }
  let current = 0
  const cursor = new Date()
  cursor.setHours(0, 0, 0, 0)

  const todayKey = toDayKey(cursor.toISOString())
  if (todayKey && !days.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1)
  }
  while (true) {
    const key = toDayKey(cursor.toISOString())
    if (key && days.has(key)) {
      current += 1
      cursor.setDate(cursor.getDate() - 1)
    } else {
      break
    }
  }
  return { activeDays: days.size, currentStreak: current, daySet: days }
}

function fromCsv(text: string, day: string, title: string, subject: string) {
  const { data } = Papa.parse<Row>(text, { header: true, skipEmptyLines: true })
  const rows = data.map(r => ({
    ...r,
    order: r.order ? Number(r.order) : null,
    options: { A: r.A, B: r.B, C: r.C, D: r.D },
    needs_review: String(r.needs_review).toLowerCase() === 'true',
  }))
  if (!day) return { title, subject, questions: rows }
  return {
    title,
    day: Number(day),
    sections: Object.fromEntries(
      SECTIONS[day].map(s => [s, rows.filter((r: Row) => r.section === s)]),
    ),
  }
}

function isDirectImageSrc(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return (
    s.startsWith('https://') ||
    s.startsWith('http://') ||
    s.startsWith('data:image/') ||
    s.startsWith('blob:') ||
    s.startsWith('/')
  )
}

function extractInlineImage(q: Row): { src?: string; storagePath?: string } {
  if (typeof q.image_data_url === 'string' && q.image_data_url.startsWith('data:image/')) {
    return { src: q.image_data_url }
  }
  if (typeof q.image_url === 'string' && q.image_url.trim()) {
    return { src: q.image_url.trim() }
  }
  if (typeof q.image_base64 === 'string' && q.image_base64.trim()) {
    const raw = q.image_base64.trim()
    if (raw.startsWith('data:image/')) return { src: raw }
    const mime =
      typeof q.image_mime === 'string' && q.image_mime.trim()
        ? q.image_mime.trim()
        : typeof q.image_type === 'string' && q.image_type.trim()
          ? q.image_type.trim()
          : 'image/png'
    return { src: `data:${mime};base64,${raw}` }
  }
  if (q.image && typeof q.image === 'object') {
    const nested = extractInlineImage(q.image)
    if (nested.src || nested.storagePath) return nested
  }
  if (isDirectImageSrc(q.image)) {
    return { src: q.image.trim() }
  }
  if (typeof q.image_path === 'string' && q.image_path.trim()) {
    const p = q.image_path.trim()
    if (isDirectImageSrc(p)) return { src: p }
    return { storagePath: p }
  }
  if (typeof q.image === 'string' && q.image.trim()) {
    return { storagePath: q.image.trim() }
  }
  return {}
}

function normalizeImportPayload(
  raw: Row,
  fallbackDay: string,
  fallbackTitle: string,
  fallbackSubject: string,
): Row {
  const variant = Array.isArray(raw?.exam_variants) ? raw.exam_variants[0] : raw
  const base: Row = variant ? { ...variant } : {}

  const title = base.title || fallbackTitle
  const dayNum =
    base.day != null ? Number(base.day) : fallbackDay ? Number(fallbackDay) : null

  const normalizeQuestion = (q: Row, idx: number): Row => ({
    ...q,
    ord: q.ord ?? q.order ?? idx + 1,
    options: q.options ?? { A: q.A, B: q.B, C: q.C, D: q.D },
    needs_review: Boolean(q.needs_review),
  })

  if (base.sections && typeof base.sections === 'object') {
    const sections: Record<string, Row[]> = {}
    for (const [sec, list] of Object.entries(base.sections)) {
      const arr = Array.isArray(list) ? list : []
      sections[sec] = arr.map((q, i) => normalizeQuestion(q, i))
    }
    const limits =
      Array.isArray(base.limits) && base.limits.length
        ? base.limits
        : base.duration_minutes
          ? [Number(base.duration_minutes)]
          : undefined

    return {
      ...base,
      title,
      ...(dayNum ? { day: dayNum } : {}),
      ...(limits ? { limits } : {}),
      sections,
    }
  }

  const questions = (Array.isArray(base.questions) ? base.questions : []).map((q, i) =>
    normalizeQuestion(q, i),
  )

  return {
    ...base,
    title,
    subject: base.subject || fallbackSubject || 'math',
    questions,
  }
}

function ImportImagePreview({ question }: { question: Row }) {
  const { src, storagePath } = useMemo(() => extractInlineImage(question), [question])
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(src ?? null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
    if (src) {
      setResolvedUrl(src)
      return
    }
    if (!storagePath) {
      setResolvedUrl(null)
      return
    }
    let active = true
    setResolvedUrl(null)
    supabase.storage
      .from('question-images')
      .createSignedUrl(storagePath, 7200)
      .then(({ data }) => {
        if (!active) return
        if (data?.signedUrl) {
          setResolvedUrl(data.signedUrl)
        } else {
          const pub = supabase.storage.from('question-images').getPublicUrl(storagePath)
          setResolvedUrl(pub.data?.publicUrl || null)
        }
      })
      .catch(() => {
        if (active) setResolvedUrl(null)
      })
    return () => {
      active = false
    }
  }, [src, storagePath])

  if (!resolvedUrl && !storagePath) return null

  return (
    <div className="mt-2">
      {resolvedUrl && !failed ? (
        <img
          src={resolvedUrl}
          alt={`Рисунок к вопросу ${question.ord ?? ''}`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="max-h-56 max-w-full rounded-lg border border-slate-200 bg-white object-contain p-1.5"
        />
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-500">
          {storagePath
            ? `Не удалось загрузить превью из хранилища: ${storagePath}`
            : 'Не удалось отобразить картинку из JSON'}
        </p>
      )}
    </div>
  )
}

function ActivityCalendar({ attempts }: { attempts: Row[] }) {
  const { activeDays, currentStreak, daySet } = useMemo(
    () => computeStreak(attempts),
    [attempts],
  )

  const cells = useMemo(() => {
    const countByDay = new Map<string, number>()
    for (const a of attempts) {
      const key = toDayKey(a.submitted_at || a.started_at)
      if (key) countByDay.set(key, (countByDay.get(key) ?? 0) + 1)
    }
    const list: { key: string; label: string; count: number }[] = []
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    for (let i = 41; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const key = toDayKey(d.toISOString())!
      const count = countByDay.get(key) ?? 0
      list.push({
        key,
        label: d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }),
        count,
      })
    }
    return list
  }, [attempts])

  const tone = (count: number) => {
    if (count === 0) return 'bg-slate-100 border-slate-200/70'
    if (count === 1) return 'bg-amber-200 border-amber-300'
    if (count === 2) return 'bg-amber-400 border-amber-500'
    return 'bg-emerald-500 border-emerald-600'
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Календарь активности</h2>
          <p className="text-xs text-slate-500">Последние 6 недель по попыткам учеников</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
            <span>🔥</span> Серия: {currentStreak} дн.
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
            Дней: {activeDays}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-14">
        {cells.map(c => (
          <div
            key={c.key}
            title={`${c.label}: попыток ${c.count}`}
            className={`h-7 rounded-lg border transition hover:scale-105 ${tone(c.count)}`}
          />
        ))}
      </div>

      <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
        <span>{daySet.size ? 'Активность синхронизирована' : 'Пока нет сданных попыток'}</span>
        <div className="flex items-center gap-1">
          <span>Меньше</span>
          <span className="h-3 w-3 rounded-xs border border-slate-200 bg-slate-100" />
          <span className="h-3 w-3 rounded-xs border border-amber-300 bg-amber-200" />
          <span className="h-3 w-3 rounded-xs border border-amber-500 bg-amber-400" />
          <span className="h-3 w-3 rounded-xs border border-emerald-600 bg-emerald-500" />
          <span>Больше</span>
        </div>
      </div>
    </section>
  )
}

function Import({ done }: { done: () => void }) {
  const [day, setDay] = useState('')
  const [title, setTitle] = useState('')
  const [subject, setSubject] = useState('math')
  const [file, setFile] = useState<{ name: string; text: string }>()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  let payload: Row | undefined
  let bad = ''
  if (file) {
    try {
      const raw = file.name.endsWith('.csv')
        ? fromCsv(file.text, day, title || file.name, subject)
        : JSON.parse(file.text)
      payload = normalizeImportPayload(raw, day, title || file.name, subject)
    } catch {
      bad = 'Файл не читается. Проверьте формат.'
    }
  }

  const questions: Row[] = payload
    ? payload.sections
      ? (Object.values(payload.sections).flat() as Row[])
      : (payload.questions ?? [])
    : []
  const reviewCount = questions.filter(q => q.needs_review).length
  const imagesCount = questions.filter(q => {
    const img = extractInlineImage(q)
    return Boolean(img.src || img.storagePath)
  }).length
  const imageNotesCount = questions.filter(q => Boolean(q.image_note)).length

  async function handleFile(f?: File) {
    setMessage('')
    if (!f) return
    setFile({ name: f.name.toLowerCase(), text: await f.text() })
  }

  async function save() {
    if (!payload) return
    setSaving(true)
    const { error } = await supabase.rpc('import_material', { p: payload })
    setSaving(false)
    if (error) return setMessage('Не импортировано: ' + error.message)
    setMessage('Вариант импортирован. Теперь назначьте его ученику.')
    setFile(undefined)
    if (inputRef.current) inputRef.current.value = ''
    done()
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">Импорт варианта</h2>
          <p className="text-xs text-slate-500">
            Для CSV заполните поля ниже. В JSON параметры уже внутри файла.
          </p>
        </div>
        {file && (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            {file.name}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <select className={field} value={day} onChange={e => setDay(e.target.value)}>
          <option value="">Практика</option>
          <option value="1">Экзамен, день 1</option>
          <option value="2">Экзамен, день 2</option>
        </select>
        <input
          className={field}
          placeholder="Название"
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        {!day && (
          <input
            className={field}
            placeholder="Предмет"
            value={subject}
            onChange={e => setSubject(e.target.value)}
          />
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".json,.csv"
          className="hidden"
          onChange={e => handleFile(e.target.files?.[0])}
        />
        <button type="button" className={btnGhost} onClick={() => inputRef.current?.click()}>
          Выбрать CSV / JSON
        </button>
      </div>

      {bad && (
        <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{bad}</p>
      )}

      {payload && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {payload.title}: вопросов {questions.length}
              </p>
              {(imagesCount > 0 || reviewCount > 0 || imageNotesCount > 0) && (
                <p className="mt-0.5 text-xs text-amber-800">
                  Картинок: {imagesCount} · На проверке: {reviewCount} · Заметок о картинках:{' '}
                  {imageNotesCount}
                </p>
              )}
            </div>
            <button className={btnPrimary} disabled={saving} onClick={save}>
              {saving ? 'Импорт...' : 'Импортировать'}
            </button>
          </div>
          <ol className="my-3 max-h-96 list-decimal space-y-2 overflow-auto pl-6 text-sm text-slate-700">
            {questions.map((q, i) => (
              <li key={i} className="rounded-lg border border-slate-200/70 bg-white/70 p-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    {q.question} <b className="text-slate-950">({q.correct_answer})</b>
                  </span>
                  {q.needs_review && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                      Проверка
                    </span>
                  )}
                </div>
                <ImportImagePreview question={q} />
                {q.image_note && (
                  <p className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">
                    {q.image_note}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {message && (
        <p className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {message}
        </p>
      )}
    </section>
  )
}

export default function Teacher() {
  const [tab, setTab] = useState<Tab>('overview')
  const [materials, setMaterials] = useState<Row[]>([])
  const [students, setStudents] = useState<Row[]>([])
  const [attempts, setAttempts] = useState<Row[]>([])
  const [review, setReview] = useState<Row[]>([])
  const [search, setSearch] = useState('')
  const [onlySubmitted, setOnlySubmitted] = useState(false)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [m, s, a, r] = await Promise.all([
      supabase
        .from('materials')
        .select('id,title,published,assignments(student_id)')
        .order('created_at'),
      supabase.from('profiles').select('id,full_name').eq('role', 'student'),
      supabase
        .from('attempts')
        .select('id,score,total,submitted_at,started_at,profiles(id,full_name),materials(title)')
        .order('started_at', { ascending: false }),
      supabase
        .from('answer_keys')
        .select('question_id,correct_answer,questions(question,options)')
        .eq('needs_review', true),
    ])
    const failed = m.error || s.error || a.error || r.error
    setError(failed ? failed.message : '')
    setMaterials(m.data ?? [])
    setStudents(s.data ?? [])
    setAttempts(a.data ?? [])
    setReview(r.data ?? [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function run(request: PromiseLike<{ error: { message: string } | null }>) {
    const { error: reqError } = await request
    await load()
    if (reqError) setError(reqError.message)
  }

  async function deleteMaterial(material: Row) {
    const ok = window.confirm(
      `Удалить вариант «${material.title}»? Связанные назначения, вопросы и попытки также могут быть удалены.`,
    )
    if (!ok) return

    setDeletingId(material.id)
    setError('')
    const { error: delError } = await supabase
      .from('materials')
      .delete()
      .eq('id', material.id)

    if (delError) {
      setDeletingId(null)
      setError(`Не удалось удалить вариант: ${delError.message}`)
      return
    }

    setMaterials(prev => prev.filter(item => item.id !== material.id))
    setDeletingId(null)
    await load()
  }

  const name = (p: Row) => p?.full_name || 'Ученик ' + (p?.id?.slice(0, 4) ?? '')

  const stats = useMemo(() => {
    const publishedCount = materials.filter(m => m.published).length
    const submitted = attempts.filter(a => a.submitted_at && a.total)
    const avgPct = submitted.length
      ? Math.round(
          submitted.reduce((acc, a) => acc + (Number(a.score) / Number(a.total)) * 100, 0) /
            submitted.length,
        )
      : null
    return { publishedCount, avgPct }
  }, [materials, attempts])

  const filteredAttempts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return attempts.filter(a => {
      if (onlySubmitted && !a.submitted_at) return false
      if (!q) return true
      return (
        name(a.profiles).toLowerCase().includes(q) ||
        String(a.materials?.title ?? '').toLowerCase().includes(q)
      )
    })
  }, [attempts, search, onlySubmitted])

  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: 'overview', label: 'Обзор' },
    { id: 'materials', label: 'Варианты', badge: materials.length },
    { id: 'users', label: 'Ученики и родители', badge: students.length },
    { id: 'review', label: 'Проверка', badge: review.length },
  ]

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400 text-lg font-black text-slate-950 shadow-xs">
              🐝
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-950">
                bee-sabaq · Кабинет учителя
              </h1>
              <p className="text-xs text-slate-500">Подготовка к НИШ · контроль и варианты</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" className={btnGhost} onClick={load}>
              Обновить
            </button>
            <button type="button" className={btnGhost} onClick={() => supabase.auth.signOut()}>
              Выйти
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2.5">
          {tabs.map(t => {
            const active = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {t.label}
                {typeof t.badge === 'number' && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      active
                        ? 'bg-amber-400 text-slate-950'
                        : t.id === 'review' && t.badge > 0
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-6">
        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
            {error}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500">Учеников</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-950">{students.length}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500">Опубликовано</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-950">
              {stats.publishedCount}{' '}
              <span className="text-sm font-normal text-slate-400">/ {materials.length}</span>
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium text-slate-500">Средний результат</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-950">
              {stats.avgPct === null ? '—' : `${stats.avgPct}%`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTab('review')}
            className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-left shadow-xs transition hover:bg-amber-100/70"
          >
            <p className="text-xs font-semibold text-amber-900">Требуют проверки</p>
            <p className="mt-1 text-2xl font-extrabold text-amber-950">{review.length}</p>
          </button>
        </section>

        {tab === 'overview' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-5 lg:col-span-5">
              <ActivityCalendar attempts={attempts} />
              <Import done={load} />
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Результаты попыток</h2>
                  <p className="text-xs text-slate-500">Прогресс учеников по вариантам</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className={`${field} w-44`}
                    placeholder="Поиск..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
                    <input
                      type="checkbox"
                      className="rounded accent-amber-500"
                      checked={onlySubmitted}
                      onChange={e => setOnlySubmitted(e.target.checked)}
                    />
                    Только сданные
                  </label>
                </div>
              </div>

              {filteredAttempts.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                  Пока нет попыток по выбранному фильтру.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredAttempts.map(a => {
                    const done = Boolean(a.submitted_at)
                    const total = Number(a.total) || 0
                    const pct = done && total ? Math.round((Number(a.score) / total) * 100) : 0
                    const barColor =
                      pct >= 80 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-400' : 'bg-rose-400'

                    return (
                      <div key={a.id} className="py-3">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900">
                              {name(a.profiles)}
                            </span>
                            <span className="mx-2 text-slate-300">•</span>
                            <span className="text-slate-600">{a.materials?.title}</span>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              done
                                ? 'bg-slate-100 text-slate-800'
                                : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                            }`}
                          >
                            {done ? `${a.score} из ${a.total} (${pct}%)` : 'ещё не сдано'}
                          </span>
                        </div>
                        {done && (
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all ${barColor}`}
                              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'materials' && (
          <div className="space-y-5">
            <Import done={load} />
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="mb-3 text-base font-bold text-slate-900">Варианты и назначения</h2>
              <div className="divide-y divide-slate-100">
                {materials.map(m => (
                  <div key={m.id} className="space-y-2.5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-900">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded accent-amber-500"
                          checked={m.published}
                          onChange={e =>
                            run(
                              supabase
                                .from('materials')
                                .update({ published: e.target.checked })
                                .eq('id', m.id),
                            )
                          }
                        />
                        <span>{m.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            m.published
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {m.published ? 'Опубликован' : 'Черновик'}
                        </span>
                      </label>

                      <button
                        type="button"
                        className={btnDanger}
                        disabled={deletingId === m.id}
                        onClick={() => deleteMaterial(m)}
                      >
                        {deletingId === m.id ? 'Удаление...' : 'Удалить'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-3 pl-6 text-sm text-slate-700">
                      {students.map(s => (
                        <label key={s.id} className="flex cursor-pointer items-center gap-1.5">
                          <input
                            type="checkbox"
                            className="rounded accent-amber-500"
                            checked={m.assignments.some((a: Row) => a.student_id === s.id)}
                            onChange={e =>
                              run(
                                e.target.checked
                                  ? supabase
                                      .from('assignments')
                                      .insert({ material_id: m.id, student_id: s.id })
                                  : supabase
                                      .from('assignments')
                                      .delete()
                                      .match({ material_id: m.id, student_id: s.id }),
                              )
                            }
                          />
                          {name(s)}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'users' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <Users done={load} />
          </section>
        )}

        {tab === 'review' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="mb-3 text-base font-bold text-slate-900">
              Требуют проверки: {review.length}
            </h2>
            {review.length === 0 ? (
              <p className="rounded-xl bg-emerald-50/70 p-6 text-center text-sm font-medium text-emerald-800">
                Все вопросы проверены 🎉
              </p>
            ) : (
              <div className="space-y-4">
                {review.map(r => (
                  <div
                    key={r.question_id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                  >
                    <p className="font-semibold text-slate-900">{r.questions.question}</p>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {['A', 'B', 'C', 'D'].map(l => (
                        <div
                          key={l}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
                        >
                          <b className="text-slate-950">{l})</b> {r.questions.options[l]}
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <select
                        className={field}
                        value={r.correct_answer}
                        onChange={e =>
                          run(
                            supabase
                              .from('answer_keys')
                              .update({ correct_answer: e.target.value })
                              .eq('question_id', r.question_id),
                          )
                        }
                      >
                        {['A', 'B', 'C', 'D'].map(l => (
                          <option key={l}>{l}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={btnPrimary}
                        onClick={() =>
                          run(
                            supabase
                              .from('answer_keys')
                              .update({ needs_review: false, answer_source: 'teacher' })
                              .eq('question_id', r.question_id),
                          )
                        }
                      >
                        Проверено
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}