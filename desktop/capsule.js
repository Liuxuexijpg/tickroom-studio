const line = document.querySelector('#line')
const detail = document.querySelector('#detail')
const focusButton = document.querySelector('#focus')
const inbox = document.querySelector('#inbox')
let latest = null
let received = 0
function countdown() {
  const running = latest?.phase === 'running'
  const paused = latest?.phase === 'paused'
  focusButton.classList.toggle('active', running)
  if (!running && !paused) {
    focusButton.textContent = '专注'
    return
  }
  const seconds = Math.max(
    0,
    Math.ceil(
      latest.remaining - (running ? (Date.now() - received) / 1000 : 0),
    ),
  )
  focusButton.textContent =
    String(Math.floor(seconds / 60)).padStart(2, '0') +
    ':' +
    String(seconds % 60).padStart(2, '0')
}
window.capsule.watch((summary, cloud) => {
  latest = summary
  received = Date.now()
  const label = cloud ? '个人云' : '本机'
  line.textContent = summary?.title || '刻间 · ' + label
  detail.textContent = summary
    ? label +
      '  ·  今日完成 ' +
      summary.completed +
      '  ·  待办 ' +
      summary.due +
      (summary.phase === 'paused' ? '  ·  已暂停' : '')
    : '请打开' + label + '并确认工作区可用'
  inbox.textContent = summary?.pending ? '建议 ' + summary.pending : '建议'
  inbox.classList.toggle('active', !!summary?.pending)
  countdown()
})
setInterval(countdown, 500)
for (const button of document.querySelectorAll('button')) {
  button.addEventListener('click', () => window.capsule.act(button.dataset.act))
}
