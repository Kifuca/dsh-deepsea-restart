// 深海重启 / Deep Sea Restart
//
// One job: stop the whole DSH host and bring a fresh one back, so nobody has to
// quit the app and reopen it by hand. The browser button and the phone capsule
// both ask first (unless the person ticked “不再提示”), then this module hands the
// relaunch to a detached helper that survives our own exit.
import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-deepsea-restart'

const RELAUNCH = fileURLToPath(new URL('./relaunch.mjs', import.meta.url))
const STATE_ROUTE = '/x-deepsea-restart/state'
const RESTART_ROUTE = '/x-deepsea-restart/restart'

const home = () => process.env.DSH_HOME || join(homedir(), '.dsh')
const statePath = () => join(home(), 'storages', 'deepsea-restart.json')
const logPath = () => join(home(), 'logs', 'deepsea-restart.log')

function log(line) {
  try {
    mkdirSync(dirname(logPath()), { recursive: true })
    appendFileSync(logPath(), `${new Date().toISOString()} ${line}\n`)
  } catch {
    // Logging is a courtesy; a read-only home must not break the button.
  }
}

function readState() {
  try {
    const value = JSON.parse(readFileSync(statePath(), 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function writeState(patch) {
  const next = { ...readState(), ...patch }
  try {
    mkdirSync(dirname(statePath()), { recursive: true })
    writeFileSync(statePath(), JSON.stringify(next), { mode: 0o600 })
  } catch (error) {
    log(`state write failed: ${error?.message ?? error}`)
  }
  return next
}

/** The port this host serves, when its argv names one. */
function portOf(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--port' && argv[i + 1]) return Number(argv[i + 1]) || undefined
    if (typeof arg === 'string' && arg.startsWith('--port=')) return Number(arg.slice(7)) || undefined
  }
  return undefined
}

let scheduled = false

/**
 * Hand the relaunch to a detached helper and step aside.
 *
 * `supervisor` means something outside this process already recreates the host
 * when it exits — the dsh-go app does exactly that. The helper then waits for
 * the supervisor instead of racing it: two hosts on one port was the bug that
 * left the app on its failure screen.
 *
 * Returns false when a restart is already on its way.
 */
function scheduleRestart(reason, { supervisor = false } = {}) {
  if (scheduled) return false
  scheduled = true

  const payload = {
    pid: process.pid,
    execPath: process.execPath,
    execArgv: process.execArgv,
    argv: process.argv,
    cwd: process.cwd(),
    port: portOf(process.argv),
    restartedAt: new Date().toISOString(),
  }
  const file = join(tmpdir(), `dsh-deepsea-restart-${process.pid}.json`)
  try {
    writeFileSync(file, JSON.stringify(payload), { mode: 0o600 })
  } catch (error) {
    log(`payload write failed: ${error?.message ?? error}`)
    scheduled = false
    return false
  }

  log(`restart requested (${reason}) pid=${process.pid} port=${payload.port ?? '-'} mode=${supervisor ? 'wait' : 'now'}`)
  try {
    const child = spawn(process.execPath, [RELAUNCH, file, logPath(), supervisor ? 'wait' : 'now'], {
      detached: true,
      stdio: 'ignore',
      env: process.env,
      cwd: process.cwd(),
    })
    child.on('error', (error) => log(`helper error: ${error?.message ?? error}`))
    child.unref()
  } catch (error) {
    log(`helper spawn failed: ${error?.message ?? error}`)
    scheduled = false
    return false
  }

  // Leave through the host's own shutdown path instead of yanking the process:
  // SIGTERM runs the graceful dispose, so an in-flight model stream is closed
  // by the engine rather than cut mid-frame (that cut is what left the app
  // showing a failed model request after the restart).
  setTimeout(() => {
    try {
      process.kill(process.pid, 'SIGTERM')
    } catch {
      process.exit(0)
    }
    setTimeout(() => process.exit(0), 5000).unref?.()
  }, 1200)
  return true
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

/** A cross-site page must not be able to restart the host. */
function sameOrigin(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function readBody(req, limit = 4096) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', () => resolve(''))
  })
}

function optionPicked(event) {
  // The app is free to send the selection as a string, an array or a nested
  // object depending on the surface; compare the token instead of the shape so
  // a check that only arrives wrapped still registers.
  try {
    const text = JSON.stringify(event?.value ?? event ?? null)
    return text.includes('no-prompt') || text.includes('不再提示')
  } catch {
    return false
  }
}

function confirmed(event) {
  return Boolean(event?.value?.confirmed ?? event?.confirmed)
}

export function apply(ctx) {
  // Web / desktop host: two same-origin routes the browser button talks to.
  ctx.inject(['webServer'], (ctx) => {
    const server = ctx.webServer

    ctx.effect(
      () =>
        server.register({
          kind: 'exact',
          path: STATE_ROUTE,
          handler: (req, res) => {
            if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method' })
            if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'origin' })
            sendJson(res, 200, { ok: true, noPrompt: Boolean(readState().noPrompt) })
          },
        }),
      'deepsea-restart: state route',
    )

    ctx.effect(
      () =>
        server.register({
          kind: 'exact',
          path: RESTART_ROUTE,
          handler: async (req, res) => {
            if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method' })
            if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'origin' })
            const raw = await readBody(req)
            let body = {}
            try {
              body = raw ? JSON.parse(raw) : {}
            } catch {
              body = {}
            }
            if (typeof body?.noPrompt === 'boolean') writeState({ noPrompt: body.noPrompt })
            sendJson(res, 202, { ok: true, restarting: true })
            scheduleRestart('web')
          },
        }),
      'deepsea-restart: restart route',
    )
  })

  // dsh-go phone app: one capsule above the composer, one confirmation sheet.
  ctx.inject(['dshGo'], (ctx) => {
    const dshGo = ctx.dshGo

    dshGo.on('restart-dsh', () => {
      if (readState().noPrompt) {
        scheduleRestart('dsh-go: no prompt', { supervisor: true })
        return { toast: '正在重启…' }
      }
      return { open: 'panel:restart-dialog' }
    })

    dshGo.panel('restart-dialog', {
      view: () => ({
        v: 2,
        type: 'stack',
        accent: '#2DD4BF',
        title: '重启 DSH',
        children: [
          { type: 'callout', tone: 'warn', text: '重启会中断正在进行的回复，完成后会自动重连。' },
          {
            type: 'options',
            id: 'restart-no-prompt',
            multi: true,
            options: [{ label: '不再提示', value: 'no-prompt' }],
            selected: { $: 'data.selected' },
          },
          { type: 'confirm', id: 'restart-confirm', confirmLabel: '确认重启', cancelLabel: '取消' },
        ],
      }),
      data: (_scope, emit) => {
        emit({ selected: readState().noPrompt ? ['no-prompt'] : [] })
        return () => {}
      },
      actions: {
        'restart-no-prompt': (_scope, event) => {
          const on = optionPicked(event)
          writeState({ noPrompt: on })
          log(`no-prompt toggled: ${on} (${JSON.stringify(event?.value ?? null).slice(0, 120)})`)
          return { patch: { selected: on ? ['no-prompt'] : [] }, toast: on ? '已记住，下次直接重启' : '下次仍会确认' }
        },
        'restart-confirm': (_scope, event) => {
          if (!confirmed(event)) return {}
          scheduleRestart('dsh-go: confirmed', { supervisor: true })
          return { toast: '正在重启…' }
        },
      },
    })
  })
}
