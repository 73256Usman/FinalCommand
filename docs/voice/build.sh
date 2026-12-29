#!/bin/bash
# Builds alfred-voice.exe on Linux. It links to the engine files that FinalCommand 0.9.13 has (llama.cpp b13559).
# Needs: git, python3 with ziglang 0.17.1 (pip), llvm-dlltool, objdump, and the unpacked Windows package of llama.cpp b13559.
# Use: build.sh <folder with ggml.dll and ggml-base.dll> <work folder>
set -e
HERE=$(cd "$(dirname "$0")" && pwd); DLL=$(cd "$1" && pwd); mkdir -p "$2"; cd "$2"
[ -d lc ] || git clone -q --depth 1 -b b13559 https://github.com/ggml-org/llama.cpp lc
[ -d qt ] || { git clone -q https://github.com/ServeurpersoCom/qwentts.cpp qt; git -C qt checkout -q f7e9ad57e01b2fb6a3f55785d683e09a19cc0153; git -C qt apply "$HERE/alfred.patch"; }
mkdir -p imp; printf '#pragma once\n#define QWEN_VERSION "f7e9ad5"\n' > imp/version.h
[ -f "$HERE/version.h" ] && cp "$HERE/version.h" imp/
for d in ggml ggml-base; do
  { echo "LIBRARY $d.dll"; echo EXPORTS; objdump -p "$DLL/$d.dll" | awk '/\[Ordinal\/Name Pointer\]/{f=1;next} f&&NF==0{exit} f' | sed -E 's/.*\] +(\+base\[ *[0-9]+\] +[0-9a-f]+ +)?//'; } > imp/$d.def
  llvm-dlltool -m i386:x86-64 -d imp/$d.def -l imp/lib$d.a
done
python3 -m ziglang c++ -target x86_64-windows-gnu -O2 -std=c++17 -mcpu=x86_64_v2 -w -s -DNDEBUG -DGGML_MAX_NAME=64 -DQWEN_STATIC -DGGML_SHARED -DGGML_BACKEND_SHARED \
  -Ilc/ggml/include -Iqt/src -Iqt -Iimp -o alfred-voice.exe "$HERE/alfred-voice.cpp" qt/src/qwen.cpp qt/src/pipeline-tts.cpp qt/src/pipeline-codec.cpp imp/libggml.a imp/libggml-base.a -lshell32
