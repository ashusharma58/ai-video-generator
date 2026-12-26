"""STAND-IN VOICE, for pipeline testing only. Not one of the product's narrators.

Reads [{"id", "text"}] from a JSON file and writes <id>.wav plus <id>.json, where
the JSON has the same per-character `alignment` shape that ElevenLabs returns.
Timing is measured from the Kokoro model's own predicted phoneme durations. It is
exact per word; characters inside a word are spread evenly.

usage: standin_voice.py MODEL_DIR VOICE INPUT_JSON OUTPUT_DIR
"""
import json
import re
import sys
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
import onnx
import soundfile
from kokoro_onnx import Kokoro

RATE = 24000
# Output of the graph node that holds each phoneme's length in frames.
DURATION_NODE = "/encoder/Clip_output_0"


def load(model_dir: Path) -> Kokoro:
    """Exposes the model's internal phoneme durations as a graph output."""
    timed = model_dir / "kokoro-timed.onnx"
    if not timed.exists():
        model = onnx.load(str(model_dir / "kokoro-v1.0.onnx"))
        cast = onnx.helper.make_node("Cast", [DURATION_NODE], ["duration"], to=onnx.TensorProto.INT64)
        model.graph.node.append(cast)
        model.graph.output.append(onnx.helper.make_tensor_value_info("duration", onnx.TensorProto.INT64, None))
        onnx.save(model, str(timed))
    return Kokoro(str(timed), str(model_dir / "voices-v1.0.bin"))


def match_words(words: list[str], spoken: list[str], isolated: list[str]) -> list[tuple[int, float, float]]:
    """Maps each written word to (spoken group, start share, end share).

    The phonemizer sometimes joins short words ("of the") into one group, so this
    finds the best in-order grouping by comparing with each word said alone.
    """
    if len(words) == len(spoken):
        return [(i, 0.0, 1.0) for i in range(len(words))]
    n, m = len(words), len(spoken)
    best = {(0, 0): (0.0, 0)}
    for j in range(1, m + 1):
        for i in range(1, n + 1):
            for take in range(1, 4):
                if (i - take, j - 1) in best:
                    score = best[(i - take, j - 1)][0] + SequenceMatcher(None, "".join(isolated[i - take:i]), spoken[j - 1]).ratio()
                    if (i, j) not in best or score > best[(i, j)][0]:
                        best[(i, j)] = (score, take)
    if (n, m) not in best:
        raise ValueError("could not match the spoken words to the text")
    out, i = [], n
    for j in range(m, 0, -1):
        take = best[(i, j)][1]
        sizes = np.cumsum([0, *(max(1, len(p)) for p in isolated[i - take:i])], dtype=float)
        out[:0] = [(j - 1, sizes[k] / sizes[-1], sizes[k + 1] / sizes[-1]) for k in range(take)]
        i -= take
    return out


def speak(kokoro: Kokoro, voice: str, text: str) -> tuple[np.ndarray, dict]:
    parts, chars, starts, ends, clock = [], [], [], [], 0.0
    # One sentence at a time keeps each request inside the model's length limit.
    for sentence in re.findall(r"[^.!?]+[.!?]*\s*", text):
        words = sentence.split()
        phonemes = kokoro.tokenizer.phonemize(sentence.strip(), "en-gb")
        audio, _, timed = kokoro.create_timed(phonemes, voice, speed=0.95, is_phonemes=True)
        groups, current = [], []
        for t in timed:
            if t.phoneme == " ":
                if current:
                    groups.append(current)
                current = []
            else:
                current.append(t)
        if current:
            groups.append(current)
        spans = []
        for g in groups:
            sounds = [t for t in g if t.phoneme not in ".,!?;:—…\"()“”"] or g
            spans.append((sounds[0].start, sounds[-1].end))
        spoken = ["".join(t.phoneme for t in g) for g in groups]
        isolated = [kokoro.tokenizer.phonemize(w, "en-gb") for w in words] if len(words) != len(spoken) else []
        placed = match_words(words, spoken, isolated)
        cursor = 0
        for word, (g, lo, hi) in zip(words, placed):
            a, b = spans[g]
            start, end = clock + a + (b - a) * lo, clock + a + (b - a) * hi
            at = sentence.index(word, cursor)
            for ch in sentence[cursor:at]:
                chars.append(ch); starts.append(ends[-1] if ends else 0.0); ends.append(start)
            for k, ch in enumerate(word):
                chars.append(ch)
                starts.append(start + (end - start) * k / len(word))
                ends.append(start + (end - start) * (k + 1) / len(word))
            cursor = at + len(word)
        for ch in sentence[cursor:]:
            chars.append(ch); starts.append(ends[-1]); ends.append(ends[-1])
        pause = np.zeros(int(0.32 * RATE), dtype=np.float32)
        parts += [audio.astype(np.float32), pause]
        clock += (len(audio) + len(pause)) / RATE
    audio = np.concatenate(parts[:-1])
    return audio, {"characters": chars, "character_start_times_seconds": starts, "character_end_times_seconds": ends}


def main() -> None:
    model_dir, voice, source, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4])
    kokoro = load(model_dir)
    for item in json.loads(source.read_text()):
        audio, alignment = speak(kokoro, voice, item["text"])
        soundfile.write(out / f"{item['id']}.wav", audio, RATE)
        (out / f"{item['id']}.json").write_text(json.dumps(alignment))


if __name__ == "__main__":
    main()
