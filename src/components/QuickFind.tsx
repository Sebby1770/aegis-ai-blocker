import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookOpen, Download, Globe, Search, X, type LucideIcon } from 'lucide-react'
import { canonicalHost } from '../lib/blocklists'
import { compileImpact, catalog } from '../lib/impact'
import { useRules } from '../lib/rules-context'
import { navigate } from '../router'
import './quick-find.css'

const hints: Record<string, string> = {
  '/app': 'See your draft and toggle categories',
  '/app/setup': 'Get started with a guided installation',
  '/app/planner': 'Compare policies and keep important sites working',
  '/app/spaces': 'Save a policy with its week and compare allowed time',
  '/app/time': 'Find matching hours across sites and save a calendar event',
  '/app/week': 'Schedule presets by day and time',
  '/app/lab': 'Check sites in bulk from a CSV or text file',
  '/app/devices': 'Verify receipts and compare policy files',
  '/app/impact': 'Review a website or fix a failed check',
  '/app/protection': 'Edit exceptions and block or allow a site',
  '/app/blocklists': 'Download rules for a browser or network',
  '/app/library': 'Save or restore a policy',
  '/app/pilot': 'Manage connected browser profiles',
  '/app/account': 'Sign in or manage your license and privacy',
  '/install': 'Install the desktop or browser app',
  '/catalog': 'Browse services and rule coverage',
}
type Item = { label: string; to: string; Icon: LucideIcon }
type Option = Item & { detail: string; host?: string }
export function QuickFind({ pages }: { pages: Item[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const rules = useRules()
  const model = useMemo(() => (open ? compileImpact(rules) : null), [open, rules])
  const needle = query.trim().toLowerCase()
  const options: Option[] = [
    ...pages,
    { to: '/install', label: 'Get the app', Icon: Download },
    { to: '/catalog', label: 'Rule catalog', Icon: BookOpen },
  ]
    .map((item) => ({ ...item, detail: hints[item.to] }))
    .filter((item) =>
      needle
        .split(/\s+/)
        .every((word) => (item.label + ' ' + item.detail).toLowerCase().includes(word)),
    )
  const host = canonicalHost(needle)
  if (model && needle) {
    const hits = host
      ? [host]
      : catalog
          .filter((c) => (c.service + ' ' + c.host).toLowerCase().includes(needle))
          .slice(0, 10)
          .map((c) => c.host)
    for (const address of new Set(hits)) {
      const browser = model.trace(address, 'browser').blocked
      const computer = model.trace(address, 'desktop').blocked
      options.push({
        to: '/app/impact',
        Icon: Globe,
        label: address,
        host: address,
        detail:
          'Browser would ' +
          (browser ? 'block' : 'allow') +
          ' · Desktop would ' +
          (computer ? 'block' : 'allow'),
      })
    }
  }
  const index = Math.min(selected, options.length - 1)
  function start() {
    if (document.querySelector('dialog[open]')) return
    setSelected(0)
    setQuery('')
    setOpen(true)
    ref.current?.showModal()
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.altKey && !e.isComposing) {
        e.preventDefault()
        if (!e.repeat) start()
      }
    }
    document.addEventListener('keydown', keydown)
    return () => document.removeEventListener('keydown', keydown)
  }, [])
  useEffect(() => {
    if (open) document.getElementById('qf-' + index)?.scrollIntoView({ block: 'nearest' })
  }, [open, index, query])
  function choose(target: HTMLElement, to: string, host?: string) {
    target.closest('dialog')?.close()
    navigate(to, host)
  }
  return (
    <>
      <button
        className="qf-trigger"
        aria-label="Find a tool or site"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={start}
      >
        <Search size={16} />
        Find<kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
      </button>
      <dialog
        className="qf"
        aria-label="Quick find"
        ref={ref}
        onClose={(e) => {
          if (!e.currentTarget.open) {
            setOpen(false)
            setQuery('')
          }
        }}
      >
        <header>
          <Search size={19} />
          <input
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls="qf-list"
            aria-activedescendant={index >= 0 ? 'qf-' + index : undefined}
            aria-label="Search tools and sites"
            placeholder="Find a tool or check a site"
            spellCheck="false"
            autoComplete="off"
            autoCapitalize="none"
            maxLength={2048}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelected(0)
            }}
            onKeyDown={(e) => {
              if (!options.length || e.nativeEvent.isComposing) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                setSelected(
                  (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length,
                )
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                choose(e.currentTarget, options[index].to, options[index].host)
              }
            }}
          />
          <button aria-label="Close search" onClick={() => ref.current?.close()}>
            <X size={19} />
          </button>
        </header>
        <div role="listbox" id="qf-list" aria-label="Matches">
          {open &&
            options.map((option, i) => (
              <div
                role="option"
                id={'qf-' + i}
                aria-selected={index === i}
                key={option.host ?? option.to}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => choose(e.currentTarget, option.to, option.host)}
              >
                <option.Icon size={18} />
                <div>
                  <b>{option.label}</b>
                  <small>{option.detail}</small>
                </div>
                <ArrowUpRight size={15} />
              </div>
            ))}
        </div>
        {!options.length && (
          <p role="status">No matches. Try “schedule”, “ChatGPT” or a website address.</p>
        )}
        <footer>Local search · Aegis never visits the sites you enter.</footer>
      </dialog>
    </>
  )
}
