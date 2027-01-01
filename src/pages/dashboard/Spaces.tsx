import { useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CalendarClock,
  Check,
  ChevronRight,
  Download,
  FileUp,
  FolderOpen,
  Layers3,
  Moon,
  Palette,
  Undo2,
} from 'lucide-react'
import { useWeek } from '../../lib/week-context'
import { useRules } from '../../lib/rules-context'
import { sameSettings } from '../../lib/rules-history'
import { sharingCopy } from '../../lib/impact'
import { MAX_SPACE_BYTES, parseSpace, writeSpace, type Space } from '../../lib/space'
import { compileSpace, mergeGoals, starterSpace, starters } from '../../lib/space-preview'
import { duration, policyTitle, weekStats } from '../../lib/week'
import { downloadBlob } from '../../lib/download'
import { WeekDialog, WeekList } from './WeekDialogs'
import { TimeWorkspace } from './TimeWorkspace'
import { SpaceForecast } from './SpaceForecast'
import { SpaceShelf } from './SpaceShelf'
import './week.css'
import './spaces.css'

type Selected = number | 'draft' | Space
type Overlay = 'switch' | 'shelf' | 'download'
type Props = { token?: string; temporary: boolean; goToWeek: () => void }
const icons = [Palette, BookOpen, Moon]

function downloadSpace(space: Space, name: string, includeChecks: boolean) {
  const raw = writeSpace(
    name,
    includeChecks ? space.settings : sharingCopy(space.settings),
    space.plan,
  )
  downloadBlob('aegis-space.json', new Blob([raw], { type: 'application/json' }))
}
function totalGoals(space: Space) {
  return (space.settings.mustWork?.length ?? 0) + (space.settings.mustBlock?.length ?? 0)
}

function SpaceExport({ space, close }: { space: Space; close: () => void }) {
  const [name, setName] = useState(space.name)
  const [goals, setGoals] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const { settings, plan } = space
  const exceptions = settings.allowDomains.concat(settings.blockDomains)
  function download() {
    try {
      downloadSpace(space, name, goals)
      setError('')
      setStatus(
        'Download requested. Open aegis-space.json in the extension and review it before applying.',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to download this space.')
    }
  }
  return (
    <WeekDialog title="Download space" close={close}>
      <label className="wk-field">
        Space name
        <input
          maxLength={48}
          autoComplete="off"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setStatus('')
            setError('')
          }}
        />
      </label>
      <p>
        {policyTitle(settings.activePolicyId)} · {plan.windows.length} windows · {exceptions.length}{' '}
        exceptions
      </p>
      <p>
        This file includes the policy, name, local schedule and any exception sites. Keep it
        private.
      </p>
      {exceptions.length > 0 && (
        <details className="sp-details">
          <summary>Review included exceptions</summary>
          <SiteLists space={space} hideChecks />
        </details>
      )}
      {totalGoals(space) > 0 && (
        <label className="sp-box">
          <input
            type="checkbox"
            checked={goals}
            onChange={(e) => {
              setGoals(e.target.checked)
              setStatus('')
            }}
          />
          Include {totalGoals(space)} private site checks
        </label>
      )}
      <p>
        Only the browser extension switches automatically. Desktop and iOS let you choose one policy
        at a time.
      </p>
      {error && (
        <p role="alert" className="wk-warning">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      <footer>
        <button className="wk-light" onClick={close}>
          {status ? 'Done' : 'Cancel'}
        </button>
        <button className="wk-primary" disabled={!name.trim()} onClick={download}>
          <Download size={15} />
          Download file
        </button>
      </footer>
    </WeekDialog>
  )
}

function SiteLists({ space, hideChecks = false }: { space: Space; hideChecks?: boolean }) {
  const { allowDomains, blockDomains, mustWork, mustBlock } = space.settings
  const lists: [string, string[] | undefined][] = [
    ['Always allow', allowDomains],
    ['Extra blocks', blockDomains],
  ]
  if (!hideChecks) lists.push(['Must work', mustWork], ['Must stay blocked', mustBlock])
  return (
    <div className="sp-lists">
      {lists.map(([label, entries]) => (
        <p key={label}>
          <b>{label}</b> · {entries?.join(', ') || 'None'}
        </p>
      ))}
    </div>
  )
}

function same(a: Space, b: Space) {
  return (
    a.name === b.name &&
    JSON.stringify(a.plan) === JSON.stringify(b.plan) &&
    sameSettings(a.settings, b.settings)
  )
}
export function Spaces({ token, temporary, goToWeek }: Props) {
  const rules = useRules()
  const [{ present }, dispatch] = useWeek()
  const draft = useMemo<Space>(
    () => ({ name: present.label, settings: rules, plan: present.plan }),
    [present, rules],
  )
  const [finding, setFinding] = useState(false)
  const [selected, choose] = useState<Selected>(0)
  const [overlay, setOverlay] = useState<Overlay>()
  const [undo, setUndo] = useState<{ before: Space; after: Space }>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const before = useMemo(() => compileSpace(draft), [draft])
  const space = useMemo(
    () =>
      typeof selected === 'number'
        ? starterSpace(selected, draft.settings)
        : selected === 'draft'
          ? draft
          : selected,
    [selected, draft],
  )
  const after = useMemo(() => compileSpace(space), [space])
  const canUndo = undo && same(undo.after, draft)
  const close = () => setOverlay(undefined)
  const preview = (source: Selected) => {
    setStatus('')
    setError('')
    try {
      const value = typeof source === 'object' ? mergeGoals(source, draft.settings) : source
      choose(value)
      if (typeof value === 'object')
        setStatus('Previewing ' + value.name + '. Your draft has not changed.')
    } catch (e) {
      choose('draft')
      setError(e instanceof Error ? e.message : 'Review your local checks.')
    }
    close()
  }
  async function open(input: File) {
    setBusy(true)
    try {
      if (input.size > MAX_SPACE_BYTES) throw Error('Choose an Aegis space file up to 256 KB.')
      preview(parseSpace(await input.text()))
    } catch (e) {
      choose('draft')
      setStatus('')
      setError(e instanceof Error ? e.message : 'Could not read the space.')
    } finally {
      setBusy(false)
    }
  }
  function switchTo(next: Space, restore = false) {
    // An undo from the dashboard toolbar can change site goals after a file preview.
    if (!restore && typeof selected === 'object') {
      try {
        const merged = mergeGoals(next, draft.settings)
        if (!same(next, merged)) {
          choose(merged)
          setError('The draft changed. Review the updated site checks before switching.')
          close()
          return
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Review your site checks.')
        close()
        return
      }
    }
    rules.replaceSettings(next.settings)
    dispatch({ label: next.name, plan: next.plan })
    setUndo(restore ? undefined : { before: draft, after: next })
    choose('draft')
    setError('')
    setStatus(
      restore
        ? 'Previous draft and week restored.'
        : 'Switched to ' + next.name + '. Installed rules are unchanged.',
    )
    close()
  }
  const hasSchedule = space.plan.windows.length > 0
  const isDraft = selected === 'draft'
  const n = typeof selected === 'number' ? selected : -1
  const stats = weekStats(space.plan)
  const normal = after.rows[0].model
  const from = before.rows[0].model
  const previousBlocks = new Set(from.blocked)
  const nextBlocks = new Set(normal.blocked)
  const additions = normal.blocked.filter((h) => !previousBlocks.has(h))
  const removals = from.blocked.filter((h) => !nextBlocks.has(h))
  const exceptionCount = space.settings.allowDomains.length + space.settings.blockDomains.length
  const conflicts = after.conflicts
  const conflictPanel = conflicts.length > 0 && (
    <details className="wk-warning">
      <summary>
        {conflicts.length} browser check {conflicts.length === 1 ? 'conflict' : 'conflicts'}
      </summary>
      <p>Resolve these before activating the space in the extension.</p>
      <section>
        {conflicts.map((c, i) => (
          <p key={i}>
            <b>
              {c.title} · {c.host}
            </b>{' '}
            {c.kind === 'mustWork' ? 'must work' : 'must stay blocked'}. {c.reason}
          </p>
        ))}
      </section>
    </details>
  )
  const detail = (
    <details className="sp-details">
      <summary>Inspect settings and private sites</summary>
      <p>
        Strict mode {space.settings.strictMode ? 'on' : 'off'} · {space.settings.exportFormat}
      </p>
      <p>
        Blocked categories ·{' '}
        {Object.keys(space.settings.enabledCategories)
          .filter((k) => space.settings.enabledCategories[k])
          .join(', ') || 'None'}
      </p>
      <SiteLists space={space} />
    </details>
  )
  if (finding) return (
    <TimeWorkspace temporary={temporary} token={token} base={rules} draft={draft} active={space} back={() => setFinding(false)} />
  )
  return (
    <div className="wk sp">
      <header className="topbar">
        <div>
          <h1>Spaces</h1>
          <p>Keep your normal policy and weekly schedule together.</p>
        </div>
        <div className="wk-actions">
          <input
            hidden
            aria-label="Space file"
            disabled={busy}
            ref={file}
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void open(f)
            }}
          />
          <button className="wk-light" disabled={busy} onClick={() => setFinding(true)}>
            <CalendarClock size={16} />
            Find time
          </button>
          <button className="wk-light" disabled={busy} onClick={() => file.current?.click()}>
            <FileUp size={16} />
            {busy ? 'Opening…' : 'Open space'}
          </button>
          <button className="wk-primary" disabled={busy} onClick={() => setOverlay('shelf')}>
            <FolderOpen size={16} />
            Saved spaces
          </button>
        </div>
      </header>
      <div className="sp-tabs" aria-label="Preview a space" role="group">
        {starters.map((item, i) => {
          const Icon = icons[i]
          return (
            <button aria-pressed={n === i} key={i} disabled={busy} onClick={() => preview(i)}>
              <Icon size={18} />
              {item.name}
            </button>
          )
        })}
        <button aria-pressed={isDraft} disabled={busy} onClick={() => preview('draft')}>
          <Layers3 size={18} />
          Your draft
        </button>
      </div>
      {error && (
        <p role="alert" className="wk-warning">
          {error}
        </p>
      )}
      {(status || canUndo) && (
        <div className="sp-status" role="status">
          <span>{status}</span>
          {canUndo && (
            <button className="wk-light" onClick={() => switchTo(undo.before, true)}>
              <Undo2 size={15} />
              Undo switch
            </button>
          )}
        </div>
      )}
      <div className="sp-grid">
        <div className="sp-stack">
          <section className={'sp-hero tone-' + (n < 0 ? 0 : n)}>
            <small>{isDraft ? 'Current draft' : n >= 0 ? 'Starter space' : 'Space preview'}</small>
            <h2>{space.name}</h2>
            <p>
              {n >= 0
                ? starters[n].description
                : isDraft
                  ? 'Save this draft or take it to another device.'
                  : 'Review the policy and hours before switching.'}
            </p>
            <div className="sp-metrics">
              <span>
                <b>{duration(stats.minutes)}</b>Scheduled
              </span>
              <span>
                <b>{space.plan.windows.length}</b>Windows
              </span>
              <span>
                <b>{exceptionCount}</b>Exceptions
              </span>
            </div>
            <div className="wk-actions">
              {isDraft ? (
                <button className="wk-primary" onClick={goToWeek}>
                  <CalendarDays size={16} />
                  Edit week
                </button>
              ) : (
                <button className="wk-primary" disabled={busy} onClick={() => setOverlay('switch')}>
                  Review switch <ArrowRight size={16} />
                </button>
              )}
              <button className="wk-light" disabled={busy} onClick={() => setOverlay('download')}>
                <Download size={16} />
                Download space
              </button>
            </div>
          </section>
          <section className="sp-card">
            <div className="sp-card-title">
              <h2>Policy &amp; hours</h2>
              <small>Local time</small>
            </div>
            <div className="sp-current">
              <span>Normal hours</span>
              <b>{policyTitle(space.settings.activePolicyId)}</b>
            </div>
            {hasSchedule ? (
              <WeekList plan={space.plan} />
            ) : (
              <p>No windows. The normal policy covers the entire week.</p>
            )}
            {conflictPanel}
            {detail}
            <button className="sp-open" disabled={busy} onClick={() => setOverlay('shelf')}>
              Save or open a copy <ChevronRight size={16} />
            </button>
          </section>
        </div>
        <SpaceForecast before={before} after={after} />
      </div>
      <details className="sp-card sp-help">
        <summary>How do I use a space on my devices?</summary>
        <p>
          Preview a starter or choose Your draft. Download the space, then open it on your device.
          Keep files private because they can contain exceptions and hours.
        </p>
        <p>
          <b>Chrome, Edge and Brave</b> · Open Spaces in the Aegis extension. Review site checks and
          confirm the schedule. Automatic switching takes place in that browser profile.
        </p>
        <p>
          <b>Mac, Windows, iPhone and iPad</b> · Open Spaces, choose the normal policy or a single
          window and review it as a draft. Applying it is a separate step.
        </p>
      </details>
      {overlay === 'shelf' && (
        <SpaceShelf
          key={token ?? 'local'}
          temporary={temporary}
          token={token}
          space={space}
          close={close}
          preview={preview}
        />
      )}
      {overlay === 'download' && <SpaceExport space={space} close={close} />}
      {overlay === 'switch' && (
        <WeekDialog title="Review switch" close={close}>
          <h3>
            {draft.name} → {space.name}
          </h3>
          <p>
            {policyTitle(draft.settings.activePolicyId)} →{' '}
            {policyTitle(space.settings.activePolicyId)} · {duration(weekStats(draft.plan).minutes)}{' '}
            → {duration(stats.minutes)} scheduled
          </p>
          <p>
            {temporary
              ? 'This replaces the policy and week in this tab.'
              : 'This replaces your browser draft. The week stays in this tab until you reload or close it.'}{' '}
            Installed rules stay unchanged.
          </p>
          <details className="sp-details">
            <summary>
              Normal block list · {additions.length} added · {removals.length} removed
            </summary>
            <div className="sp-lists">
              <p>Added · {additions.join(', ') || 'None'}</p>
              <p>Removed · {removals.join(', ') || 'None'}</p>
            </div>
          </details>
          <p>
            {n >= 0
              ? 'This starter keeps your exceptions.'
              : 'These exceptions replace the current ones.'}{' '}
            Your existing site checks carry over.
          </p>
          {detail}
          {hasSchedule ? (
            <WeekList plan={space.plan} />
          ) : (
            <p>No schedule. The existing week will be cleared.</p>
          )}
          {conflictPanel}
          <footer>
            <button className="wk-light" onClick={close}>
              Cancel
            </button>
            <button className="wk-primary" onClick={() => switchTo(space)}>
              <Check size={15} />
              Switch draft
            </button>
          </footer>
        </WeekDialog>
      )}
    </div>
  )
}
