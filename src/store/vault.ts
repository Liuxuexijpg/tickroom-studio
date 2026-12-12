import { create } from 'zustand'
import type { VaultIndex } from '../domain/obsidian'

// Keep the directory listing in memory only, outside the persisted workspace.
export const useVaultIndex = create<{ index: VaultIndex | null }>(() => ({
  index: null,
}))
export const setVaultIndex = (index: VaultIndex | null) =>
  useVaultIndex.setState({ index })
