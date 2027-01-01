import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarClock, FileDown, FolderOpen, Layers, LockKeyhole, X } from 'lucide-react'
import { downloadText } from '../lib/download'
import type { RulesSettings } from '../lib/rules-storage'
import { MAX_SPACE_BYTES, parseSpace, writeSpace } from '../lib/space'
import { createWeek } from '../lib/week'
import { starters } from '../lib/space-preview'
import { desktopPolicyName } from './desktop-rules'
import { type OpenSpace, spaceExample } from './desktop-space'
import { SpacePreview } from './SpacePreview'
import { SpaceWeek } from './SpaceWeek'
import type { DesktopStatus } from './types'

type Props = {
  findTime: () => void
  current: RulesSettings
  installed: DesktopStatus | null
  disabled: boolean
  opened?: OpenSpace
  open: (space?: OpenSpace) => void
  save: (settings: RulesSettings) => void
}

const examples = starters.map((_, index) => spaceExample(index))

export function Spaces({ findTime, current, installed, disabled, opened, open, save }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const [selected, select] = useState(0)
  const example = examples[selected]
  const readId = useRef(0)
  useEffect(
    () => () => {
      readId.current++
    },
    [],
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [sequence, setSequence] = useState(0)
  function replace(next?: OpenSpace) {
    setError('')
    setSequence((n) => n + 1)
    open(next)
    window.scrollTo(0, 0)
  }

  async function read(files: File[]) {
    if (loading || disabled || !files.length) return
    const request = ++readId.current
    setLoading(true)
    // A rejected replacement must never leave an unrelated copy ready to approve.
    replace()
    try {
      if (files.length !== 1) throw Error('Choose one Space file at a time.')
      const file = files[0]
      if (file.size > MAX_SPACE_BYTES) throw Error('Choose a Space file up to 256 KB.')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (request === readId.current) replace(parseSpace(text))
    } catch (cause) {
      setError(
        cause instanceof Error &&
          !(cause instanceof TypeError || cause instanceof DOMException)
          ? cause.message
          : 'Could not read this file. Choose a UTF-8 Space JSON file.',
      )
    } finally {
      setLoading(false)
    }
  }

  const openButton = (
    <button
      className={opened ? 'refresh' : 'primary'}
      disabled={disabled || loading}
      onClick={() => picker.current?.click()}
    >
      <FolderOpen size={16} />
      {loading ? 'Opening…' : 'Open Space'}
    </button>
  )
  const exportButton = (
    <button
      className="review-button"
      disabled={disabled || loading}
      onClick={() => setExporting(true)}
    >
      <FileDown size={16} />
      Export draft as Space
    </button>
  )

  return (
    <div
      className="desktop-spaces"
      data-dragging={dragging}
      onDragOver={(event) => {
        event.preventDefault()
        if (!disabled && !loading && !exporting && event.dataTransfer.types.includes('Files'))
          setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!(
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        ))
          setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        if (!exporting) void read(Array.from(event.dataTransfer.files))
      }}
    >
      <input
        hidden
        type="file"
        accept=".json,application/json"
        ref={picker}
        aria-label="Aegis Space file"
        disabled={disabled || loading}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void read(files)
        }}
      />
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {!opened ? (
        <>
          <section className="space-welcome">
            <div>
              <span className="space-caption">
                <Layers size={16} /> Desktop preview
              </span>
              <h2>Bring your week to this computer.</h2>
              <p>
                Open a Space from Aegis or drop the JSON file here. Check a website across the
                week, then choose one policy for your desktop draft.
              </p>
              <div className="space-actions">{openButton}</div>
            </div>
            <div className="space-templates">
              <div role="group" aria-label="Examples" className="space-template-picker">
                {examples.map((template, index) => (
                  <button
                    key={template.name}
                    aria-pressed={selected === index}
                    onClick={() => select(index)}
                  >
                    {template.name}
                  </button>
                ))}
              </div>
              <div aria-hidden="true">
                <SpaceWeek plan={example.plan} />
              </div>
              <button
                className="subtle"
                disabled={loading || disabled}
                onClick={() => replace(example)}
              >
                Try {example.name} <ArrowRight size={15} />
              </button>
            </div>
          </section>
          <section className="panel space-intro">
            <div>
              <h2>Take a draft with you</h2>
              <p>
                Start with <strong>{desktopPolicyName(current)}</strong>, your current desktop
                draft. Use the planner to add a schedule later.
              </p>
            </div>
            {exportButton}
          </section>
          <p className="space-note">
            <LockKeyhole size={15} /> Files open locally. Copying a policy updates your draft
            only. Desktop protection stays fixed until you approve an installation.
          </p>
        </>
      ) : (
        <>
          <div className="space-toolrow">
            <div>
              <span className="space-caption">
                {opened.example ? 'Example' : 'Local file'} · Preview
              </span>
              <h2>{opened.name}</h2>
            </div>
            <div className="space-actions">
              <button className="refresh" disabled={disabled || loading} onClick={findTime}>
                <CalendarClock size={16} /> Find time
              </button>
              {exportButton}
              {openButton}
              <button
                className="refresh"
                aria-label="Close Space"
                title="Close Space"
                onClick={() => replace()}
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <SpacePreview
            key={sequence}
            space={opened}
            current={current}
            installed={installed}
            disabled={disabled || loading}
            save={save}
          />
          <p className="space-note">
            <LockKeyhole size={15} /> The open Space stays in this window until you close or
            replace it. No website is visited. Desktop rules do not switch automatically.
          </p>
        </>
      )}
      {exporting && (
        <SpaceExport current={current} opened={opened} close={() => setExporting(false)} />
      )}
    </div>
  )
}

function SpaceExport({
  current,
  opened,
  close,
}: Pick<Props, 'current' | 'opened'> & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(desktopPolicyName(current))
  const [includeWeek, setWeek] = useState(false)
  const [includeChecks, setChecks] = useState(false)
  const [error, setError] = useState('')
  const checks = (current.mustWork?.length ?? 0) + (current.mustBlock?.length ?? 0)
  const exceptions = current.allowDomains.length + current.blockDomains.length
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="rule-review space-export"
      aria-label="Export draft as Space"
      onCancel={close}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          try {
            const settings = includeChecks
              ? current
              : { ...current, mustWork: [], mustBlock: [] }
            const plan = opened && includeWeek ? opened.plan : createWeek([])
            const raw = writeSpace(name, settings, plan)
            downloadText('aegis-space.json', raw)
            close()
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to export the Space.')
          }
        }}
      >
        <h2>Export draft as Space</h2>
        <p>
          This file includes your {desktopPolicyName(current)} draft and all its exceptions (
          {exceptions}). Names, sites and hours may be private.
        </p>
        <label>
          Space name
          <input
            maxLength={48}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {checks > 0 && (
          <label>
            <input
              type="checkbox"
              checked={includeChecks}
              onChange={(e) => setChecks(e.target.checked)}
            />{' '}
            Include site checks ({checks})
          </label>
        )}
        {!!opened?.plan.windows.length && (
          <label>
            <input
              type="checkbox"
              checked={includeWeek}
              onChange={(e) => setWeek(e.target.checked)}
            />{' '}
            Include the schedule from {opened.name} ({opened.plan.windows.length} windows)
          </label>
        )}
        <p>
          {includeWeek
            ? 'This combines your draft with the open schedule. Check each window in the receiving app before activation.'
            : 'This Space will have no scheduled windows.'}{' '}
          Installed entries and history stay on this computer.
        </p>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!name.trim()}>
            <FileDown size={15} />
            Download Space
          </button>
        </footer>
      </form>
    </dialog>
  )
}
