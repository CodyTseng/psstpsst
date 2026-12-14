# Dependency security

Reviewed on 2026-12-14 for Expo SDK 57. Install with `npm ci` so the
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
- The SVG selector compiler uses [css-what 8.1](https://github.com/advisories/GHSA-2xp8-p559-r942).
  Keep the override scoped to css-select 5 and test SVG rendering after upgrades.
- Drizzle Kit's legacy TypeScript loader uses the root esbuild for transforms.
  Retire the override and its compatibility test when Drizzle Kit drops
  `@esbuild-kit`.
- Expo fingerprinting and test-exclude 8 use glob 14. Keep the explicit
  test-exclude and readdir-glob overrides alongside the version ranges.
  npm 10 can otherwise resolve older nested dependencies or report an
  invalid desktop workspace tree. Check `npm ci` and `npm ls --all` with
  the CI and release toolchains after changing them.

## Remaining toolchain findings

- Jest 29 and the Electron packaging tools still pull in `glob@7.2.3`.
  The [absolute ignore advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)
  concerns file exclusions. Keep build inputs trusted and avoid relying on
  absolute ignore patterns to exclude sensitive files. A global glob 14
  override breaks the callback API used by asar and rimraf and the default
  import used by Jest. Recheck when upgrading these tools and inspect the
  packaged desktop archive before release.
