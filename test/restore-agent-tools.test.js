import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFakeDsh } from './helpers/fake-dsh.js'
import { normalize } from '../src/core/config.js'

const tmpRoot = mkdtempSync(join(tmpdir(), 'aurabot-restore-tools-'))
const prevData = process.env.AURABOT_DATA_DIR
const prevWs = process.env.AURABOT_WORKSPACE
process.env.AURABOT_DATA_DIR = join(tmpRoot, 'data')
process.env.AURABOT_WORKSPACE = join(tmpRoot, 'workspace')

const { createHub } = await import('../src/chat/hub.js')
const { personaDataDir } = await import('../src/persona/personas.js')

const OWNER = '10000001'
const STRANGER = '99999999'

function makeEnv(chatsMap, overrides = {}) {
  const fake = createFakeDsh({ brain: async () => 'ok' })
  const cfg = normalize({
    enabled: true,
    botQQ: '20000002',
    ownerQQ: OWNER,
    allowPrivate: [OWNER],
    allowGroups: [],
    ...overrides,
  })
  const sessionsFile = personaDataDir(cfg, cfg.persona?.current || 'default', 'sessions.json')
  mkdirSync(join(sessionsFile, '..'), { recursive: true })
  writeFileSync(sessionsFile, JSON.stringify({ chats: chatsMap }, null, 2), 'utf8')

  const hub = createHub({
    dsh: fake.ctx,
    getConfig: () => cfg,
    setConfig: () => {},
    log: { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} },
    onebot: { call: async () => ({}), send: async () => ({ message_id: 1 }) },
    outbox: { enqueue: () => {}, flush: async () => {} },
    stickers: { list: () => [] },
    tts: null,
    buildTools: () => [{ name: 'qq_send_message', description: 'send', execute: async () => ({ ok: true }) }],
    hooks: { deniedTools: () => ['aurabot_call', 'qq_chatlog_read'] },
  })
  return { fake, hub, cfg }
}

test('restoreAgent 补挂持久化绑定的 QQ 会话工具与 deniedTools，跳过未绑定/已归档/非白名单会话', async () => {
  const { fake, hub } = makeEnv({
    [`private:${OWNER}`]: { sessionId: 'sid-owner' },
    [`private:${STRANGER}`]: { sessionId: 'sid-stranger' },
  })
  const ws = await fake.ctx.workspaceRegistry.create(join(tmpRoot, 'ws'), 'ws')
  const ownerCreated = await fake.ctx.services.sessionController.create({ workspaceId: ws.id, agentPreset: 'aurabot-private-long' })
  const strangerCreated = await fake.ctx.services.sessionController.create({ workspaceId: ws.id, agentPreset: 'aurabot-private-long' })
  const archivedCreated = await fake.ctx.services.sessionController.create({ workspaceId: ws.id, agentPreset: 'aurabot-private-long' })
  const unboundCreated = await fake.ctx.services.sessionController.create({ workspaceId: ws.id, agentPreset: 'default' })

  const ownerAgent = fake.ctx.agents.get(ownerCreated.sessionId)
  const strangerAgent = fake.ctx.agents.get(strangerCreated.sessionId)
  const archivedAgent = fake.ctx.agents.get(archivedCreated.sessionId)
  const unboundAgent = fake.ctx.agents.get(unboundCreated.sessionId)

  // 将 fake 创建的真实 sessionId 写进持久化映射
  const cfg = normalize({ enabled: true, botQQ: '20000002', ownerQQ: OWNER, allowPrivate: [OWNER], allowGroups: [] })
  const sessionsFile = personaDataDir(cfg, cfg.persona?.current || 'default', 'sessions.json')
  writeFileSync(sessionsFile, JSON.stringify({
    chats: {
      [`private:${OWNER}`]: { sessionId: ownerCreated.sessionId, sessions: { archived: archivedCreated.sessionId } },
      [`private:${STRANGER}`]: { sessionId: strangerCreated.sessionId },
    },
  }, null, 2), 'utf8')
  fake.ctx.workspaceRegistry.archiveSession(archivedCreated.sessionId)

  assert.equal(hub.restoreAgent(unboundAgent), false)
  assert.equal(hub.restoreAgent(strangerAgent), false)
  assert.equal(hub.restoreAgent(archivedAgent), false)
  assert.equal(hub.restoreAgent(ownerAgent), true)

  assert.equal(ownerAgent.tools.has('qq_send_message'), true)
  assert.equal(ownerAgent.denied.has('aurabot_call'), true)
  assert.equal(ownerAgent.denied.has('qq_chatlog_read'), true)
  assert.equal(strangerAgent.tools.has('qq_send_message'), false)
  assert.equal(archivedAgent.tools.has('qq_send_message'), false)
  assert.equal(unboundAgent.tools.has('qq_send_message'), false)

  // 重复调用幂等，不抛重复注册错误
  assert.equal(hub.restoreAgent(ownerAgent), true)
  hub.dispose?.()
})

test('onSessionEvent(turn/start) 同步触发 QQ 会话工具补挂（含 entry.sessions 映射）', async () => {
  const { fake, hub, cfg } = makeEnv({})
  const ws = await fake.ctx.workspaceRegistry.create(join(tmpRoot, 'ws2'), 'ws2')
  const created = await fake.ctx.services.sessionController.create({ workspaceId: ws.id, agentPreset: 'aurabot-private-long' })
  const agent = fake.ctx.agents.get(created.sessionId)

  const sessionsFile = personaDataDir(cfg, cfg.persona?.current || 'default', 'sessions.json')
  writeFileSync(sessionsFile, JSON.stringify({
    chats: {
      [`private:${OWNER}`]: { sessionId: 'other-main', sessions: { live: created.sessionId } },
    },
  }, null, 2), 'utf8')

  assert.equal(agent.tools.has('qq_send_message'), false)
  assert.equal(agent.denied.has('aurabot_call'), false)

  hub.onSessionEvent(agent.session, { type: 'turn/start', data: { turn: 1 } })

  assert.equal(agent.tools.has('qq_send_message'), true)
  assert.equal(agent.denied.has('aurabot_call'), true)
  hub.dispose?.()
})

test('cleanup restore-agent-tools temp dir', () => {
  if (prevData === undefined) delete process.env.AURABOT_DATA_DIR
  else process.env.AURABOT_DATA_DIR = prevData
  if (prevWs === undefined) delete process.env.AURABOT_WORKSPACE
  else process.env.AURABOT_WORKSPACE = prevWs
  rmSync(tmpRoot, { recursive: true, force: true })
  assert.ok(true)
})
