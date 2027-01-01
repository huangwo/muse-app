"""录音采集与实时音量计算。"""
import threading
import time

import numpy as np
import sounddevice as sd


def rms_to_dbfs(samples):
    if len(samples) == 0:
        return -60.0
    rms = float(np.sqrt(np.mean(np.square(samples.astype(np.float64)))))
    return max(-60.0, min(0.0, 20.0 * np.log10(max(rms, 1e-9))))


class Recorder:
    def __init__(self, sample_rate=16000, max_seconds=300):
        self.sample_rate = sample_rate
        self.max_seconds = max_seconds
        self._lock = threading.Lock()
        self._chunks = []
        self._samples = 0
        self.db = -60.0
        self.started_at = 0.0
        self.stream = None
        self.limit_reached = False

    def start(self):
        self._chunks = []
        self._samples = 0
        self.db = -60.0
        self.limit_reached = False
        stream = sd.InputStream(
            samplerate=self.sample_rate, channels=1, dtype="float32",
            blocksize=1024, callback=self._callback,
        )
        try:
            stream.start()
        except Exception:
            stream.close()
            raise
        self.stream = stream
        self.started_at = time.monotonic()

    def _callback(self, indata, frames, _time_info, _status):
        chunk = indata[:, 0].copy()
        with self._lock:
            self.db = rms_to_dbfs(chunk)
            if self._samples + frames <= self.sample_rate * self.max_seconds:
                self._chunks.append(chunk)
                self._samples += frames
            else:
                self.limit_reached = True

    def stop(self):
        stream = self.stream
        self.stream = None
        if stream is not None:
            try:
                stream.stop()
            finally:
                stream.close()
        with self._lock:
            chunks = self._chunks
            self._chunks = []
            self.db = -60.0
        if not chunks:
            return np.array([], dtype=np.float32)
        return np.concatenate(chunks)
