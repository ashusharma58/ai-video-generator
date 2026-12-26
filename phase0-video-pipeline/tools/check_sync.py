"""Independent check of narration and timing.

Transcribes each finished video with a separate speech recogniser, then reports
any narration words it did not hear and how far each caption word's planned
start is from when the recogniser heard it.

usage: check_sync.py ASR_MODEL_DIR RUN_DIR...
"""
import json
import re
import statistics
import subprocess
import sys
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
import sherpa_onnx

RATE, FPS = 16000, 30


def plain(word: str) -> str:
    return re.sub(r"[^a-z0-9]", "", word.lower())


def heard_words(recogniser, audio: np.ndarray, offset: float) -> list[tuple[str, float]]:
    stream = recogniser.create_stream()
    stream.accept_waveform(RATE, audio)
    recogniser.decode_stream(stream)
    words: list[tuple[str, float]] = []
    for token, at in zip(stream.result.tokens, stream.result.timestamps):
        if token.startswith((" ", "▁")) or not words:
            words.append((token.strip(" ▁"), offset + at))
        else:
            words[-1] = (words[-1][0] + token, words[-1][1])
    return words


def main() -> None:
    model = Path(sys.argv[1])
    recogniser = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=str(model / "encoder.int8.onnx"), decoder=str(model / "decoder.int8.onnx"),
        joiner=str(model / "joiner.int8.onnx"), tokens=str(model / "tokens.txt"),
        num_threads=2, model_type="nemo_transducer")
    for run in map(Path, sys.argv[2:]):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(run / "video.mp4"), "-f", "f32le", "-ac", "1", "-ar", str(RATE), "-"], capture_output=True, check=True).stdout
        audio = np.frombuffer(raw, dtype=np.float32)
        planned, heard, start = [], [], 0
        for scene in json.loads((run / "timeline.json").read_text())["scenes"]:
            planned += [(w["text"], (start + w["start"]) / FPS) for c in scene["captions"] for line in c["lines"] for w in line]
            clip = audio[int(start / FPS * RATE):int((start + scene["frames"]) / FPS * RATE)]
            heard += heard_words(recogniser, clip, start / FPS)
            start += scene["frames"]
        matcher = SequenceMatcher(None, [plain(w) for w, _ in planned], [plain(w) for w, _ in heard], autojunk=False)
        gaps, differences = [], []
        for op, a0, a1, b0, b1 in matcher.get_opcodes():
            if op == "equal":
                gaps += [(heard[b0 + k][1] - planned[a0 + k][1]) * 1000 for k in range(a1 - a0)]
            else:
                differences.append(f"{' '.join(w for w, _ in planned[a0:a1])!r} heard as {' '.join(w for w, _ in heard[b0:b1])!r}")
        sizes = sorted(abs(g) for g in gaps)
        result = {
            "words": len(planned), "matched": len(gaps), "medianGapMs": round(statistics.median(gaps)),
            "p95GapMs": round(sizes[int(len(sizes) * 0.95)]), "within200ms": round(sum(s <= 200 for s in sizes) / len(sizes), 3),
            "differences": differences,
        }
        (run / "sync.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
        print(run.name, json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
