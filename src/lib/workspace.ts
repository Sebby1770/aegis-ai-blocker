// Only a mode flag survives a guest reload. Drafts and guest copies stay in memory.
const modeKey = 'aegis.guest'
export const spaceKey = 'aegis.spaces.v1'
export const libraryKey = 'aegis.policy-library.v1'
export const resetKey = 'aegis.workspace-cleared'
export const guest = (() => {
  try {
    return sessionStorage.getItem(modeKey) === '1'
  } catch {
    return false
  }
})()

export function changeWorkspace() {
  if (guest) sessionStorage.removeItem(modeKey)
  else sessionStorage.setItem(modeKey, '1')
  location.replace('/app')
}
