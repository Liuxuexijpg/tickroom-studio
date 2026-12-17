import { enterExample, useWorkspace } from '../../store/workspace'
import { Icon } from '../../components/Icon'

export function ExampleEntry() {
  const preview = useWorkspace((s) => !!s.preview)
  if (preview) return null
  return (
    <button
      className="exampleEntry"
      onClick={enterExample}
      title="体验从投标到质保的完整项目，修改仅本次有效"
    >
      <Icon name="layers" />
      联调示例
    </button>
  )
}
