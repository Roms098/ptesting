#!/usr/bin/env bash
# Copies the game's rules into the online server's folder. Run after changing engine.js, then deploy.
set -euo pipefail
cd "$(dirname "$0")"
{
  echo '// @ts-nocheck'
  echo '// Written by ../build.sh from ../../engine.js. Do not edit.'
  echo 'const module: any = { exports: {} };'
  cat ../engine.js
  echo 'const E: any = module.exports;'
  echo 'export default E;'
} > room/engine.ts
