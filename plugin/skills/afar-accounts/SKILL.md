---
name: afar-accounts
description: Switch the Claude Code account (claude.ai sign-in) a session runs on, or carry a conversation to another account, with Afar. Use when the person wants to add, remove or switch to another Claude Code account ('use my work account', 'open this project under my personal account'), see sessions from their other accounts, continue, copy or move a conversation to another account, or asks about /afar account or /afar sessions. Also 'đổi tài khoản Claude', 'chuyển phiên sang tài khoản khác'. Not for GitHub, cloud or other non-Claude accounts.
user-invocable: false
---

# Claude Code accounts, through Afar

Afar keeps several Claude Code accounts on one computer, each in its own profile folder, and opens sessions under any of them. You cannot run `/afar` commands (the Skill tool refuses them) or sign in for the person: tell them what to type. Afar's own setup (phones, keep-on, Chrome) has tools you call yourself, `afar_status` first when they ask whether Afar works; switching accounts stays with the commands below.

## Commands the person types

- `/afar account`: the Accounts tab of the Afar pane, one row per account with its label, email and organization, the current one marked.
- `/afar account add <label>` (for example `Personal`): adds an account and opens a terminal with its new profile, where they sign in with `/login`.
- `/afar account <label>`: opens a new terminal in this project folder under that account. This session keeps running until they end it. The new session's status line reads `afar · <label>`.
- `/afar account remove <label>`: Afar forgets the account and leaves its folder on disk. The default and the current account cannot be removed.

## The Accounts page

A session takes its account when it starts, so accounts are best managed outside it: `/afar dashboard` (or the `afar_dashboard` tool) opens Afar's dashboard in the default browser on this computer, and its Accounts page has a card per sign-in. Claude Desktop's card is read only: Desktop switches accounts in Desktop itself. Each terminal profile's card shows its email, organization and live sessions, with Add account (Afar makes the folder and opens a terminal where the person signs in with `/login`; the card waits until Claude Code records it) and Remove (Afar forgets it, the folder stays). New sessions use picks the account new terminal sessions from a phone start on. Move sessions takes live and recent closed sessions, Desktop's too, filtered by project, and carries each to the picked account, resumed in a new terminal, three at a time; the original transcript always stays, and a live one ends only after its copy runs and only when they tick Stop the old session after it moves.

## Bringing a conversation over

1. In a session under the account that should carry on, they type `/afar sessions`. The pane lists conversations from the other accounts: title, folder, account, last activity.
2. They pick one, then Copy (the original stays) or Move (the original is removed once the copy is verified, and a backup is kept). Moving out of an organization's account asks first.
3. Restart here resumes that conversation in a new terminal under the current account.

On the phone, Continue on another account in the session sheet does the same.

## Limits

Never suggest switching accounts to get past a usage limit. When a limit is reached, Afar shows the reset time and Continue after reset; point to that.
