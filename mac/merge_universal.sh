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
    arm_archs="$(lipo -archs "$arm_file" 2>/dev/null || true)"
    x86_archs="$(lipo -archs "$x86_file" 2>/dev/null || true)"
    # 两边架构完全相同（如 Frameworks/Python 两边都是 x86_64）直接保留一份
    if [ "$arm_archs" = "$x86_archs" ]; then
      continue
    fi
    # 抽取单架构切片再合并，避免 universal 文件重复切片报错
    tmp_arm="$(mktemp)"; tmp_x86="$(mktemp)"; tmp="$(mktemp)"
    if echo "$arm_archs" | grep -qw "arm64"; then
      lipo "$arm_file" -thin arm64 -output "$tmp_arm" 2>/dev/null || cp "$arm_file" "$tmp_arm"
    else
      cp "$arm_file" "$tmp_arm"
    fi
    if echo "$x86_archs" | grep -qw "x86_64"; then
      lipo "$x86_file" -thin x86_64 -output "$tmp_x86" 2>/dev/null || cp "$x86_file" "$tmp_x86"
    else
      cp "$x86_file" "$tmp_x86"
    fi
    if [ "$(lipo -archs "$tmp_arm" 2>/dev/null)" = "$(lipo -archs "$tmp_x86" 2>/dev/null)" ]; then
      rm -f "$tmp_arm" "$tmp_x86" "$tmp"
      continue
    fi
    lipo -create "$tmp_arm" "$tmp_x86" -output "$tmp"
    chmod +x "$tmp" || true
    mv "$tmp" "$out_file"
    rm -f "$tmp_arm" "$tmp_x86"
  elif [ ! -e "$out_file" ]; then
    mkdir -p "$(dirname "$out_file")"
    cp -R "$x86_file" "$out_file"
  fi
done < <(find "$X86_APP" -type f -print0)

# 删除 Frameworks 里的 dist-info 元数据目录（codesign --deep 会因它报错）
find "$OUT_APP/Contents/Frameworks" -maxdepth 2 -name "*.dist-info" -type d -exec rm -rf {} + 2>/dev/null || true
# ad-hoc 签名：先逐个签嵌套 Mach-O，再签 app 本体（不用 --deep）
find "$OUT_APP/Contents" -type f \( -name "*.dylib" -o -name "*.so" \) -print0 |
  while IFS= read -r -d '' lib; do
    codesign --force --sign - "$lib" 2>/dev/null || true
  done
codesign --force --sign - "$OUT_APP/Contents/MacOS/CodexVoiceIsland" 2>/dev/null || true
codesign --force --deep --sign - "$OUT_APP" 2>/dev/null || codesign --force --sign - "$OUT_APP" 2>/dev/null || echo "警告: app bundle ad-hoc 签名未完全通过，主程序与库已单独签名"

echo "合并完成: $OUT_APP"
MAIN_EXE="$OUT_APP/Contents/MacOS/CodexVoiceIsland"
if [ -f "$MAIN_EXE" ]; then
  echo "主程序架构: $(lipo -archs "$MAIN_EXE")"
fi
