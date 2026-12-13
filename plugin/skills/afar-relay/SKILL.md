---
name: afar-relay
description: Afar's relay, the server the phone and the computer meet through. Use when the person asks which server their phone goes through ('is my phone going through your server?'), whether Afar's server can read their sessions, says the shared relay is busy, full or slow, wants their own relay ('set up my own Afar relay', 'make Afar unlimited', 'move my phone to my own server', 'self-host Afar', 'use my own Cloudflare account'), wants no server at all ('run Afar without any server', 'make Afar work without any server', 'make my computer the relay', 'use Tailscale Funnel for Afar', 'the most stable connection'), or asks about /afar relay. Also 'tự dựng relay Afar', 'relay đầy rồi', 'chuyển điện thoại sang máy chủ của tôi', 'không dùng server nào'.
user-invocable: false
---

# Afar's relay

The phone and the computer never connect to each other directly: both connect out to a relay that forwards end-to-end encrypted messages. By default that is Afar's shared relay, free, on Cloudflare: the quick start. It sees IP addresses, timing, message sizes and which phone talks to which computer, never prompts, output, file names or session titles.

## Questions

- Which relay, and how full its day is: call `relay_status`. It names the relay, whether it is the shared one, the person's own, their own on this computer or set by `AFAR_RELAY_URL`, how full today is and this computer's share of it, and whether live updates to open phones are paused. It changes nothing.
- The shared relay is busy or full: everyone shares its free day (reset at 00:00 UTC), and each computer has a share of it. Past it, only live updates (Claude's text as it works) pause on open phones; session states, decisions, answers and the phone's own messages still go. A relay of their own has a whole day to itself; the relay on this computer has no daily limit at all.
- Whether their phone goes through the relay at all: when the network allows, a connected phone links straight to the computer (`direct` in `/afar status`) and the relay carries only the encrypted setup messages and the mail for a closed phone.

## Setting up their own relay

Before the first pairing on a computer, the `/afar` pane asks this itself ("How should your phone reach this computer?"): the relay on this computer with Tailscale Funnel (recommended where it can work here: it then needs at most one Tailscale sign-in, which the pane shows, and goes on by itself), the quick start on the shared relay (recommended elsewhere), Docker here when Docker answers, their own free Cloudflare relay, or their own server's address. The QR follows on the relay they pick; `afar_pair_phone` says when the pane is asking, and the choice is theirs. When they ask for their own relay, or the shared one is busy: call `relay_setup`. It asks the person on this computer before it changes anything, then moves the paired phones with no new scan. The two recommended ways are the relay on this computer with no server and their own free Cloudflare relay; a server with Docker suits a team.

- No arguments: it asks where the relay should run. The ways, in its order: on this computer with no server (Tailscale Funnel, below), Docker on this computer when it has Docker (with Tailscale it publishes it with Funnel), their own free Cloudflare account (Afar signs them in in the browser and deploys it, about 2 minutes; needs Node), their own server; an address they already have goes under Other.
- `way: "cloudflare"` when they asked for Cloudflare by name.
- `address` when a relay already runs, for example one they deployed on a server: its https address. A team's relay may ask for an access key to create rooms: `relay_setup` then asks the person for it on this computer and Afar keeps it. Never ask them to paste the key into the chat, never pass it to a tool, and never repeat one they wrote; on a server setup it goes in `AFAR_RELAY_KEY` beside `AFAR_RELAY_URL`.

For a server: on the server they run the one `docker run` line `/afar relay` shows (the relay image, port 8787 on that machine, a volume, restart unless stopped) and one https step in front of it (Caddy with a domain, a named Cloudflare Tunnel, or Tailscale Funnel), then copy the https address. On this computer nothing else changes: `relay_setup` with that address. You may run the server commands for them only when this computer is that server and they agreed.

## No server at all: the relay on this computer

The most durable way: this computer runs the relay itself and Tailscale Funnel gives it a fixed https address. It needs a free Tailscale account, nothing on the phone; the computer must be awake. Without the Tailscale app, a Tailscale node built into Afar publishes it (no install). The guides are docs/no-server.md and docs/no-server-embedded.md in the Afar repository.

1. Call `net_setup` when they ask for no server, no Cloudflare and no shared relay, the most stable connection, or this computer as the relay. It asks the person before it changes anything, sets the relay up to start at each login, publishes it with the built-in node and moves the paired phones. `relay_setup_here` does the same, with the Tailscale app when it runs here.
2. The `/afar` pane then shows the Tailscale sign-in page as a link and a QR code. Their answer never carries its address, because whoever opens it first owns the node: ask the person to open it in the pane and sign in, and never ask them for the address. If Tailscale then shows a page to turn on HTTPS and Funnel, that is one click there. Signing in and approving are theirs: never type a password or code. Afar finishes and moves the phones by itself; `net_status` follows along and says when Tailscale will ask this computer to sign in again (180 days by default; "Disable key expiry" on the machine in the Tailscale admin console stops that).
3. When it answers with an install command for Tailscale instead (no built-in node for this computer in this release), run that exact command once the person agrees, tell them how to sign in (the Tailscale icon on Windows, `sudo tailscale up --operator=$USER` on macOS and Linux), then call the tool again.

- `net_setup` with `way: "app"` uses the Tailscale app.
- Turning it off: call `net_setup` with `way: "off"` when they ask to turn off the relay on this computer, once the phones use another relay (move them first with `relay_setup`, or tell them to type `/afar relay reset`). It asks first, stops the relay and what publishes it, removes what starts them at login, and takes down only Afar's own Funnel mapping; it signs the built-in node out of Tailscale only if the person picks that. Their own command is `/afar relay off`. Moving the phones to another relay turns it off by itself once each phone has switched, 7 days at most.
- Updating it: after Afar updates, the relay on this computer takes the newer afar-core by itself once no session's main turn runs and no decision or question waits, within 30 minutes at most (background agents do not hold it); `/afar doctor` says when one waits. To have it at once, the person types `/afar relay update` at this computer: no tool runs it.
- Tailscale's free plan is for personal use. For a team or company, they need a paid Tailscale plan or another relay (their own Cloudflare account or a server).

## The phone app on their own address

A relay of their own (on this computer, their Cloudflare account, their server) also serves the phone app, so the QR opens Afar on that address and nothing depends on Afar's hosted app. There is no setting and nothing for you to do beyond setting the relay up: once it runs, call `afar_pair_phone` and the pane says under the QR "The app now loads from your own address: <host>". On an iPhone they add Afar to the Home Screen from that address.

- Phones paired before keep working and follow the move. Adding Afar from the new address is optional and theirs: they open it on the phone, add it to the Home Screen and pair with a new code (`afar_pair_phone`), then may remove the old entry under Devices.
- If the QR still opens the hosted app, check `curl <relay>/v1/info` shows `"app"`. Without it, the relay was set up with an older helper or without it (set it up again with `relay_setup` or `net_setup`), the Docker image is older, or the relay sits under a path behind a proxy. `AFAR_APP_ORIGIN`, when set, wins; leave it unset.
- For a relay they run by hand that refuses the move ("does not let the phone app in"), give them the `ALLOWED_APP_ORIGINS` list the tool names, joined by commas.

## Without the tools

If the tools are not offered (a Claude Code before 2.1.328), tell them to type `/afar relay` (the manual path; you cannot type `/afar` commands for them) or press the Relay row's button in the `/afar` pane, and choose "On this computer, no server (Tailscale Funnel)" for the relay on this computer.

Prefer these over setting `AFAR_RELAY_URL` by hand. If you do set it (in the `env` block of `~/.claude/settings.json`), Afar asks the person at the next Claude Code start, on the computer and naming the address, whether to move the paired phones there; nothing moves without their yes. Never set it in a project's `.claude/settings.json`.

The tools that change things (`relay_setup`, `relay_setup_here`, `net_setup`) refuse in a session where nobody can answer on the computer (`claude -p`, an SDK program): tell the person to type `/afar relay` (or `/afar relay off`) in Claude Code in a terminal or in Claude Desktop.

The person can also see and change the relay in the Afar dashboard (`/afar dashboard`, or `afar_dashboard`): Change relay opens the same question as `/afar relay` in the Afar pane, and Turn off relay here asks in the page first.
