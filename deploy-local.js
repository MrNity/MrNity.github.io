const { execSync } = require('node:child_process')

// Vite already writes directly into sleeptracker/. Never copy an older dist over it.
execSync('npm run build:sleeptracker', { cwd: __dirname, stdio: 'inherit' })
