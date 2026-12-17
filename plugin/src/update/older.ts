import type { EngineInterface } from 'claude-code'

import { BUILD_FILE, BUILD_ID, installedBuild } from '../build'
import { cacheParts, versionsFolder } from './install'
import { isNewer, isVersion } from './release'

// Up to this version a session compared its code with its own version's folder
// in the plugin cache, so after an update from GitHub it still took itself for
// current: it and the sessions on the new version took the phones' hub from
// each other every few seconds (bridge/hub.ts). Code already running cannot be
// changed, but it reads that folder's build id again every 30 seconds. So a
// session on the installed version writes its own id there: the older sessions
// leave the hub alone and reload once idle (reload.ts).
export const LAST_ALONE = '0.1.6'

/** Tells sessions still on a version up to LAST_ALONE that a newer one is installed; how many versions it told. */
export async function tellOlderVersions($: EngineInterface, build: string = BUILD_ID): Promise<number> {
  const root = $.plugin.root
  const parts = cacheParts(root)
  // Only the installed version speaks: an older session that starts late tells nobody.
  if (!parts || (await installedBuild($)) !== build) return 0
  const folder = versionsFolder(parts)
  let told = 0
  for (const entry of await $.fs.list(folder)) {
    if (entry.kind !== 'dir' || !isVersion(entry.name) || isNewer(entry.name, LAST_ALONE)) continue
    const own = folder + parts.separator + entry.name
    const file = [own, 'hooks', BUILD_FILE].join(parts.separator)
    const held = await $.fs.read(file).catch(() => undefined)
    // No id there: a version from before builds were compared.
    if (own === root || held === undefined || held.trim() === build) continue
    if (await $.fs.write(file, build + '\n').then(() => true, () => false)) told++
  }
  return told
}
