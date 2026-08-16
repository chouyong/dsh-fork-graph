// @vitest-environment jsdom

/**
 * Behavioural tests for the plugin body: what it registers, where, what the
 * inject face hands the component, and whether unloading undoes everything.
 * Asserted by running `apply` against a stub context rather than by reading the
 * source — a grep cannot tell you the contribution actually lands.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, inject, name } from '../src/client/index.ts'
import type { SessionId, SessionListState } from '../src/client/contract.ts'

/** One recorded `slots.register` call. */
interface RegisterCall {
  options: Record<string, unknown>
  component: unknown
}

/** A stub host: records registrations and hands back the disposers apply built. */
function harness() {
  const registerCalls: RegisterCall[] = []
  const injectCalls: string[] = []
  const opened: string[] = []
  const effects: { label: string | undefined; dispose: () => void }[] = []
  const registerDispose = vi.fn()
  const injectDispose = vi.fn()

  const listState: SessionListState = { ids: [], byId: {}, current: undefined }
  const list = {
    getSnapshot: () => listState,
    subscribe: () => () => {},
  }

  const slots = {
    register: (options: Record<string, unknown>, component: unknown) => {
      registerCalls.push({ options, component })
      return registerDispose
    },
    inject: (key: string, callback: () => () => void) => {
      injectCalls.push(key)
      // The real service runs the callback as soon as the slot is declared;
      // declaring it immediately is the "conversation UI present" case.
      callback()
      return injectDispose
    },
  }

  const sessions = {
    list,
    open: (id: SessionId) => { opened.push(id) },
  }

  const ctx = {
    get: (service: string) => (service === 'slots' ? slots : service === 'sessions' ? sessions : undefined),
    effect: (execute: () => unknown, label?: string) => {
      const dispose = execute()
      effects.push({ label, dispose: typeof dispose === 'function' ? dispose as () => void : () => {} })
      return dispose
    },
  }

  return { ctx, registerCalls, injectCalls, opened, effects, registerDispose, injectDispose, list }
}

/** Run every effect's inverse, newest first, as a fiber unload would. */
function unload(effects: { dispose: () => void }[]): void {
  for (const effect of [...effects].reverse()) effect.dispose()
}

describe('plugin metadata', () => {
  it('declares the services it needs so cordis withholds apply until they exist', () => {
    expect(inject).toEqual(['sessions', 'slots'])
  })

  it('names itself after the package', () => {
    expect(name).toBe('dsh-fork-graph')
  })
})

describe('apply', () => {
  beforeEach(() => {
    document.head.innerHTML = ''
  })

  it('waits on the conversation header slot instead of registering blind', () => {
    const bench = harness()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- stub context
    apply(bench.ctx as any)
    expect(bench.injectCalls).toEqual(['conversation.session.header.actions'])
  })

  it('contributes exactly one list entry, with a stable id and its order', () => {
    const bench = harness()
    apply(bench.ctx as any)
    expect(bench.registerCalls).toHaveLength(1)
    expect(bench.registerCalls[0]?.options).toMatchObject({
      name: 'conversation.session.header.actions',
      id: 'fork-graph',
      order: 15,
      registrant: 'dsh-fork-graph',
    })
  })

  it('registers a component, not a bare element', () => {
    const bench = harness()
    apply(bench.ctx as any)
    expect(typeof bench.registerCalls[0]?.component).toBe('function')
  })

  it('hands the component the session id, the host list source, open and t', () => {
    const bench = harness()
    apply(bench.ctx as any)
    const factory = bench.registerCalls[0]?.options.inject as (id: string) => Record<string, unknown>
    const face = factory('session-42')
    expect(face.sessionId).toBe('session-42')
    expect(typeof face.open).toBe('function')
    expect(typeof face.t).toBe('function')
    // The hooks source must be the host's own store, not a copy: a copy would
    // need syncing and would drift from the sidebar.
    expect((face.hooks as Record<string, unknown>).sessionList).toBe(bench.list)
  })

  it('forwards a node click to the host navigation', () => {
    const bench = harness()
    apply(bench.ctx as any)
    const factory = bench.registerCalls[0]?.options.inject as (id: string) => Record<string, unknown>
    const face = factory('session-1')
    ;(face.open as (id: SessionId) => void)('session-9' as SessionId)
    expect(bench.opened).toEqual(['session-9'])
  })

  it('translates through its own dictionary', () => {
    const bench = harness()
    apply(bench.ctx as any)
    const factory = bench.registerCalls[0]?.options.inject as (id: string) => Record<string, unknown>
    const t = factory('s')['t'] as (key: string, params?: Record<string, number>) => string
    document.documentElement.lang = 'en'
    expect(t('trigger.count', { count: 3 })).toBe('3 branches')
    document.documentElement.lang = 'zh-CN'
    expect(t('trigger.count', { count: 3 })).toBe('3 个分支')
  })
})

describe('unload', () => {
  beforeEach(() => {
    document.head.innerHTML = ''
  })

  it('installs exactly one stylesheet tag', () => {
    const bench = harness()
    apply(bench.ctx as any)
    expect(document.querySelectorAll('style#dsh-fork-graph-style')).toHaveLength(1)
  })

  it('removes its stylesheet again, leaving no trace in the document', () => {
    const bench = harness()
    apply(bench.ctx as any)
    unload(bench.effects)
    expect(document.querySelector('style#dsh-fork-graph-style')).toBeNull()
    expect(document.head.innerHTML).toBe('')
  })

  it('keeps one tag and one live holder when applied twice', () => {
    const first = harness()
    const second = harness()
    apply(first.ctx as any)
    apply(second.ctx as any)
    expect(document.querySelectorAll('style#dsh-fork-graph-style')).toHaveLength(1)
    // The first plugin instance going away must not strip styles from the second.
    unload(first.effects)
    expect(document.querySelectorAll('style#dsh-fork-graph-style')).toHaveLength(1)
    unload(second.effects)
    expect(document.querySelector('style#dsh-fork-graph-style')).toBeNull()
  })

  it('is idempotent: disposing twice does not throw or over-release', () => {
    const bench = harness()
    apply(bench.ctx as any)
    unload(bench.effects)
    expect(() => { unload(bench.effects) }).not.toThrow()
    expect(document.querySelector('style#dsh-fork-graph-style')).toBeNull()
  })

  it('labels its effect so a cordis diagnostic can name the owner', () => {
    const bench = harness()
    apply(bench.ctx as any)
    expect(bench.effects.map(effect => effect.label)).toContain('dsh-fork-graph: stylesheet')
  })
})
