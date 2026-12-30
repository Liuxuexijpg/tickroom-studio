import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import { removeTask } from '../domain/taskList'
import { sourceName } from '../domain/selectors'
import { stageName } from '../domain/workflow'
import { notify, ui, update, useWorkspace } from '../store/workspace'

// The title stays a native button for keyboard users. Secondary controls own
// their clicks, including the SVGs, labels and options nested inside them.
export function openRow(e: MouseEvent, open: () => void) {
  if (
    e.defaultPrevented ||
    (e.target instanceof Element &&
      e.target.closest(
        'button,input,select,textarea,a,label,dialog,summary,[role="button"]',
      ))
  )
    return
  const selection = window.getSelection()
  if (
    selection &&
    !selection.isCollapsed &&
    e.currentTarget.contains(selection.anchorNode)
  )
    return
  open()
}

export function DeleteTaskButton({
  id,
  title,
}: {
  id: string
  title?: string
}) {
  const [show, setShow] = useState(false)
  return (
    <>
      <button
        type="button"
        className={'deleteTask' + (title ? ' compact' : '')}
        title="删除任务"
        aria-label={title ? '删除任务 ' + title : '删除任务'}
        onClick={() => setShow(true)}
      >
        <Icon name="trash" />
        {!title && '删除任务'}
      </button>
      {show &&
        createPortal(
          <DeletePrompt id={id} close={() => setShow(false)} />,
          document.body,
        )}
    </>
  )
}

function DeletePrompt({ id, close }: { id: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const w = useWorkspace((s) => s.data)
  const t = w.tasks.find((t) => t.id === id)
  const p = w.projects.find((p) => p.id === t?.source)
  const focused =
    w.timer.taskId === id && ['running', 'paused'].includes(w.timer.phase)
  const linked = Object.values(w.noteLinks || {}).some((n) => n.taskId === id)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  function confirm() {
    const latest = useWorkspace.getState().data
    const action = removeTask(latest, id, Date.now())
    if (!action || !t || latest.tasks.find((x) => x.id === id) !== t) return
    close()
    ui({ dialog: null })
    update(() => action.data)
    notify('已删除 · ' + t.title, () => {
      const current = useWorkspace.getState().data
      const next = action.undo(current)
      if (next === current) return notify('相关记录已变更，无法撤销')
      update(() => next)
      notify('已恢复任务 · ' + t.title)
    })
  }
  return (
    <dialog
      ref={ref}
      className="modal deletePrompt"
      aria-labelledby="deleteTaskTitle"
      aria-describedby="deleteTaskDesc"
      onCancel={(e) => {
        e.stopPropagation()
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close()
        }
      }}
    >
      <div className="dialogBody">
        <h2 id="deleteTaskTitle">删除这项任务？</h2>
        {t && !p?.archived ? (
          <div id="deleteTaskDesc">
            <strong>{t.title}</strong>
            <small>
              {[sourceName(w, t.source), stageName(p, t.stageId), t.due]
                .filter(Boolean)
                .join(' · ')}
            </small>
            {t.repeat && (
              <p>同时取消这条任务后续的重复安排。已经完成的记录会保留。</p>
            )}
            {w.tasks.some((x) => x.dependsOn?.includes(id)) && (
              <p className="red">
                将同时移除{' '}
                {w.tasks.filter((x) => x.dependsOn?.includes(id)).length}{' '}
                项对本任务的依赖。没有其他前置任务时会自动解除依赖等待。
              </p>
            )}
            {focused && <p>本轮专注会结束，已投入的时间会保留。</p>}
            {linked && <p>关联笔记会保留在原项目中。</p>}
            {t.milestoneId && <p>关联的验收节点会保留。</p>}
          </div>
        ) : (
          <p id="deleteTaskDesc">
            {t ? '请先恢复已归档的项目。' : '任务已不存在。'}
          </p>
        )}
        <div className="actions">
          <button type="button" onClick={close}>
            取消
          </button>
          {t && !p?.archived && (
            <button type="button" className="danger" onClick={confirm}>
              确认删除
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}
