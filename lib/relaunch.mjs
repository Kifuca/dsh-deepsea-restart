// Detached relaunch helper.
//
// The host asked us to bring it back after it exits. We outlive it because the
// host spawned us detached and never waits for us.
//
// Two modes:
//   now   — nobody supervises this host. Wait for the old pid to go and the port
//           to free, then start one fresh copy with the same executable, flags
//           and directory.
//   wait  — a supervisor (the dsh-go app) already recreates the host. Give it a
//           head start and only start a copy ourselves if it never shows up;
//           racing it produced two hosts on one port and an app stuck on its
//           failure screen.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'

const payloadPath = process.argv[2]
const logPath = process.argv[3]
const mode = process.argv[4] === 'wait' ? 'wait' : 'now'

function log(line) {
  if (!logPath) return
  try {
    appendFileSync(logPath, `${new Date().toISOString()} relaunch: ${line}\n`)
  } catch {
    // Nothing useful to do if the log is unwritable.
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function listening(port) {
  if (!port) return Promise.resolve(false)
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port })
    let settled = false
    const done = (value) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolve(value)
    }
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
    socket.setTimeout(700, () => done(false))
  })
}

let payload
try {
  payload = JSON.parse(readFileSync(payloadPath, 'utf8'))
} catch (error) {
  log(`cannot read payload: ${error?.message ?? error}`)
  process.exit(1)
}

// 1. Wait for the host process to really be gone.
for (let waited = 0; alive(payload.pid) && waited < 20000; waited += 200) await sleep(200)
if (alive(payload.pid)) {
  log(`old pid ${payload.pid} is still alive; refusing to double-start`)
  process.exit(1)
}

if (mode === 'wait') {
  // 2a. Supervised: the app should bring the host back on its own. Give it 45s.
  const deadline = Date.now() + 45000
  while (Date.now() < deadline) {
    if (await listening(payload.port)) {
      log(`supervisor brought the host back on port ${payload.port}; nothing to do`)
      process.exit(0)
    }
    await sleep(400)
  }
  log(`supervisor did not come back within 45s; taking over`)
} else {
  // 2b. Unsupervised: wait for the port to free, then start.
  for (let waited = 0; (await listening(payload.port)) && waited < 10000; waited += 200) await sleep(200)
  if (await listening(payload.port)) {
    log(`port ${payload.port} is still served; nothing to do`)
    process.exit(0)
  }
  await sleep(300)
  if (await listening(payload.port)) {
    log(`port ${payload.port} came back during the pause; nothing to do`)
    process.exit(0)
  }
}

try {
  const child = spawn(payload.execPath, [...payload.execArgv, ...payload.argv.slice(1)], {
    cwd: payload.cwd,
    env: process.env,
    detached: true,
    stdio: 'ignore',
  })
  child.on('error', (error) => log(`start error: ${error?.message ?? error}`))
  child.unref()
  log(`started pid ${child.pid} (mode ${mode})`)
} catch (error) {
  log(`start failed: ${error?.message ?? error}`)
  process.exit(1)
}
