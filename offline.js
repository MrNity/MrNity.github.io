function offlineStatus(state) {
  document.documentElement.dataset.offline = state
  window.dispatchEvent(new Event('offline-status'))
}

if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker
  function prepare() {
    workers.controller?.postMessage('prepare-offline')
  }
  function register() {
    prepare()
    workers.register('/sw.js', { updateViaCache: 'none' })
      .then(reg => {
        reg.active?.postMessage('prepare-offline')
        const worker = reg.installing
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'redundant' && !workers.controller) offlineStatus('error')
        })
      })
      .catch(() => { if (!workers.controller) offlineStatus('error') })
  }
  workers.addEventListener('message', event => {
    if (event.source === workers.controller && event.data?.offline) offlineStatus(event.data.offline)
  })
  workers.addEventListener('controllerchange', prepare)
  window.addEventListener('online', register)
  register()
  if (location.pathname.startsWith('/voiceovers/') && navigator.onLine) {
    navigator.serviceWorker.register('/voiceovers/sw.js', { updateViaCache: 'none' })
      .then(reg => {
        const worker = reg.installing || reg.waiting || reg.active
        if (!worker) return
        const warm = () => {
          if (worker.state === 'activated') worker.postMessage('cache-portraits')
        }
        worker.addEventListener('statechange', warm)
        warm()
      }).catch(console.warn)
  }
} else offlineStatus('error')
