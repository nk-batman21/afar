# plugin

The Claude Code plugin. It is a **mod**: its hooks module runs inside every Claude Code session (terminal CLI, Desktop Code tab, VS Code extension).

Install it in Claude Code 2.1.287 or newer:

```sh
claude plugin marketplace add nk-batman21/afar
claude plugin install afar@afar
```

Layout:

```text
plugin/
  .claude-plugin/plugin.json     manifest ("types" names the state contract)
  hooks/hooks.json               { "modules": ["./register.js"] }
  hooks/register.js              the hooks module: esbuild output of src/register.tsx, committed (generated)
  src/register.tsx               entry: /afar, the Pair pane, the status line
  src/compat/                    what older Claude Code lacks, done another way (see below)
  types/index.d.ts               $.state contract (PairView, PairedPhone)
  src/contracts/                 interfaces the logic worker implements (relay, identity)
  src/pairing/                   pairing ticket from QR to an approved phone
  src/identity/, src/bridge/     modules behind the contracts
  src/ui/                        Pair pane, QR, status line
  src/vendor/entry.ts            npm and workspace code the mod uses
  src/vendor/deps.js             esbuild output of entry.ts, committed (generated)
  src/vendor/deps.d.ts           hand-kept, self-contained types for deps.js
  tests/                         run with `claude plugin test plugin`
  skills/<name>/SKILL.md         skills, so plain requests like "check this page in my Chrome" reach Afar's tools
  scripts/skills.test.mjs        checks each skill's frontmatter (`pnpm --filter @afar/plugin test`)
```

Afar ships skills (`afar-chrome`, `afar-phone`, `afar-relay`, `afar-accounts`), so plain requests like "check this page in my Chrome" or "I'm going home, keep this running" just work. Claude Code loads them even when the mod does not load, and only their descriptions reach Claude until it picks one, so each description lists the phrasings people use. The `/afar` commands stay the person's to type: the Skill tool cannot run a mod's command.

Claude Code loads only the plugin's own files. `pnpm --filter @afar/plugin build` bundles third-party code into `src/vendor/deps.js` (the tests import it) and then the whole mod into `hooks/register.js`, the one file hooks.json names: Claude Code before about 2.1.305 follows `$` only into functions in the hooks module's own file, never across an import. Rebuild and commit `hooks/register.js` with every change under `src/`. The hooks environment has no DOM, no Node and no WebCrypto beyond `digest`, which is why the protocol has a portable backend.

Runs on Claude Code 2.1.287 and newer (`src/engine.ts`, `engines` in plugin.json). What later builds added is used where the build has it and done another way where not (`src/compat/features.ts` names each and the build it came in): a conditional store write under a lock folder, photos joined and decoded on disk by the OS's own tool (certutil, base64), push bytes sent with curl, a time limit kept by the mod, plain Text props, and `/afar code` where the pane has no input field. Before 2.1.335 a phone's message waits for the turn under way to end instead of entering it. Tested with `claude plugin test` on 2.1.287, 2.1.305, 2.1.323, 2.1.332 and 2.1.335.

Develop: `pnpm --filter @afar/plugin dev` (rebuilds deps.js and hooks/register.js on save), then start Claude Code with `--plugin-dir plugin`; it lays the API types in `.claude-plugin/types/` (not committed) and hot-reloads on save. Check: `pnpm --filter @afar/plugin typecheck`, `claude plugin validate plugin`, `claude plugin test plugin`.

Responsibilities and rules: [docs/architecture.md](../docs/dev/architecture.md#the-mod).
