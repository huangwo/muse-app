#!/usr/bin/env bash
# 把 arm64.app 与 x86_64.app 合并成 Universal（双芯片）app。
# 用法: ./merge_universal.sh <arm64.app> <x86_64.app> <输出 universal.app>
set -euo pipefail

ARM_APP="${1:?用法: merge_universal.sh <arm64.app> <x86_64.app> <输出.app>}"
X86_APP="${2:?用法: merge_universal.sh <arm64.app> <x86_64.app> <输出.app>}"
OUT_APP="${3:?用法: merge_universal.sh <arm64.app> <x86_64.app> <输出.app>}"

rm -rf "$OUT_APP"
# 先以 arm64 包为骨架复制全部文件（非 Mach-O 文件两边一致）
cp -R "$ARM_APP" "$OUT_APP"

is_macho() {
  file -b "$1" | grep -q "Mach-O"
}

# 遍历 x86_64 包：Mach-O 与 arm64 版 lipo 合并；x86 独有的文件补拷
while IFS= read -r -d '' x86_file; do
  rel="${x86_file#"$X86_APP"/}"
  out_file="$OUT_APP/$rel"
  arm_file="$ARM_APP/$rel"
  if [ -f "$arm_file" ] && is_macho "$x86_file" && is_macho "$arm_file"; then
    # 已是双架构则跳过
    if lipo -archs "$arm_file" | grep -q "x86_64"; then
      continue
    fi
    tmp="$(mktemp)"
    lipo -create "$arm_file" "$x86_file" -output "$tmp"
    chmod +x "$tmp" || true
    mv "$tmp" "$out_file"
  elif [ ! -e "$out_file" ]; then
    mkdir -p "$(dirname "$out_file")"
    cp -R "$x86_file" "$out_file"
  fi
done < <(find "$X86_APP" -type f -print0)

# ad-hoc 签名（无开发者证书时也能在本机运行；首次打开需右键→打开）
codesign --force --deep --sign - "$OUT_APP"

echo "合并完成: $OUT_APP"
MAIN_EXE="$OUT_APP/Contents/MacOS/CodexVoiceIsland"
if [ -f "$MAIN_EXE" ]; then
  echo "主程序架构: $(lipo -archs "$MAIN_EXE")"
fi
