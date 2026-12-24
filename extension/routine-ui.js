import { readRoutines, routineName, ROUTINE_LIMIT } from './routines.js'

const el = id => document.getElementById('routine-' + id)
const editor = el('editor')
const status = (message, error = false) => {
  el('feedback').textContent = message
  el('feedback').dataset.error = String(error)
}

function sameSession(entry, draft) {
  return draft && entry.minutes === draft.minutes && entry.policyId === draft.policyId &&
    JSON.stringify(entry.domains) === JSON.stringify(draft.domains)
}

// Selecting a card fills a one-time draft. The worker only sees a session
// request after the user separately starts it, never after a routine edit.
export function connectRoutines({ draft, load, refresh }) {
  let library, pack, damaged, signature, selected, sourceRevision, namingRevision
  let mode = '', writing = false

  function close() {
    mode = ''
    el('name').value = ''
    editor.hidden = true
    status('')
  }

  function choose(entry) {
    close()
    selected = entry
    sourceRevision = library?.revision
    load(entry)
    refresh()
  }

  function edit(action) {
    mode = action
    namingRevision = library?.revision
    status('')
    const removing = mode !== 'save'
    el('label').hidden = removing
    el('name').value = selected?.name ?? ''
    el('delete').hidden = !selected || removing
    el('copy').textContent = mode === 'reset'
      ? 'Clear all unreadable routines on this device? This cannot be undone. Current rules stay in place.'
      : mode === 'delete'
        ? 'Delete “' + selected.name + '” on this device? This cannot be undone.'
        : 'Saves the name, length, preset and any extra hostnames in this browser profile until deleted. No timer starts.'
    el('commit').textContent = mode === 'reset' ? 'Clear all' : mode === 'delete'
      ? 'Delete routine' : selected ? 'Save changes' : 'Save routine'
    el('commit').dataset.remove = String(removing)
    editor.hidden = false
    refresh()
    if (removing) el('cancel').focus()
    else el('name').select()
  }

  function draw() {
    const cards = library?.items.map(entry => {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.minutes = String(entry.minutes)
      const title = document.createElement('strong')
      title.textContent = entry.name
      const detail = document.createElement('small')
      const preset = pack.policies.find(policy => policy.id === entry.policyId)
      const label = !entry.policyId ? 'Sites only' : preset?.name ?? 'Preset unavailable'
      detail.textContent = entry.minutes + ' min · ' + label
      button.append(title, detail)
      button.onclick = () => choose(entry)
      return button
    }) ?? []
    el('list').replaceChildren(...cards)
    el('count').textContent = damaged ? '' : cards.length + '/' + ROUTINE_LIMIT
    el('recover').hidden = !damaged
    el('new').hidden = !!damaged
  }

  async function save() {
    if (!mode || writing || el('commit').disabled) return
    const previous = selected?.name ?? null
    const change = { action: mode, revision: namingRevision, previous }
    if (mode === 'save') {
      try {
        const { policyId, domains, minutes } = draft()
        change.entry = { name: el('name').value, policyId, domains, minutes }
      } catch (error) {
        status(error.message, true)
        return
      }
    }
    writing = true
    refresh()
    try {
      const result = await chrome.runtime.sendMessage({ type: 'aegis:routine', raw: change })
      if (!result?.ok) {
        status(result?.error || 'Routine not saved. Try again.', true)
        return
      }
      const updated = readRoutines(result.library)
      // Another popup can change the library while a response is in flight.
      if (library && library.revision > updated.revision) {
        close()
        status('Your routines changed again. Select the latest version.', true)
        return
      }
      library = updated
      damaged = ''
      if (change.action === 'save') {
        // The storage event can arrive before the reply, including on rename.
        const name = routineName(change.entry.name)
        choose(updated.items.find(entry => entry.name === name))
        status('Routine saved on this device. Review it before starting.')
      } else {
        choose(null)
        status(change.action === 'reset' ? 'Saved routines cleared.' : 'Routine deleted.')
      }
    } catch {
      status('Could not confirm the change. Reopen the popup and check your routines.', true)
    } finally {
      writing = false
      refresh()
    }
  }

  el('new').onclick = () => choose(null)
  el('save').onclick = () => edit('save')
  el('delete').onclick = () => edit('delete')
  el('recover').onclick = () => edit('reset')
  el('cancel').onclick = () => {
    close()
    refresh()
    el(damaged ? 'recover' : 'save').focus()
  }
  editor.onsubmit = event => {
    event.preventDefault()
    void save()
  }
  editor.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault()
      el('cancel').click()
    }
  }

  return {
    read(raw, activePack) {
      pack = activePack
      try {
        library = readRoutines(raw)
        damaged = ''
      } catch (error) {
        library = null
        damaged = error.message
      }
    },
    clearFeedback() { status('') },
    render({ running, busy, valid }) {
      if (running) {
        if (!writing) {
          selected = null
          close()
        }
        el('shelf').hidden = el('save').hidden = true
        return false
      }
      const stale = !!selected && sourceRevision !== library?.revision
      const changed = !!mode && namingRevision !== library?.revision
      const next = JSON.stringify([library?.revision, pack.version, damaged])
      if (signature !== next) {
        signature = next
        draw()
      }
      const count = library?.items.length ?? 0
      const full = !selected && count >= ROUTINE_LIMIT
      const locked = !!mode || writing || busy
      el('shelf').hidden = !count && !damaged && !selected
      el('save').hidden = !!damaged || !!mode
      el('save').disabled = locked || stale || (!selected && (!valid || full))
      el('save').textContent = selected ? 'Edit routine' : 'Save routine'
      el('new').disabled = el('recover').disabled = locked
      el('new').hidden = !!damaged && !selected
      el('commit').disabled = changed || writing || stale || (mode === 'save' && !valid)
      el('cancel').disabled = el('delete').disabled = el('name').disabled = writing
      for (const [i, button] of Array.from(el('list').children).entries()) {
        button.disabled = locked
        button.setAttribute('aria-pressed', String(!stale && selected?.name === library.items[i].name))
      }
      let match = false
      if (selected) {
        try { match = sameSession(selected, draft()) } catch { /* Show the editor error. */ }
      }
      el('hint').textContent = damaged || (stale || changed
        ? 'Routines changed. Cancel any edits and select again or start a new session.'
        : full ? 'All eight spots are in use. Select a routine to edit or delete it.'
          : !selected ? 'Select one to preview it before starting.'
            : match ? 'Ready to review. Edit to rename or delete.'
              : 'Unsaved edits. Start once or edit the saved routine.')
      return locked || stale
    },
  }
}
