"""Codex 语音岛 macOS 版：悬浮录音、本地转写、粘贴回原来的 App。

与 Windows 版的差别：没有聊天框定位/草稿核验。录音开始时记住当前
前台 App，转写完成后切回该 App，用剪贴板 + Cmd+V 粘贴，提示
「已粘贴，请检查」。需要麦克风与辅助功能权限。
"""
import os
import sys
import threading
import time

from PySide6.QtCore import QObject, QRectF, QThread, QTimer, Qt, Signal, Slot
from PySide6.QtGui import QColor, QFont, QPainter, QPen
from PySide6.QtWidgets import QApplication, QMenu, QWidget

import autostart
import mac_insert
from recorder import Recorder

APP_SUPPORT_DIR = os.path.expanduser(
    "~/Library/Application Support/CodexVoiceIsland")
FIRST_LAUNCH_MARKER = os.path.join(APP_SUPPORT_DIR, ".first-launch-done")


def setup_first_launch():
    """首次运行默认开启开机自启动，之后尊重用户在菜单里的选择。"""
    if os.path.isfile(FIRST_LAUNCH_MARKER):
        return
    try:
        os.makedirs(APP_SUPPORT_DIR, exist_ok=True)
        autostart.enable()
        with open(FIRST_LAUNCH_MARKER, "w", encoding="utf-8") as f:
            f.write("1")
    except Exception:
        pass

FONT = "PingFang SC"


def model_location():
    if getattr(sys, "frozen", False):
        bundled = os.path.join(sys._MEIPASS, "asr_model")
        if os.path.isfile(os.path.join(bundled, "model.bin")):
            return bundled
    # 首次运行联网下载 tiny 模型（约 75 MB），之后走本地缓存
    return "tiny"


class ModelCache:
    """启动后后台准备模型，后续录音共用同一个实例。"""

    def __init__(self):
        self.ready = threading.Event()
        self.model = None
        self.error = None
        threading.Thread(target=self.load, daemon=True,
                         name="语音模型预加载").start()

    def load(self):
        try:
            from faster_whisper import WhisperModel
            self.model = WhisperModel(model_location(), device="cpu",
                                      compute_type="int8")
        except Exception as error:
            self.error = str(error)
        finally:
            self.ready.set()


class Transcriber(QObject):
    finished = Signal(str)
    failed = Signal(str)

    def __init__(self, audio, model_cache):
        super().__init__()
        self.audio = audio
        self.model_cache = model_cache

    @Slot()
    def run(self):
        try:
            if not self.model_cache.ready.wait(timeout=300):
                raise TimeoutError("模型准备超时，请检查首次下载网络")
            if self.model_cache.error:
                raise RuntimeError(self.model_cache.error)
            segments, _ = self.model_cache.model.transcribe(
                self.audio, language="zh", beam_size=2, best_of=1,
                vad_filter=True,
                condition_on_previous_text=False,
                initial_prompt="以下是简体中文编程语音输入，涉及 Codex、代码、函数、文件、命令和调试。",
            )
            result = "".join(segment.text for segment in segments).strip()
            self.finished.emit(result)
        except Exception as error:
            self.failed.emit(str(error))
        finally:
            self.audio = None


class Island(QWidget):
    def __init__(self):
        super().__init__()
        self.setWindowFlags(Qt.FramelessWindowHint
                            | Qt.WindowStaysOnTopHint | Qt.Tool)
        self.setAttribute(Qt.WA_TranslucentBackground)
        self.setAttribute(Qt.WA_ShowWithoutActivating)
        self.setWindowTitle("Codex 语音岛")
        self.state = "idle"
        self.recorder = Recorder()
        self.model_cache = ModelCache()
        self.target_app = None
        self.last_text = ""
        self.mouse_origin = None
        self.drag_offset = None
        self.dragged = False
        self.db = -60.0
        self.notice_deadline = 0.0
        self.notice = ""
        self._thread = None
        self._worker = None
        self.resize(28, 28)
        screen = QApplication.primaryScreen().availableGeometry()
        self.move(screen.right() - 80, screen.bottom() - 80)

        self.tick = QTimer(self)
        self.tick.timeout.connect(self.on_tick)
        self.tick.start(60)

    # ---- 状态与提示 ----
    def set_state(self, state):
        self.state = state
        right = self.x() + self.width()
        self.resize(196 if state != "idle" else 28, 28)
        # 展开时向左长，避免超出屏幕右边缘
        self.move(right - self.width(), self.y())
        self.update()

    def show_notice(self, message, seconds=5):
        self.notice = message
        self.notice_deadline = time.monotonic() + seconds
        self.set_state("notice")
        self.update()

    # ---- 录音与转写 ----
    def start_recording(self):
        if self._thread is not None:
            return
        # 先记住当前前台 App，粘贴时切回去
        self.target_app = mac_insert.frontmost_app()
        try:
            self.recorder.start()
        except Exception as error:
            self.show_notice(f"麦克风不可用：{error}", 8)
            return
        self.db = -60.0
        self.set_state("recording")

    def stop_recording(self):
        try:
            audio = self.recorder.stop()
        except Exception as error:
            self.set_state("idle")
            self.show_notice(f"录音失败：{error}", 8)
            return
        if len(audio) < self.recorder.sample_rate // 3:
            self.set_state("idle")
            self.show_notice("录音太短，请重试")
            return
        if self.recorder.limit_reached:
            self.show_notice("已达最长录音，正在转写", 4)
        self.set_state("processing")
        self._thread = QThread(self)
        self._worker = Transcriber(audio, self.model_cache)
        self._worker.moveToThread(self._thread)
        self._thread.started.connect(self._worker.run)
        self._worker.finished.connect(self.on_transcribed)
        self._worker.failed.connect(self.on_failed)
        self._worker.finished.connect(self._thread.quit)
        self._worker.failed.connect(self._thread.quit)
        self._thread.finished.connect(self._worker.deleteLater)
        self._thread.finished.connect(self.on_thread_finished)
        self._thread.start()

    def on_transcribed(self, text):
        self.set_state("idle")
        if not text:
            self.show_notice("没有识别到语音，请重试")
            return
        self.last_text = text
        self.insert_last_text()

    def insert_last_text(self):
        if not self.last_text:
            return
        ok, message = mac_insert.insert_text(self.last_text,
                                             self.target_app)
        if ok:
            self.last_text = ""
        self.show_notice(message, 6 if ok else 9)

    def on_failed(self, error):
        self.set_state("idle")
        self.show_notice(f"转写失败：{error}", 12)

    def on_thread_finished(self):
        self._thread.deleteLater()
        self._thread = None
        self._worker = None

    def on_tick(self):
        if self.state == "recording":
            self.db = self.recorder.db
            if self.recorder.limit_reached:
                self.stop_recording()
        if self.notice and time.monotonic() > self.notice_deadline:
            self.notice = ""
            if self.state == "notice":
                self.set_state("idle")
        self.update()

    # ---- 鼠标：点击麦克风开始/停止，拖动移动，右键菜单 ----
    def mousePressEvent(self, event):
        if event.button() == Qt.LeftButton:
            self.mouse_origin = event.globalPosition().toPoint()
            self.drag_offset = self.mouse_origin - self.pos()
            self.dragged = False
        elif event.button() == Qt.RightButton:
            menu = QMenu(self)
            if self.last_text:
                menu.addAction("重试粘贴", self.insert_last_text)
                menu.addAction(
                    "复制文字",
                    lambda: QApplication.clipboard().setText(self.last_text))
                menu.addAction("放弃暂存文字", self.discard_text)
                menu.addSeparator()
            if not mac_insert.accessibility_trusted():
                menu.addAction("授权辅助功能（粘贴需要）",
                               lambda: mac_insert.accessibility_trusted(
                                   prompt=True))
            autostart_action = menu.addAction("开机自启动")
            autostart_action.setCheckable(True)
            autostart_action.setChecked(autostart.is_enabled())
            autostart_action.toggled.connect(self.toggle_autostart)
            menu.addSeparator()
            menu.addAction("退出", QApplication.instance().quit)
            menu.exec(event.globalPosition().toPoint())

    def toggle_autostart(self, checked):
        ok = autostart.enable() if checked else autostart.disable()
        if ok:
            self.show_notice(
                "已开启开机自启动" if checked else "已关闭开机自启动", 4)
        else:
            self.show_notice("开机自启动设置失败，请重试", 6)

    def discard_text(self):
        self.last_text = ""
        self.show_notice("已放弃暂存文字", 4)

    def mouseMoveEvent(self, event):
        if self.mouse_origin is None:
            return
        pos = event.globalPosition().toPoint()
        if (pos - self.mouse_origin).manhattanLength() > 5:
            self.dragged = True
            self.move(pos - self.drag_offset)

    def mouseReleaseEvent(self, event):
        if event.button() != Qt.LeftButton or self.mouse_origin is None:
            return
        was_click = not self.dragged
        self.mouse_origin = None
        self.drag_offset = None
        if not was_click:
            return
        # 展开后只有右侧麦克风是停止按钮
        if self.state != "idle" and event.position().x() < self.width() - 33:
            return
        if self.state in ("idle", "notice"):
            self.notice = ""
            self.start_recording()
        elif self.state == "recording":
            self.stop_recording()

    # ---- 绘制（与 Windows 版同款深色胶囊）----
    def paintEvent(self, _event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.Antialiasing)
        painter.setPen(Qt.NoPen)
        background = QRectF(1, 1, self.width() - 2, 26)
        painter.setBrush(QColor("#10131d"))
        painter.drawRoundedRect(background, 13, 13)
        painter.setPen(QPen(QColor("#303648"), 1))
        painter.setBrush(Qt.NoBrush)
        painter.drawRoundedRect(background, 13, 13)
        expanded = self.state != "idle"
        mic_x = self.width() - 14 if expanded else 14
        accent = QColor("#fc687e") if self.state == "recording" \
            else QColor("#65dfc2")
        painter.setPen(Qt.NoPen)
        painter.setBrush(accent if self.state == "recording"
                         else QColor("#252d3d"))
        painter.drawEllipse(QRectF(mic_x - 11, 3, 22, 22))
        self.draw_mic(painter, mic_x, 14,
                      QColor("#11141d") if self.state == "recording"
                      else QColor("#d6f9f0"))

        if expanded:
            painter.setPen(QColor("#f3f6fa"))
            painter.setFont(QFont(FONT, 11, QFont.DemiBold))
            if self.state == "recording":
                seconds = int(time.monotonic() - self.recorder.started_at)
                painter.drawText(9, 13,
                                 f"录音 {seconds // 60:02d}:{seconds % 60:02d}")
                painter.setFont(QFont(FONT, 10))
                painter.setPen(QColor("#98a6b9"))
                painter.drawText(9, 25, f"{self.db:.0f} dBFS")
                level = max(0.0, min(1.0, (self.db + 55) / 55))
                painter.setPen(Qt.NoPen)
                for index in range(7):
                    height = 5 + (index % 3) * 2 \
                        + (8 * level if index < level * 7 else 0)
                    painter.setBrush(accent if index < level * 7
                                     else QColor("#394454"))
                    painter.drawRoundedRect(
                        QRectF(104 + index * 8, 24 - height, 3, height),
                        2, 2)
            elif self.state == "processing":
                painter.drawText(9, 19, "快速转写中…"
                                 if self.model_cache.ready.is_set()
                                 else "准备语音模型…")
            elif self.notice:
                painter.setFont(QFont(FONT, 11))
                painter.setPen(QColor("#dce5ef"))
                text = painter.fontMetrics().elidedText(
                    self.notice, Qt.ElideRight, 154)
                painter.drawText(9, 19, text)
        painter.end()

    @staticmethod
    def draw_mic(painter, x, y, color):
        painter.setBrush(color)
        painter.setPen(Qt.NoPen)
        painter.drawRoundedRect(QRectF(x - 2.5, y - 6.5, 5, 10), 2.5, 2.5)
        painter.setBrush(Qt.NoBrush)
        painter.setPen(QPen(color, 1.3))
        painter.drawArc(QRectF(x - 5, y - 4, 10, 11), 180 * 16, 180 * 16)
        painter.drawLine(x, y + 7, x, y + 9)
        painter.drawLine(x - 3, y + 9, x + 3, y + 9)

    def closeEvent(self, event):
        if self.state == "recording":
            self.recorder.stop()
        if self._thread is not None and self._thread.isRunning():
            self._thread.quit()
            self._thread.wait()
        event.accept()


def main():
    if "--smoke-test-model" in sys.argv:
        import numpy as np
        from faster_whisper import WhisperModel
        model = WhisperModel(model_location(), device="cpu",
                             compute_type="int8")
        segments, _ = model.transcribe(
            np.zeros(16000, dtype=np.float32), language="zh",
            vad_filter=True)
        list(segments)
        return 0
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(True)
    setup_first_launch()
    island = Island()
    island.show()
    if "--smoke-test" in sys.argv:
        QTimer.singleShot(600, app.quit)
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
