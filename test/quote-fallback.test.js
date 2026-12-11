import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { findQuoteInChatLog } from '../src/chat/hub.js'

test('findQuoteInChatLog：按 chatId + mid 查找群友消息，超长截断到 300 字', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-quote-log-'))
  try {
    const longText = '超长原文'.repeat(90)
    writeFileSync(
      join(dir, '2026-12-11.jsonl'),
      [
        JSON.stringify({ t: 1000, chatId: 'group:111', who: '张三', uid: '2001', text: '旧消息', mid: '101' }),
        JSON.stringify({ t: 2000, chatId: 'group:222', who: '李四', uid: '2002', text: '串群消息', mid: '102' }),
        JSON.stringify({ t: 3000, chatId: 'group:111', who: '王五', uid: '2003', text: longText, mid: '102' }),
      ].join('\n') + '\n',
      'utf8',
    )
    const hit = findQuoteInChatLog(dir, 'group:111', '102', { botQQ: '9999' })
    assert.deepEqual(hit, {
      time: 3000,
      uid: '2003',
      who: '王五',
      text: longText.slice(0, 300),
      isBot: false,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('findQuoteInChatLog：识别本号（who=bot 或 uid=botQQ）并返回 who=你', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-quote-bot-'))
  try {
    writeFileSync(
      join(dir, '2026-12-11.jsonl'),
      [
        JSON.stringify({ t: 4000, chatId: 'group:1053858006', who: 'bot', text: '我那套分法站不住了', mid: '643866977' }),
        JSON.stringify({ t: 5000, chatId: 'group:1053858006', who: '鲸屿', uid: '9999', text: '另一句', mid: '643866978' }),
      ].join('\n') + '\n',
      'utf8',
    )
    assert.deepEqual(
      findQuoteInChatLog(dir, 'group:1053858006', '643866977', { botQQ: '9999' }),
      { time: 4000, uid: '9999', who: '你', text: '我那套分法站不住了', isBot: true },
    )
    assert.deepEqual(
      findQuoteInChatLog(dir, 'group:1053858006', '643866978', { botQQ: '9999' }),
      { time: 5000, uid: '9999', who: '你', text: '另一句', isBot: true },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('findQuoteInChatLog：跨天按最近 maxDays 查找，忽略 mid=0 与不存在目录', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aurabot-quote-days-'))
  try {
    writeFileSync(join(dir, '2026-12-08.jsonl'), JSON.stringify({ t: 100, chatId: 'group:1', who: 'A', uid: '1', text: '第四天旧话', mid: '88' }) + '\n')
    writeFileSync(join(dir, '2026-12-09.jsonl'), JSON.stringify({ t: 200, chatId: 'group:1', who: 'A', uid: '1', text: '第三天旧话', mid: '89' }) + '\n')
    writeFileSync(join(dir, '2026-12-10.jsonl'), JSON.stringify({ t: 250, chatId: 'group:1', who: 'A', uid: '1', text: '第二天旧话', mid: '90' }) + '\n')
    writeFileSync(join(dir, '2026-12-11.jsonl'), JSON.stringify({ t: 300, chatId: 'group:1', who: 'A', uid: '1', text: '占位', mid: '0' }) + '\n')

    assert.equal(findQuoteInChatLog(dir, 'group:1', '88', { maxDays: 3 }), null)
    assert.equal(findQuoteInChatLog(dir, 'group:1', '89', { maxDays: 3 })?.text, '第三天旧话')
    assert.equal(findQuoteInChatLog(dir, 'group:1', '0'), null)
    assert.equal(findQuoteInChatLog(join(dir, 'nonexistent'), 'group:1', '89'), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
