import { useLayoutEffect, useRef, type ComponentProps } from 'react'

type Props = Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'rows'> & {
  value: string
  change: (value: string) => void
  limit: number
}

// Keep one logical title but let the field wrap, including pasted links and IDs.
export function TitleInput({ value, change, limit, ...props }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const field = ref.current!
    let width = 0
    const resize = () => {
      if (!field.clientWidth) return
      width = field.clientWidth
      const container = field.closest('.dialogBody')
      const top = container?.scrollTop
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 2 + 'px'
      if (container && top !== undefined) container.scrollTop = top
    }
    resize()
    // A native dialog starts out hidden. Recheck after showModal and rotation.
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== width) resize()
    })
    observer.observe(field)
    field.setCustomValidity(
      value.trim().length > limit
        ? '名称最多 ' + limit + ' 字，请缩短或将细节移到说明。'
        : value && !value.trim()
          ? '请填写名称。'
          : '',
    )
    return () => observer.disconnect()
  }, [value, limit])
  return (
    <textarea
      {...props}
      ref={ref}
      rows={1}
      className="titleInput"
      value={value}
      onChange={(e) => change(e.target.value.replace(/[\r\n]+/g, ' '))}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.currentTarget.form?.requestSubmit()
        }
      }}
    />
  )
}
