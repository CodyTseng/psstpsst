# Local end-to-end tests

Run from the repository root on a Mac with the normal desktop development
dependencies installed. Use a recent Node 24 (tested on 24.22.1) and the
Electron-compatible SQLite build used by the desktop app. No running Metro
server, real account or public relay is required. Electron windows will appear.

```sh
node tests/e2e/run.mjs
```

The default `cross` suite uses one disposable iOS simulator, one disposable
Android emulator and Electron together on the same local relay. Complete the
mobile setup below first. A missing device or development build fails the run.

1. Check offline onboarding and publication on reconnect in a separate desktop
   profile. Create three independent accounts, skip NIP-05, verify their signed
   declarations, exchange public keys through search and send private messages.
2. Create a group in Electron. Both phones reply. Each platform renames the group
   and the two peers check the exact title. Close each client in turn,
   send while it is stopped, then verify the missed message and earlier history.
3. Import the desktop identity on iOS, then on Android and finally in a fresh
   Electron profile. For each transfer dismiss the first request, retry, check
   the same pairing code against the signed request and confirm the transfer.
   After each hop check a conversation the receiving account has never opened
   on that device. Close the previous approver before the next hop.

```text
Electron → iOS → Android → fresh Electron profile
```

Use these smaller suites for targeted debugging. Only the default run exercises
the complete three-platform flow.

| Argument         | Coverage                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `smoke`          | Two fresh accounts, skip NIP-05, verify declarations, search by npub, add contacts, exchange encrypted messages                         |
| `onboarding`     | Online creation plus offline creation and publication after reconnect                                                                   |
| `chat`           | Smoke plus three-person group creation, replies, rename and recovery of missed messages on restart                                      |
| `key-sync`       | Smoke plus import on another desktop profile, explicit request, dismiss, retry, compare pairing codes, approve once and decrypt history |
| `desktop`        | All desktop scenarios                                                                                                                   |
| `ios`, `android` | Fresh simulator or emulator and one desktop peer, onboarding, declarations, two-way contact search and encrypted chat                   |

The terminal shows the current scenario, each result and its duration, then
the pass and failure counts and total elapsed time including cleanup. In a
pipe or log, each completed step prints once without terminal controls.
The suite stops on the first test failure and exits nonzero. Counts cover
executed steps only. Cleanup failures also appear in the summary.

Add `--json` to also save a private JSON report in the system temporary
directory. For example, run `node tests/e2e/run.mjs desktop --json`.

Press Ctrl+C once to stop. Wait for the summary while the runner closes
the clients and removes its profiles, builds and disposable devices. A step
interrupted in progress counts as failed. Later steps are not counted.

After a forced kill, check for a leftover device or directory with the exact
`psst-e2e-…` run name. Never reset or erase an existing development device.

## Mobile setup

Install Appium and both drivers once outside the repository. The runner uses
the following cache by default. Set `E2E_APPIUM_DIR` to use another installation.

```sh
npm install --prefix "$HOME/.cache/psst-e2e/appium" --ignore-scripts --no-fund --no-audit --save-exact \
  appium@4.1.0 appium-uiautomator2-driver@10.8.6 appium-xcuitest-driver@13.11.1
```

Build the development client (`chat.psstpsst.app.dev`) once using the normal
project setup. Rebuild it after native changes. The JavaScript under test is
bundled from the current checkout for each run.

- **iOS** requires Xcode, an iOS runtime supporting iPhone 16 Pro and a
  `Debug-iphonesimulator/PsstPsstDev.app` build. Set `E2E_IOS_APP` to its full
  path if Xcode DerivedData contains multiple matching builds.
- **Android** requires a JDK, SDK platform tools, emulator, command-line tools
  and `android/app/build/outputs/apk/debug/app-debug.apk`. The default image is
  `system-images;android-35;google_apis;arm64-v8a`. Override with
  `E2E_ANDROID_IMAGE`, set `ANDROID_HOME` for a custom SDK, or set `AVDMANAGER`
  to the executable when multiple versions are installed.

## Isolation and limits

- Playwright drives a temporary Electron build. Test-only launchers isolate
  profiles, prevent protocol registration, replace clipboard backup and handle
  consent dialogs. Pairing must invoke the native confirmation exactly once
  and consume the matching code. The runner holds confirmation open to check
  that the relay has received no key transfer before approval. The backup used
  for pairing is encrypted with an ephemeral public key. Keep verbose Playwright tracing disabled to avoid capturing inputs.
- Appium targets only freshly created devices. A local server provides a
  separate entry point on a random port. The runner waits for the test bundle
  to signal readiness through its private relay before creating the account.
  Mobile tests simulate successful backup and disable push notifications.
  Key export uses the native confirmation dialog on both phones. The temporary
  identity is entered through a secure field over the local Appium session.
  Do not enable driver logs, screenshots or traces that could capture inputs.
- A loopback relay keeps separate in-memory histories per destination, verifies
  signatures, and handles subscriptions, replacements and replay. The checks
  compare kinds 10002, 10050, 10063 and 10044 with expected tags and destinations.
  Every incoming frame is checked for the private key prefix, test messages and
  group name before storage. Failures survive replacement and client shutdown.
- This verifies application behavior against local services. It does not test
  public relay acceptance, Blossom file transfers, system backup dialogs,
  push delivery or packaged release builds. Registration of NIP-05 is skipped.
