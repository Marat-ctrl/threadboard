#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/build-macos.sh qa
profile="$(uuidgen)"
result="$(mktemp -d /tmp/threadboard-native-XXXXXX)"
echo "QA evidence: $result"
app="$PWD/build/macos/Threadboard QA.app"
for phase in create reopen gallery; do
  /usr/bin/open -n -W -a "$app" --args --qa "$phase" "$profile" "$result"
  printf '%s: ' "$phase"; cat "$result/$phase.result"; echo
  grep -qx PASS "$result/$phase.result"
done
node --input-type=module - "$result" <<'JS'
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = process.argv[2];
const before = JSON.parse(readFileSync(join(dir,'fixture.json'),'utf8'));
const after = JSON.parse(readFileSync(join(dir,'roundtrip.json'),'utf8'));
assert.deepEqual(after, before);
console.log('Version 1 roundtrip verified.');
JS
mkdir -p docs/desktop/screenshots
cp "$result"/*.png docs/desktop/screenshots/
