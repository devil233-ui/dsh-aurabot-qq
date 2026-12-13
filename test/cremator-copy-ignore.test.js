// cremator-dsh 压缩上下文时会把保留的历史事件标上 crematorCopy: true 重放回会话；
// Aurabot 在 host、hub 和 reply-status 入口必须忽略它们，避免旧回复拼进本轮出站。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHub } from '../src/chat/hub.js'
import { normalize } from '../src/core/config.js'
import { createReplyStatus } from '../src/core/reply-status.js'
import { createFakeDsh } from './helpers/fake-dsh.js'
import { apply } from '../src/host.js'

async function waitFor(fn, ms = 2000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (fn()) return true
    await new Promise((r) => setTimeout(r, 20))
  }
  return false
}

test('createHub 忽略 crematorCopy 历史回放事件，不把旧回复拼进本轮 QQ 出站', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-cremator-copy-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  const SID = 'session-cremator-hub'
  const CHAT = 'group:1053858006'
  writeFileSync(join(dir, 'sessions.json'), JSON.stringify({ chats: { [CHAT]: { sessionId: SID } } }))
  const sent = []
  const cfg = normalize({
    enabled: true,
    dryRun: false,
    workspaceDir: dir,
    ownerQQ: '1250226509',
    chat: { everyStep: 'auto' },
    voice: { enabled: false },
    stickers: { enabled: false },
  })
  const hub = createHub({
    dsh: {},
    stickers: { match: () => null, segmentFor: () => null, pickForReply: () => null, markUsed: () => {} },
    getConfig: () => cfg,
    log: Object.fromEntries(['info', 'warn', 'debug', 'error'].map((k) => [k, () => {}])),
    onebot: {
      async call(action, params) {
        sent.push({ action, params })
        return { message_id: sent.length, status: 'ok' }
      },
    },
  })
  t.after(() => {
    hub.dispose()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    rmSync(dir, { recursive: true, force: true })
  })

  const session = { id: SID }
  hub.onSessionEvent(session, { type: 'turn/start', data: { turn: 94 } })
  hub.onSessionEvent(session, {
    type: 'user/message',
    data: { id: 'u-real', source: { kind: 'aurabot' }, message: { content: [{ type: 'text', text: '现在怎么样' }] } },
  })
  // 模拟 cremator 在 turn 94 / step 2 插入历史压缩回放
  hub.onSessionEvent(session, {
    type: 'user/message',
    data: { crematorCopy: true, message: { content: [{ type: 'text', text: '旧的用户消息' }] } },
  })
  hub.onSessionEvent(session, {
    type: 'assistant/message',
    data: { turn: 94, step: 2, crematorCopy: true, message: { content: [{ type: 'text', text: '旧回复一：嘴硬认错' }] } },
  })
  hub.onSessionEvent(session, {
    type: 'assistant/message',
    data: { turn: 94, step: 2, crematorCopy: true, message: { content: [{ type: 'tool-call', name: 'bash' }, { type: 'text', text: '旧回复二' }] } },
  })
  // 本轮真正回复
  hub.onSessionEvent(session, {
    type: 'assistant/message',
    data: { turn: 94, step: 3, message: { content: [{ type: 'text', text: '本轮真正回复' }] } },
  })
  hub.onSessionEvent(session, { type: 'turn/end', data: { turn: 94, reason: { kind: 'completed' } } })

  assert.ok(await waitFor(() => sent.length >= 1), '本轮真正回复要发出')
  await new Promise((r) => setTimeout(r, 100))
  const allText = sent
    .map((c) => (c.params?.message || []).map((seg) => seg.data?.text || '').join(''))
    .join('\n')
  assert.match(allText, /本轮真正回复/)
  assert.doesNotMatch(allText, /旧回复一|旧回复二|嘴硬认错/)
})

test('createReplyStatus 忽略 crematorCopy 事件且不污染当前轮次状态', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-cremator-rs-'))
  const store = createReplyStatus({ directory: dir, chatOfSession: () => 'group:123' })
  t.after(async () => {
    await store.dispose()
    rmSync(dir, { recursive: true, force: true })
  })
  const session = { id: 'session-rs-1' }
  store.onEvent(session, { type: 'turn/start', data: { turn: 1 } })
  store.onEvent(session, { type: 'user/message', data: { id: 'u1', source: { kind: 'aurabot' } } })
  store.onEvent(session, {
    type: 'user/message',
    data: { id: 'old-u', source: { kind: 'user' }, crematorCopy: true },
  })
  store.onEvent(session, {
    type: 'assistant/message',
    seq: 11,
    data: { turn: 1, crematorCopy: true, message: { id: 'old-m', role: 'assistant', content: [{ type: 'text', text: '历史回放文本' }] } },
  })
  assert.equal(await store.read(session.id, 0, 20), null)

  store.onEvent(session, {
    type: 'assistant/message',
    seq: 12,
    data: { turn: 1, message: { id: 'real-m', role: 'assistant', content: [{ type: 'text', text: '新回复' }] } },
  })
  store.onEvent(session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  const row = await store.read(session.id, 10, 15)
  assert.equal(row?.seq, 12)
  assert.equal(row?.after, 3)
})

test('host session/event 总线直接过滤 crematorCopy 事件', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-cremator-host-'))
  const old = process.env.AURABOT_DATA_DIR
  process.env.AURABOT_DATA_DIR = dir
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ enabled: false, setupDone: true, snowluma: { autoStart: false, autoAttach: false } }))
  const fake = createFakeDsh({ brain: async () => { throw Error('No model calls') } })
  const app = apply(fake.ctx)
  t.after(async () => {
    fake.dispose()
    await app.dispose?.()
    if (old === undefined) delete process.env.AURABOT_DATA_DIR
    else process.env.AURABOT_DATA_DIR = old
    rmSync(dir, { recursive: true, force: true })
  })
  await app.ready

  const session = { id: 'session-host-cremator' }
  app.hub.chatOfSession = (id) => (id === session.id ? 'group:123' : '')
  fake.emit('session/event', session, { type: 'turn/start', data: { turn: 1 } })
  fake.emit('session/event', session, { type: 'user/message', data: { id: 'u1', source: { kind: 'aurabot' } } })
  fake.emit('session/event', session, {
    type: 'assistant/message',
    seq: 50,
    data: { turn: 1, crematorCopy: true, message: { id: 'copy-1', role: 'assistant', content: [{ type: 'text', text: '旧回放' }] } },
  })
  const r = await fake.call('/reply-status?sessionId=host-cremator&startSeq=40&endSeq=60')
  assert.equal(r.json().status, null)
})
