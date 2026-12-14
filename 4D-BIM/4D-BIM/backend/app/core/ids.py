"""Snowflake-style 63-bit IDs: 41 bits time (ms since 2024-01-01) | 10 bits node | 12 bits sequence.

IDs are sent to the browser as strings because JavaScript numbers cannot hold 64-bit integers.
"""
import os
import threading
import time

_EPOCH_MS = 1704067200000  # 2024-01-01T00:00:00Z
_NODE_ID = int(os.getenv("NODE_ID", str(os.getpid() % 1024))) & 0x3FF
_lock = threading.Lock()
_last_ms = -1
_seq = 0


def generate_id() -> int:
    global _last_ms, _seq
    with _lock:
        now = int(time.time() * 1000)
        if now < _last_ms:  # clock moved backwards: wait
            now = _last_ms
        if now == _last_ms:
            _seq = (_seq + 1) & 0xFFF
            if _seq == 0:
                while now <= _last_ms:
                    now = int(time.time() * 1000)
        else:
            _seq = 0
        _last_ms = now
        return ((now - _EPOCH_MS) << 22) | (_NODE_ID << 12) | _seq
