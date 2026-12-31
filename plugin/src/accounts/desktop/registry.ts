import type { EngineInterface } from 'claude-code'
import { asideName, DATA_MARKS, foldersBeside, labelOfFolder, slugOf, type DesktopPaths } from './folders'

// Claude Desktop's accounts as Afar knows them (docs/accounts.md, "Claude
// Desktop"): the one Desktop runs on now and each one set aside, by the folder
// its data is kept in while another account uses Desktop. A Desktop session
// says which account it runs on (`$.session.identity()`, and the email Desktop
// gives it), so each account is learnt the first time a session runs on it:
// one Afar added, one found set aside next to Desktop's folder (by the person,
// or by an earlier switch), or the one Desktop was already on.

export type DesktopAccount = {
  id: string
  label: string
  /** The folder, by its path from Desktop's parent, its data is kept in while another account uses Desktop. */
  folder: string
  /** The Claude account, once a session ran on it. */
  accountId?: string
  email?: string
}

type Saved = {
  v: 1
  accounts: DesktopAccount[]
  /** Folders the person removed from Afar's list: never listed again. */
  ignored: string[]
  /** Add account, waiting for its first session: the label the new sign-in gets. */
  adding?: { label: string; folder: string; at: number }
  /** A switch to this account, waiting for its first session. */
  expected?: { id: string; at: number }
  /** The last switch opened Desktop on another account than it asked for: that account's email, until the next switch. */
  unexpected?: string
}

export const DESKTOP_KEY = 'accounts.desktop'
/** How long an add or a switch waits for its first session before Afar stops expecting it. */
const WAIT_MS = 24 * 60 * 60_000
const LABEL_MOST = 32

export type DesktopIdentity = { accountId?: string; email?: string }

/** The account this Desktop session runs on: the engine's word, and the email Desktop hands its sessions. */
export async function desktopIdentity($: EngineInterface): Promise<DesktopIdentity> {
  let accountId: string | undefined
  try {
    const said = await ($.session as unknown as { identity(): Promise<{ accountId?: string; deny?: string }> }).identity()
    if (!said.deny && typeof said.accountId === 'string') accountId = said.accountId
  } catch { /* A build before $.session.identity(). */ }
  const [envAccount, email] = await Promise.all([
    $.env.get('CLAUDE_CODE_ACCOUNT_UUID').catch(() => undefined), $.env.get('CLAUDE_CODE_USER_EMAIL').catch(() => undefined),
  ])
  return { ...((accountId || envAccount) && { accountId: accountId || envAccount }), ...(email && { email }) }
}

function savedOf(value: unknown): Saved {
  const saved = value as Partial<Saved> | undefined
  if (!saved || saved.v !== 1 || !Array.isArray(saved.accounts)) return { v: 1, accounts: [], ignored: [] }
  return {
    v: 1,
    accounts: saved.accounts.filter(a => a && typeof a.id === 'string' && typeof a.label === 'string' && typeof a.folder === 'string'),
    ignored: Array.isArray(saved.ignored) ? saved.ignored.filter(f => typeof f === 'string') : [],
    ...(saved.adding && typeof saved.adding.label === 'string' && { adding: saved.adding }),
    ...(saved.expected && typeof saved.expected.id === 'string' && { expected: saved.expected }),
    ...(typeof saved.unexpected === 'string' && { unexpected: saved.unexpected }),
  }
}

async function load($: EngineInterface): Promise<Saved> {
  return savedOf(await $.store.get(DESKTOP_KEY).catch(() => undefined))
}

async function save($: EngineInterface, saved: Saved): Promise<void> {
  await $.store.set(DESKTOP_KEY, saved)
}

const newId = () => crypto.randomUUID().slice(0, 8)

export type DesktopList = {
  accounts: DesktopAccount[]
  /** The account Desktop runs on now, when Afar knows it. */
  currentId?: string
  /** Desktop opened on another account than the switch asked for: its email. */
  unexpected?: string
}

/**
 * The accounts, brought up to date: folders found beside Desktop's are listed
 * (unless removed), and the account this session runs on is learnt: the one
 * an add or a switch waited for, else one listed with the same account, else
 * a new entry under its email.
 */
/**
 * When this module, so this session's Afar, was loaded: an add or a switch
 * asked before it is this session's to learn; one asked after came from this
 * session itself, which still runs on the account it is leaving.
 */
const loadedAt = Date.now()

export async function desktopAccounts($: EngineInterface, paths: DesktopPaths, now = Date.now(), loaded = loadedAt): Promise<DesktopList> {
  const [saved, beside, identity] = await Promise.all([load($), foldersBeside($, paths), desktopIdentity($)])
  const before = JSON.stringify(saved)
  const known = new Set(saved.accounts.map(a => a.folder))
  for (const folder of beside) {
    if (known.has(folder) || saved.ignored.includes(folder)) continue
    saved.accounts.push({ id: newId(), label: labelOfFolder(paths, folder), folder })
  }
  if (saved.adding && now - saved.adding.at > WAIT_MS) delete saved.adding
  if (saved.expected && now - saved.expected.at > WAIT_MS) delete saved.expected
  let current: DesktopAccount | undefined
  if (identity.accountId) {
    const { accountId, email } = identity
    const adding = saved.adding && saved.adding.at < loaded ? saved.adding : undefined
    const asked = saved.expected && saved.expected.at < loaded ? saved.expected : undefined
    current = saved.accounts.find(a => a.accountId === accountId)
    const expected = asked && saved.accounts.find(a => a.id === asked.id)
    if (expected && !current && !expected.accountId) current = expected
    else if (expected && current?.id !== expected.id) saved.unexpected = email ?? accountId
    else if (expected) delete saved.unexpected
    if (!current && adding) {
      current = { id: newId(), label: adding.label, folder: adding.folder }
      saved.accounts.push(current)
    }
    if (!current) {
      const label = (email?.split('@')[0] ?? 'Claude Desktop').slice(0, LABEL_MOST)
      const taken = saved.accounts.map(a => a.folder)
      let folder = asideName(paths, slugOf(label), taken)
      for (let n = 2; taken.includes(folder); n++) folder = asideName(paths, slugOf(label) + '-' + n, taken)
      current = { id: newId(), label, folder }
      saved.accounts.push(current)
    }
    current.accountId = accountId
    if (email) current.email = email
    if (adding) delete saved.adding
    if (asked) delete saved.expected
  }
  if (JSON.stringify(saved) !== before) await save($, saved).catch(() => {})
  return { accounts: saved.accounts, ...(current && { currentId: current.id }), ...(saved.unexpected && { unexpected: saved.unexpected }) }
}

/** Afar stops listing the account: its folder stays where it is, and is never listed again. */
export async function forgetDesktopAccount($: EngineInterface, id: string): Promise<DesktopAccount | undefined> {
  const saved = await load($)
  const account = saved.accounts.find(a => a.id === id)
  if (!account) return undefined
  saved.accounts = saved.accounts.filter(a => a.id !== id)
  if (!saved.ignored.includes(account.folder)) saved.ignored.push(account.folder)
  await save($, saved)
  return account
}

/** Before a switch: which account the next session should run on, and the folder the current one is set aside in. */
export async function expectSwitch($: EngineInterface, targetId: string, currentId: string, currentFolder: string,
  now = Date.now()): Promise<void> {
  const saved = await load($)
  const current = saved.accounts.find(a => a.id === currentId)
  if (current) current.folder = currentFolder
  saved.expected = { id: targetId, at: now }
  delete saved.adding
  delete saved.unexpected
  await save($, saved)
}

/** Before Add account: the label the next new sign-in gets, and the folder it will be set aside in. */
export async function expectNew($: EngineInterface, label: string, folder: string, currentId: string, currentFolder: string,
  now = Date.now()): Promise<void> {
  const saved = await load($)
  const current = saved.accounts.find(a => a.id === currentId)
  if (current) current.folder = currentFolder
  saved.adding = { label, folder, at: now }
  delete saved.expected
  delete saved.unexpected
  await save($, saved)
}

/** Whether `folder` in Desktop's parent looks like Desktop data: the check before anything moves. */
export async function holdsDesktopData($: EngineInterface, paths: DesktopPaths, folder: string): Promise<boolean> {
  const marks = await Promise.all(DATA_MARKS.map(mark => $.fs.exists(folder + paths.separator + mark).catch(() => false)))
  return marks.every(Boolean)
}

export const DESKTOP_LABEL_MOST = LABEL_MOST
