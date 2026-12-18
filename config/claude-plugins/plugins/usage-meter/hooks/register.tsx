import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { renderFooter } from './footer'
import { pickLayout } from './layout'
import { buildSegments, toUsage } from './usage'

const usageAtom = atom({ plugin: 'lenadweb-usage-meter', key: 'usage' } as const, null)
const nowAtom = atom({ plugin: 'lenadweb-usage-meter', key: 'now' } as const, 0)

const CLOCK_TICK_MS = 60_000

async function refreshClock($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  await update($, nowAtom, () => now)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)

    const { context, rateLimits } = await $.session.usage()
    await update($, usageAtom, () => toUsage(context, rateLimits))
    await refreshClock($)

    $.clock.every(CLOCK_TICK_MS, () => {
      void refreshClock($)
    })

    return result
  })

  on('session.measure', async ($, e, next) => {
    await update($, usageAtom, () => toUsage(e.context, e.rateLimits))
    await refreshClock($)
    return next(e)
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const usage = await read($, usageAtom)
    if (usage === null) {
      return next(e)
    }

    const now = await read($, nowAtom)
    // tate-local: draw what the rest of the footer draws (Claude Code's mode labels and other plugins',
    // such as Cache TTL Timer's countdown) instead of replacing it, and leave it room when sizing the bars.
    const modes = e.props.modes.join(' & ')
    const theirs = await next(e)
    const segments = buildSegments(usage, now)
    const layout = pickLayout(segments, modes + ' · ● 60m', e.viewport?.columns)

    return renderFooter($.ui.resolve(e), theirs, segments, layout)
  })
}
