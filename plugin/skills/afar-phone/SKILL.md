---
name: afar-phone
description: Use Claude Code from a phone with Afar, and set Afar up for the person with its tools (mcp__afar__afar_*). Use when the person wants to control, watch or answer Claude Code from their phone, pair or connect a phone ('pair my phone'), approve tool calls or answer questions from it, get notified on it, leave the computer and keep working ('I am going home, keep this running', 'keep my computer reachable while I am away', 'let me check on this from my phone', 'can I approve from my phone'), keep the computer reachable with every window closed, check whether Afar works or which phones are paired or connected ('is Afar working?'), hide a session from phones, or asks about /afar, /afar status, /afar doctor or /afar keep-on. Also 'điều khiển từ điện thoại', 'ghép điện thoại', 'dùng Claude Code trên điện thoại', 'tôi về nhà, cứ để nó chạy', 'desde mi móvil', '用手机控制', 'スマホから操作'.
user-invocable: false
---

# Claude Code from a phone, through Afar

Afar mirrors the Claude Code sessions on this computer to the phones the person paired, end-to-end encrypted. Both ends connect out to a relay: no VPN, open port or phone login.

## Doing it with the tools

Afar gives you tools for each setup step. If they are deferred, load them in one ToolSearch call: `select:mcp__afar__afar_status,mcp__afar__afar_doctor,mcp__afar__afar_pair_phone,mcp__afar__afar_keep_on,mcp__afar__afar_keep_off`.

- "Is Afar working?", "is my phone connected?": call `afar_status`. It lists the paired phones and which are connected, keep-on, the relay, Chrome, and what is not set up yet with the next step. It changes nothing.
- "Afar is broken", "my phone gets no notifications", a check-up or a bug report: call `afar_doctor` (the person types `/afar doctor`). One line per part, OK or what is wrong with the exact fix: the Claude Code version, the relay (pinged once) and its load, the clock, the helper, WebSocket or polling, the direct link, the phones and when each was last seen, their notifications, keep-on, Chrome, accounts, Remote Control, and an SSH session outside tmux. It holds no secrets, so the person can paste it into an issue. It changes nothing. Tell them each line marked to fix, in their words; Remote Control is turned off only by the person, from the Afar pane.
- "Pair my phone": call `afar_pair_phone`. It opens the Afar pane on the Pair tab with a QR code. On a computer that never paired a phone, the pane first asks the person how the phone should reach this computer (the relay): the recommended way is one press (the relay on this computer where it can work here, else the quick start on Afar's shared relay), and they can switch later with no new scan. That choice is theirs; do not make it for them. You cannot pair a phone yourself: the person scans the QR and types the 6-digit code the phone shows. Never ask them for that code. Call `afar_status` afterwards to check.
- "Keep my computer reachable while I'm away": call `afar_keep_on`. It asks the person on this computer before it adds anything, and a phone cannot answer that question. `afar_keep_off` undoes it, also after asking.
- "Open the Afar dashboard" or "a page to manage Afar": call `afar_dashboard` (or tell them to type `/afar dashboard`). It opens a local page in their default browser on this computer with the phones, the relay, the accounts, the sessions, Chrome and a short log; each change asks them in the page first. The result is only "opened": you never get its link. `/afar dashboard stop` stops it, and it stops by itself when the page closes or after 15 idle minutes.
- A tool that answers that nobody can answer here (`claude -p`, an SDK app) names the command to type instead: tell the person.
- No `mcp__afar__afar_*` tools at all (Claude Code before 2.1.328, or tools turned off): use the commands below. You cannot type `/afar` commands for the person (the Skill tool refuses them): tell them exactly what to type and what to expect.

## Pairing by hand

1. They type `/afar` in this session. The first time, the Afar pane asks how the phone should reach this computer: Enter takes the recommended way (the relay on this computer where it can work, else the quick start on Afar's shared relay), or they pick another. Then it shows a QR code on that relay.
2. They scan it with the phone camera, or open the Afar app on the phone and tap Scan code.
3. The phone shows a 6-digit code; they type it in the pane (where the pane has no field, `/afar code <digits>`).
4. Done. A phone pairs once per computer and stays paired across restarts and updates. On a relay of their own the QR opens Afar on the relay's own address (the pane says "The app now loads from your own address"); on an iPhone, Afar goes on the Home Screen from that address. With a phone already paired, `/afar` lists the phones and when each was last seen.

## What the phone can do

- Allow or deny tool calls, answer Claude's questions, approve plans. Whichever answers first, phone or computer, decides.
- Send prompts and photos, start a session in a folder, resume a recent one, switch the model, effort and fast mode.
- Watch replies and tool steps live, with notifications when Claude needs them or finishes.
- It never widens what Claude may do. It can switch a session to Plan mode where Claude Code allows it (terminal sessions); the other permission modes, permission rules, settings, plugins and MCP servers stay on the computer. On an error or a lost link, Claude Code's own prompt stays on the computer.

## Leaving the computer running

When they are leaving ("I am going home, keep this running"), give them this checklist:

1. Pair the phone first if none is paired (`afar_status` or `/afar status` says; `afar_pair_phone` shows the QR).
2. Keep-on (`afar_keep_on`, or `/afar keep-on`) adds a login item for their user (no admin rights) that starts a background Claude Code, so the phone reaches the computer and can open new sessions with every window closed. It asks before changing anything; `afar_keep_off` or `/afar keep-off` removes it.
3. Keep the computer awake and plugged in. Afar does not stop sleep, and a sleeping computer cannot be reached. Windows: Settings, System, Power, sleep when plugged in set to Never. macOS: System Settings, Energy (Battery, Options on a laptop), Prevent automatic sleeping.
4. Ask now for what only the Claude desktop app can allow. Where the work left needs computer use, call `request_access` once, before they go, with every app it needs: the grant holds for the session, and nobody can allow it from a phone. The same goes for a site in the app's own browser and for a folder outside the project. A phone shows such a question and can refuse it, or say not to wait on any until their next message; then do everything else, and end with what is left for them to allow.
5. On a server over SSH, run Claude Code inside `tmux` or `screen` so the session outlives the SSH window.

A decision waits at the relay for a week, so a phone left closed still finds it.

## Checking the link

- `afar_status` (or `/afar status`, typed): the relay and phone app this computer uses, how many phones are paired and which are connected now, keep-on and Chrome. To change the relay, they type `/afar relay`.
- The relay: call `relay_status` to see which relay is in use and how full its day is, `relay_setup` when they want their own ("set up my own Afar relay", "the shared relay is busy"), and `relay_setup_here` for the relay on this computer with no server (Tailscale Funnel); each asks them before it changes anything. Without those tools, they type `/afar relay`.
- `afar_status` and `/afar status` also say how each connected phone is linked: `direct` (straight to this computer, end-to-end encrypted, when the network allows) or `via relay`. `/afar direct off` sends everything through the relay; `/afar direct on` turns direct links back on. The phone has the same switch under Settings, Connection.
- The status line reads `afar · <phone> connected` while a phone has Afar open.
- `/afar hide` keeps this session off the phones; `/afar show` brings it back.

Claude Code's own Remote Control is a different feature, tied to the Claude account. If they ask for it by name, help with that instead.
