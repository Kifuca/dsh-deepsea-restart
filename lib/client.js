// Web / desktop side of 深海重启.
//
// A small pill in the composer dock asks the host to restart itself. It never
// paints its own page-wide theme: every surface uses the host's own tokens, so
// it sits in the composer row instead of cutting a hole in it. The deep-sea
// accent lives only in the dot, the focus ring and the primary button.
window.__ModuleLoader__.load({
  id: 'dsh-deepsea-restart',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const STATE_URL = '/x-deepsea-restart/state'
    const RESTART_URL = '/x-deepsea-restart/restart'

    const ZH = typeof navigator === 'object' && /^zh/i.test(navigator.language || '')
    const copy = ZH
      ? {
          trigger: '重启',
          title: '重启 DSH',
          body: '重启会中断正在进行的回复，完成后自动重连。',
          again: '不再提示',
          cancel: '取消',
          confirm: '确认重启',
          busy: '正在重启…',
          waiting: '正在重启，稍后会自动回来。',
          failed: '重启没有发出，宿主可能已经离线。',
        }
      : {
          trigger: 'Restart',
          title: 'Restart DSH',
          body: 'Restarting stops replies in flight. The host comes back on its own.',
          again: "Don't ask again",
          cancel: 'Cancel',
          confirm: 'Restart',
          busy: 'Restarting…',
          waiting: 'Restarting. This page will come back by itself.',
          failed: 'The restart did not go out. The host may already be offline.',
        }

    async function readState() {
      try {
        const response = await fetch(STATE_URL, { credentials: 'same-origin', cache: 'no-store' })
        if (!response.ok) return null
        return await response.json()
      } catch {
        return null
      }
    }

    async function askRestart(noPrompt) {
      try {
        const response = await fetch(RESTART_URL, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ noPrompt }),
        })
        return response.ok
      } catch {
        return false
      }
    }

    const styles = `
.dsr-wrap { display: flex; align-items: center; min-width: 0; }
.dsr-pill {
  display: inline-flex; align-items: center; gap: 6px;
  height: 26px; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, .34));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, inherit);
  font-family: var(--dsw-font-family, inherit);
  font-size: 11px; font-weight: 500; letter-spacing: .09em; text-transform: uppercase;
  line-height: 1; cursor: pointer;
  transition: background-color .12s ease, color .12s ease, border-color .12s ease;
}
.dsr-pill:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); color: var(--dsw-alias-label-primary, inherit); }
.dsr-pill:focus-visible { outline: 2px solid #2DD4BF; outline-offset: 2px; }
.dsr-pill[disabled] { opacity: .55; cursor: default; }
.dsr-dot { width: 6px; height: 6px; border-radius: 50%; background: #2DD4BF; box-shadow: 0 0 0 3px rgba(45, 212, 191, .16); }
.dsr-card {
  display: flex; flex-direction: column; gap: 10px;
  width: min(340px, calc(100vw - 40px));
  padding: 12px 14px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, .34));
  border-radius: var(--dsw-radius-md, 10px);
  background: var(--sys-color-tonal-container, var(--sys-color-cdt-base-container, Canvas));
  color: var(--dsw-alias-label-primary, inherit);
  font-family: var(--dsw-font-family, inherit);
  font-size: 13px; line-height: 1.55;
  box-shadow: 0 10px 28px rgba(4, 12, 20, .14);
}
.dsr-head { display: flex; align-items: center; gap: 8px; }
.dsr-title { font-size: 13px; font-weight: 600; letter-spacing: .01em; }
.dsr-mark {
  display: inline-flex; align-items: center; justify-content: center;
  width: 18px; height: 18px; border-radius: 5px;
  background: #0B1B2B; color: #7DD3FC;
  font-family: var(--dsw-font-family, ui-monospace, monospace);
  font-size: 11px; line-height: 1;
}
.dsr-body { color: var(--dsw-alias-label-secondary, inherit); }
.dsr-check { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary, inherit); cursor: pointer; user-select: none; }
.dsr-check input { width: 14px; height: 14px; margin: 0; accent-color: #2DD4BF; cursor: pointer; }
.dsr-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; }
.dsr-btn2 {
  height: 28px; padding: 0 12px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, .34));
  background: transparent; color: var(--dsw-alias-label-primary, inherit);
  font: inherit; font-size: 12px; cursor: pointer;
}
.dsr-btn2:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, .12)); }
.dsr-primary {
  height: 28px; padding: 0 12px; border-radius: 7px;
  border: 1px solid rgba(45, 212, 191, .45);
  background: #0B1B2B; color: #DDF7F3;
  font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
}
.dsr-primary:hover { background: #10263A; }
.dsr-primary:focus-visible, .dsr-btn2:focus-visible { outline: 2px solid #2DD4BF; outline-offset: 2px; }
.dsr-note { color: var(--dsw-alias-label-tertiary, inherit); font-size: 12px; }
.dsr-error { color: var(--dsw-alias-state-error-primary, #D04545); font-size: 12px; }
`

    function useStyles() {
      useEffect(() => {
        const tag = document.createElement('style')
        tag.setAttribute('data-dsh-deepsea-restart', '')
        tag.textContent = styles
        document.head.appendChild(tag)
        return () => tag.remove()
      }, [])
    }

    function RestartDock() {
      useStyles()
      const [phase, setPhase] = useState('idle')
      const [pref, setPref] = useState(false)
      const [remember, setRemember] = useState(false)
      const [known, setKnown] = useState(false)
      const cardRef = useRef(null)

      useEffect(() => {
        let live = true
        readState().then((state) => {
          if (!live) return
          setKnown(state !== null)
          if (state && typeof state.noPrompt === 'boolean') setPref(state.noPrompt)
        })
        return () => {
          live = false
        }
      }, [])

      useEffect(() => {
        if (phase !== 'confirm') return undefined
        const onKey = (event) => {
          if (event.key === 'Escape') setPhase('idle')
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [phase])

      const fire = useCallback(
        async (noPrompt) => {
          setPhase('busy')
          const ok = await askRestart(noPrompt)
          setPhase(ok ? 'waiting' : 'error')
        },
        [],
      )

      const onTrigger = useCallback(() => {
        if (phase === 'busy' || phase === 'waiting') return
        if (pref) {
          void fire(true)
          return
        }
        setRemember(false)
        setPhase('confirm')
      }, [fire, phase, pref])

      if (!known) return null

      const trigger = h(
        'button',
        {
          type: 'button',
          className: 'dsr-pill',
          onClick: onTrigger,
          disabled: phase === 'busy' || phase === 'waiting',
          title: copy.title,
          'aria-label': copy.title,
        },
        h('span', { className: 'dsr-dot', 'aria-hidden': 'true' }),
        h('span', null, phase === 'busy' || phase === 'waiting' ? copy.busy : copy.trigger),
      )

      if (phase === 'idle' || phase === 'busy' || phase === 'waiting') {
        return h('div', { className: 'dsr-wrap' }, trigger)
      }

      if (phase === 'error') {
        return h(
          'div',
          { className: 'dsr-wrap' },
          h(
            'div',
            { className: 'dsr-card', role: 'alert' },
            h('div', { className: 'dsr-head' }, h('span', { className: 'dsr-mark' }, '⟳'), h('span', { className: 'dsr-title' }, copy.title)),
            h('div', { className: 'dsr-error' }, copy.failed),
            h(
              'div',
              { className: 'dsr-actions' },
              h('button', { type: 'button', className: 'dsr-btn2', onClick: () => setPhase('idle') }, copy.cancel),
            ),
          ),
        )
      }

      return h(
        'div',
        { className: 'dsr-wrap' },
        h(
          'div',
          { className: 'dsr-card', role: 'alertdialog', 'aria-label': copy.title, ref: cardRef },
          h('div', { className: 'dsr-head' }, h('span', { className: 'dsr-mark' }, '⟳'), h('span', { className: 'dsr-title' }, copy.title)),
          h('div', { className: 'dsr-body' }, copy.body),
          h(
            'label',
            { className: 'dsr-check' },
            h('input', {
              type: 'checkbox',
              checked: remember,
              onChange: (event) => setRemember(event.target.checked),
            }),
            h('span', null, copy.again),
          ),
          h(
            'div',
            { className: 'dsr-actions' },
            h('button', { type: 'button', className: 'dsr-btn2', onClick: () => setPhase('idle') }, copy.cancel),
            h(
              'button',
              {
                type: 'button',
                className: 'dsr-primary',
                onClick: () => void fire(remember),
                autoFocus: true,
              },
              copy.confirm,
            ),
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            { name: 'conversation.composer.dock', id: 'deepsea-restart', order: 6 },
            RestartDock,
          ),
        )
      },
    }
  },
})
