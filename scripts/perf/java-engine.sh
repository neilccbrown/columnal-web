#!/usr/bin/env bash
# Runs scripts/perf/EnginePerf.java (the Java engine's counterpart of engine.ts) on a file made by
# genProject.ts.  Usage: scripts/perf/java-engine.sh <file.clmnl> [repeats] [--no-every-value]
# (Needs Java 21, and the Java engine built as compare-with-java.sh builds it.)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
[ -f "$ROOT/reference/jvm/importers/classpath.txt" ] || "$ROOT/scripts/golden/build-importers-jvm.sh"
CP="$(cat "$ROOT/reference/jvm/importers/classpath.txt")"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
javac -nowarn -encoding UTF-8 -proc:none -d "$TMP/classes" -cp "$CP" "$ROOT/scripts/perf/EnginePerf.java"
java -Duser.language=en -Duser.country=US -Dlog4j2.level=OFF -cp "$TMP/classes:$CP" perf.EnginePerf "$@"
