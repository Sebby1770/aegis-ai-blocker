import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Cloud, HardDrive, RefreshCw, Trash2 } from 'lucide-react'
import { rulePack } from '../../lib/blocklists'
import type { Space } from '../../lib/space'
import {
  loadShelf,
  changeShelf,
  saveCommand,
  type SpaceSlot,
  type SpaceLocation,
} from '../../lib/space-library'
import { WeekDialog } from './WeekDialogs'

type Props = {
  token?: string
  space: Space
  temporary: boolean
  close: () => void
  preview: (space: Space) => void
}
type Selection = { action: 'save' | 'delete'; target: SpaceSlot }

export function SpaceShelf({ space, token, temporary, close, preview }: Props) {
  const device = temporary ? 'temporary' : 'browser'
  const [location, setLocation] = useState<SpaceLocation>(device)
  const [slots, setSlots] = useState<SpaceSlot[]>([])
  const [selection, setSelection] = useState<Selection>()
  const [name, setName] = useState(space.name)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [tick, refresh] = useState(0)
  const active = useRef<AbortController | null>(null)
  const account = location === 'account'
  const target = selection?.target
  function reload(next = location) {
    setError('')
    setStatus('')
    setSlots([])
    setSelection(undefined)
    setLocation(next)
    setBusy(true)
    refresh((n) => n + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 15000)
    let disposed = false
    loadShelf(location, token, controller.signal)
      .then((data) => {
        if (!disposed) setSlots(data)
      })
      .catch((e) => {
        if (!disposed) setError(e.message)
      })
      .finally(() => {
        clearTimeout(timeout)
        if (!disposed) setBusy(false)
      })
    return () => {
      disposed = true
      clearTimeout(timeout)
      active.current?.abort()
      active.current = null
    }
  }, [location, token, tick])
  async function act(action: 'open' | 'save' | 'delete', item: SpaceSlot) {
    if (busy) return
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 15000)
    setStatus('')
    setError('')
    setBusy(true)
    try {
      const command =
        action === 'save'
          ? saveCommand(item, space, name, account)
          : { action, slot: item.slot, base: item.revision }
      const result = await changeShelf(location, token, controller.signal, command)
      if (active.current !== controller) return
      if (action === 'open' && result) {
        preview(result)
        return
      }
      reload()
      setStatus(action === 'save' ? 'Space saved.' : 'Space deleted.')
    } catch (e) {
      if (active.current === controller) {
        setError(
          e instanceof Error ? e.message : 'Could not confirm the change. Refresh and try again.',
        )
        setBusy(false)
      }
    } finally {
      clearTimeout(timeout)
    }
  }
  return (
    <WeekDialog title="Saved spaces" close={close}>
      <div className="wk-choices">
        <button
          className="wk-light"
          aria-pressed={!account}
          disabled={busy}
          onClick={() => reload(device)}
        >
          <HardDrive size={16} />
          {temporary ? 'This tab' : 'This browser'}
        </button>
        {token && (
          <button
            className="wk-light"
            aria-pressed={account}
            disabled={busy}
            onClick={() => reload('account')}
          >
            <Cloud size={16} />
            Account
          </button>
        )}
        <button
          className="wk-icon"
          aria-label="Refresh saved spaces"
          disabled={busy}
          onClick={() => reload()}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <p>
        {account
          ? 'Your account stores names, schedules, normal policies and exceptions. Site checks stay on this device.'
          : temporary
            ? 'Copies stay in this tab until you reset, reload or close it. Download a file to keep them.'
            : 'These copies include your exceptions and checks. Anyone using this browser profile can open them.'}
      </p>
      {busy && <p role="status">Checking spaces…</p>}
      {status && <p role="status">{status}</p>}
      {error && (
        <p role="alert" className="wk-warning">
          {error}
        </p>
      )}
      {selection && target ? (
        <div className="sp-confirm">
          {selection.action === 'save' ? (
            <>
              <h3>{target.name ? 'Replace “' + target.name + '”?' : 'Save a new space'}</h3>
              <label className="wk-field">
                Space name
                <input maxLength={48} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <p>
                Save the preview of {space.name} with {space.plan.windows.length} windows and{' '}
                {space.settings.allowDomains.length + space.settings.blockDomains.length} exceptions
                {account ? ' to your account' : temporary ? ' in this tab' : ' in this browser'}.
              </p>
              {target.name && <p>The previous copy will be overwritten.</p>}
            </>
          ) : (
            <>
              <h3>Delete “{target.name}”?</h3>
              <p>Removes this saved copy. Your draft and installed rules stay as they are.</p>
            </>
          )}
          <footer>
            <button
              className="wk-light"
              disabled={busy}
              onClick={() => {
                setSelection(undefined)
                setError('')
              }}
            >
              Cancel
            </button>
            <button
              className={selection.action === 'delete' ? 'wk-danger' : 'wk-primary'}
              disabled={busy || (selection.action === 'save' && !name.trim())}
              onClick={() => act(selection.action, target)}
            >
              {selection.action === 'delete'
                ? 'Confirm deletion'
                : target.name
                  ? 'Confirm replacement'
                  : 'Confirm save'}
            </button>
          </footer>
        </div>
      ) : (
        <>
          {slots.some((s) => !s.name) && (
            <button
              className="wk-primary sp-wide"
              disabled={busy}
              onClick={() => {
                setName(space.name)
                setSelection({ action: 'save', target: slots.find((s) => !s.name)! })
              }}
            >
              Save {space.name} here
            </button>
          )}
          {slots.length > 0 && !slots.some((item) => item.name) && <p>No saved spaces here yet.</p>}
          {slots
            .filter((s) => s.name)
            .map((item) => (
              <div key={item.slot} className="sp-saved">
                <strong>{item.name}</strong>
                <small>
                  {item.updatedAt && new Date(item.updatedAt).toLocaleString()} · Revision{' '}
                  {item.revision}
                </small>
                {item.pack !== rulePack.version && (
                  <p>Different catalog. Replace or delete this copy.</p>
                )}
                <div className="wk-choices">
                  <button
                    className="wk-light"
                    disabled={busy || item.pack !== rulePack.version}
                    onClick={() => act('open', item)}
                  >
                    Preview
                    <ArrowRight size={14} />
                  </button>
                  <button
                    className="wk-light"
                    disabled={busy}
                    onClick={() => {
                      setName(space.name)
                      setSelection({ action: 'save', target: item })
                    }}
                  >
                    Replace
                  </button>
                  <button
                    className="wk-icon"
                    aria-label={'Delete ' + item.name}
                    disabled={busy}
                    onClick={() => setSelection({ action: 'delete', target: item })}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
        </>
      )}
    </WeekDialog>
  )
}
