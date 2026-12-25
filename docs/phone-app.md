# The phone app

<sub>**English** · [Tiếng Việt](vi/phone-app.md) · [简体中文](zh-CN/phone-app.md) · [日本語](ja/phone-app.md) · [한국어](ko/phone-app.md) · [Español](es/phone-app.md) · [Português (Brasil)](pt-BR/phone-app.md) · [Deutsch](de/phone-app.md) · [Français](fr/phone-app.md)</sub>

Afar's app runs in the browser on your phone, tablet or computer. There is nothing to install from an app store: scanning the pairing QR code opens it, and you can add it to the Home Screen. The screenshots below come from the app's demo mode with made-up data.

## Home: every session on the computer

<img src="media/screens/phone-home.webp" width="300" alt="The home screen on DEV-LAPTOP: chips for each computer, an All projects filter, Needs you with two sessions waiting for an answer, Recent sessions with where each runs, Projects, and a box to start a new session in site.">

- **Needs you** at the top lists sessions waiting for an approval or an answer.
- **Recent** lists live and recent sessions with where they run (Terminal, Desktop, VS Code) and the account.
- Paired with several computers? Chips at the top switch between them. **All projects** filters the list to the projects you pick.
- To refresh, pull down from the top of the list and let go once the ring around the computer chip closes. A shorter pull springs back without refreshing.
- Long-press a session to pin, rename, archive or delete it. Pins stay on the device that made them. A session that is working cannot be deleted, nor a conversation that a Claude Code process on the computer still runs: end it there first. A deleted session stays gone from the list and from search, also after a reload.
- Archive is for Claude Desktop sessions; a terminal session has none. Claude Desktop asks on the computer before it archives or deletes a session, and the phone waits for that answer. **Archived** on the home screen lists the archived Desktop sessions with **Restore**. Deleting the Claude Desktop session that Afar itself runs in archives it instead, since Desktop does not delete the session that asks.

<img src="media/screens/phone-home-dark.webp" width="300" alt="The same home screen in the dark theme.">

The app follows your phone's light or dark theme.

## A session, live

<img src="media/screens/phone-thread.webp" width="300" alt="The checkout session shows the code change, a migration that ran and Claude’s reply streaming in. Two of four checklist items are complete. The composer shows Opus 5.5, High and Manual.">

Replies stream in as Claude writes them. Each tool step shows what it did; tap one for details. File edits show their diff, the checklist shows progress, and thinking can be opened. Code blocks and tables render as they do on the computer.

- **Older messages** load as you scroll up, up to 100 at a time, for live sessions and closed conversations alike. Your reading position stays where it was.
- **Reload the thread** with a long pull up past the newest message, from a thread already resting at its end. A short drag near the message box does nothing.
- **Hear an answer.** Tap the speaker under an answer to have it read aloud in its own language, and tap again to stop. It skips code blocks and uses only voices stored on the phone, so the text goes nowhere else.
- **Errors and refusals.** A turn that ends on an API error shows Claude Code's red error line: the kind of error, its HTTP status and the details Claude Code gives, with a hint when the error may clear on its own. A refused request shows the refusal's explanation and category. The same words go in the notification. These lines show only while you follow the session: a thread loaded again later does not show them.
- **Sheets** close with a swipe down from their grabber, title or any part that does not scroll, as on iOS.

## Approvals

<img src="media/screens/phone-approve.webp" width="300" alt="The phone asks to run npm run migrate:dev in ~/code/shop-api. Tap Yes to allow this run, hold the second choice to allow future migrate:dev commands in this project, or choose No.">

When Claude asks to run a tool, the phone shows the choices Claude Code's own prompt offers for that request, in its words and order:

- **Yes** allows this one call. Tap it.
- **Yes, and don't ask again for ...** shows when Claude Code suggests a rule for the request, and applies exactly what it suggests. A row that writes a lasting rule into Claude Code's settings (for this project or for every project) needs a short hold, so a stray tap cannot add one; a row that lasts only for this session is a tap.
- **No, and tell Claude what to do differently** opens a box for a note. Send it empty for a plain No.

A tool with no view of its own (an MCP tool, for example) shows its input under its name. A file written over one the computer cannot compare (too large or unreadable) is marked as such rather than shown as a new file. Choose **Yes, manually approve edits** or **Tell Claude what to change** on the phone. For other plan choices, answer Claude Code’s prompt on the computer.

The question shows on the computer at the same time; whichever answers first decides. If the phone loses its connection, nothing is approved: Claude Code's own prompt stays on the computer.
## Claude's questions

<img src="media/screens/phone-question.webp" width="300" alt="Careful mode asks whether Claude may open pay.example.net in Personal. Allow for this session is selected. The other options are Always allow example.net, Not now and Other. Send answer confirms the choice.">

When Claude asks a question with options, pick one (or **Other** to write your own) and tap **Send answer**.

## Prompts, photos and files

<img src="media/screens/phone-composer.webp" width="300" alt="The plus menu above the composer: Add photo, Add file (saved in uploads/ in the project folder) and Slash commands.">
<img src="media/screens/phone-slash.webp" width="300" alt="Typing /rev filters the command menu to /review and the project command /deploy-preview.">

- Type a message and send it. It shows in the session on the computer too.
- **+** adds photos from the camera or library, and any file up to 25 MB. Files are saved in `uploads/` in the project folder, by day.
- Type `/` for slash commands: the built-ins that make sense from a phone, plus your own and your project's commands and skills. Built-ins that open a panel waiting for keys at the terminal, such as `/usage` (and `/cost`, `/stats`), `/skill-doctor` and `/release-notes`, are left out, since the phone could not close the panel; the session sheet shows usage instead. `/plan` typed alone switches to Plan mode, as the mode menu does.
- For a long message, drag or tap the grabber on the message box's top edge to make it a tall editor. Drag down, tap again or send to shrink it.
- While Claude works, a new message is queued as Claude Code queues one typed at the terminal. On Claude Code 2.1.335 or newer it goes into Claude Code at once and Claude reads it after the current step; on older builds the computer holds it until the turn ends. **Send now** stops the current step and sends the message next.
- **Edit** and **Remove** show only while the computer still holds the message, since Claude Code cannot give back one it has. **Remove** shows Removing until the computer confirms; if it is too late, the bubble says Claude Code has it.
- The stop button ends the turn under way, as Esc does at the terminal: a shell command that the stop would leave running in the background is ended too. Commands Claude started in the background keep running; stop them from the agents sheet ([Agents](#agents)).

## Model, effort and permission mode

<img src="media/screens/phone-session-sheet.webp" width="300" alt="Release notes 0.4 uses Opus 5.5, Manual mode and High effort. Fast mode is Unknown. Context is at 42%, the 5-hour limit at 83% and the weekly limit at 31%, with reset times below the bars.">
<img src="media/screens/phone-model.webp" width="300" alt="The model list: Default (recommended) Opus 5.5, Opus 5.5 checked, Fable 5.2, Sonnet 5.5, Haiku 5.5, and under More models, Opus 5.5 1M and Opus in plan mode.">

Tap the pill above the composer (for example `Opus 5.5 · High · Manual`) to open the session's options:

- **Model**, listed as Claude Code's `/model` lists them: **Default (recommended)**, the current models by version, and **More models**.
- **Effort** and **Fast mode** where the model supports them. After a model switch, effort shows no level until the session's next step reports the one Claude Code really uses.
- **Permission mode**. The phone offers what the computer would offer in that session. In Claude Desktop (Claude Code 2.1.335 or newer), every mode Desktop offers can be picked; a switch to a mode that asks less is confirmed on the phone first (screen lock or a hold) and then approved on the computer before it applies. In a terminal, the phone can only turn on Plan mode: Claude Code gives a plugin no way to set a running session's other modes.
- **Fast mode** shows Unknown when the computer cannot read the setting, rather than guessing which way it is set.
- Context use and each plan limit the computer reports, named as Claude's usage page names them (5-hour, This week, a spend limit), each with its own bar and when it resets: a time today, or the weekday. An account with only a weekly limit shows only the week. A session stopped at a limit says which limit and when it resets.
- **Keep screen on**, **Slash commands**, **Continue on another account** ([accounts](accounts.md)) and **Hide from devices**.

## New sessions

<img src="media/screens/phone-new-session.webp" width="300" alt="Where to start on DEV-LAPTOP: Choose a folder on DEV-LAPTOP, New folder, and Projects: site, dev, shop-api, tools, garden and sketchbook with their paths.">

Tap the field at the bottom of the home screen to open **New session**, with its folder, model and permission mode in view. Tap the folder name to pick another project, browse the computer's folders, or make a new folder. When Claude Desktop and a terminal are both available, you choose where the session opens. A folder Claude Code has not trusted yet is asked about first. You can also continue a conversation that was closed on the computer.

- **Photos and files** added with **+** go with the first message, saved in the new session's folder as for any message.
- **Folders where Afar is off.** A terminal session started in a folder where Afar is not turned on gets Afar for that session only, through Claude Code's `--settings` flag; Afar writes no settings file for it. Claude Desktop takes no such per-session switch, so a start there is refused with the reason, as is a folder whose own settings turn Afar off.
- **Permission mode.** The menu lists the modes in Claude Desktop's order and names, with **Auto (Recommended)** where the computer marks it, and Manual for Claude Code's default mode. A mode the computer cannot start from here is greyed with its reason: in a terminal, Auto and Bypass permissions appear once you accepted them in Claude Code on the computer; Claude Desktop starts a session only up to the mode of the session Afar runs in, and never in Don't ask.

## Agents

<img src="media/screens/phone-agents.webp" width="300" alt="The bar 3 agents working above a session, and the Agents sheet: Run the checkout tests, Find rounding code and Check the API docs, the last one In the background, each with its type and running time.">

When Claude runs subagents, a bar at the top of the session shows how many are working. Tap it to see each one, including background agents, and open its steps.

The same sheet lists commands and monitors that run in the background. Open one to see the end of its output, with **Refresh** and **Stop**. Stop goes through Claude Code's own permission rules, and the phone says so when a rule refuses it or when there is no output to show. On the home screen, an idle session that still has agents or background commands at work says so on a second line under its title.

## Files

<img src="media/screens/phone-files.webp" width="300" alt="The Files sheet: Changed by Claude with README.md and src/cart.ts, then All files with the docs and src folders, a Search by name box, and the note Files you send are saved in uploads/, by day.">

The folder button at the top of a session opens **Files**: the files Claude changed first, then the whole project folder with search by name.

## Chrome in a session

<img src="media/screens/phone-chrome.webp" width="300" alt="Claude reports using the Work Chrome profile. The expanded steps show the pricing page opening, screenshots of monthly and yearly prices, and the click on Yearly.">

With [Chrome connected](chrome.md), each browser step and its screenshots show in the session.

## On a desktop browser

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/screens/desktop-dark.webp">
  <img src="media/screens/desktop-light.webp" width="100%" alt="The desktop layout: a sidebar with New session, Search sessions (Ctrl K) and sessions grouped by project; the open session with a command waiting for approval and the keyboard hint Press a number to choose, then Enter; and the Environment panel with This computer, Context and limits, Checklist, Output and Session.">
</picture>

On a wide screen the app shows:

- A **sidebar** with sessions grouped by project, **New session** and **Search sessions** (Ctrl K).
- The session in the middle. Approvals take number keys, then Enter.
- A right panel with **Environment** (computer, context and limits, checklist, output, session actions) and **Files**.
- Hover a session and press **…** to pin, rename, archive or delete it. Refresh with the button at the top or Alt+R (⌥+R on a Mac).
- The account menu shows each plan limit with its bar and reset day, as the session sheet does.

Pair a browser with `/afar pair link`, or open the link under the QR code in the `/afar` pane.

## Notifications

Afar notifies you when Claude needs a decision or finishes, but not while you are at the computer. Notifications need the app on https, so they do not work with a relay on plain http. On iPhone they work only in the app added to the Home Screen, on iOS 16.4 or later. The lock screen shows generic text unless you turn on details in the app's settings.

## App lock

Turn on the app lock right after pairing, or later in settings. Afar then asks for the device's Face ID, fingerprint or passcode when you open it after 5 minutes away.

## Language

The app follows your phone's language, or the one you pick in settings: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch and Français.

## Several computers and devices

Pair one phone with several computers and switch between them from the home screen. To add one, tap **Pair another computer** in the app's settings and scan the QR code from that computer's `/afar`: it joins the app you already use, even when that computer has its own relay and address. Pair several phones and browsers with one computer. The computer lists each device with when it was last seen, and you can remove any device from either side. A device unused for 30 days is removed on its own.

## "No longer paired"

If the computer removed this device, or its pairing was reset, the app says **No longer paired**. Tap **Pair again** and scan a new code from `/afar` on the computer.
