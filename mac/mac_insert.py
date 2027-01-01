"""macOS 文字插入：记住录音前的前台 App，转写后切回去用 Cmd+V 粘贴。

说明（诚实版）：
- 通用粘贴无法核验目标输入框里到底写了什么，所以成功提示只说
  「已粘贴，请检查」，不冒充已核验。
- 合成 Cmd+V 需要「辅助功能」权限（系统设置 → 隐私与安全性 →
  辅助功能）。没授权时把文字留在剪贴板，让用户手动 Cmd+V。
- 粘贴前保存原剪贴板纯文本，粘贴后延迟恢复，避免覆盖用户复制的内容。
  原剪贴板若是图片/文件等非文本内容，无法完整恢复，会保持转写文字。
"""
import threading
import time

try:
    from AppKit import NSWorkspace, NSPasteboard, NSPasteboardTypeString
    from Foundation import NSDictionary
    from Quartz import (
        CGEventCreateKeyboardEvent, CGEventPost, CGEventSetFlags,
        kCGEventFlagMaskCommand, kCGHIDEventTap,
    )
    from ApplicationServices import AXIsProcessTrusted, AXIsProcessTrustedWithOptions
    _HAS_PYOBJC = True
except Exception:  # 非 macOS 或未装 pyobjc 时允许导入，运行时降级
    _HAS_PYOBJC = False

# 键盘上 V 键的虚拟键码（ANSI 布局）
_KEYCODE_V = 9


def accessibility_trusted(prompt=False):
    """是否已获得辅助功能权限；prompt=True 时弹系统授权引导。"""
    if not _HAS_PYOBJC:
        return False
    try:
        if prompt:
            options = NSDictionary.dictionaryWithObject_forKey_(
                True, "AXTrustedCheckOptionPrompt")
            return bool(AXIsProcessTrustedWithOptions(options))
        return bool(AXIsProcessTrusted())
    except Exception:
        return False


def frontmost_app():
    """返回当前前台 App 对象（NSRunningApplication），失败返回 None。"""
    if not _HAS_PYOBJC:
        return None
    try:
        return NSWorkspace.sharedWorkspace().frontmostApplication()
    except Exception:
        return None


def _pasteboard_text():
    try:
        return NSPasteboard.generalPasteboard().stringForType_(
            NSPasteboardTypeString)
    except Exception:
        return None


def _set_pasteboard_text(text):
    pb = NSPasteboard.generalPasteboard()
    pb.clearContents()
    return bool(pb.setString_forType_(text, NSPasteboardTypeString))


def _send_cmd_v():
    for key_down in (True, False):
        event = CGEventCreateKeyboardEvent(None, _KEYCODE_V, key_down)
        CGEventSetFlags(event, kCGEventFlagMaskCommand)
        CGEventPost(kCGHIDEventTap, event)
        time.sleep(0.03)


def insert_text(text, target_app=None):
    """把 text 粘贴进 target_app（录音前的前台 App）。

    返回 (ok, message)：ok=True 表示已合成 Cmd+V（未核验结果）；
    ok=False 时文字留在剪贴板，message 说明原因。
    """
    if not text:
        return False, "没有可写入的文字"
    if not _HAS_PYOBJC:
        return False, "缺少 pyobjc，文字已保留，请手动复制"

    if not accessibility_trusted():
        _set_pasteboard_text(text)
        accessibility_trusted(prompt=True)
        return False, "未授权辅助功能：文字已复制，请手动 Cmd+V"

    old_text = _pasteboard_text()
    if target_app is not None:
        try:
            # NSApplicationActivateIgnoringOtherApps = 1 << 1
            target_app.activateWithOptions_(1 << 1)
        except Exception:
            pass
        time.sleep(0.35)  # 等目标 App 切到前台并恢复焦点

    if not _set_pasteboard_text(text):
        return False, "写入剪贴板失败，文字已保留，右键重试"
    time.sleep(0.05)
    try:
        _send_cmd_v()
    except Exception as error:
        return False, f"粘贴失败：{error}，文字在剪贴板可手动粘贴"

    if old_text is not None and old_text != text:
        def restore():
            time.sleep(1.2)
            # 只有剪贴板还是我们的文字时才恢复，避免覆盖用户新复制的内容
            if _pasteboard_text() == text:
                _set_pasteboard_text(old_text)
        threading.Thread(target=restore, daemon=True).start()
    return True, "已粘贴，请检查"
