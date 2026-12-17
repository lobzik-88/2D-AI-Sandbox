#!/bin/bash
# Keep the Gemma 4 26B A4B llama-server up inside an exclusive GPU window
# for the AI Town spike. Stop by removing .window-keep.
set -u
export PYTHONPATH=/home/hermes/work/gpu-orchestrator/src
CONFIG=/home/hermes/.config/gpu-orchestrator/models.json
CLI=(python3 -m gpu_orchestrator.cli --config "$CONFIG")
W=/home/hermes/work/ai-town

"${CLI[@]}" up memory_gemma4_26b || { echo "up failed"; exit 1; }

for i in $(seq 1 90); do
  if curl -sf http://127.0.0.1:8082/health >/dev/null 2>&1; then break; fi
  sleep 2
done
curl -s http://127.0.0.1:8082/health | head -c 300 > "$W/.gemma-health" 2>/dev/null || true
date -u +%FT%TZ > "$W/.window-start"
touch "$W/.window-open"

cleanup() {
  "${CLI[@]}" down --yes >/dev/null 2>&1 || true
  rm -f "$W/.window-open"
}
trap cleanup EXIT

while [ -f "$W/.window-keep" ]; do
  sleep 5
done
