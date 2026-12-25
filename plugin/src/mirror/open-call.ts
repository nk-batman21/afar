import type { EngineInterface } from 'claude-code'
import { recentRows } from '../compat/session'
import { toolStep } from '../views/tool'

/** The newest rows looked at: a call that waits is in the last answer, and its neighbours' results may follow it. */
const ROWS = 12
const CALL_CHARS = 400

/** The main conversation's call still without a result, in words ("Run npm test"), or undefined when none is found. */
export async function openCall($: EngineInterface): Promise<string | undefined> {
  const rows = await recentRows($, ROWS).catch(() => [])
  const call = rows.flatMap(row => row.toolUses).find(use => use.result === undefined && use.text === undefined)
  if (!call) return undefined
  const { text } = toolStep('', '', call.tool, 'running', call.input)
  return text.length > CALL_CHARS ? text.slice(0, CALL_CHARS - 1) + '…' : text
}
