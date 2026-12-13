# Dependency security

Reviewed on 2026-12-13 for Expo SDK 57. Install with `npm ci` so the
version-specific patches in `patches/` are applied. Run `npm run test:dependencies`
and audit the whole workspace, including development dependencies. Electron
ships in desktop releases even though it is a development dependency.

## Compatibility fixes

- Expo Router still uses CommonJS `query-string@7.1.3`. Its scoped override
  selects [decode-uri-component 0.5.1](https://github.com/advisories/GHSA-qr28-fpjm-wq7f)
  and the one-line patch reads the ESM default export. Query-string handles
  plus-to-space conversion before decoding. Run the bounded malformed-input
  tests and verify both native and desktop bundles before removing the patch.
- Keep the tar 8 override scoped to app-builder-lib. Electron rebuild uses
  node-gyp 13 because node-gyp 12 expects a writable stream from tar 7.
  With a cold header cache, that fails before the first native build. Use
  Node 22.22.2+ on the Node 22 line or Node 24.15+ on the Node 24 line.
  Test a source rebuild with an empty Electron header cache, then open an
  in-memory database in Electron. Remove the overrides when both consumers
  request compatible versions upstream.
- The iOS image plugin disables the bundled dav1d decoder
  ([CVE-2024-1580](https://nvd.nist.gov/vuln/detail/CVE-2024-1580)).
  The expo-image patch uses ImageIO for still AVIF files and registers a
  sequence coder for `ftypavis` so SDWebImage preserves frames and timing.
  After regenerating iOS and installing Pods, run
  `scripts/test-animated-avif.sh [simulator-udid]` with a booted simulator.
  It checks a two-frame red/blue fixture at 250 ms per frame.
- Android app dependency constraints set minimum versions for Gson, Guava
  and Commons IO. Check `releaseRuntimeClasspath` before retiring them.
- Keep sharp and its native libraries in sync with the
  [reviewed notice snapshots](OPEN_SOURCE_NOTICES.md). Check the actual
  librsvg version as well as the [sharp advisory](https://github.com/advisories/GHSA-wq5f-xc86-pv6w).

## Remaining toolchain findings

- `drizzle-kit@0.31.10` loads `@esbuild-kit/core-utils@3.3.2`, which uses
  `esbuild@0.18.20` for transforms. The
  [esbuild advisory](https://github.com/advisories/GHSA-67mh-4wv8-2f99) concerns
  esbuild's HTTP development server. That server is not invoked by this loader;
  the application's build commands use the separate, newer root esbuild.
  Track the upstream loader replacement instead of downgrading Drizzle Kit or
  forcing a different esbuild API into its dependency tree. Reassess if this
  toolchain starts using esbuild's `serve` API.
