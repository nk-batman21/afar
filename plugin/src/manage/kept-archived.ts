import type { EngineInterface } from 'claude-code'

// The sessions archived through Afar (manage/archived.ts), as the lists that
// leave them out read them.

export const KEPT_KEY = 'manage.archived'
export type Kept = Record<string, string>
export const asKept = (value: unknown): Kept => value && typeof value === 'object' && !Array.isArray(value) ? value as Kept : {}

/** The sessions Afar archived: Claude Code's id to Desktop's ('' where Desktop's was not known). */
export async function keptArchived($: EngineInterface): Promise<Kept> {
  const kept = await $.store.get(KEPT_KEY).catch(() => undefined)
  return asKept(kept)
}
