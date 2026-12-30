const byId = (id) => document.getElementById(id)
const list = byId('list'),
  statusLine = document.querySelector('[role=status]'),
  field = byId('jot')
let locked = false,
  operation = crypto.randomUUID()
const call = (v) => window.dayDock.act(v)
const begin = (v) => {
  if (locked) return
  locked = true
  byId('save').disabled = true
  field.readOnly = true
  statusLine.textContent = '保存中…'
  call(v)
}
function element(type, content, css) {
  const el = document.createElement(type)
  el.textContent = content
  if (css) el.className = css
  return el
}
function show({ value, message, revision, result, cloud, busy }) {
  locked = false
  field.readOnly = false
  if (busy) {
    statusLine.textContent = '正在更新，请稍后重试'
    return
  }
  byId('save').disabled = !value
  byId('place').textContent = cloud ? '个人云' : '本机'
  byId('title').textContent = '今日任务' + (value ? ' · ' + value.count : '')
  byId('box').textContent = '收件箱' + (value?.inbox ? ' ' + value.inbox : '')
  statusLine.textContent = message || ''
  byId('show').hidden = !value?.hidden
  if (result === 'jot') {
    field.value = ''
    operation = crypto.randomUUID()
  }
  const y = list.scrollTop
  list.replaceChildren()
  if (!value)
    list.append(element('p', '请打开常用工作区并确认已登录、已同步。'))
  else if (value.hidden)
    list.append(element('p', '已隐藏任务详情，展开仅在本次窗口有效。'))
  else if (!value.count)
    list.append(element('p', '今天暂时没有待办，可以先记一句。'))
  else {
    value.items.forEach((item, index) => {
      const row = element('div', '', 'row')
      const check = element('button', '', 'check')
      check.setAttribute('aria-label', '完成 ' + item.title)
      check.disabled = item.action === 'waiting'
      check.onclick = () =>
        begin({ kind: 'row', index, revision, op: 'finish' })
      const body = element('div', '', 'text')
      const title = element('b', item.title)
      title.title = item.title
      body.append(
        title,
        element(
          'small',
          [
            item.source,
            item.plan ? '计划 ' + item.plan.slice(5) : '',
            item.due ? '截止 ' + item.due.slice(5) : '',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      )
      const focus = element(
        'button',
        {
          start: '专注',
          pause: '暂停',
          continue: '继续',
          waiting: '等待',
          busy: '专注',
        }[item.action],
        'start',
      )
      focus.disabled = ['busy', 'waiting'].includes(item.action)
      focus.onclick = () => begin({ kind: 'row', index, op: 'timer', revision })
      row.append(check, body, focus)
      list.append(row)
    })
    if (value.count > value.items.length)
      list.append(element('p', '其余任务请在工作室查看。'))
  }
  list.scrollTop = y
}
field.addEventListener('input', () => {
  operation = crypto.randomUUID()
})
document.querySelector('form').onsubmit = (e) => {
  e.preventDefault()
  if (field.value.trim() && !byId('save').disabled)
    begin({ kind: 'jot', id: operation, text: field.value.trim() })
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') call({ kind: 'close' })
})
byId('show').onclick = () => call({ kind: 'reveal' })
byId('close').onclick = () => call({ kind: 'close' })
byId('reload').onclick = () => call({ kind: 'refresh' })
for (const b of document.querySelectorAll('[data-page]'))
  b.onclick = () => call({ kind: 'open', page: b.dataset.page })
window.dayDock.watch(show)
byId('save').disabled = true
field.focus()
