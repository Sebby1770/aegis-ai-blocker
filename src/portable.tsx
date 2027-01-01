import './portable-config'
import { TimePlanner } from './pages/dashboard/TimePage'
import { Spaces } from './pages/dashboard/Spaces'
import { clearTemporarySpaces } from './lib/space-library'
import { createRoot } from 'react-dom/client'
import { useReducer, useRef, useState } from 'react'
import { WeekContext } from './lib/week-context'
import { weekEdit, initialHistory } from './lib/week'
import { WeekPlanner } from './pages/dashboard/WeekPlanner'
import { FileUp, LockKeyhole, Redo2, RotateCcw, ShieldCheck, Undo2 } from 'lucide-react'
import './index.css'
import './App.css'
import './components/dashboard.css'
import { DeviceCenter } from './pages/dashboard/DeviceCenter'
import { PolicyLab } from './pages/dashboard/PolicyLab'
import { Planner } from './pages/dashboard/Planner'
import { MAX_BACKUP_BYTES, parsePolicyBackup, type PolicyImport } from './lib/policy-backup'
import { policies } from './lib/policies'
import { RulesProvider } from './lib/rules'
import { useRules } from './lib/rules-context'
import './portable.css'

export function PortablePlanner() {
  const rules = useRules()
  const week = useReducer(weekEdit, undefined, initialHistory)
  const file = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<PolicyImport>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [start] = useState(() => window.location.hash)
  const [tool, setTool] = useState(
    start === '#time' ? 'time' : start === '#spaces' ? 'spaces' : start === '#week'
      ? 'week'
      : start === '#lab'
        ? 'lab'
        : start === '#devices' || start === '#compare'
          ? 'devices'
          : 'planner',
  )
  const [revision, setRevision] = useState(0)
  async function read(input: File) {
    setBusy(true)
    setError('')
    try {
      if (input.size > MAX_BACKUP_BYTES) throw new Error('Choose a policy file of 256 KB or less.')
      setPending(parsePolicyBackup(await input.text()))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file.')
    } finally {
      setBusy(false)
    }
  }
  const imported = pending?.settings
  return (
    <div className="aegis-dashboard portable">
      <header className="portable-bar">
        <div>
          <strong>
            <ShieldCheck size={28} />
            Aegis
          </strong>
          <span>
            <LockKeyhole size={14} />
            Offline edition
          </span>
          <div className="portable-actions">
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const input = e.target.files?.[0]
                e.target.value = ''
                if (input) void read(input)
              }}
            />
            <button disabled={busy || !!pending} onClick={() => file.current?.click()}>
              <FileUp size={16} />
              Open policy
            </button>
            <button
              aria-label="Undo edit"
              title="Undo edit"
              disabled={!rules.canUndo || !!pending}
              onClick={rules.undoEdit}
            >
              <Undo2 size={17} />
            </button>
            <button
              aria-label="Redo edit"
              title="Redo edit"
              disabled={!rules.canRedo || !!pending}
              onClick={rules.redoEdit}
            >
              <Redo2 size={17} />
            </button>
            <button
              aria-label="Reset planner"
              title="Reset planner"
              disabled={busy || !!pending}
              onClick={() => {
                if (!confirm('Clear this temporary draft, all entries and the edit history?'))
                  return
                clearTemporarySpaces()
                rules.resetSettings()
                week[1]('reset')
                setTool('planner')
                setError('')
                setRevision((n) => n + 1)
              }}
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
      </header>
      <main className="workspace">
        <nav className="portable-nav" aria-label="Offline tools" hidden={!!pending}>
          <button type="button" aria-pressed={tool === 'spaces'} onClick={() => setTool('spaces')}>
            Spaces
          </button>
          <button type="button" aria-pressed={tool === 'time'} onClick={() => setTool('time')}>
            Time finder
          </button>
          <button
            type="button"
            aria-pressed={tool === 'planner'}
            onClick={() => setTool('planner')}
          >
            Planner
          </button>
          <button type="button" aria-pressed={tool === 'week'} onClick={() => setTool('week')}>
            Week
          </button>
          <button type="button" aria-pressed={tool === 'lab'} onClick={() => setTool('lab')}>
            Policy lab
          </button>
          <button
            type="button"
            aria-pressed={tool === 'devices'}
            onClick={() => setTool('devices')}
          >
            Device center
          </button>
        </nav>
        <p className="portable-note">
          This draft stays in memory. Download your policy or space before closing this tab.
        </p>
        {error && (
          <p className="plan-warning" role="alert">
            {error}
          </p>
        )}
        {pending && imported && (
          <section className="planner portable-review">
            <div className="plan-panel">
              <h2>Review this file</h2>
              <p>
                {policies.find((p) => p.id === imported.activePolicyId)?.name ?? 'Custom policy'} ·{' '}
                {Object.values(imported.enabledCategories).filter(Boolean).length} categories ·
                Strict mode {imported.strictMode ? 'on' : 'off'}
              </p>
              <p>
                Opening this file replaces the temporary draft and clears unsaved entries. Your
                installed settings stay unchanged.
              </p>
              {pending.warnings.map((w) => (
                <p key={w} className="plan-warning">
                  {w}
                </p>
              ))}
              <details>
                <summary>Inspect all settings and private sites</summary>
                <pre>{JSON.stringify(imported, null, 2)}</pre>
              </details>
              <div className="plan-row">
                <button className="secondary-button" onClick={() => setPending(undefined)}>
                  Cancel
                </button>
                <button
                  className="primary-button"
                  onClick={() => {
                    rules.replaceSettings(imported)
                    setRevision((n) => n + 1)
                    setPending(undefined)
                  }}
                >
                  Use this policy
                </button>
              </div>
            </div>
          </section>
        )}
        {!pending && tool === 'time' && (
          <WeekContext.Provider value={week}>
            <TimePlanner temporary />
          </WeekContext.Provider>
        )}
        {!pending && tool === 'spaces' && (
          <WeekContext.Provider value={week}>
            <Spaces temporary goToWeek={() => setTool('week')}/>
          </WeekContext.Provider>
        )}
        {!pending && tool === 'week' && (
          <WeekContext.Provider value={week}>
            <WeekPlanner />
          </WeekContext.Provider>
        )}
        <div hidden={!!pending || tool !== 'lab'}>
          <PolicyLab key={'lab' + revision} />
        </div>
        <div hidden={!!pending || tool !== 'devices'}>
          <DeviceCenter
            key={'devices' + revision}
            compareFirst={revision === 0 && start === '#compare'}
          />
        </div>
        <div hidden={!!pending || tool !== 'planner'}>
          <Planner key={revision} />
        </div>
      </main>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <RulesProvider temporary>
    <PortablePlanner />
  </RulesProvider>,
)
