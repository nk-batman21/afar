// Claude Code says the session waits on the person (`session.state`), and what
// for. Permission prompts, Claude's questions and plans reach phones as cards of
// their own (mirror/approvals.ts). Every other wait (a tool server's form, a
// sandboxed command's network question, an agent's request, a dialog left open)
// showed "Needs you" with nothing inside and no notification. One still open
// after a moment with no card gets a card that says what it is and that the
// computer answers it.

/** How long a wait is left to the card that belongs to it. */
export const WAIT_MS = 3_000
/** A dialog the person opened at the computer (`/model`) is theirs a while longer, and is no reason to notify. */
export const DIALOG_WAIT_MS = 15_000

/**
 * A permission with no request of its own reaching the mod: mostly auto mode still judging a call, which Claude Code
 * also calls a permission prompt, though nobody can answer it and it settles by itself. The slowest seen took 20 s.
 */
export const PERMISSION_WAIT_MS = 25_000

/** `$.clock.after`, as a hook hands it on. */
export type After = (ms: number, run: () => void) => { cancel(): void }
export type EngineState = { status: string; waitingFor?: string | undefined }
/** A tool server's request for input, as Claude Code's Elicitation hook has it. */
export type Elicited = { server: string; message: string; url?: string | undefined }
/** `isCall`: a tool call waits, which ending the turn takes back, so a phone may do that much. */
export type Shown = { text: string; isQuiet: boolean; isCall?: true }

/** What waits for a call of the main conversation. */
const CALLS = new Set(['permission prompt', 'sandbox request'])
/** Under the call on its card: what the one button there does. */
export const STOP_HERE = 'Cancelling it here stops this turn. You can then tell Claude to go on another way.'

const WORDS: Record<string, string> = {
  'permission prompt': 'Claude Code asks for a permission.',
  'input needed': 'Claude Code needs an answer.',
  'dialog open': 'A dialog is open in Claude Code. Messages from here wait until it closes.',
  'goal proposal': 'Claude proposes a goal and waits for an answer.',
  'sandbox request': 'A sandboxed command asks for network access.',
  'worker request': 'An agent of this session asks for a permission.',
}

export function waitText(waitingFor: string | undefined, elicited: Elicited | undefined): string {
  if (waitingFor === 'input needed' && elicited) {
    return `${elicited.server} asks: ${elicited.message.trim()}${elicited.url ? '\n' + elicited.url : ''}`
  }
  return WORDS[waitingFor ?? ''] ?? 'Claude Code waits for you.'
}

/**
 * Follows the engine's word on the session. `isCovered`: a card, or one of the
 * mod's own dialogs, already stands for the wait. `show` puts one up until
 * `ended` settles.
 */
export function engineWaits(after: After, isCovered: () => boolean,
  show: (shown: Shown, ended: Promise<void>) => void) {
  let current: { waitingFor: string | undefined; end(): void } | undefined
  let elicited: Elicited | undefined

  function begin(waitingFor: string | undefined) {
    let timer: { cancel(): void } | undefined
    let isOver = false
    let settle!: () => void
    const ended = new Promise<void>(resolve => { settle = resolve })
    const isDialog = waitingFor === 'dialog open'
    const due = isDialog ? DIALOG_WAIT_MS : waitingFor === 'permission prompt' ? PERMISSION_WAIT_MS : WAIT_MS
    const look = (ms: number) => {
      timer = after(ms, () => {
        if (isOver) return
        // Its own card is up, or went a moment ago: a whole wait more without one.
        if (isCovered()) { look(due); return }
        show({ text: waitText(waitingFor, elicited), isQuiet: isDialog,
          ...(CALLS.has(waitingFor ?? '') && { isCall: true as const }) }, ended)
      })
    }
    look(due)
    current = { waitingFor, end() { isOver = true; timer?.cancel(); settle() } }
  }

  return {
    heard(state: EngineState | undefined) {
      const isWaiting = state?.status === 'waiting'
      if (isWaiting && current?.waitingFor === state.waitingFor) return
      current?.end()
      current = undefined
      if (isWaiting) begin(state.waitingFor)
      else elicited = undefined
    },
    /** A tool server asked for input: its words go on the card of the wait that follows. */
    elicited(asked: Elicited) { elicited = asked },
    close() {
      current?.end()
      current = undefined
    },
  }
}
