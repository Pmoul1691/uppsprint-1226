#!/bin/bash
# Post-merge setup: bring the environment in sync after a task merge.
# Idempotent, non-interactive, fail-fast.
set -euo pipefail
cd "$(dirname "$0")/.."

# Python deps (backend) — pyproject.toml + uv.lock at repo root
uv sync

# Frontend deps
cd frontend
npm install --prefer-offline --no-audit --no-fund --legacy-peer-deps
