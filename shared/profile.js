import { accountRequest, apiBase, getUserUID, preferenceKeys, register, switchProfile } from './identity.js'

const el = id => document.getElementById(id)
const dialog = el('profile')
const uid = getUserUID()
const name = el('profile-name')
const chat = el('profile-chat')
const discord = el('profile-discord')
const status = el('profile-status')
const previous = localStorage.getItem('nyanpasu-previous')
el('profile-uid').value = uid
el('profile-back').hidden = !previous
el('profile-open').onclick = () => dialog.showModal()
el('profile-close').onclick = () => dialog.close()
dialog.onclose = () => {
  clearPairing()
  el('profile-input').value = ''
  el('profile-uid').type = 'password'
  el('profile-show').textContent = 'Показать'
}

let current
function show(user) {
  current = user
  name.value = user.username
  chat.value = user.telegramChatId || ''
  discord.value = user.discordUsername || ''
  el('profile-label').textContent = user.username
  el('profile-devices').textContent = 'Браузеров в профиле — ' + user.deviceCount
  el('profile-fields').disabled = false
  el('hub-issue').disabled = false
}

async function saveProfile() {
  const fields = {
    username: name.value.trim(),
    discordUsername: discord.value.trim() || null,
    telegramChatId: chat.value.trim() || null
  }
  const changed = Object.fromEntries(Object.entries(fields).filter(([key,value]) => value !== (current[key] ?? null)))
  if (Object.keys(changed).length) show(await accountRequest('me', 'PATCH', changed))
}

let pairingTimer
function clearPairing() {
  clearTimeout(pairingTimer)
  if (!el('hub-code')) return
  el('hub-code').value = ''
  el('hub-code').hidden = true
  el('hub-copy').disabled = true
}
el('hub-issue')?.addEventListener('click', () => void run(async () => {
  clearPairing()
  if (!el('profile-form').reportValidity()) return 'Проверьте поля профиля'
  await saveProfile()
  const response = await fetch(apiBase + 'hub/code', {
    method: 'PUT', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + uid }
  })
  if (!response.ok) throw Error('Код недоступен. Проверь подключение профиля и версию API.')
  const { code } = await response.json()
  if (!dialog.open) return ''
  el('hub-code').value = code
  el('hub-code').hidden = false
  el('hub-copy').disabled = false
  pairingTimer = setTimeout(clearPairing, 300000)
  return 'Код готов. Открой «Профиль» в Nyanpasu.Hub.'
}))
el('hub-copy')?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(el('hub-code').value)
    status.textContent = 'Код скопирован'
  } catch { el('hub-code').select() }
})

let busy = false
async function run(action) {
  if (busy) return
  busy = true
  status.textContent = 'Подключение…'
  try {
    status.textContent = await action()
  } catch (error) {
    status.textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? 'Сервер недоступен. UID сохранён в этом браузере.' : error.message
  } finally { busy = false }
}

function sync() {
  void run(async () => {
    show(await register('home'))
    return 'Профиль подключён'
  })
}

el('profile-open').addEventListener('click', () => {
  sync()
})
el('profile-show').onclick = event => {
  const input = el('profile-uid')
  input.type = input.type === 'password' ? 'text' : 'password'
  event.currentTarget.textContent = input.type === 'password' ? 'Показать' : 'Скрыть'
}
el('profile-copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(uid)
    status.textContent = 'UID скопирован'
  } catch { status.textContent = 'Нажмите «Показать» и скопируйте UID вручную.' }
}
el('profile-form').onsubmit = event => {
  event.preventDefault()
  void run(async () => {
    await saveProfile()
    return 'Изменения сохранены'
  })
}
function connect(target) {
  if (!target || target === uid) return
  if (!confirm('Сменить профиль во всех проектах? Локальные данные останутся в прежнем профиле. На новом устройстве загрузятся доступные копии.')) return
  void run(async () => {
    await switchProfile(target, 'home')
    location.reload()
    return 'Профиль подключён'
  })
}
el('profile-connect').onclick = () => connect(el('profile-input').value.trim())
el('profile-back').onclick = () => connect(previous)
el('prefs-save').onclick = () => {
  const data = Object.fromEntries(preferenceKeys.map(k => [k, localStorage.getItem(k)]).filter(([,v]) => v !== null))
  if (!Object.keys(data).length) { status.textContent = 'На этом устройстве пока нет настроек.'; return }
  if (!confirm('Обновить серверную копию настроек календаря и фильтров БД сейю?')) return
  void run(async () => {
    await accountRequest('preferences', 'PUT', data)
    return 'Настройки сохранены'
  })
}
el('prefs-load').onclick = () => {
  if (!confirm('Заменить местные настройки сохранёнными?')) return
  void run(async () => {
    const data = await accountRequest('preferences', 'GET')
    for (const key of preferenceKeys) if (typeof data[key] === 'string') localStorage.setItem(key, data[key])
    return 'Настройки восстановлены. Обновите открытые вкладки проектов.'
  })
}
window.addEventListener('online', sync)
window.addEventListener('storage', event => {
  if (event.key === 'nyanpasu-uid' && event.newValue !== uid) location.reload()
})
if (location.hash === '#hub') {
  el('hub-pair').open = true
  dialog.showModal()
}
sync()
