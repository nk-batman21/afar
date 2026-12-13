// Afar's session state contract: every value a pane or the status line draws from.

/** Why a pairing ticket ended without a phone. */
export type PairFailure = 'expired' | 'cancelled' | 'relay-unreachable' | 'relay-busy' | 'relay-key' | 'room-limit' | 'ticket-cap'

/** What the Pair pane shows, one step of the pairing ticket at a time. */
export type PairView =
  | { step: 'idle' }
  | { step: 'starting' }
  | {
      step: 'scan'
      url: string
      expiresAt: number
      computer: string
      fingerprint: string
    }
  | {
      step: 'code'
      phone: string
      expiresAt: number
      triesLeft: number
      isWrong: boolean
    }
  | { step: 'done'; phone: string }
  | { step: 'failed'; reason: PairFailure }

/** A phone this computer approved. Keys live in the identity store, not here. */
/** `isByLink`: paired by opening a pairing link (docs/server.md), with no code typed on the computer. */
export type PairedPhone = { deviceId: string; label: string; addedAt: number; lastSeen?: number; isConnected?: true; isByLink?: true }

/** The pane's tabs: pairing a phone, the phones already paired, the setup rows, and the Claude Code accounts. */
export type PaneTab = 'pair' | 'devices' | 'setup' | 'accounts'

/**
 * The relay row of the pane's Setup block: the shared relay, the person's
 * own, or one an environment variable set, with how full its day is, while
 * `/afar relay`'s question is open, the step under way while Afar sets up a
 * relay, and what its last answer did.
 */
/** A helper AFAR_CORE_BIN names whose path is not accepted yet: the pane's row asks with Use it and No (browser/helper-trust.ts). */
export type HelperAsk = { path?: string; sha256?: string; changed?: boolean }

export type RelayView = {
  kind: 'shared' | 'own' | 'home' | 'env' | 'development'
  host: string
  level: 'ok' | 'busy' | 'full'
  hasKey?: boolean
  isAsking?: boolean
  progress?: string
  /** The page the step under way needs the person to open (signing in to Tailscale), drawn as a link and a QR code. */
  link?: string
  /** The setup's steps as a checklist, with the one under way, while a setup that has them runs. */
  steps?: SetupSteps
  /** A question the setup asks on the row instead of Claude Code's dialog (own-relay/pane.ts, setUpRelay's `isInPane`). */
  question?: RelayQuestion
  note?: string
  isError?: boolean
}

/**
 * A setup's question on the Relay row: its words, its answers as buttons, and
 * `isTyped` when it takes an address typed in the row's field. `id` tells one
 * question from the next.
 */
export type RelayQuestion = { id: number; text: string; options: readonly string[]; isTyped?: boolean }

/**
 * A relay setup's steps (own-relay/steps.ts): their names in order, the one
 * under way, whether it waits on the person (a page to open) or on the
 * network, and for a network wait the seconds it has taken so far.
 */
export type SetupSteps = {
  names: readonly string[]
  at: number
  isYours?: boolean
  waitedS?: number
}

/**
 * The Pair tab's first question, before the first QR, while no phone was ever
 * paired and no relay chosen (own-relay/first.ts): how the phone reaches this
 * computer. `ways` are own-relay/flow.ts's CHOICES in order; then a server's
 * address typed, the picked way set up (its steps on the Relay row), or what
 * stopped it. `none` once the QR takes over.
 */
export type FirstView =
  | { step: 'none' }
  | { step: 'choose' | 'address'; ways: string[] }
  | { step: 'working'; ways: string[]; way: string }
  /** A way that runs a program an environment variable names: `text` says which, and a press in the pane goes ahead. */
  | { step: 'confirm'; ways: string[]; way: string; text: string }
  | { step: 'failed'; ways: string[]; way: string; text: string }

/**
 * The Pair tab's privacy rows: whether Claude Code's Remote Control can also
 * show this computer's sessions on the person's Claude account
 * (src/privacy/remote-control.ts), a session over SSH outside tmux or screen,
 * a turn-off waiting on its question, and what the last one did.
 */
export type PrivacyView = {
  remote: 'off' | 'org-off' | 'unavailable' | 'every' | 'allowed' | 'unknown'
  isSshWithoutTmux: boolean
  isAsking?: boolean
  note?: string
  isError?: boolean
}

/** A revoke waiting for the person's yes: one phone, or all of them. */
export type RevokeAsk = { kind: 'none' } | { kind: 'one'; deviceId: string; label: string } | { kind: 'all'; count: number }

/** The line the Devices tab shows after a revoke. */
export type DevicesNote = { kind: 'none' } | { kind: 'revoked'; text: string; isRelayLate: boolean }

/**
 * The Devices tab's row for keeping this computer reachable (`/afar keep-on`):
 * whether the login item is on, whether a host runs now, and a turn-on waiting
 * for the person's yes or under way.
 */
export type KeepView = { step: 'idle' | 'asking' | 'working'; isOn: boolean; isRunning: boolean; note?: string; isError?: boolean }

/** A Claude Code profile as the Accounts tab shows it: email and organization as Claude Code recorded them. */
export type AccountRow = {
  id: string
  label: string
  email?: string
  organization?: string
  /** Where its folder is, shortened: `~/.claude-profiles/personal`. */
  folder: string
  isDefault: boolean
  isCurrent: boolean
}

/** A conversation another profile holds, as `/afar sessions` lists it. */
export type OtherSession = {
  sessionId: string
  accountId: string
  account: string
  /** Set when that account belongs to an organization: bringing it over asks first and names it. */
  organization?: string
  isOrganization: boolean
  title: string
  /** The project folder, shortened; empty when the transcript does not say. */
  folder: string
  /** The same folder in full, where Restart here opens it. */
  cwd?: string
  usedAt: number
}

/**
 * The Accounts tab, one step at a time: the list, naming a new account,
 * forgetting one, the sessions of other accounts, the one picked, the
 * organization question, the work under way, and the offer to restart.
 */
export type AccountsView =
  | { step: 'list'; note?: string; isError?: boolean }
  | { step: 'naming'; note?: string }
  | { step: 'forget'; accountId: string; label: string; folder: string }
  | { step: 'sessions'; isLoading: boolean; note?: string; isError?: boolean }
  | { step: 'picked'; session: OtherSession }
  | { step: 'confirm'; session: OtherSession; mode: 'copy' | 'move' }
  | { step: 'working'; text: string }
  | { step: 'restart'; session: OtherSession; note: string; fork: boolean; isOpened?: boolean; isError?: boolean }

/** The Pair tab's Copy link for the QR on screen (`url`): copied, or shown to select where the surface could not copy. */
export type PairCopy = { url: string; isCopied: boolean }

/**
 * A command a session left running in the background (a Bash or PowerShell call with `run_in_background`, one
 * moved there, a Monitor), as the mirror lists it to the phones (src/mirror/background.ts).
 */
export type BackgroundTask = {
  taskId: string
  toolUseId: string
  label: string
  kind: 'command' | 'monitor'
  startedAt: number
  endedAt?: number
  status: 'running' | 'done' | 'failed' | 'stopped'
  /** Log path supplied alongside this task's ID by the engine in a structured command result. */
  engineOutputFile?: string
}

/**
 * One session's background commands, kept for this process: a reload of the mod starts its modules empty while
 * the commands run on, and nothing in the engine lists them again (src/mirror/recover.ts).
 */
export type KeptBackground = { sessionId: string; tasks: BackgroundTask[] }

declare module 'claude-code' {
  interface PluginState {
    afar: {
      pair: Shaped<PairView>
      pairCopy: Shaped<PairCopy>
      phones: Shaped<PairedPhone[]>
      clock: number
      tab: PaneTab
      ask: Shaped<RevokeAsk>
      note: Shaped<DevicesNote>
      keep: Shaped<KeepView>
      accounts: Shaped<AccountRow[]>
      others: Shaped<OtherSession[]>
      accountsView: Shaped<AccountsView>
      relay: Shaped<RelayView>
      first: Shaped<FirstView>
      privacy: Shaped<PrivacyView>
      /** The programs this process looked at the relay on this computer for (own-relay/upgrade.ts); `true` from an older Afar. */
      relayChecked: string | boolean
      helperAsk: Shaped<HelperAsk>
      /** The session's background commands as the mirror last knew them (src/mirror/background.ts), for after a reload. */
      background: Shaped<KeptBackground>
      /** The plugin folder's build this session last reloaded for (src/update/reload.ts), so it asks once per build. */
      reloadedFor: string
    }
  }
}
