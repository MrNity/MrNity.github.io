import { accountRequest, getUserUID, preferenceKeys, register, switchProfile } from './identity.js'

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
  el('profile-input').value = ''
  el('profile-uid').type = 'password'
  el('profile-show').textContent = 'Показать'
}

function show(user) {
  name.value = user.username
  chat.value = user.telegramChatId || ''
  discord.value = user.discordUsername || ''
  el('profile-label').textContent = user.username
  el('profile-devices').textContent = 'Браузеров в профиле — ' + user.deviceCount
  el('profile-fields').disabled = false
}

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
  if (el('profile-fields').disabled) sync()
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
    show(await accountRequest('me', 'PATCH', {
      username: name.value.trim(),
      discordUsername: discord.value.trim() || null,
      telegramChatId: chat.value.trim() || null
    }))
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
sync()
