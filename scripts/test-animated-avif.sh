#!/bin/bash
# Run against the same SDWebImage Pod and patched Swift source as the iOS app.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sd=ios/Pods/Headers/Public/SDWebImage
arch=$(uname -m)
xcodebuild -quiet -project ios/Pods/Pods.xcodeproj -target SDWebImage -sdk iphonesimulator \
  -configuration Debug ARCHS="$arch" CODE_SIGNING_ALLOWED=NO \
  SYMROOT="$work/sym" OBJROOT="$work/obj" CONFIGURATION_BUILD_DIR="$work/lib" build
xcrun --sdk iphonesimulator swiftc -target "$arch-apple-ios16.4-simulator" \
  -I ios/Pods/Headers/Public -I "$sd" -Xcc "-fmodule-map-file=$PWD/$sd/SDWebImage.modulemap" \
  -L "$work/lib" -lSDWebImage -Xlinker -ObjC node_modules/expo-image/ios/Coders/AnimatedAVIFCoder.swift \
  scripts/fixtures/animated-avif.swift -o "$work/avif-test"
xcrun simctl spawn "${1:-booted}" "$work/avif-test" "$PWD/scripts/fixtures/animated-avif.avif"
