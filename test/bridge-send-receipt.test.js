import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBridge } from '../src/core/bridge.js'

function setupBridge({ enabled = true, dryRun = false, deliverReceipt } = {}) {
  const logs = []
  const cfg = {
    enabled,
    dryRun,
    ownerQQ: '1250226509',
    allow: { private: [], groups: ['1053858006'] },
    persona: { current: 'default' },
    bridge: { allowTargets: 'allow', dshTools: false, http: false, token: '' },
  }
  const bridge = createBridge({
    ctx: { provide: () => {}, get: () => null },
    getConfig: () => cfg,
    setConfig: () => {},
    hub: {
      deliver: async () => (typeof deliverReceipt === 'function' ? deliverReceipt() : deliverReceipt),
    },
    mods: {
      dshTools: () => [],
      listen: () => () => {},
      status: () => [],
      use: () => null,
    },
    log: {
      info: (...args) => logs.push(args.join(' ')),
      warn: (...args) => logs.push(args.join(' ')),
      debug: () => {},
    },
    version: '0.0.0-test',
    apiVersion: 1,
    overview: async () => ({ onebot: { state: 'connected', login: true }, config: cfg, mood: { label: '' } }),
  })
  return { bridge, logs }
}

test('bridge.ops.send：全部真实发出时返回 ok:true 并记「已发」', async () => {
  const { bridge, logs } = setupBridge({
    deliverReceipt: { sentCount: 1, sentTypes: ['text'], queuedTypes: [], failed: 0, errors: [], sent: '在呢' },
  })
  const res = await bridge.ops.send({ text: '在呢' })
  assert.deepEqual(res, { ok: true, message: '发出去了' })
  assert.match(logs.at(-1), /联动发 → private:1250226509.*已发$/)
})

test('bridge.ops.send：仅进补发队列（未真送达）时返回 ok:false 并记「已排队，尚未送达」', async () => {
  const { bridge, logs } = setupBridge({
    deliverReceipt: { sentCount: 0, sentTypes: [], queuedTypes: ['text'], failed: 0, errors: [], sent: '' },
  })
  const res = await bridge.ops.send({ text: '醒了说一声' })
  assert.deepEqual(res, {
    ok: false,
    sentCount: 0,
    queued: true,
    failed: 0,
    message: '消息已排队，尚未送达',
  })
  assert.match(logs.at(-1), /已排队，尚未送达$/)
})

test('bridge.ops.send：发送失败（failed>0）时返回 ok:false 并记「未送达」', async () => {
  const { bridge, logs } = setupBridge({
    deliverReceipt: { sentCount: 0, sentTypes: [], queuedTypes: [], failed: 1, errors: ['网关未连接'], sent: '' },
  })
  const res = await bridge.ops.send({ text: '试试' })
  assert.deepEqual(res, {
    ok: false,
    sentCount: 0,
    queued: false,
    failed: 1,
    message: '消息未确认送达，请查看发送日志',
  })
  assert.match(logs.at(-1), /未送达（failed=1）$/)
})

test('bridge.ops.send：被静默或无回执（undefined / silent:true）时返回 ok:false', async () => {
  for (const receipt of [undefined, { silent: true }]) {
    const { bridge, logs } = setupBridge({ deliverReceipt: receipt })
    const res = await bridge.ops.send({ text: '在吗' })
    assert.deepEqual(res, {
      ok: false,
      sentCount: 0,
      queued: false,
      failed: 0,
      message: '消息未确认送达，请查看发送日志',
    })
    assert.match(logs.at(-1), /未送达（failed=0）$/)
  }
})

test('bridge.ops.send：部分发出部分失败时返回 ok:false 提示部分已发送', async () => {
  const { bridge, logs } = setupBridge({
    deliverReceipt: { sentCount: 1, sentTypes: ['text'], queuedTypes: [], failed: 1, errors: ['图片发送失败'], sent: '第一句' },
  })
  const res = await bridge.ops.send({ target: 'group:1053858006', text: '第一句' })
  assert.deepEqual(res, {
    ok: false,
    sentCount: 1,
    queued: false,
    failed: 1,
    message: '部分消息已发送，其余消息等待补发或尚未确认送达',
  })
  assert.match(logs.at(-1), /部分已发（sent=1, failed=1, queued=false）$/)
})

test('bridge.ops.send：总开关关闭或试运行保持原有说明与 ok:true 语义', async () => {
  const off = setupBridge({ enabled: false, deliverReceipt: { sentCount: 0, sentTypes: [], queuedTypes: [], failed: 0 } })
  assert.deepEqual(await off.bridge.ops.send({ text: '测一下' }), { ok: true, message: '总开关关着，没真发' })
  assert.match(off.logs.at(-1), /没发：总开关关着$/)

  const dry = setupBridge({ dryRun: true, deliverReceipt: { sentCount: 0, sentTypes: [], queuedTypes: [], failed: 0 } })
  assert.deepEqual(await dry.bridge.ops.send({ text: '测一下' }), { ok: true, message: '试运行，只进了日志' })
  assert.match(dry.logs.at(-1), /试运行，只进了日志$/)
})
