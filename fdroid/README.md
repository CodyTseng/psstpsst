# F-Droid source builds

The [local recipe](metadata/chat.psstpsst.app.yml) is a reference copy of the
[upstream recipe](https://gitlab.com/fdroid/fdroiddata/-/blob/d13c5c958eeca1c5daff50e5241c6ee88cc66719/metadata/chat.psstpsst.app.yml).
Update it as needed.

F-Droid uses its [live recipe](https://gitlab.com/fdroid/fdroiddata/-/blob/master/metadata/chat.psstpsst.app.yml)
to detect version tags, read `app.json` and generate four ABI builds. Our own
release builds use [the Android build script](../scripts/build-android-reproducible.sh).

## Shared build configuration

Upstream CI and F-Droid use the official buildserver's Java 21 and Debian
Forky's Node.js/npm packages. There is no downloaded Node distribution, old
Bookworm repository, machine-specific `JAVA_HOME`, or exact Debian JDK patch
version requirement. The upstream container image remains pinned by digest;
actual Java, Node, and npm versions are recorded in its build log.

The lockfile and reviewed `patch-package` patches select the framework inputs:

- The React Native Gradle plugin and Expo KSP use a Java 21 compiler. The
  application and Android libraries retain Java/Kotlin bytecode target 17.
- Gradle's generated `gradle-daemon-jvm.properties` selects Java 21 for the
  build runtime, independently of a developer's shell or IDE JDK selection.
- Expo Android modules build from source through `package.json` autolinking.
  Remove unused `local-maven-repo` directories before F-Droid scanning.
- `npm run android:prebuild` uses the template in the installed, lockfile-pinned
  Expo package. Config plugins own R8, resource shrinking,
  the production-only deterministic dev-server IP, unsigned release signing,
  and ABI version codes. Development builds retain Metro host discovery.
- All Android libraries, including Expo SQLite, use the same NDK as the Expo app.
- The reviewed Expo Application patch removes the unused Play Install Referrer
  dependency; its attribution API reports that it is unavailable. Release CI
  rejects this dependency if it returns.

F-Droid retains explicit, narrow scanner exceptions for Hermes and legitimate
Maven declarations. The init step explicitly removes the unused generated debug
keystore after prebuild; `scandelete` only handles dependency scanner findings.
The recipe then invokes Gradle directly in the generated
`android/` directory. Upstream-only dependency/APK checks stay in release CI.

## ABI outputs and verification

`app.json` stores the base release counter. Installed version codes are
`10 * counter + suffix`, with suffixes `armeabi-v7a=1`, `arm64-v8a=2`, `x86=3`,
`x86_64=4`; the universal APK and AAB use suffix 0. `VercodeOperation` tracks the
four ABI codes. Each entry selects its ABI through `reactNativeArchitectures`
and compares against its public `PsstPsst-android-<architecture>.apk` binary:
`armeabi-v7a → arm32`, `arm64-v8a → arm64`, `x86 → x86`, `x86_64 → x64`.

APK and AAB builds use separate Gradle invocations. APKs enable ABI splits;
the AAB disables them because AGP's R8 resource shrinker rejects multiple ABI
resource outputs when packaging a bundle. Verified APKs are staged before
switching the variant configuration, and the compiled native libraries are reused.

Upstream release CI builds the selected packages once in a clean container from
a source archive that excludes ignored dependencies, generated native projects,
previous outputs, and Git metadata. Working-tree source edits are included for
local verification, and the host supplies the commit timestamp. Release CI does
not perform a second build or compare independently rebuilt APKs. The later
signature-copy audit checks signing compatibility using the original unsigned
APKs; F-Droid's own build and signature verification remain the independent test.
The comparison script remains available for manual reproducibility checks before
an F-Droid submission. The long-lived signing key is never supplied to F-Droid.

For unreliable SDK download connections, set `ANDROID_SDK_ARCHIVES` to a local
directory of verified official SDK/NDK ZIPs. The script mounts it read-only and
copies the archives into each container's disposable sdkmanager cache. Installed
SDK directories and project build outputs are never shared between builds.
`ANDROID_NPM_CACHE` similarly accepts an npm cache prepared for Linux x64 from
the lockfile. Only `_cacache` is mounted and copied into the fresh container;
npm prefers cached downloads, fetches missing packages, and validates package
integrity. User npm configuration, credentials, installed dependencies, and
compiled outputs are not copied.
`ANDROID_GRADLE_DOWNLOADS` accepts a `wrapper/` directory containing downloaded
Gradle distributions and a `maven-files/` directory containing only upstream
`modules-2/files-2.1` artifacts. Gradle project caches, transformed artifacts, and
project build outputs are not shared.

CI restores and saves SDK ZIPs, npm `_cacache`, and Gradle distribution/Maven
downloads through `ANDROID_DOWNLOAD_CACHE`. Downloads are copied into disposable
container caches and exported on exit, including build failures. Installed SDKs,
`node_modules`, transformed artifacts, and project outputs are never cached.
Cache misses can download missing inputs; each independent build still compiles
from scratch. CI does not retry the entire build after compilation failures.

CI sets `ANDROID_GRADLE_JVMARGS=-Xmx8g -XX:MaxMetaspaceSize=1g` and
`ANDROID_GRADLE_WORKERS=2` for the 16 GiB runner. These explicit overrides pass
through clean prebuild; local and F-Droid builds retain their own defaults unless
the same variables are supplied. Gradle prints stack traces on failure, and CI
uploads reports, daemon logs, and memory/disk diagnostics from failed containers.

`ANDROID_KEEP_FAILED_CONTAINER=1` retains a failed container and its source
bind-mount snapshot for inspection. The output directory records the container ID and `source-snapshot.path`; remove both the container and that
snapshot after diagnosis. Successful containers and snapshots are still removed.
These diagnostic settings do not reuse project outputs between independent builds.

## Checking a release

Check that the four signed APKs are available under the matching release tag.
Monitor F-Droid's build and signature verification results. If a toolchain
change requires a recipe update, test it in a separate `fdroiddata` checkout
with `fdroid build --server chat.psstpsst.app:<ABI version code>` for each ABI.
Submit recipe changes upstream.

## References

- [CastLab metadata](https://gitlab.com/fdroid/fdroiddata/-/blob/master/metadata/app.fedilab.castlab.yml)
  demonstrates adapting React Native toolchains to Java 21.
- [evcc metadata](https://gitlab.com/fdroid/fdroiddata/-/blob/master/metadata/io.evcc.android.yml)
  demonstrates generating an Expo Android project and invoking Gradle directly.
- [PsstPsst's verified previous build](https://gitlab.com/codytseng98/fdroiddata/-/jobs/16771663400)
- [F-Droid ABI split guide](https://f-droid.org/en/docs/Submitting_to_F-Droid_Quick_Start_Guide/#setup-abi-split)
- [F-Droid reproducible builds](https://f-droid.org/en/docs/Reproducible_Builds/)
