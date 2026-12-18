if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(console.warn)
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
}
