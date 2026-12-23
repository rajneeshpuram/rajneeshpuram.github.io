#!/usr/bin/env python3
"""
Compiles `library/` (series.json, talks.ndjson, transcripts/{id}.tsv)
into a single Brotli-compressed production bundle: `dist/osho-corpus.ndjson.br`.

Wire format (NDJSON):
  - Line 0: {"_meta":1,"series":[{"id":1,"title":"...","lang":"en","expectedTalks":11},...]}
  - Lines 1..N: {"k":1,"s":1,"e":1,"t":"...","l":"en","u":"...","d":58804,"b":26123456,"n":198,"c":"...","p":[dt_ds,db,...]}
    where `p` is flat 2-int delta-encoded (0.1s deciseconds & byte offsets)
    derived from the 3-column TSV (`t \t b \t text`).
"""

import argparse
import json
import sys
import time
from pathlib import Path

try:
    import brotli
except ImportError:
    sys.exit("Missing brotli package. Run inside your audio-ml venv or install brotli.")


def parse_tsv(tsv_path: Path, expected_lines: int, dur: float, total_bytes: int):
    raw_lines = tsv_path.read_text("utf-8").splitlines()
    if expected_lines and len(raw_lines) != expected_lines:
        raise ValueError(
            f"{tsv_path.name}: expected {expected_lines} lines, got {len(raw_lines)}"
        )

    texts = []
    p_flat = []
    prev_t_ds = 0
    prev_b = 0
    max_b = max(0, total_bytes - 1)

    for idx, line in enumerate(raw_lines):
        parts = line.split("\t", 2)
        if len(parts) != 3:
            raise ValueError(f"{tsv_path.name}:{idx + 1}: expected 3 TSV columns")
        t_sec = float(parts[0])
        b_off = int(parts[1])
        text = parts[2]

        if not (0.0 <= t_sec <= dur + 1.0):
            raise ValueError(f"{tsv_path.name}:{idx + 1}: t={t_sec} out of bounds (dur={dur})")
        if not (0 <= b_off <= max_b):
            raise ValueError(f"{tsv_path.name}:{idx + 1}: b={b_off} out of bounds (bytes={total_bytes})")

        t_ds = int(round(t_sec * 10))
        dt_ds = t_ds - prev_t_ds
        db = b_off - prev_b
        if dt_ds < 0 or db < 0:
            raise ValueError(f"{tsv_path.name}:{idx + 1}: non-monotonic (dt={dt_ds}, db={db})")

        p_flat.extend([dt_ds, db])
        texts.append(text)
        prev_t_ds = t_ds
        prev_b = b_off

    return "\n".join(texts), p_flat, len(raw_lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lib-dir", type=Path, default=Path("library"))
    ap.add_argument("--out-dir", type=Path, default=Path("dist"))
    ap.add_argument("--quality", type=int, default=9)
    args = ap.parse_args()

    lib_dir = args.lib_dir.resolve()
    out_dir = args.out_dir.resolve()
    series_path = lib_dir / "series.json"
    talks_path = lib_dir / "talks.ndjson"
    tx_dir = lib_dir / "transcripts"

    for p in (series_path, talks_path, tx_dir):
        if not p.exists():
            sys.exit(f"Missing required path: {p}")

    t0 = time.time()
    series_raw = json.loads(series_path.read_text("utf-8"))
    series_header = [
        {
            "id": int(s["id"]),
            "title": s["title"],
            "lang": s["lang"],
            "expectedTalks": int(s.get("expectedTalks") or 0),
        }
        for s in series_raw
    ]
    series_ids = {s["id"] for s in series_header}

    talks_lines = [l for l in talks_path.read_text("utf-8").splitlines() if l.strip()]
    out_lines = [json.dumps({"_meta": 1, "series": series_header}, ensure_ascii=False, separators=(",", ":"))]

    total_paras = 0
    seen_ids = set()

    for line_no, raw in enumerate(talks_lines, 1):
        talk = json.loads(raw)
        tid = int(talk["id"])
        if tid in seen_ids:
            sys.exit(f"Duplicate talk id {tid} at talks.ndjson:{line_no}")
        seen_ids.add(tid)

        sid = int(talk["seriesId"])
        if sid not in series_ids:
            sys.exit(f"Talk {tid} references unknown seriesId {sid}")

        audio = talk.get("audio") or {}
        urls = audio.get("urls") or []
        if not urls:
            sys.exit(f"Talk {tid} missing audio.urls")

        total_bytes = int(audio["bytes"])
        dur = float(audio["dur"])
        expected_lines = int(talk.get("lines") or 0)

        tsv_path = tx_dir / f"{tid}.tsv"
        if not tsv_path.is_file():
            sys.exit(f"Talk {tid} missing transcript file {tsv_path}")

        corpus_text, p_flat, line_count = parse_tsv(tsv_path, expected_lines, dur, total_bytes)
        total_paras += line_count

        rec = {
            "k": tid,
            "s": sid,
            "e": talk.get("ep"),
            "t": talk["title"],
            "l": talk["lang"],
            "u": urls[0],
            "d": int(round(dur * 10)),
            "b": total_bytes,
            "n": line_count,
            "c": corpus_text,
            "p": p_flat,
        }
        out_lines.append(json.dumps(rec, ensure_ascii=False, separators=(",", ":")))

    raw_bytes = ("\n".join(out_lines) + "\n").encode("utf-8")
    br_bytes = brotli.compress(raw_bytes, quality=args.quality)

    out_dir.mkdir(parents=True, exist_ok=True)
    bundle_path = out_dir / "osho-corpus.ndjson.br"
    bundle_path.write_bytes(br_bytes)

    manifest = {
        "builtAt": time.strftime("%Y-%m-%d %H:%M:%S"),
        "format": "osho-corpus-v4-single",
        "seriesCount": len(series_header),
        "talksCount": len(out_lines) - 1,
        "totalParagraphs": total_paras,
        "rawMB": round(len(raw_bytes) / 1048576, 2),
        "brotliMB": round(len(br_bytes) / 1048576, 2),
        "packTimeSec": round(time.time() - t0, 1),
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", "utf-8")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()