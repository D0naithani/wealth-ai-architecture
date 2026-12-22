#!/usr/bin/env sh
# Builds and tests the SENTINEL service. Requires JDK 17+; no other dependencies.
set -e
cd "$(dirname "$0")"
rm -rf build
javac -encoding UTF-8 -d build $(find src -name "*.java")
java -Dstdout.encoding=UTF-8 -Drepo.root=../.. -cp build com.larkspur.sentinel.SentinelTest
