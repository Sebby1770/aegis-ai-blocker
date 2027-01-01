import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, ArrowUpRight, CalendarClock, Check, FileUp, Hourglass, LockKeyhole,
  Monitor, RotateCcw, ShieldCheck, ShieldOff,
} from 'lucide-react'
import { MAX_TIME_SITES } from '../../extension/time-goals.js'
import { canonicalHost } from '../lib/blocklists'
import type { RulesSettings } from '../lib/rules-storage'
import { MAX_SPACE_BYTES, parseSpace, type Space } from '../lib/space'
import { starterSpace, starters } from '../lib/space-preview'
import {
  dayName, formatTime, parseSearch, prepareSearch, searchSpace, type SearchInput,
} from '../lib/time-search'
import type { DesktopStatus } from '../desktop/types'
import { TimeResults } from './TimeResults'
import './time-finder.css'

const initial: SearchInput = {
  allow: 'cursor.com', block: 'chatgpt.com', length: '60', period: 'day',
  from: '09:00', to: '17:00',
}

const examples = [
  { title: 'Code', allow: 'cursor.com', block: 'chatgpt.com' },
  { title: 'Design', allow: 'midjourney.com', block: 'chatgpt.com' },
  { title: 'Study', allow: 'wikipedia.org', block: 'cursor.com\nchatgpt.com' },
]

function cleanLines(text: string) {
  return [...new Set(text.split('\n').filter(line => line.trim()).map(line => canonicalHost(line) ?? line.trim()))].join('\n')
}

type Props = {
  base: RulesSettings
  draft: Space
  active?: Space
  back?: () => void
  desktop?: { installed: DesktopStatus | null }
  saved?: {
    batch?: { copies: { slot: number; space: Space }[]; label: string; revision: number }
    open: () => void
    clear: () => void
  }
}

function useClock() {
  const [now, tick] = useState(() => Date.now())
  const refresh = () => tick(Date.now())
  useEffect(() => {
    // Pick up time zone changes and sleep even when a tab has been suspended.
    const timer = window.setTimeout(refresh, 60010 - Date.now() % 60000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [now])
  return { now, refresh }
}

type Choice = { id: string; title: string; space: Space }
export function TimeFinder({ base, draft, active, back, desktop, saved }: Props) {
  const [input, update] = useState(initial)
  const [file, setFile] = useState<Space>()
  const [selected, choose] = useState(active ? 'open' : '0')
  const [problem, setProblem] = useState('')
  const [loading, busy] = useState(false)
  const [includeDesktop, setIncludeDesktop] = useState(false)
  const [custom, setCustom] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const { now, refresh } = useClock()

  useEffect(() => {
    if (back) heading.current?.focus()
  }, [back])

  const batch = saved?.batch
  const choices = useMemo(() => {
    const all: Choice[] = [
      ...starters.map(({ name }, i) => ({ id: String(i), title: name, space: starterSpace(i, base) })),
      { id: 'draft', title: 'Your draft', space: draft },
    ]
    if (active) all.push({ id: 'open', title: 'Open · ' + active.name, space: active })
    if (file) all.push({ id: 'file', title: 'File · ' + file.name, space: file })
    if (batch) for (const { slot, space } of batch.copies) {
      all.push({ id: 'saved-' + batch.revision + '-' + slot, title: slot + ' · ' + space.name, space })
    }
    return all.map(c => ({ ...c, model: prepareSearch(c.space) }))
  }, [active, base, draft, file, batch])
  const current = choices.find(c => c.id === selected) ??
    (batch ? choices.find(c => c.id.startsWith('saved-'))! : choices[0])
  const installed = desktop?.installed
  const trusted = !!installed && !installed.unavailable && !installed.error
  const missing = includeDesktop && !trusted
  const fixed = useMemo(() => includeDesktop && installed && trusted
    ? new Set(installed.domains) : undefined, [includeDesktop, installed, trusted])
  const query = useMemo(() => {
    try {
      return { value: parseSearch(input) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Check the search fields.' }
    }
  }, [input])
  const results = useMemo(() => {
    const goals = query.value
    if (!goals || loading || missing || problem) return []
    return choices.map(c => searchSpace(c.model, goals, now, fixed))
  }, [choices, query, now, fixed, loading, missing, problem])
  const result = results[choices.indexOf(current)]
  const settings = current.space.settings
  const checks = (settings.mustWork?.length ?? 0) + (settings.mustBlock?.length ?? 0)
  const resetView = () => { setProblem(''); refresh() }
  const select = (id: string) => { choose(id); resetView() }
  const edit = (value: Partial<SearchInput>) => {
    update(prev => ({ ...prev, ...value }))
    refresh()
  }
  const searchError = problem || (missing ? 'Check desktop status or turn off the desktop list.' : query.error)
  async function openFile(input: File) {
    busy(true)
    setProblem('')
    try {
      if (input.size > MAX_SPACE_BYTES) throw Error('Choose a Space file up to 256 KB.')
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(await input.arrayBuffer())
      setFile(parseSpace(raw))
      select('file')
    } catch (e) {
      setProblem(e instanceof Error && !(e instanceof TypeError || e instanceof DOMException)
        ? e.message : 'Choose a readable UTF-8 Space file.')
    } finally {
      busy(false)
    }
  }
  return <div className="tf">
    <div className="tf-header">
      <div>
        {back && <button className="tf-back" onClick={back}><ArrowLeft size={16} />Back to Spaces</button>}
        {!desktop && <h1 tabIndex={-1} ref={heading}>Time finder</h1>}
        <p>Find a stretch of time when all your sites meet their goals.</p>
      </div>
      <div className="tf-source">
        <label>
          <span className="tf-sr">Preview Space</span>
          <select value={current.id} disabled={loading} onChange={e => select(e.target.value)}>
            {choices.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <input hidden type="file" aria-label="Open a Space in Time finder" accept=".json,application/json"
          ref={picker} onChange={e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void openFile(f)
          }} />
        <button className="tf-action" disabled={loading} onClick={() => picker.current?.click()}>
          <FileUp size={16} />{loading ? 'Reading…' : 'Open file'}
        </button>
      </div>
    </div>
    <div className="tf-layout">
      <div className="tf-controls">
        <section className="tf-paper tf-fields">
          <div className="tf-row"><h2>Site goals</h2>
            <button className="tf-reset" onClick={() => {
              update(initial); setCustom(false); setIncludeDesktop(false); resetView()
            }}><RotateCcw size={13} />Reset</button>
          </div>
          <div className="tf-options" role="group" aria-label="Example goals">
            {examples.map(item => <button key={item.title}
              aria-pressed={input.allow === item.allow && input.block === item.block}
              onClick={() => edit({ allow: item.allow, block: item.block })}>{item.title}</button>)}
          </div>
          {(['allow', 'block'] as const).map(key => <label key={key} className="tf-sites">
            <span>{key === 'allow' ? <ShieldCheck size={16} /> : <ShieldOff size={16} />}
              {key === 'allow' ? 'Keep available' : 'Keep blocked'}</span>
            <textarea rows={2} autoComplete="off" spellCheck={false} autoCapitalize="off"
              placeholder="One site per line" value={input[key]}
              onBlur={() => { const clean = cleanLines(input[key]); if (clean !== input[key]) edit({ [key]: clean }) }}
              onChange={e => edit({ [key]: e.target.value })} />
          </label>)}
          <p>One site per line, up to {MAX_TIME_SITES} total.</p>
          {checks > 0 && <button className="tf-saved" disabled={checks > MAX_TIME_SITES}
            onClick={() => edit({ allow: settings.mustWork?.join('\n') ?? '', block: settings.mustBlock?.join('\n') ?? '' })}>
            {checks > MAX_TIME_SITES ? 'Choose up to 20 checks manually' : 'Use saved site checks (' + checks + ')'}
          </button>}
          <hr />
          <h3><Hourglass size={15} />Duration (minutes)</h3>
          <div className="tf-options" role="group" aria-label="Duration">
            {[25, 45, 60, 90].map(n => <button key={n} aria-label={n + ' minutes'}
              onClick={() => { setCustom(false); edit({ length: String(n) }) }}
              aria-pressed={!custom && input.length === String(n)}>{n}</button>)}
            <button aria-pressed={custom} onClick={() => setCustom(true)}>Other</button>
          </div>
          {custom && <label className="tf-minutes">Minutes
            <input type="number" inputMode="numeric" min={1} max={1440} step={1} value={input.length}
              onChange={e => edit({ length: e.target.value })} /></label>}
          <h3><CalendarClock size={15} />Search hours</h3>
          <div className="tf-options" role="group" aria-label="Search hours">
            {(['day','any','custom'] as const).map((key, i) => <button key={key}
              onClick={() => edit({ period: key })} aria-pressed={input.period === key}>
              {['08–20', 'Any time', 'Custom'][i]}</button>)}
          </div>
          {input.period === 'custom' && <>
            <div className="tf-custom">
              <label>From<input type="time" value={input.from} onChange={e => edit({ from: e.target.value })} /></label>
              <label>Until<input type="time" value={input.to} onChange={e => edit({ to: e.target.value })} /></label>
            </div>
            {input.from > input.to && <p>Includes hours after midnight.</p>}
          </>}
          {desktop && <>
            <hr />
            <label className="tf-toggle">
              <input type="checkbox" checked={includeDesktop} disabled={!trusted && !includeDesktop}
                onChange={e => setIncludeDesktop(e.target.checked)} />
              <Monitor size={16} />Include desktop entries
            </label>
            <p>{trusted ? (installed.demo ? 'Demo list' : 'Last checked') + ' · ' + installed.domains.length +
              ' exact names. Other filters are excluded.' : 'Check desktop status before including installed entries.'}</p>
          </>}
          {searchError && <p className="tf-warning" role="alert">{searchError}</p>}
          {problem && <button className="tf-action" onClick={resetView}>Return to {current.title}</button>}
        </section>
        {result && <section className="tf-paper tf-compare">
          <h2>Compare Spaces</h2>
          <p>First match with these goals</p>
          {choices.map((choice, i) => {
            const first = results[i].slots[0]
            return <button key={choice.id} aria-pressed={current.id === choice.id} onClick={() => select(choice.id)}>
              <b>{choice.title}</b>
              <span>{first ? dayName(first.start, true) + ' ' + formatTime(first.start) : 'No match'}</span>
              {current.id === choice.id ? <Check size={14} /> : <ArrowUpRight size={14} />}
            </button>
          })}
          {saved && <div className="tf-snapshots">
            {batch && <p>{batch.label} copies · Snapshot only. Reload to include later changes.</p>}
            <button className="tf-shelf" onClick={saved.open}>
              {batch ? 'Reload saved Spaces' : 'Compare saved Spaces'}
            </button>
            {batch && <button className="tf-shelf" onClick={() => {
              if (current.id.startsWith('saved-')) select('0')
              saved.clear()
            }}>Clear comparison</button>}
          </div>}
        </section>}
      </div>
      {result ? <TimeResults key={JSON.stringify([current.id, query.value, fixed !== undefined, file?.name])}
        result={result} refresh={refresh} shorten={n => { setCustom(true); edit({ length: String(n) }) }} /> :
        <section className="tf-paper tf-incomplete">
          <CalendarClock size={32} />
          <h2>{loading ? 'Reading Space…' : 'Search paused'}</h2>
          <p>{searchError}</p>
        </section>}
      <p className="tf-note"><LockKeyhole size={15} />
        Browser forecast only. {current.id === 'draft' ? 'Uses your draft and its hours.' :
          current.id === 'file' || current.id === 'open' || current.id.startsWith('saved-') ? 'Uses the selected Space and its exceptions.' :
          'Examples keep your draft exceptions.'} Searches stay here. No sites are visited or rules changed.
        The calendar file contains only a private “Focus time” event. Check your calendar for conflicts.
      </p>
    </div>
  </div>
}
