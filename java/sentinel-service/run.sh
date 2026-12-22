#!/usr/bin/env sh
# Starts the SENTINEL HTTP service on port 8080 (or the port given).
set -e
cd "$(dirname "$0")"
rm -rf build
javac -encoding UTF-8 -d build $(find src/main -name "*.java")
java -Dsentinel.data=../../data -cp build com.larkspur.sentinel.SentinelServer "${1:-8080}"
