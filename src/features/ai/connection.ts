import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { chatUrl, defaults, type Connection, type Provider } from './client'

interface ModelSettings {
  selected: Provider | null
  profiles: Record<Provider, Connection>
  keys: Partial<Record<Provider, string>>
  save: (profile: Connection, key: string) => void
  disable: () => void
}
export const useModels = create<ModelSettings>()(
  persist(
    (set) => ({
      selected: null,
      profiles: defaults,
      keys: {},
      save: (profile, key) => {
        chatUrl(profile)
        set((s) => ({
          selected: profile.provider,
          profiles: { ...s.profiles, [profile.provider]: profile },
          keys: { ...s.keys, [profile.provider]: key.trim() },
        }))
      },
      disable: () => set({ selected: null, keys: {} }),
    }),
    {
      name: 'tickroom.ai.settings.v1',
      partialize: ({ selected, profiles }) => ({ selected, profiles }),
    },
  ),
)
export function useConnection() {
  const { selected, profiles, keys } = useModels()
  const config = selected ? profiles[selected] : undefined
  const key = selected ? keys[selected] || '' : ''
  return {
    config,
    key,
    ready: !!config?.model && (selected !== 'deepseek' || !!key),
    label: config
      ? (selected === 'deepseek' ? 'DeepSeek' : '兼容接口') +
        ' · ' +
        config.model
      : 'AI 未配置',
  }
}
