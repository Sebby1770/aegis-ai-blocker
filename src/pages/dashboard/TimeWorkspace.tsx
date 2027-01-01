import { Cloud, HardDrive, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { TimeFinder } from '../../components/TimeFinder'
import { rulePack } from '../../lib/blocklists'
import type { Space } from '../../lib/space'
import { compareShelf, loadShelf, type SpaceLocation, type SpaceSlot } from '../../lib/space-library'
import { WeekDialog } from './WeekDialogs'
import './week.css'

type Batch = { slot: number; space: Space }[]
type Library = { token?: string; temporary: boolean }

function PickCopies({ token, temporary, close, accept }: Library & {
  close: () => void
  accept: (copies: Batch, location: SpaceLocation) => void
}) {
  const device = temporary ? 'temporary' : 'browser'
  const [location, setLocation] = useState<SpaceLocation>(device)
  const [tick, reload] = useState(0)
  const [slots, list] = useState<SpaceSlot[]>([])
  const [selected, select] = useState<number[]>([])
  const [busy, wait] = useState(true)
  const [error, report] = useState('')
  const [request, setRequest] = useState<{ slot: number; base: number }[]>()
  const account = location === 'account'

  // Only slot numbers and revisions leave this device. Reading a selection
  // is all-or-nothing, and switching accounts unmounts the whole workspace.
  useEffect(() => {
    const controller = new AbortController()
    let disposed = false
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    async function read() {
      try {
        if (request) {
          const result = await compareShelf(location, token, controller.signal, request)
          if (!disposed) accept(result, location)
        } else {
          const result = await loadShelf(location, token, controller.signal)
          if (disposed) return
          list(result.filter(s => s.name))
          select(result.filter(s => s.name && s.pack === rulePack.version).map(s => s.slot))
        }
      } catch (e) {
        if (!disposed) report(controller.signal.aborted ? 'Timed out. Refresh and try again.'
          : e instanceof Error ? e.message : 'Could not read your copies.')
      } finally {
        clearTimeout(timeout)
        if (!disposed) wait(false)
      }
    }
    void read()
    return () => {
      disposed = true
      clearTimeout(timeout)
      controller.abort()
    }
  }, [location, tick, token, request, accept])

  function refresh(next: SpaceLocation) {
    setRequest(undefined)
    list([])
    report('')
    select([])
    wait(true)
    setLocation(next)
    reload(n => n + 1)
  }

  return <div className="wk">
    <WeekDialog title="Compare saved Spaces" close={close}>
      <div className="wk-choices">
        <button className="wk-light" disabled={busy} aria-pressed={!account} onClick={() => refresh(device)}>
          <HardDrive size={16} />{temporary ? 'This tab' : 'This browser'}
        </button>
        {token && <button className="wk-light" disabled={busy} aria-pressed={account}
          onClick={() => refresh('account')}><Cloud size={16} />Account</button>}
      </div>
      <p>Choose copies to compare using your current site goals. This replaces any previous comparison.
        {account && ' Only slot numbers and revisions are requested. Your search stays on this device.'}</p>
      {busy && <p role="status">Loading saved Spaces…</p>}
      {error && <p className="wk-warning" role="alert">{error}</p>}
      {!busy && !error && !slots.length && <p>No saved spaces here yet. Save a copy in Spaces first.</p>}
      {!error && slots.map(item => {
        const compatible = item.pack === rulePack.version
        return <label className="tf-copy" key={item.slot}>
          <input type="checkbox" checked={selected.includes(item.slot)} disabled={!compatible || busy}
            onChange={e => select(e.target.checked
              ? [...selected, item.slot] : selected.filter(n => n !== item.slot))} />
          <span>{item.slot} · {item.name}
            <small>{compatible ? 'Revision ' + item.revision : 'Requires a different catalog'}</small>
          </span>
        </label>
      })}
      <footer>
        <button className="wk-light" disabled={busy} onClick={() => refresh(location)}>
          <RefreshCw size={15} />Refresh list
        </button>
        <button className="wk-primary" disabled={busy || !!error || !selected.length} onClick={() => {
          wait(true)
          setRequest(slots.filter(s => selected.includes(s.slot)).map(s => ({ slot: s.slot, base: s.revision })))
        }}>Compare selected ({selected.length})</button>
      </footer>
    </WeekDialog>
  </div>
}

export function TimeWorkspace({ token, temporary, ...props }: Library & Omit<ComponentProps<typeof TimeFinder>, 'saved'>) {
  const [open, show] = useState(false)
  const [batch, save] = useState<{ copies: Batch; label: string; revision: number }>()
  const accept = useCallback((copies: Batch, location: SpaceLocation) => {
    const label = location === 'account' ? 'Account' : location === 'temporary' ? 'Tab' : 'Browser'
    save(previous => ({ copies, label, revision: (previous?.revision ?? 0) + 1 }))
    show(false)
  }, [])
  return <>
    <TimeFinder {...props} saved={{ batch, open: () => show(true), clear: () => save(undefined) }} />
    {open && <PickCopies token={token} temporary={temporary} close={() => show(false)} accept={accept} />}
  </>
}
