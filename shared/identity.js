// The UID is a private bearer credential. A device ID only distinguishes browsers.
export const apiBase = import.meta.env?.DEV ? '/v1/' : 'https://api.nyanpa.su/v1/'
const uidKey = 'nyanpasu-uid'
const sleepKey = 'sleep-tracker-user-uid'
const deviceKey = 'nyanpasu-device'
const oldTaskKey = 'checktasks-backup-key'
export const preferenceKeys = ['game-calendar:preferences:v1', 'game-calendar:completed:v1', 'voiceovers-filters']
const sleepFields = ['data', 'theme-config', 'theme-preference', 'last-viewed', 'clock-settings']
const localKeys = [
  'nyanpasu-legacy-task-key', 'nityflow-tasks', 'nityflow-tasks-backup', 'checktasks-autosave', 'checktasks-pending', oldTaskKey,
  ...sleepFields.map(name => 'sleep-tracker-' + name), 'sleep-tracker-cloud-save-enabled',
  ...preferenceKeys
]

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
}

export function isValidUID(uid) {
  return typeof uid === 'string' && /^\d{10}_(?:[a-z0-9]{8}|[a-f0-9]{32})_\d{2}$/.test(uid)
}

export function getUserUID() {
  const stored = localStorage.getItem(uidKey)
  const previous = localStorage.getItem(sleepKey)
  const uid = isValidUID(stored) ? stored : isValidUID(previous) ? previous
    : Math.floor(Date.now() / 1000) + '_' + randomId() + '_01'
  if (stored !== uid) localStorage.setItem(uidKey, uid)
  if (previous !== uid) {
    // Older builds read only the Sleep Tracker key. Preserve access to a conflicting profile.
    if (isValidUID(previous)) {
      localStorage.setItem('nyanpasu-previous', previous)
      localStorage.setItem('sleep-tracker-cloud-save-enabled', 'false')
    }
    localStorage.setItem(sleepKey, uid)
  }
  return uid
}

export function accountRequest(path, method, data, uid = getUserUID()) {
  return request('users/' + path, method, data, uid)
}

async function request(path, method, data, uid, optional = false) {
  if (!isValidUID(uid)) throw new Error('Проверьте формат UID.')
  const response = await fetch(apiBase + path, {
    method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + uid, 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  })
  if (optional && response.status === 404) return null
  if (response.status === 404) throw new Error(path === 'users/me' ? 'Профиль не найден.' : 'Настроек на сервере пока нет.')
  if (!response.ok) throw new Error('Сервер отклонил запрос (' + response.status + ').')
  return response.json()
}

export async function register(project, uid = getUserUID()) {
  let deviceId = localStorage.getItem(deviceKey)
  if (!deviceId) {
    deviceId = randomId()
    localStorage.setItem(deviceKey, deviceId)
  }
  const old = uid === getUserUID() && localStorage.getItem(oldTaskKey)
  const legacyKey = old && /^[a-f0-9]{32}$/.test(old) ? old : undefined
  const user = await accountRequest('me', 'PUT', { deviceId, project, legacyKey }, uid)
  if (legacyKey && getUserUID() === uid && localStorage.getItem(oldTaskKey) === legacyKey) {
    localStorage.setItem('nyanpasu-legacy-task-key', legacyKey)
    localStorage.removeItem(oldTaskKey)
  }
  return user
}

export function initProject(project) {
  const active = getUserUID()
  const sync = () => register(project).catch(() => { /* Keep the same UID offline. */ })
  void sync()
  window.addEventListener('online', sync)
  const checkProfile = () => {
    const current = localStorage.getItem(uidKey)
    if (current && current !== active) location.reload()
  }
  window.addEventListener('storage', event => {
    if (event.key === uidKey) checkProfile()
  })
  window.addEventListener('pageshow', checkProfile)
}

function readLocal() {
  return Object.fromEntries(localKeys.map(key => [key, localStorage.getItem(key)]).filter(([, value]) => value !== null))
}

function applyLocal(values) {
  for (const key of localKeys) localStorage.removeItem(key)
  for (const key of localKeys) if (typeof values[key] === 'string') localStorage.setItem(key, values[key])
}

// Save each profile's pending offline edits separately. Never upload the old user's
// data under the new UID. A failed transfer must leave the active profile intact.
export async function switchProfile(uid, project) {
  const current = getUserUID()
  if (current === uid) return
  const archive = id => 'nyanpasu-local-' + id
  const saved = localStorage.getItem(archive(uid))
  const next = JSON.parse(saved || '{}')
  if (!saved) {
    // Read all copies before changing any local data. Older profiles may only have a sleep backup.
    const read = path => request(path, 'GET', undefined, uid, true)
    const [user, sleep, tasks, preferences] = await Promise.all([
      read('users/me'), read('sleep-tracker/backup'), read('checktasks/backup'), read('users/preferences')
    ])
    if (!user && !sleep && !tasks) throw new Error('Профиль не найден. Проверьте UID.')
    if (sleep) {
      for (const field of sleepFields) {
        const value = sleep.data[field]
        if (typeof value === 'string') next['sleep-tracker-' + field] = value
      }
    }
    if (tasks && Array.isArray(tasks.tasks)) next['nityflow-tasks'] = JSON.stringify(tasks)
    for (const key of preferenceKeys) if (typeof preferences?.[key] === 'string') next[key] = preferences[key]
  }
  await register(project, uid)
  if (getUserUID() !== current) throw new Error('Профиль изменился в другой вкладке.')
  const previous = readLocal()
  localStorage.setItem(archive(current), JSON.stringify(previous))
  try {
    applyLocal(next)
    localStorage.setItem(sleepKey, uid)
    localStorage.setItem('nyanpasu-previous', current)
    localStorage.setItem(uidKey, uid)
    localStorage.removeItem(archive(uid))
  } catch (error) {
    localStorage.removeItem(archive(current))
    applyLocal(previous)
    localStorage.setItem(sleepKey, current)
    throw error
  }
}
