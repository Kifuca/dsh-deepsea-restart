// Detached relaunch helper.
//
// The host asked us to bring it back after it exits. We outlive it because the
// host spawned us detached and never waits for us. Wait for the old pid to go,
// make sure the port is actually free (a supervisor may have already restarted
// it for us — in that case spawning again would only fight over the port), then
// start one fresh copy with the exact same executable, flags and directory.
import { spawn } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'

const payloadPath = process.argv[2]
const logPath = process.argv[3]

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
    const done = (value) => {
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

for (let waited = 0; alive(payload.pid) && waited < 20000; waited += 200) await sleep(200)
if (alive(payload.pid)) {
  log(`old pid ${payload.pid} is still alive; refusing to double-start`)
  process.exit(1)
}

for (let waited = 0; (await listening(payload.port)) && waited < 10000; waited += 200) await sleep(200)

// A supervisor (or another launcher) already brought the host back.
if (await listening(payload.port)) {
  log(`port ${payload.port} is already served; nothing to do`)
  process.exit(0)
}

await sleep(300)

if (await listening(payload.port)) {
  log(`port ${payload.port} came back during the pause; nothing to do`)
  process.exit(0)
}

try {
  const child = spawn(payload.execPath, [...payload.execArgv, ...payload.argv.slice(1)], {
    cwd: payload.cwd,
    env: process.env,
    detached: true,
    stdio: 'ignore',
  })
  child.unref()
  log(`started pid ${child.pid}`)
} catch (error) {
  log(`start failed: ${error?.message ?? error}`)
  process.exit(1)
}
