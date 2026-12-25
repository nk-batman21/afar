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

/** afar-core 0.1.3, pinned from its release's SHA256SUMS. */
export const CORE_RELEASE: CorePin = {
  version: '0.1.3',
  baseUrl: 'https://github.com/nk-batman21/afar/releases/download/core-v0.1.3/',
  sha256: {
    'x86_64-pc-windows-msvc': 'cfaa712c1ac5b53701278945d00448549e730065bf98c5c0b6c0b9e2ee6f3df3',
    'aarch64-pc-windows-msvc': '2061eb35a29f612d7c902b38d2b266dc9b5969c5fe93a389a5d93f76837fdb77',
    'x86_64-apple-darwin': '99bd834bc233a8e39e3d894feab5111ffa7bfbc2b8a885c5a3ac7b8b3b10168a',
    'aarch64-apple-darwin': '23b74d29118be895e0c2f1289b53d0f49d93514c988872ec2fbfbb49458ca97d',
    'x86_64-unknown-linux-musl': 'cb084f234c19784e13231caa82ee7ad5c60477abf8b1129c0fb2b4c837c7f268',
    'aarch64-unknown-linux-musl': '0eb6308e8610b0aa16cb659b79bec9ea6fe861ce4e94477073bd1b0db3d50c57',
  },
  netSha256: {
    'x86_64-pc-windows-msvc': '6787f5616addc502689266f29b09d30bb44e379ed224f2c816f97e32330ce9d9',
    'aarch64-pc-windows-msvc': 'e309be6690fff6cfd60430b2dc93d578b218436a313131da273fd65005d7307f',
    'x86_64-apple-darwin': '0994f59fbe0cb3402f890f07840982c50881efba9877abb93966382727acd1b2',
    'aarch64-apple-darwin': '50e87221f7282d9ca811afc9c25b5efe92b3f609242124c9ffd240d1c721e6b6',
    'x86_64-unknown-linux-musl': '09964bfce5cfb8907f71fe49f761c07f0210dc6b1d0641623bed4b837c22d669',
    'aarch64-unknown-linux-musl': 'c7002b8eecd632e97cd766980e99bf91df28c1b39718dedfd8a77dd0439bf695',
  },
}
