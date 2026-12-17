import type { EngineInterface } from 'claude-code'

import { installedRoot } from './update/install'

// Which Afar code this process runs, and which the plugin folder holds now.
// A session keeps the code it loaded until /reload-plugins, so after an
// update older sessions run beside newer ones. scripts/build.mjs replaces the
// placeholder below with a hash of hooks/register.js and writes the same id
// to hooks/build-id.txt: the folder's id is the code every new session loads,
// so a process whose id differs runs old code, whatever the order of builds.
// Claude Code's plugin cache keeps each version in a folder of its own, and the
// one that counts is the installed version's, not the one this process came from.

/** This process's code; the placeholder where the source runs unbuilt (tests). */
export const BUILD_ID: string = '__AFAR_BUILD_ID__'
export const BUILD_FILE = 'build-id.txt'
const BUILD_SHAPE = /^[0-9a-f]{12}$/
/** How long one look at the folder's id holds: an update is seen within this. */
const LOOK_MS = 30_000

/** The folder's id as last looked at, by plugin folder. */
const looked = new Map<string, { at: number; build: string | undefined }>()

async function buildIn($: EngineInterface, root: string): Promise<string | undefined> {
  const separator = root.includes('\\') ? '\\' : '/'
  const text = await $.fs.read(root + separator + 'hooks' + separator + BUILD_FILE).catch(() => undefined)
  return typeof text === 'string' && BUILD_SHAPE.test(text.trim()) ? text.trim() : undefined
}

/** The build new sessions load: what the plugin folder holds now, the installed version's in the plugin cache; undefined when it cannot be read. */
export async function installedBuild($: EngineInterface): Promise<string | undefined> {
  let root: string
  try { root = $.plugin.root } catch { return undefined }
  if (typeof root !== 'string' || !root) return undefined
  const last = looked.get(root)
  if (last && Date.now() - last.at < LOOK_MS) return last.build
  const installed = await installedRoot($, root).catch(() => undefined)
  const build = (installed !== undefined && installed !== root ? await buildIn($, installed) : undefined) ?? await buildIn($, root)
  looked.set(root, { at: Date.now(), build })
  return build
}

/** Whether `build` is older code than the folder holds; false while the folder cannot say. */
export async function isOldCode($: EngineInterface, build: string | undefined = BUILD_ID): Promise<boolean> {
  const installed = await installedBuild($)
  return installed !== undefined && build !== installed
}
