// Shared with the background worker. The access-pass check reads only the
// record key, never the non-exportable signing key or pairing data.
export function openPilotStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('aegis-pilot', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('profile')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

export async function pilotConnected() {
  const db = await openPilotStore()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('profile').objectStore('profile').getKey('active')
      request.onsuccess = () => resolve(request.result !== undefined)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}
