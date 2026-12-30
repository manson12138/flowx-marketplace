#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP"

# Public CPU runner. Pin both artifacts and verify bytes before unpacking/loading.
curl -fsSL --proto '=https' --retry 3 --max-time 120 -o llama.tar.gz \
  https://github.com/ggml-org/llama.cpp/releases/download/b13810/llama-b13810-bin-ubuntu-x64.tar.gz
echo 'b706b790b13ab9320bcfe9e1c6ea9c7d0bd67b9f29d6859cb7fa708b3fa6438d  llama.tar.gz' | sha256sum -c -
tar xzf llama.tar.gz
curl -fsSL --proto '=https' --retry 2 --max-time 600 -o reviewer.gguf \
  https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF/resolve/13fb94bfda8c8cf22497dc57b78f391a9acb426a/qwen2.5-coder-7b-instruct-q4_k_m.gguf
echo '509287f78cb4d4cf6b3843734733b914b2c158e43e22a7f4bf5e963800894d3c  reviewer.gguf' | sha256sum -c -
