"""开机自启动（LaunchAgent）。

在 ~/Library/LaunchAgents/ 放一个 plist，登录时由 launchd 拉起。
首次运行默认开启，之后可在右键菜单里开关。
"""
import os
import plistlib
import subprocess
import sys

LABEL = "com.huangwo.codexvoiceisland"
PLIST_PATH = os.path.expanduser(
    f"~/Library/LaunchAgents/{LABEL}.plist")


def _program_arguments():
    if getattr(sys, "frozen", False):
        # PyInstaller .app：sys.executable 就是 .app 内的可执行文件
        return [sys.executable]
    app_py = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                          "app.py")
    return [sys.executable, app_py]


def is_enabled():
    return os.path.isfile(PLIST_PATH)


def _launchctl(*args):
    try:
        result = subprocess.run(
            ["launchctl", *args],
            capture_output=True, text=True, timeout=10)
        return result.returncode == 0
    except Exception:
        return False


def enable():
    """写入 LaunchAgent 并加载，成功返回 True。"""
    try:
        os.makedirs(os.path.dirname(PLIST_PATH), exist_ok=True)
        plist = {
            "Label": LABEL,
            "ProgramArguments": _program_arguments(),
            "RunAtLoad": True,
            "KeepAlive": False,
        }
        with open(PLIST_PATH, "wb") as f:
            plistlib.dump(plist, f)
    except Exception:
        return False
    uid = os.getuid()
    # 新系统用 bootstrap，旧系统退回 load；已加载时 bootstrap 会
    # 失败，但 plist 已就位，下次登录照样自启，所以不算失败。
    if not _launchctl("bootstrap", f"gui/{uid}", PLIST_PATH):
        _launchctl("load", PLIST_PATH)
    return os.path.isfile(PLIST_PATH)


def disable():
    """卸载 LaunchAgent 并删除 plist，成功返回 True。"""
    uid = os.getuid()
    if not _launchctl("bootout", f"gui/{uid}/{LABEL}"):
        _launchctl("unload", PLIST_PATH)
    try:
        if os.path.isfile(PLIST_PATH):
            os.remove(PLIST_PATH)
    except Exception:
        return False
    return not os.path.isfile(PLIST_PATH)
