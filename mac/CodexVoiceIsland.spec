# PyInstaller 打包配置：单架构 .app，之后用 merge_universal.sh 合并双芯片
import os

block_cipher = None
here = os.path.abspath(SPECPATH)

a = Analysis(
    [os.path.join(here, "app.py")],
    pathex=[here],
    binaries=[],
    datas=[],
    hiddenimports=[
        "AppKit", "Foundation", "Quartz", "ApplicationServices",
        "faster_whisper", "ctranslate2", "tokenizers",
    ],
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter"],
    cipher=block_cipher,
    noarchive=False,
)
pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="CodexVoiceIsland",
    debug=False,
    strip=False,
    upx=False,
    console=False,  # windowed，无终端窗口
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="CodexVoiceIsland",
)

app = BUNDLE(
    coll,
    name="Codex语音岛.app",
    icon=None,
    bundle_identifier="com.huangwo.codexvoiceisland",
    info_plist={
        "CFBundleName": "Codex语音岛",
        "CFBundleDisplayName": "Codex语音岛",
        "CFBundleShortVersionString": "1.0.0",
        "CFBundleVersion": "1.0.0",
        # 不在 Dock 显示，只留悬浮岛
        "LSUIElement": True,
        "NSMicrophoneUsageDescription":
            "Codex语音岛需要麦克风把你的语音转成文字。",
        "NSHighResolutionCapable": True,
    },
)
