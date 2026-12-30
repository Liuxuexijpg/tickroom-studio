import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankWorkspace } from '../src/domain/seed.ts'
import {
  exportBackup,
  readBackup,
  workspaceSchema,
} from '../src/domain/backup.ts'
import { applyChanges, changes, merge } from '../src/domain/cloud.ts'
import { legacyLoss } from '../src/domain/compatibility.ts'
import { lessons } from '../src/domain/lessons.ts'
import {
  additions,
  cardsFromCoach,
  coachContext,
  previousAttempt,
  recallMessage,
  importStudy,
  nextLesson,
  practiceDays,
  practiceStats,
  preferences,
  readCoaching,
  recordAnswer,
  reviewDate,
  type Journal,
} from '../src/domain/practice.ts'
import { reportText } from '../src/features/reports/reports.ts'

const first = lessons[0]
const attempt = recordAnswer(
  first,
  undefined,
  first.answer,
  'good',
  4,
  Date.parse('2027-01-31T12:00:00'),
)
test('原创高项与雅思题库按方向启用，选项唯一且解析与答案匹配', () => {
  assert.equal(lessons.length, 70)
  assert.equal(new Set(lessons.map((l) => l.id)).size, 70)
  for (const l of lessons) {
    assert.ok(l.prompt && l.explanation && l.branches.length >= 2)
    if (l.choices) {
      assert.equal(new Set(l.choices).size, 3)
      assert.equal(l.choices[l.correct!], l.answer)
    }
  }
  const normal = practiceStats()
  assert.equal(normal.active.length, 42)
  assert.ok(normal.active.every((l) => !l.track))
  for (const track of ['academic', 'general'] as const) {
    const st = practiceStats({ settings: { ...preferences(), track } })
    assert.equal(st.active.length, 56)
    assert.equal(st.active.filter((l) => l.track === track).length, 14)
    assert.ok(st.active.some((l) => l.speech))
  }
  assert.equal(nextLesson(normal)!.id, 'pm-0')
  assert.equal(
    nextLesson(practiceStats({ a: attempt }, '2027-01-31'))?.course,
    'en',
  )
})
test('跨月间隔、连续刷题不跳级、错误优先复习以及中断后保留实际天数', () => {
  assert.equal(attempt.next, '2027-02-01')
  const wrong = recordAnswer(
    first,
    undefined,
    first.choices!.find((c) => c !== first.answer)!,
    'easy',
    2,
    attempt.at,
  )
  assert.equal(wrong.result, 'again')
  assert.equal(wrong.next, attempt.next)
  assert.deepEqual(reviewDate(attempt, 'good', attempt.date), {
    stage: 1,
    next: attempt.next,
  })
  assert.deepEqual(reviewDate(attempt, 'good', attempt.next), {
    stage: 2,
    next: '2027-02-04',
  })
  assert.deepEqual(
    reviewDate({ ...attempt, stage: 6 }, 'again', '2028-02-28'),
    { stage: 0, next: '2028-02-29' },
  )
  const st = practiceStats(
    { a: attempt, b: { ...wrong, at: attempt.at + 1 } },
    '2027-06-01',
  )
  assert.deepEqual(
    st.due.map((l) => l.id),
    [first.id],
  )
  assert.equal(st.days.size, 1)
  assert.equal(st.todayDone, false)
  assert.equal(
    nextLesson(practiceStats({ a: wrong }, '2027-02-01'))?.id,
    first.id,
  )
  const repeated = practiceStats(
    { a: wrong, b: { ...wrong, at: wrong.at + 86400000 } },
    '2027-02-02',
  )
  assert.equal(nextLesson(repeated)?.course, 'en')
  assert.equal(st.latest.get(first.id)?.result, 'again')
})
test('重练能看到真实变化，发送上次回答需显式选择且排除心得和其它练习', () => {
  const earlier = {
    ...attempt,
    at: attempt.at - 86400000,
    date: '2027-01-30',
    response: '旧回答',
    result: 'again' as const,
    note: '旧心得',
  }
  const later = { ...attempt, at: attempt.at + 1 }
  const stats = practiceStats(
    { a: earlier, b: attempt, c: later },
    '2027-02-20',
  )
  assert.equal(stats.returning, true)
  assert.equal(previousAttempt(stats, attempt)?.response, '旧回答')
  assert.equal(previousAttempt(stats, earlier), undefined)
  assert.ok(recallMessage(first, earlier, attempt).includes('这次答对了'))
  assert.ok(
    recallMessage(first, { ...earlier, result: 'good' }, attempt).includes(
      '隔了 1 天',
    ),
  )
  const shot = (v?: typeof attempt) =>
    JSON.stringify(coachContext(preferences(), first, attempt, v))
  assert.ok(!shot().includes('旧回答'))
  assert.ok(shot(earlier).includes('旧回答'))
  assert.ok(!shot(earlier).includes('旧心得'))
  assert.ok(!shot({ ...earlier, lesson: '不同题目' }).includes('旧回答'))
  assert.ok(!shot({ ...earlier, at: attempt.at + 1 }).includes('旧回答'))
})
test('AI 只使用本题材料，不含心得。严格解析总结与回忆题，异常格式不写入', () => {
  const context = coachContext(preferences(), first, {
    ...attempt,
    note: '私人想法',
  })
  assert.ok(!JSON.stringify(context).includes('私人想法'))
  const c = {
    title: '测试',
    summary: '核对',
    feedback: '换题',
    branches: first.branches,
    recall: [{ prompt: '何时提单？', answer: '问题出现时' }],
  }
  assert.throws(() => readCoaching('[]'))
  assert.throws(() => readCoaching(JSON.stringify({ ...c, branches: [] })))
  assert.throws(() =>
    readCoaching(
      JSON.stringify({ ...c, recall: [{ prompt: ' ', answer: '答' }] }),
    ),
  )
  const parsed = readCoaching(JSON.stringify({ ...c, tool_calls: ['delete'] }))
  assert.deepEqual(parsed, c)
  const cards = cardsFromCoach(parsed, 'en', '文本', [0, 0, 5], 12, 'general')
  assert.equal(Object.keys(cards).length, 1)
  const st = practiceStats({
    ...cards,
    settings: { ...preferences(), track: 'general' },
  })
  assert.equal(nextLesson(st, 'en')?.skill, '回忆卡')
  assert.equal(practiceStats(cards).active.length, 42)
})
test('小步备份仅新增，旧题不视为新题完成，非法日期和无效版本拒绝', () => {
  const d = {
    id: 'pm0',
    day: '2026-12-26',
    minutes: 5,
    elapsed: 83001,
    choice: 1,
    note: '示例',
    title: '旧练习',
  }
  const old = {
    version: 1,
    priority: 'both',
    minutes: 15,
    log: [d],
    extras: [{ ...d, id: 'own182' }],
    marks: ['en12'],
    drafts: { en9: d },
  }
  const rows = importStudy(JSON.stringify(old))
  const w = { ...blankWorkspace(), practice: rows }
  assert.equal(Object.keys(rows).length, 4)
  assert.deepEqual(additions(w, rows), {})
  assert.ok(practiceDays(rows).has(d.day))
  assert.equal(practiceStats(rows).history.length, 0)
  assert.deepEqual(readBackup(JSON.stringify(exportBackup(w))).practice, rows)
  for (const obj of [
    { ...old, version: 0 },
    { ...old, log: [{ ...d, day: '2026-02-30' }] },
    { ...old, marks: ['pm29'] },
    {},
  ])
    assert.throws(() => importStudy(JSON.stringify(obj)))
})
test('手机与桌面分条合并，保留冲突，旧版不能覆盖；个人日报只列练习次数', () => {
  const w = blankWorkspace(),
    one: Journal = { a: { ...attempt, note: '不外发' } }
  const a = { ...w, practice: one },
    b = { ...w, practice: { b: { ...attempt, lesson: 'pm-1' } } }
  assert.deepEqual(applyChanges(w, changes(w, a)), a)
  assert.equal(Object.keys(merge(w, a, b)?.practice || {}).length, 2)
  assert.equal(
    merge(w, a, { ...w, practice: { a: { ...attempt, note: '不同想法' } } }),
    null,
  )
  assert.ok(legacyLoss(a, w))
  assert.ok(
    !workspaceSchema.safeParse({ ...w, practice: { constructor: attempt } })
      .success,
  )
  assert.match(
    reportText(a, 'daily', true, '', false, attempt.date).body,
    /小步练习 1 次/,
  )
  assert.doesNotMatch(
    reportText(a, 'daily', true, '', false, attempt.date).body,
    /不外发/,
  )
  assert.doesNotMatch(
    reportText(a, 'daily', false, '', false, attempt.date).body,
    /小步练习|不外发/,
  )
})
