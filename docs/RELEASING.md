# Building and releasing PsstPsst

This guide covers the `Build Apps` workflow in
[`build.yml`](../.github/workflows/build.yml), Android distribution through
Zapstore, F-Droid, and Google Play, and local iOS builds. CI currently builds macOS
arm64, Windows x64/arm64, Linux x64/arm64, a universal Android APK plus four ABI
APKs, and a signed Android App Bundle (AAB) when Android credentials are configured. It does not build
or upload iOS apps, submit to Google Play or F-Droid, or publish Nostr events to Zapstore.

## Development and production identities

`EXPO_PUBLIC_APP_ENV=development` selects **PsstPsst Dev**, application ID
`chat.psstpsst.app.dev`, and URL scheme `psstpsst-dev`. Production uses
**PsstPsst**, `chat.psstpsst.app`, and `psstpsst`. Missing or unknown environment
values select production. The identities are defined in
`config/app-identities.json`; `app.json` retains production version metadata.

`npm run start`, `npm run android:dev`, `npm run ios:dev`, and `npm run electron:dev`
select development. Regenerate existing native projects whenever switching
environments. To switch back to development after a production build:

```sh
EXPO_PUBLIC_APP_ENV=development npx expo prebuild --clean --platform android
# Or, for iOS:
EXPO_PUBLIC_APP_ENV=development npx expo prebuild --clean --platform ios
```

Prebuild replaces generated native files; keep native customizations in config
plugins. The new app has separate accounts, settings, and OS permissions; it
does not migrate the old installation's data.

Electron development uses its own user-data directory and single-instance lock,
registers only its development URL scheme, and disables release-feed updates.
On macOS, the development launcher creates and ad-hoc signs a cached
`desktop/.dev-runtime/PsstPsst Dev.app` host so OS permissions use the development
bundle ID. It rebuilds this copy when Electron or the identity changes.

`electron:package` and `electron:package:signed` explicitly select production;
`electron:package:dev` selects development. All three pass that environment
through native compilation, renderer bundling, and packaging. The local
`electron:package` and `electron:package:dev` commands disable macOS certificate
signing and notarization. `electron:package:signed` retains the release signing
requirements; CI uses it with an explicit unsigned fallback for manual builds
without credentials. All three packaging commands disable publishing by default;
`electron:publish` builds with release signing and uploads to a draft GitHub
Release.

To create installable development desktop packages:

```sh
npm run electron:package:dev -- --mac --arm64
```

Packages go to `release/development/`. On macOS they require no signing identity
and are not notarized.
CI explicitly selects production for both manual builds and tagged releases;
development packages must not be uploaded to the production update feed.

## First public release

Before making the repository public or publishing its first release:

1. Create the canonical `codytseng/psstpsst` repository. Confirm the repository
   links, `RELEASE_REPOSITORY` in the build workflow, and desktop update feed
   all point to it. Point the local Git remote at the new repository before
   pushing; do not publish a tag from the old repository.
2. Scan the complete Git history and release artifacts for credentials,
   private keys, signing files, personal data, and test-account secrets. Review
   findings and revoke exposed credentials before publishing. Ignoring a file
   does not remove it from earlier commits.
3. Enable GitHub private vulnerability reporting and verify that the reporting
   link in [SECURITY.md](../SECURITY.md) works. Review that policy and
   the [website privacy policy](https://psstpsst.chat/privacy/) against the
   release's actual behavior. Maintain the privacy policy on the website only.
4. Require the quality and third-party notices workflows for pull requests in
   the repository's branch rules. Verify they pass on the release commit and
   review native dependency notices as described below.
5. Test the signed artifacts on their target platforms, including fresh
   installation, upgrades, key transfer, history export/import, offline use,
   notifications, and Nearby interoperability. Record tested versions and
   limitations in the release notes.
6. Publish the reviewed release, then replace the README's first-release notice
   with the actual download and store links. Do not advertise a store listing
   or a completed security audit until it exists.

## Workflow behavior

Release runners pin Node.js 24.22.1. Keep Windows builds on a reviewed Node 24
patch release newer than 24.15.0, which has a confirmed
[Windows native-crash issue](https://github.com/nodejs/node/issues/63620).
The isolated Android build retains its buildserver-managed Node runtime.
Failed Windows builds upload Node diagnostic reports and available Application
error events as separate diagnostic artifacts. Reports exclude environment
variables; Windows fast-fail exits may bypass Node's report hooks entirely.

Manual runs let you select platforms and architectures in **Actions → Build Apps
→ Run workflow**. These selections build the production app identity from the
selected Git ref; they do not change application versions or version codes.

| Input     | Choices                       | Default |
| --------- | ----------------------------- | ------- |
| `macos`   | `none`, `arm64`               | `arm64` |
| `windows` | `none`, `x64`, `arm64`, `all` | `all`   |
| `linux`   | `none`, `x64`, `arm64`, `all` | `all`   |
| `android` | `none`, `apk`, `aab`, `all`   | `all`   |

`none` skips that platform. For manual runs, Android `all` builds an APK and adds
an AAB when Android signing credentials are configured; without credentials it
builds only a testing APK. Explicit `aab` requires Android credentials and builds
only the bundle. Select at least one target.
Only selected macOS/Android targets require their signing checks, and desktop-only
runs skip the Android build image check. Windows signing remains optional.

For example, select `windows=arm64` and set all other inputs to `none` to build
only Windows arm64. Select `android=aab` and set the desktop inputs to `none` to
build only the Google Play bundle. Tag pushes always build all five desktop
targets plus APK and AAB, ignoring manual input selections.

| Trigger and credentials                                            | Result                                                                                          |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Manual run on a branch, no signing secrets for a selected platform | Unsigned macOS package or debug-signed Android APK for testing; explicit AAB selection fails    |
| Manual run with complete signing secrets                           | Builds selected targets, signing Android packages and signing/notarizing macOS packages         |
| Any run with only some signing secrets for a selected platform     | Fails before building, listing missing secret names                                             |
| Run on a `v*` tag without complete macOS and Android credentials   | Fails before building                                                                           |
| Push a matching `v*` tag with complete credentials                 | Builds the configured Android and desktop targets and creates or updates a draft GitHub Release |

Manual runs only upload Actions artifacts, retained for 14 days. Tag publishing
runs only in `codytseng/psstpsst`, waits for all six builds, and requires all
installers, the signed AAB, and desktop update metadata. Publish the draft manually after testing.
Re-runs may replace draft assets but refuse to modify a published release.

Android release builds run in the pinned F-Droid buildserver image through
`scripts/build-android-reproducible.sh`. The script exports tracked and non-ignored
working-tree sources to an archive, leaving dependencies, generated native
projects, previous outputs, and Git metadata on the host. It extracts that archive
at `/home/vagrant/build/chat.psstpsst.app`, uses the buildserver's Java 21 and Debian
Forky Node.js/npm packages, provisions the Android native toolchain, sets
`SOURCE_DATE_EPOCH` from the release commit, and builds every Expo
Android module from source. Selected signed Android packages are built unsigned
inside the container and signed on the GitHub runner. Release CI builds the
selected packages once; independent rebuild verification is performed separately
when validating an F-Droid submission. CI sets `ANDROID_BUILD_APK` and
`ANDROID_BUILD_BUNDLE` to select the Gradle tasks and output files; AAB signing
uses `jarsigner`. APK/AAB content checks both enforce the ZXing-C++ scanner and
exclude ML Kit. The container script defaults to APK-only builds for independent
F-Droid rebuilds.
APKs and AABs use separate Gradle invocations: APKs enable ABI splits, while AABs
disable them to satisfy AGP's R8 resource shrinker. Verified APKs are staged before
switching the variant configuration for the bundle.
CI caches only downloaded SDK ZIPs, npm packages, and Gradle distributions/Maven
artifacts through `ANDROID_DOWNLOAD_CACHE`; each container installs and compiles
its own copies. Missing downloads are fetched online, and downloads are saved
even when compilation fails. The 16 GiB runner uses an 8 GiB Gradle heap,
1 GiB Metaspace, and two workers through `ANDROID_GRADLE_JVMARGS` and
`ANDROID_GRADLE_WORKERS`. Local defaults are unchanged. Compilation failures
are not automatically rebuilt; stack traces and uploaded diagnostics support
investigation before retrying.
The host provides the source commit timestamp, so the isolated source export also
works from a Git worktree. Production prebuilds fix the React Native dev-server
IP for reproducibility; development prebuilds retain Metro host discovery.
An explicit `SOURCE_DATE_EPOCH` takes precedence over the current HEAD timestamp,
allowing independent builds to retain the same timestamp during local development.
The signer preserves the unsigned APK's ZIP alignment metadata and disables the
legacy v1 scheme, which is unnecessary at minimum SDK 24, so F-Droid can copy
the v2/v3 signature onto an independent rebuild. After uploading the normal APK
artifacts, CI performs that exact copy for the universal APK and every ABI APK
with checksum-pinned `apksigcopier` and verifies the result with `apksigner` as a
non-blocking audit. An audit failure is
reported as a warning but does not prevent the draft release. Manual runs
without Android credentials retain the generated debug signature. The isolated
Android build is retried once in a fresh container to tolerate a transient
dependency-repository failure; both attempts use the same pinned inputs.

The preflight checks that the pinned Android build image is still available and
checks credential presence. Invalid passwords, certificates, or Apple account
permissions still fail at signing or notarization. A manual run on a tag
requires signatures too, but does not create a release.

To check changes to the signing and F-Droid verification helpers, run:

```sh
node --test scripts/release-signing.test.mjs
node --test scripts/build-targets.test.mjs
node --test scripts/build-android-bundle.test.mjs scripts/release-assets.test.mjs
node --test scripts/build-android-artifacts.test.mjs scripts/create-android-source-archive.test.mjs
node --test scripts/android-release-config.test.mjs scripts/compare-android-builds.test.mjs
node --test scripts/verify-fdroid-reproducibility.test.mjs
```

With `ANDROID_HOME` pointing to an SDK containing platform 36 and Build Tools
36.0.0, the signing tests also create a temporary APK and disposable keys to
exercise real signature replacement and verification. Without that SDK, the
integration test is skipped. To reproduce the release audit locally, install the
checksum-pinned verifier dependency and compare the unsigned and signed APKs:

```sh
python3 -m pip install --no-deps --only-binary=:all: --require-hashes \
  --requirement scripts/fdroid-reproducibility-requirements.txt
node scripts/verify-fdroid-reproducibility.mjs \
  release/fdroid-build/app-release.apk release/PsstPsst-android-universal.apk
```

## Add GitHub configuration

Open the repository's **Settings > Secrets and variables > Actions > Secrets >
New repository secret**. Use the exact names below. These are repository
secrets, not Actions variables. Do not commit private keys or passwords.

Alternatively, authenticate `gh` and use `gh secret set NAME --repo
codytseng/psstpsst` to enter a value interactively. For encoded certificate files,
redirect the file into `gh secret set` as shown below. The release job uses
GitHub's automatic `GITHUB_TOKEN`; no personal GitHub token or Expo token is
needed by this workflow.

### macOS: Developer ID signing and notarization

These packages are distributed directly through GitHub, outside the Mac App
Store. Use an active Apple Developer Program membership and a **Developer ID
Application** certificate with its private key. An iOS distribution certificate
or Developer ID Installer certificate is not the certificate for this app.

| Repository secret             | Value                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `MAC_CSC_LINK`                | Base64 contents of the exported Developer ID Application `.p12`, including its private key |
| `MAC_CSC_KEY_PASSWORD`        | Nonempty password chosen when exporting that `.p12`                                        |
| `APPLE_ID`                    | Apple Account email authorized to notarize for the team                                    |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password generated for that Apple Account; not its login password             |
| `APPLE_TEAM_ID`               | The developer team's 10-character Team ID                                                  |

1. Create or obtain a Developer ID Application certificate through Xcode's
   account/certificate management or the Apple Developer portal. Install it on
   the Mac that holds the corresponding private key.
2. In Keychain Access, open **My Certificates**, locate the Developer ID
   Application identity, and confirm it expands to show a private key. Export
   that identity as a password-protected `.p12`.
3. Generate an app-specific password in the Apple Account security settings.
   Find the Team ID in the Apple Developer account's membership details.
4. Encode the `.p12` outside the repository and upload it as a secret. For
   example, from the private directory containing the export:

   ```bash
   umask 077
   node -e 'process.stdout.write(require("node:fs").readFileSync("developer-id.p12").toString("base64"))' > developer-id.p12.base64
   gh secret set MAC_CSC_LINK --repo codytseng/psstpsst < developer-id.p12.base64
   ```

5. Add the other four secrets using the table above. Keep a secure backup of
   the certificate and private key; the Base64 file is also sensitive.

CI maps the `MAC_CSC_*` secrets to electron-builder's `CSC_LINK` and
`CSC_KEY_PASSWORD`. With all credentials present, electron-builder signs,
submits for notarization, and staples the ticket. Without any macOS credentials,
a manual branch run explicitly disables signing, hardened runtime, and
notarization for its test artifact. Tag runs never use that fallback.

#### Local macOS signing

For local builds without release credentials, use `npm run electron:package` as
shown in the [README](../README.md#desktop-installers). The steps below produce
a Developer ID-signed build and optionally submit it to Apple for notarization.
They do not upload to GitHub or require GitHub Secrets.

**1. Select a signing certificate.** Choose one of the following two methods.
If the Developer ID Application certificate and its private key are already
installed in the login keychain, run:

```bash
export CSC_KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
security find-identity -v -p codesigning "$CSC_KEYCHAIN"
```

The output lists a 40-character SHA-1 fingerprint followed by each certificate's
name. Copy the fingerprint for the certificate you intend to use:

```bash
export CSC_NAME="REPLACE_WITH_40_CHARACTER_SHA1"
```

Selecting by fingerprint avoids ambiguity when multiple certificates have the
same name. In Keychain Access, the certificate under **My Certificates** must
expand to show its private key. If the keychain prompts for access during
signing, authorize `codesign` to use that key.

Alternatively, use a password-protected `.p12` containing the certificate and
private key. Keep it outside the repository. In macOS's default zsh:

```zsh
export CSC_LINK="/absolute/path/developer-id.p12"
read -rs 'CSC_KEY_PASSWORD?p12 password: '; echo
export CSC_KEY_PASSWORD
```

Use one certificate source at a time. The `.p12` route imports the certificate
into a temporary keychain.

**2. Configure notarization for distribution.** Set your Apple Account email and
10-character developer Team ID. Generate an app-specific password at
[Apple Account](https://account.apple.com/) and enter it with hidden input:

```zsh
export APPLE_ID="your-apple-account@example.com"
export APPLE_TEAM_ID="YOURTEAMID"
read -rs 'APPLE_APP_SPECIFIC_PASSWORD?Apple app-specific password: '; echo
export APPLE_APP_SPECIFIC_PASSWORD
```

The app-specific password is not your Apple Account login password. Keep these
values in your terminal session or private secret manager, not committed files.
When these credentials are present, electron-builder signs, submits to Apple,
waits for notarization, and staples the resulting ticket.

**3. Build in the same terminal.** From the repository root:

```bash
npm ci
npm run electron:package:signed -- --mac --arm64
```

For a signed local build without notarization, skip step 2 and run instead:

```bash
npm run electron:package:signed -- --mac --arm64 --config.mac.notarize=false
```

Signing alone does not provide Apple's notarization ticket for distribution.
Both commands disable GitHub publishing. The output is
`release/PsstPsst-mac-arm64.dmg` and `.zip`, with the application at
`release/mac-arm64/PsstPsst.app`.

**4. Verify the result.** Verify the signature for either build:

```bash
codesign --verify --deep --strict --verbose=2 release/mac-arm64/PsstPsst.app
```

For a notarized build, also check Gatekeeper acceptance and the stapled ticket:

```bash
spctl --assess --type execute --verbose=2 release/mac-arm64/PsstPsst.app
xcrun stapler validate release/mac-arm64/PsstPsst.app
```

**Troubleshooting duplicate certificate names.** If `codesign` reports
`ambiguous`, select the intended identity using its SHA-1 fingerprint in step 1.
Do not delete certificates just to resolve name matching. Run `npm ci` if the
installed signer still passes a name instead of a fingerprint; this reapplies
the repository's signing fix.

If switching certificate sources in an existing shell, clear variables from the
previous method: `CSC_LINK` and `CSC_KEY_PASSWORD` when switching to the login
keychain, or `CSC_KEYCHAIN` and `CSC_NAME` when switching to a `.p12`. Also update
any shell configuration or secret-manager setup that restores those values.

`patches/app-builder-lib+26.15.3.patch` fixes this version's signing path, which
replaces the selected fingerprint with a potentially ambiguous certificate name.
The patch preserves the fingerprint when invoking the signer and is applied by
`npm ci`. Run `node --test scripts/electron-signing.test.mjs` when updating
electron-builder; remove the patch once the upstream signing path preserves
fingerprints and the regression test passes without it.

Test the downloaded package on another Mac as well. See
[electron-builder's v26 notarization guide](https://www.electron.build/v26/docs/notarization/).

### Android: developer-owned APK signing

Use one long-lived app signing key for GitHub and Zapstore releases. Reuse the
existing signing key if this application ID has already been distributed.
Changing the key normally prevents an in-place update of an installed app.
Back up the keystore, alias, and passwords independently of GitHub Secrets.

To create a new key, run this in a private directory outside the repository.
The command prompts for the password and certificate details:

```bash
umask 077
keytool -genkeypair -v -storetype PKCS12 \
  -keystore psstpsst-release.keystore -alias psstpsst \
  -keyalg RSA -keysize 4096 -validity 10000
node -e 'process.stdout.write(require("node:fs").readFileSync("psstpsst-release.keystore").toString("base64"))' > psstpsst-release.keystore.base64
gh secret set ANDROID_KEYSTORE_BASE64 --repo codytseng/psstpsst < psstpsst-release.keystore.base64
```

| Repository secret           | Value                                                                       |
| --------------------------- | --------------------------------------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | Base64 contents of the complete `.keystore`, `.jks`, or `.p12` file         |
| `ANDROID_KEYSTORE_PASSWORD` | Password protecting the keystore                                            |
| `ANDROID_KEY_ALIAS`         | Alias of the private key; `psstpsst` in the example                         |
| `ANDROID_KEY_PASSWORD`      | Password protecting that key; use the store password for the PKCS12 example |

All four values must be nonempty. CI installs Android Build Tools 36.0.0,
generates the native project from the checked-in Expo configuration, and runs
Gradle's `:app:assembleRelease`. It then replaces the template's debug signature
using `apksigner`, verifies the resulting APK, and uploads
`PsstPsst-android-universal.apk` plus `PsstPsst-android-<architecture>.apk` for each ABI. The decoded
keystore exists only in a temporary directory during signing and is removed
afterward. Passwords are read from environment variables, not passed as literal
command arguments.

No production credentials are written into the generated Gradle project. This
keeps source builds independent of CI signing credentials. Running Gradle alone
produces unsigned release packages. `npm run android:build` explicitly opts into
`-PpsstpsstDebugSigning=true` for local installable APKs. For the same signing flow locally,
load the four `ANDROID_*` values into your environment and run:

```bash
npm ci
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
sdkmanager "build-tools;36.0.0"
npm run android:prebuild
npm run android:build
node scripts/release-signing.mjs check android
node scripts/release-signing.mjs sign-android \
  android/app/build/outputs/apk/release/app-universal-release.apk \
  release/PsstPsst-android-universal.apk
```

The SDK path above is the usual macOS location; use your SDK path on other
systems. The script also accepts `ANDROID_SDK_ROOT` or an explicit `APKSIGNER`
executable path. With no signing secrets it retains the debug signature for local
testing; export `GITHUB_REF=refs/tags/v<version>` to require formal credentials
when invoking the helper outside CI.

Record the certificate's public SHA-256 fingerprint and compare it with the
fingerprint printed by the signing step:

```bash
keytool -list -v -keystore /absolute/path/to/psstpsst-release.keystore -alias psstpsst
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose --print-certs release/PsstPsst-android-universal.apk
```

See Android's [signing guide](https://developer.android.com/studio/publish/app-signing)
and [apksigner reference](https://developer.android.com/tools/apksigner).

### Android: Google Play App Bundle

CI runs that select AAB upload `PsstPsst-android.aab` as the `android-aab` Actions
artifact; tag runs also attach it to the draft GitHub Release. Download that file
and upload it to a Google Play Console testing track before promoting it to
production. GitHub offers universal and ABI-specific APKs; Zapstore selects
`PsstPsst-android-arm64.apk`, and F-Droid uses each ABI's matching APK.
AAB files cannot be installed directly on a device.

For a local build, load the same four `ANDROID_*` signing variables used for APK
releases, install JDK 21 and the Android SDK, and run:

```bash
npm run android:prebuild
npm run android:bundle
node scripts/release-signing.mjs sign-android-bundle \
  android/app/build/outputs/bundle/release/app-release.aab \
  release/PsstPsst-android.aab
```

The bundle command builds an unsigned AAB without editing generated Gradle files.
The signing helper
requires complete credentials, rejects already-signed input, and uses `jarsigner`
to sign and strictly verify the bundle against the configured certificate. It
removes failed output and the temporary keystore; passwords are read from
environment variables. JDK tools are resolved through `JAVA_HOME` or `PATH`, with
optional `JAR` and `JARSIGNER` executable overrides. The AAB signing integration
test uses disposable keys and archives when JDK tools are available; it does
not require an Android SDK or verify the app bundle's Android structure.

During initial Play App Signing enrollment, provide the existing app signing key
if Play and other distribution channels must support in-place updates between
them. Signing the uploaded AAB with that key alone does not choose the certificate
Google Play uses for delivered APKs. This workflow reuses the APK credentials for
the upload signature; if a separate upload key is registered in Play Console,
configure the AAB signing step with that key instead. Keep the production
application ID `chat.psstpsst.app` and increase `expo.android.versionCode` for each
new upload. The universal APK and AAB share `10 * expo.android.versionCode`;
ABI APKs use the suffixes documented below.

See Android's [bundle build guide](https://developer.android.com/build/building-cmdline)
and [Play App Signing guide](https://developer.android.com/studio/publish/app-signing).

### Zapstore and F-Droid

Android builds require JDK 21. Reviewed React Native and Expo patches select
Java 21 compilers while the generated project retains Java/Kotlin bytecode
target 17. The generated `gradle/gradle-daemon-jvm.properties` also selects Java
21 for the Gradle runtime. Upstream CI and F-Droid use this same configuration.
JDK distribution
patch releases are not hardcoded; independent rebuilds must still match.

Release builds enable R8 code optimization and resource shrinking through
`expo-build-properties`. The `with-android-release` config plugin persists the
APK split and version-code configuration across clean Expo prebuilds.
`npm run android:build` and CI pass `-PpsstpsstAbiSplits=true`; development builds
keep one APK. Gradle writes `app-universal-release.apk` and
`app-<abi>-release.apk`. A build restricted with
`-PreactNativeArchitectures=<abi>` emits only that ABI and its universal output.

`app.json` stores the base release counter. Installed Android version codes are
`10 * counter` for the universal APK and AAB, and `10 * counter + suffix` for ABI
APKs: `armeabi-v7a=1`, `arm64-v8a=2`, `x86=3`, `x86_64=4`. For counter 13 these
are 130 and 131–134. Increment the base counter for every release; never assign
an ABI digit above the counter. This makes the next release newer across all
distribution channels.

CI signs, checks, uploads, and audits all five APKs. Zapstore selects
`PsstPsst-android-arm64.apk` for ARM64 devices. F-Droid has four build entries, each selecting one ABI
and its matching `PsstPsst-android-<architecture>.apk` reference binary. Its
`VercodeOperation` list applies the same suffixes when checking tags.

Public APK filenames use `universal`, `arm32`, `arm64`, `x86`, and `x64`.
The ABI-specific names map to `armeabi-v7a`, `arm64-v8a`, `x86`, and `x86_64`,
respectively. Gradle output paths continue to use the Android ABI identifiers.
See F-Droid's [ABI split guide](https://f-droid.org/en/docs/Submitting_to_F-Droid_Quick_Start_Guide/#setup-abi-split).

Store copy and the icon live in `fastlane/metadata/android/en-US/`. Keep
`title.txt`, `short_description.txt` (under 80 characters),
`full_description.txt`, and `changelogs/<versionCode>.txt` (at most 500
characters) up to date before each release tag. GitHub draft release notes use
the matching version section from the root [CHANGELOG.md](../CHANGELOG.md).
Use the installed version codes for Fastlane changelog filenames: copy the
same Android summary to the universal code and all four ABI codes (for example,
130–134), rather than using only the base counter from `app.json`.

Changelog conventions:

- Maintain `CHANGELOG.md` and the Android Fastlane summary manually. Keep
  versions in reverse chronological order, using `## [<version>]` headings.
  Before tagging, add the matching release version section.
- In `CHANGELOG.md`, write shared changes directly under the version heading.
  Put platform-specific changes under level-three headings such as `Android`,
  `iOS`, `Desktop`, or an individual desktop OS. Omit empty platform headings.
  The complete changelog has no store character limit.

- Android Fastlane changelogs include only changes that affect Android users.
  Omit iOS-only, Electron-only, and other platform-specific changes.
- Write concise English for users, describing visible changes and benefits.
  Avoid implementation details, internal terminology, and commit-by-commit lists.
- Order entries by type: additions, improvements, then fixes. Keep entries of
  the same type together without type headings.
- Within each group, list the most important changes first, prioritizing message
  reliability and data integrity over smaller usability or visual changes.
- Use short bullets and combine only related changes. Keep unrelated changes
  in separate bullets; never combine them just to save characters.
- Keep the entire Android Fastlane summary within 500 characters, including
  the version title.

Android phone screenshots live in `images/phoneScreenshots/1.png` through
`6.png` in listing order. Use the same files when uploading phone screenshots
in Google Play Console with the Play-specific 512 × 512 icon and 1024 × 500 feature
graphic linked in the [store artwork index](../resources/store/README.md). Refresh
the Fastlane icon and Google Play icon from `assets/images/icon.png` when branding
changes.

The root `zapstore.yaml` selects the official stable GitHub ARM64 APK and reads this
Fastlane directory. After committing and pushing the metadata and publishing
the GitHub release, check APK selection without publishing:

```sh
zsp check zapstore.yaml
```

Use `zsp` for first-time setup or to create the app ownership claim required by
zsp v2. Preserve the checked-in source, ARM64 APK match pattern, and Fastlane
selection when reviewing wizard edits. Configure `SIGN_WITH` with the claim's
Nostr identity or an authorized delegate, preferably through a NIP-46 bunker.
Then publish:

```sh
zsp publish zapstore.yaml
```

This last command publishes publicly; `zsp check` only verifies and reads state.
Leave release notes to the selected GitHub release rather than hard-coding
the first version's changelog in `zapstore.yaml`.

The disabled F-Droid submission draft lives in
[`fdroid/metadata/chat.psstpsst.app.yml`](../fdroid/metadata/chat.psstpsst.app.yml).
Complete the toolchain, release-commit, signing-fingerprint, and reproducibility
steps in [`fdroid/README.md`](../fdroid/README.md) before submitting it. Local
YAML validation does not establish F-Droid build or inclusion readiness.

The APK asset has a stable basename, while F-Droid's `Binaries` URL remains
versioned by the `v%v` release-tag path. This gives each reproducibility check a
version-specific URL without putting the version in the APK filename.

For Zapstore, publish the signed APK as a public GitHub Release asset first.
Install the official `zsp` publisher, then run `zsp`, selecting
`https://github.com/codytseng/psstpsst` as the release source. Review the generated
`zapstore.yaml` before adding it to version control. The first publish links the
APK certificate to the developer's Nostr identity and requires access to the
keystore. Nostr event signing is separate from Android APK signing. For future
automation, Zapstore recommends a NIP-46 bunker through `SIGN_WITH`; the current
workflow neither reads this variable nor publishes to Zapstore. Follow the
[Zapstore publishing guide](https://zapstore.dev/help/publish).

For the official F-Droid repository, submit source and a build recipe to
`fdroiddata`; uploading a GitHub APK alone does not list the app. F-Droid normally
builds and signs apps itself. To distribute this developer-signed APK, the recipe
must reproduce it and specify the upstream binary URL and allowed signing
certificate fingerprint (`Binaries`/`binary` and `AllowedAPKSigningKeys`). F-Droid
can then verify the APK without receiving the private key.

The `v0.2.2` APK did not pass that reproducibility check because it used Expo
prebuilt modules while the F-Droid-compliant rebuild compiled them from source.
Starting with the next release, GitHub uses the same pinned F-Droid container,
source directory, source-built Expo modules, Node/npm, JDK, Gradle, SDK, NDK,
CMake, and commit timestamp as the F-Droid recipe. A successful GitHub build is
still not sufficient: compare the signed release candidate with an independent
F-Droid recipe build before enabling a new build block.
Mobile notifications use the project's local native module. CI rejects FCM and
the removed notification SDK in Android's release runtime dependency tree.
Android barcode scanning uses ZXing-C++ through the patched Expo Camera module.
CI rejects ML Kit dependencies and checks the APK for its libraries, models, and
class references, as well as the ZXing-C++ reader for each packaged ABI. See
[Android QR scanning](./ANDROID_QR_SCANNER.md) for maintenance and testing.
These checks do not replace a complete license and binary audit. Retaining a
single signature across GitHub, Zapstore, and F-Droid is the intended path;
using F-Droid's own signature instead prevents ordinary cross-channel updates.
See F-Droid's [inclusion policy](https://f-droid.org/docs/Inclusion_Policy/)
and [reproducible builds guide](https://f-droid.org/docs/Reproducible_Builds/).

## Electron builds and updates

Build the main process, preload, database and Noise workers, and production renderer
without creating an installer:

```bash
npm run electron:build
```

Create artifacts for the current host platform:

```bash
npm run electron:package
```

Electron Builder writes artifacts to `release/`:

- macOS: DMG and ZIP; local packaging disables certificate signing and notarization
- Windows: x64/arm64 NSIS
- Linux: x64/arm64 AppImage and DEB

Public release asset basenames intentionally omit the application version. The
Git tag identifies the release, while Electron update metadata retains the
version and checksum. Keep these basenames stable so public download links can
use GitHub's `/releases/latest/download/<asset>` form without changing for each
release.

Do not switch a public `latest/download` link until the latest published release
contains the stable basename. Before rolling `latest` back to an older release,
ensure that release also contains stable-name assets or the public links will
return `404`.

Linux x64 artifacts use the target's architecture spelling: `linux-x86_64.AppImage`
and `linux-amd64.deb`. ARM64 artifacts use `linux-arm64` for both targets. Keep
the release workflow's required asset names aligned with these output names.

Build Electron on each target operating system because the application includes
platform-native dependencies and a host-specific Nearby helper.

On macOS, `electron:build:native` also builds the in-process notification permission
bridge with Xcode's Clang and the lockfile's build-only `node-api-headers`. Its
universal `.node` binary and header license are packaged outside ASAR and signed
with the app. Verify notifications in a signed build: first authorization, denial,
opening System Settings, and toggling OS permission while the settings screen is
open. The in-app toggle must refresh when returning to the app.

Production packaged builds check the public `codytseng/psstpsst` GitHub Releases feed after
startup and when the window returns to the foreground, at most roughly once per
24 hours. The last attempt time persists across restarts; manual checks in
Me → Check for updates bypass this interval and can reopen skipped or deferred
updates. Checks do not open a window until an update is available. The independent
update window displays download progress and can close without cancelling the
download. Later defers reminders for 24 hours; Skip this version persists only for
that release. Both choices survive restarts and never prevent manual checks.
A new version is never downloaded automatically, and a downloaded
version is never installed on quit: the user confirms each phase separately.
The updater supports the signed macOS DMG/ZIP, Windows NSIS, and Linux AppImage
targets.

Development and unpackaged builds open a simulated update window on manual
checks, without querying the production feed or installing application files.
They never check automatically. Preview release notes stay in English; window
controls follow the application language.

The update window requests full changelogs from the GitHub provider, retaining
version headings for available releases newer than the installed version and
no newer than the target. GitHub’s feed may omit older releases; the window links
to full release history rather than claiming unavailable notes are complete.

The publish configuration creates the platform update metadata (`latest-mac.yml`,
Linux's architecture-aware files, and the separate
`latest-x64.yml`/`latest-arm64.yml` Windows channels). To build and upload one
platform directly to a draft GitHub release, load `GH_TOKEN` from your secret
manager into the environment, then run:

```bash
npm run electron:publish
```

Keep the release as a draft until every platform artifact and metadata file is
present, then publish it. Update `desktop/package.json`'s version before building.
macOS updates require signing and notarization; Windows releases should also be
signed before public distribution. Final publication and full platform
verification are intentionally manual.

## iOS: compile, archive, and distribute

Use a Mac with Xcode 26.4 or newer compatible with Expo SDK 57, the iOS SDK and
simulator runtime, CocoaPods, and Node.js 22. Select the full Xcode installation:

```bash
sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer
xcodebuild -version
pod --version
npm ci
```

Complete Xcode's first-launch setup and license prompts before building. See the
[Expo SDK 57 requirements](https://docs.expo.dev/versions/v57.0.0/).

Starting in April 2027, App Store Connect requires the iOS 27 SDK or newer.
Use Xcode 27 or newer for these archives and regenerate the iOS project with
`npm run ios:prebuild`. Expo SDK 57 uses `ios.enableSceneSupport` in
`expo-build-properties` to start the app through UIKit's scene lifecycle, as
required for builds using the iOS 27 SDK. Verify the archive SDK and test a cold
launch, deep links, notification opens, and sharing on an iOS 27 device before
uploading. See the [Apple submission requirements](https://developer.apple.com/app-store/submitting/)
and [Expo scene lifecycle guide](https://github.com/expo/fyi/blob/main/ios-scene-lifecycle.md#staying-on-sdk-57-with-xcode-27).

After changing native dependencies or their patches, run
`node --test scripts/ios-dependency-fixes.test.mjs` on macOS. These native probes
cover long-press activation/cancellation and binary-data dynamic type equality;
also build the iOS Release configuration to verify integration with UIKit and JSI.

### Simulator and device development

Start Metro with `npm start`, then run `npm run ios:dev` in another terminal and
select a simulator or attached device. The script compiles, installs, and opens
the app. A simulator does not need a distribution certificate. For a physical
device, sign in under **Xcode > Settings > Accounts**, enable Developer Mode on
the device, and select your team for app signing. Test Bluetooth and background
behavior on physical devices.

For a release-mode device build with bundled JavaScript:

```bash
npm run ios:prebuild
npm run ios:build
```

This installs a standalone production build without a Metro server; it does not
export an IPA or create a TestFlight submission. `ios:prebuild` replaces the
generated iOS project, so preserve native customizations in app config or plugins.
Repeat prebuild when switching environments or changing native configuration,
plugins, or dependencies; subsequent builds can use `ios:build` directly.

### Signing configuration and archive

TestFlight and App Store distribution require Apple Developer Program membership
and an App Store Connect app record. The macOS Developer ID `.p12` is not an iOS
distribution identity. Xcode can manage iOS certificates and provisioning
profiles through automatic signing.

1. In `app.json`, set `expo.ios.appleTeamId` to your team's ID so the setting
   survives regeneration. Keep `with-ios-signing` before target-creating plugins
   in the plugins array: it applies the team after those plugins create extensions.
   Keep `expo.ios.bundleIdentifier` registered to that
   team. Increment `expo.ios.buildNumber` before each new uploaded build.
2. Generate the iOS project and open the workspace:

   ```bash
   npm run ios:prebuild
   xed ios
   ```

   Prebuild installs pods. If dependency installation was skipped, run
   `npx pod-install` before opening the workspace. `--clean` replaces the generated
   directory: save durable changes in app config or plugins first.

3. Select the **PsstPsst** scheme. For both the app and the
   **expo-sharing-extension** target, choose the same team under **Signing &
   Capabilities** and enable automatic signing. With current config, register:

   | Item                                       | Identifier                                 |
   | ------------------------------------------ | ------------------------------------------ |
   | Main application                           | `chat.psstpsst.app`                        |
   | Share extension                            | `chat.psstpsst.app.expo-sharing-extension` |
   | Shared App Group, enabled for both targets | `group.chat.psstpsst.app`                  |

   If you change these defaults, update the Expo app/plugin configuration and
   the corresponding Apple identifiers together. Confirm generated entitlements
   and provisioning profiles include the App Group.

4. Choose **Any iOS Device (arm64)** or the equivalent generic device destination,
   then **Product > Archive**. A simulator destination cannot create an App Store
   archive. Confirm the archive contains the app and share extension.
5. In Organizer, choose **Validate App**, then **Distribute App > App Store
   Connect** to upload. After processing, configure TestFlight testers or submit
   the version for App Review in App Store Connect. Complete the privacy and
   export-compliance questions based on the application's actual behavior.

For a command-line archive after signing is configured:

```bash
npm run ios:archive
```

The `.xcarchive` is an archive, not an installable `.ipa`. Use Organizer's
distribution/export flow to export an IPA for the intended distribution method
or upload to App Store Connect. No iOS GitHub Secrets are consumed by the current
workflow. See Apple's [distribution guide](https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases)
and Expo's [local release guide](https://docs.expo.dev/guides/local-app-production/).

## Version and release checklist

Release versions use `YY.M.PATCH` calendar versioning: the two-digit year, the
calendar month without a leading zero, and the release sequence within that
month starting at 1. For example, the first release in September 2026 is
`26.9.1` and its tag is `v26.9.1`.

Release commit messages must be exactly `chore(release): v<version>`, such as
`chore(release): v26.11.1`, without additional words.

1. Set the root and desktop `package.json` versions and `app.json`'s
   `expo.version` to the same release version. Update the root and desktop
   workspace versions in the lockfile too. The tag must match exactly, for
   example `v26.9.1`. Even a version-only lockfile edit changes the license input
   hash: run `npm run licenses:generate`, `npm run licenses:check`, and
   `npm run licenses:test`, then commit the generated changes before tagging.
2. Increase `app.json`'s `expo.android.versionCode` for each Android update and
   `expo.ios.buildNumber` for each iOS upload. Both are maintained explicitly;
   neither is derived from CI run numbers. Use the same Android version code
   across channels for the same release. Update the F-Droid recipe and its build
   command example, and name the Fastlane changelog after that version code.
   Update `CHANGELOG.md` for the release version and the Android Fastlane
   summary for Android users.
3. Configure all five macOS and all four Android secrets before the first tag
   run. Windows signing remains separately configured through `WIN_CSC_LINK`
   and `WIN_CSC_KEY_PASSWORD`.
4. Run `Build Apps` manually on the reviewed branch. Check signature fingerprints,
   macOS notarization, installation, and upgrades from the prior release. For an
   F-Droid candidate, independently rebuild the Android APK from its final commit
   and verify the signed candidate with F-Droid's signature-copy comparison.
5. Push the matching version tag when ready. Review the resulting draft Release
   and publish it only when its installers and update metadata are complete.
6. Publish the release to Zapstore and follow up on the F-Droid build recipe and
   reproducibility checks. Build and distribute iOS separately through Xcode.

## Third-party notices

Before packaging, run `npm run licenses:check` and `npm run licenses:test`.
Dependency changes must refresh the reviewed notices and generated offline catalog
as described in [open-source notices](OPEN_SOURCE_NOTICES.md), including the
platform-specific inventory review and fresh-install offline checks.
