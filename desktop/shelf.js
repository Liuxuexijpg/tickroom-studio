const $ = (id) => document.getElementById(id)
const make = (name, text = '') => {
  const el = document.createElement(name)
  el.textContent = text
  return el
}
function button(text, click, style = '') {
  const b = make('button', text)
  b.className = style
  b.onclick = click
  return b
}
let data,
  selected,
  loading,
  pdf,
  index = 1,
  seq = 0,
  working = false,
  rendering
const status = (text) => {
  $('progress').textContent = text
  $('message').textContent = text
}
async function ask(command) {
  if (working) return
  working = true
  status('正在读取…')
  try {
    const result = await window.fileDesk.send(command)
    if (result.error) throw Error(result.error)
    status('')
    if (result.data) {
      data = result.data
      update(command.kind === 'attach' || command.kind === 'unlink')
    }
    if (result.manager) manage(result.manager)
    if (result.preview) await preview(result.preview)
  } catch (e) {
    status(e.message || '预览失败，请检查文件。')
  } finally {
    working = false
  }
}
function reset() {
  seq++
  rendering?.cancel()
  rendering = undefined
  if (loading) {
    void loading.destroy().catch(() => {})
    loading = undefined
  }
  pdf = undefined
  $('paging').hidden = true
  $('preview').replaceChildren()
  $('preview').scrollTop = 0
}
async function render() {
  const current = ++seq
  rendering?.cancel()
  $('prev').disabled = index <= 1
  $('next').disabled = index >= pdf.numPages
  $('page').textContent = index + ' / ' + pdf.numPages
  try {
    const page = await pdf.getPage(index)
    if (current !== seq) return
    const metrics = page.getViewport({ scale: 1 })
    const ratio = Math.min(2, 1950 / Math.max(metrics.width, metrics.height))
    if (!Number.isFinite(ratio) || ratio <= 0) throw Error('无法渲染页面。')
    const viewport = page.getViewport({ scale: ratio })
    const canvas = make('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    $('preview').replaceChildren(canvas)
    $('preview').scrollTop = 0
    rendering = page.render({ canvas, viewport, annotationMode: 0 })
    await rendering.promise
    page.cleanup()
  } catch {
    if (seq === current) status('该 PDF 页面无法渲染，请检查文档。')
  }
}
async function preview(item) {
  reset()
  const box = $('preview')
  if (item.kind === 'text') {
    box.append(make('pre', item.text))
    return
  }
  if (item.kind === 'image') {
    const img = make('img')
    img.onerror = () => status('图片损坏或类型不支持。')
    img.src = item.src
    img.alt = $('title').textContent
    box.append(img)
    return
  }
  if (item.kind === 'pdf') {
    const reader = await import('./shelf-pdf.js')
    reader.GlobalWorkerOptions.workerSrc =
      'tickroom://app/assets/shelf-worker.js'
    const job = reader.getDocument({
      data: item.bytes,
      isEvalSupported: false,
      enableXfa: false,
      useWorkerFetch: false,
      disableAutoFetch: true,
      disableStream: true,
      maxImageSize: 16000000,
      stopAtErrors: true,
      useWasm: false,
      isOffscreenCanvasSupported: false,
    })
    loading = job
    job.onPassword = () => {
      status('无法预览加密文件。')
      void job.destroy().catch(() => {})
    }
    try {
      pdf = await job.promise
      index = 1
      $('paging').hidden = false
      await render()
    } catch {
      status('PDF 读取失败，请检查文件是否已加密。')
    }
  }
}
function choose(file) {
  if (working) return
  reset()
  selected = file
  $('title').textContent = file.name
  files()
  links()
  void ask({ kind: 'preview', key: file.key })
}
function files() {
  const list = $('files')
  list.replaceChildren()
  const q = $('filter').value.toLowerCase()
  const rows = data.files.filter((f) => f.name.toLowerCase().includes(q))
  $('total').textContent = rows.length + ' 项'
  for (const f of rows) {
    const b = button('', () => choose(f))
    b.setAttribute('aria-pressed', selected?.key === f.key ? 'true' : 'false')
    const info = make('span', f.name)
    info.append(
      make(
        'small',
        new Date(f.at).toLocaleDateString('zh-CN') +
          ' · ' +
          Math.ceil(f.size / 1024) +
          ' KB',
      ),
    )
    b.append(make('em', f.ext.toUpperCase()), info)
    list.append(b)
  }
  if (!rows.length)
    list.append(
      make(
        'p',
        data.folder ? '没有匹配的可预览文件。' : '请选择一个具体项目文件夹。',
      ),
    )
}
function links() {
  const current = data.project
  const target = current.targets.find((t) => t.id === $('targets').value)
  const copy = target?.kind === 'version'
  $('attach').textContent = copy ? '保存本机交付副本' : '关联文件'
  $('attach').disabled = !selected || !target
  $('help').textContent = copy
    ? '会在本机保留当前文件的副本，原文件后续变化不会覆盖它。'
    : '普通关联指向目录中的文件。若要保留交付副本，请选择一个具体版本。'
  const refs = $('relations')
  refs.replaceChildren()
  if (selected) {
    refs.append(make('b', '此文件的引用'))
    const related = data.links.filter((x) => x.key === selected.key)
    if (!related.length) refs.append(make('p', '暂无引用'))
    for (const r of related) {
      const card = make('div', r.project === current.id ? current.name : r.name)
      card.append(
        make(
          'small',
          '↳ ' +
            (r.project === current.id
              ? current.targets.find((x) => x.id === r.target.id)?.title ||
                r.target.title + '（历史）'
              : r.target.title),
        ),
      )
      refs.append(card)
    }
  }
  const saved = $('saved')
  saved.replaceChildren()
  for (const row of data.links
    .filter((x) => x.project === current.id)
    .reverse()) {
    const el = make('article')
    el.append(
      make('b', row.file),
      make(
        'small',
        current.targets.find((t) => t.id === row.target.id)?.title ||
          row.target.title + '（历史）',
      ),
    )
    const source = data.files.find((f) => f.key === row.key)
    if (source) el.append(button('原文件', () => choose(source)))
    if (row.copy)
      el.append(
        button('查看副本', () => {
          if (working) return
          reset()
          selected = undefined
          files()
          links()
          $('title').textContent = '交付副本 · ' + row.file
          void ask({ kind: 'copy', id: row.id })
        }),
      )
    if (!source && !row.copy) el.append(make('small', '原文件不在当前列表'))
    el.append(
      button('移除', () => ask({ kind: 'unlink', id: row.id }), 'unlink'),
    )
    saved.append(el)
  }
  if (!saved.childElementCount) saved.append(make('p', '暂无本机关联。'))
}
function manage({ paths, links }) {
  const root = $('maintenance')
  root.replaceChildren(make('h2', '已选目录 · ' + paths.length))
  for (const { key, value } of paths) {
    const row = make('article')
    row.append(
      make('span', value),
      button('解除', () => ask({ kind: 'forget', key, value }), 'unlink'),
    )
    root.append(row)
  }
  const size = links.reduce((n, x) => n + (x.bytes || 0), 0)
  root.append(
    make(
      'h2',
      '关联 · ' +
        links.length +
        ' 项，副本占用 ' +
        (size / 1024 / 1024).toFixed(2) +
        ' MiB',
    ),
  )
  for (const x of links.reverse()) {
    const row = make('article')
    const info = make('span', x.name + ' · ' + x.file)
    info.append(
      make('small', x.target + (x.bytes === null ? '' : ' · 含交付副本')),
    )
    row.append(
      info,
      button('移除', () => ask({ kind: 'discard', id: x.id }), 'unlink'),
    )
    root.append(row)
  }
  if (!$('manage').open) $('manage').showModal()
}
$('inventory').onclick = () => ask({ kind: 'inventory' })
$('close').onclick = () => $('manage').close()
function update(keep) {
  const existing = $('targets').value
  if (!keep || !data.files.some((x) => x.key === selected?.key)) {
    selected = undefined
    reset()
    $('title').textContent = '文件预览'
    const empty = make('div')
    empty.className = 'empty'
    empty.append(
      make('b', '选择文件查看'),
      make(
        'p',
        '支持 PDF、PNG、JPG、WebP、GIF、TXT、Markdown、CSV，以及 DOCX、XLSX、PPTX 的文字预览。只读，不会打开外部链接。',
      ),
    )
    $('preview').append(empty)
  }
  $('project').textContent = data.project.name
  $('location').textContent = data.folder || '只在本机查看资料'
  $('detach').disabled = !data.folder
  $('browse').textContent = data.folder ? '更换目录' : '选择本机目录'
  $('targets').replaceChildren()
  for (const t of data.project.targets) {
    const o = make('option', t.title)
    o.value = t.id
    $('targets').append(o)
  }
  if (existing) $('targets').value = existing
  status(
    data.warning ||
      (data.limited
        ? '文件较多，请选择更具体的目录。'
        : data.skipped
          ? '已跳过 ' + data.skipped + ' 个不可读或过深的项目。'
          : ''),
  )
  files()
  links()
}
$('filter').oninput = () => data && files()
$('targets').onchange = () => data && links()
$('attach').onclick = () =>
  selected &&
  ask({ kind: 'attach', key: selected.key, target: $('targets').value })
for (const [id, kind] of [
  ['refresh', 'load'],
  ['browse', 'browse'],
  ['detach', 'detach'],
])
  $(id).onclick = () => ask({ kind })
$('prev').onclick = () => {
  if (pdf && index > 1) {
    index--
    void render()
  }
}
$('next').onclick = () => {
  if (pdf && index < pdf.numPages) {
    index++
    void render()
  }
}
void ask({ kind: 'load' })
