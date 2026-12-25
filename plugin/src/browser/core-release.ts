// Written by plugin/scripts/pin-core.mjs from a core-v* release's SHA256SUMS
// (docs/deploy.md, "Releasing afar-core"). Do not edit by hand.

/** The helper builds a release carries, one per OS and CPU. */
export type CoreTarget =
  | 'x86_64-pc-windows-msvc'
  | 'aarch64-pc-windows-msvc'
  | 'x86_64-apple-darwin'
  | 'aarch64-apple-darwin'
  | 'x86_64-unknown-linux-musl'
  | 'aarch64-unknown-linux-musl'

/** The afar-core release this mod downloads: where its files are and the SHA-256 of each. */
export type CorePin = {
  version: string
  /** https only, ending in `/`; each file is `afar-core-<target>[.exe]` under it. */
  baseUrl: string
  sha256: Partial<Record<CoreTarget, string>>
  /**
   * The same release's `afar-net-<target>[.exe]`, the built-in Tailscale node
   * for the relay with no server (own-relay/net-download.ts), fetched only when
   * the person picks it.
   */
  netSha256?: Partial<Record<CoreTarget, string>>
}

/** afar-core 0.1.1, pinned from its release's SHA256SUMS. */
export const CORE_RELEASE: CorePin = {
  version: '0.1.1',
  baseUrl: 'https://github.com/nk-batman21/afar/releases/download/core-v0.1.1/',
  sha256: {
    'x86_64-pc-windows-msvc': '56fd80c469041655c38d5442c6686e10bbb6702e5fee5f4c3fd39a0b152bd20d',
    'aarch64-pc-windows-msvc': '48cd3052324156699f235de77a726196d8d9d4fda2d544016e977b7e54f51ff3',
    'x86_64-apple-darwin': '2b0f5ff58e5ee0df52a05ce148b83a005b2a7018ecdf2ab33780c400e1744f05',
    'aarch64-apple-darwin': '26b0e1c50a6256de4201f4c00f3096c8caf18ded5570b4f88e46bcd0d5f141a4',
    'x86_64-unknown-linux-musl': '387aa95bb30ba10e83aca16a77495dd5329182663f4468c8e5e19bd6e6a58957',
    'aarch64-unknown-linux-musl': '60a7f6aac44007bc78c9fe6519a27a0269ada45c97fb3c2d6408febfac573dec',
  },
  netSha256: {
    'x86_64-pc-windows-msvc': '8aa5cc471923459dcbee56ab31a8b463b0bc4f84cbfd6a44019593e4a21dcd96',
    'aarch64-pc-windows-msvc': 'e3fe05f7045d27ef388d03b28b06c0f45e34c7f447c19b60dc9f8de654cdac45',
    'x86_64-apple-darwin': '97b7edcb693d6647005b563e5766933dfa025dc61e525d3f0efe1281fbe64599',
    'aarch64-apple-darwin': '472b504057d0a69fa0d7847a0d9af28d6172a1dde836972f9879da8be152bc0f',
    'x86_64-unknown-linux-musl': '9e77bbbcfc8f4ca57bbeb42fd3930307a2347f10721f444fc4a4f7264d59d01e',
    'aarch64-unknown-linux-musl': '1d5871a4553dcc4bb56112617cca17bc1fc5a3eed14fd81a65d91aa8df20a18f',
  },
}
