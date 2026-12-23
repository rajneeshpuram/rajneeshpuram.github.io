#!/usr/bin/env python3
"""
One-time bootstrapper: builds `library/` (series.json, talks.ndjson, transcripts/{id}.tsv)
from the legacy `osho-sync-pipeline` directory (zero pip dependencies).

- `series.json` includes ALL known Osho series (with `expectedTalks`), even those with 0 ready talks.
- `talks.ndjson` and `transcripts/{id}.tsv` include ONLY complete, QA-verified, aligned talks.
- Each TSV row has 3 columns: `t \t b \t text` (single contiguous cut-point; no end marker).

Usage:
  python3 scripts/bootstrap_library.py --overwrite
  python3 scripts/bootstrap_library.py --overwrite --refresh-archive
"""

import argparse
import json
import os
import re
import shutil
import sys
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

DEFAULT_PIPELINE_DIR = Path("/Users/omkar.tenkale/Documents/personal/osho-sync-pipeline")
IA_ITEMS = ["osho-audio-discourses-collection", "osho-shiksha-main-kranti-22"]
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124 Safari/537.36"


def clean_tsv_text(s: str) -> str:
    return re.sub(r"[\t\r\n]+", " ", str(s or "")).strip()


def archive_folder_url(item: str, folder: str) -> str:
    parts = [urllib.parse.quote(p) for p in folder.split("/") if p]
    suffix = "/".join(parts) + ("/" if parts else "")
    return f"https://archive.org/download/{item}/{suffix}"


def clean_archive_series_title(folder_name: str) -> str:
    t = str(folder_name or "")
    t = re.sub(r"\s*[–-]\s*osho\s*world\s*$", "", t, flags=re.I)
    t = re.sub(r"\s*#?\d+\s*[-–]\s*\d+\s*$", "", t)
    t = re.sub(r"^\d+\s*[-_.]\s*", "", t)
    return re.sub(r"\s+", " ", t).strip() or folder_name


def extract_ep_from_text(*candidates):
    for txt in candidates:
        if not txt:
            continue
        m = re.search(r"(?:^|[\s#_-])0*(\d{1,3})\s*(?:\.mp3)?$", str(txt).strip(), flags=re.I)
        if m:
            n = int(m.group(1))
            if n > 0:
                return n
    return None


def fetch_archive_mp3s_live():
    print("Querying Archive.org metadata API (2 calls)...", flush=True)
    all_mp3s = []
    for item in IA_ITEMS:
        req = urllib.request.Request(
            f"https://archive.org/metadata/{item}/files",
            headers={"User-Agent": UA},
        )
        with urllib.request.urlopen(req, timeout=60) as resp:
            meta = json.loads(resp.read().decode("utf-8"))
        for f in meta.get("result", []):
            name = f.get("name", "")
            if not name.lower().endswith(".mp3"):
                continue
            low = name.lower()
            lang = "en" if "/english/" in low else "hi"
            folder = "/".join(name.split("/")[:-1])
            fname = name.split("/")[-1]
            url = f"https://archive.org/download/{item}/" + "/".join(
                urllib.parse.quote(p) for p in name.split("/")
            )
            raw_len = str(f.get("length") or "")
            dur = float(raw_len) if raw_len.replace(".", "", 1).isdigit() else 0.0
            all_mp3s.append({
                "item": item,
                "lang": lang,
                "folder": folder,
                "folderName": folder.split("/")[-1] if folder else item,
                "file": fname,
                "url": url,
                "bytes": int(f.get("size") or 0),
                "dur": round(dur, 2),
            })
    return all_mp3s


def load_archive_mp3s(pipeline_dir: Path, refresh: bool):
    if refresh:
        return fetch_archive_mp3s_live()
    path = pipeline_dir / "sources" / "archive_mp3s.json"
    if not path.is_file():
        sys.exit(f"Missing {path} — re-run with --refresh-archive")
    return json.loads(path.read_text("utf-8"))


def load_lines_from_tx_json(path: Path):
    if not path or not path.is_file():
        return []
    rec = json.loads(path.read_text("utf-8"))
    raw = rec.get("c", "") if isinstance(rec, dict) else ""
    return [clean_tsv_text(ln) for ln in raw.splitlines() if clean_tsv_text(ln)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pipeline-dir", type=Path, default=DEFAULT_PIPELINE_DIR)
    ap.add_argument("--out-dir", type=Path, default=Path.cwd() / "library")
    ap.add_argument("--refresh-archive", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args()

    pipeline_dir = args.pipeline_dir.resolve()
    lib_dir = args.out_dir.resolve()

    if lib_dir.exists():
        if not args.overwrite:
            sys.exit(
                f"Abort: {lib_dir} already exists. Pass --overwrite ONLY before committing IDs."
            )
        shutil.rmtree(lib_dir)

    archive_mp3s = load_archive_mp3s(pipeline_dir, args.refresh_archive)
    mp3_by_url = {}
    folder_order = {}
    folder_mp3s = defaultdict(list)
    for m in archive_mp3s:
        mp3_by_url[m["url"]] = m
        fkey = (m["item"], m["folder"])
        if fkey not in folder_order:
            folder_order[fkey] = len(folder_order)
        folder_mp3s[fkey].append(m)

    manifest_path = pipeline_dir / "sources" / "master_manifest.json"
    out_dir = pipeline_dir / "out"
    tx_root = pipeline_dir / "sources" / "transcripts"
    manifest = json.loads(manifest_path.read_text("utf-8")) if manifest_path.is_file() else []

    series_map = {}
    series_expected_eps = defaultdict(set)
    series_known_count = Counter()
    series_ready_talks = defaultdict(list)
    linked_archive_folders = set()
    seen_ow_talks = set()
    skipped = Counter()

    def ensure_ow_series(lang, s_slug, s_title, ia_rec=None):
        skey = ("ow", lang, s_slug)
        if skey not in series_map:
            series_map[skey] = {
                "title": (s_title or s_slug).strip(),
                "lang": lang,
                "sources": {
                    "oshoworld": {
                        "slug": s_slug,
                        "url": f"https://oshoworld.com/{s_slug}",
                    }
                },
                "_archive_rank": 10**9,
            }
        if ia_rec:
            fkey = (ia_rec["item"], ia_rec["folder"])
            linked_archive_folders.add(fkey)
            rank = folder_order.get(fkey, 10**9)
            if rank < series_map[skey]["_archive_rank"]:
                series_map[skey]["_archive_rank"] = rank
            if "archive" not in series_map[skey]["sources"]:
                series_map[skey]["sources"]["archive"] = {
                    "url": archive_folder_url(ia_rec["item"], ia_rec["folder"])
                }
        return skey

    # 1. Process matched manifest items: register series + keep ONLY verified aligned talks
    for item in manifest:
        lang = item.get("lang") or "en"
        s_slug = item["s"]
        ow_slug = item.get("t") or item["slug"]
        audio_url = item["audioUrl"]
        ia_rec = mp3_by_url.get(audio_url)

        skey = ensure_ow_series(lang, s_slug, item.get("seriesTitle"), ia_rec)
        seen_ow_talks.add((lang, s_slug, ow_slug))
        ep = item.get("ep") or extract_ep_from_text(ow_slug, item.get("title"))
        ep = int(ep) if isinstance(ep, int) and ep > 0 else None
        series_known_count[skey] += 1
        if ep:
            series_expected_eps[skey].add(ep)

        out_file = out_dir / f"{item['slug']}.json"
        if not out_file.is_file():
            skipped["not_aligned_yet"] += 1
            continue

        aligned_doc = json.loads(out_file.read_text("utf-8"))
        if aligned_doc.get("qa", {}).get("status") != "ok":
            skipped["qa_warn_excluded"] += 1
            continue

        lines = load_lines_from_tx_json(Path(item["txtPath"]))
        p_rows = aligned_doc.get("p") or []
        if not lines or len(p_rows) != len(lines):
            skipped["line_mismatch_excluded"] += 1
            continue

        dur = round(float(aligned_doc.get("dur") or item.get("audioDur") or 0.0), 2)
        size_bytes = int(aligned_doc.get("bytes") or item.get("audioBytes") or 0)
        if dur <= 0 or size_bytes <= 0:
            skipped["invalid_audio_meta_excluded"] += 1
            continue

        series_ready_talks[skey].append({
            "ep": ep,
            "title": (item.get("title") or ow_slug).strip(),
            "lang": lang,
            "lines": lines,
            "timings": p_rows,
            "audio": {
                "urls": [audio_url],
                "bytes": size_bytes,
                "dur": dur,
            },
            "sources": {
                "oshoworld": {
                    "slug": ow_slug,
                    "url": f"https://oshoworld.com/{ow_slug}",
                }
            },
        })

    # 2. Register remaining OshoWorld series & expected episode counts (no stub talks written)
    if tx_root.is_dir():
        for root, _, files in os.walk(tx_root):
            for fn in sorted(files):
                if not fn.endswith(".json"):
                    continue
                fpath = Path(root) / fn
                rec = json.loads(fpath.read_text("utf-8"))
                lang = rec.get("lang") or "en"
                s_slug = rec.get("s") or fpath.parent.name
                ow_slug = rec.get("t") or fpath.stem
                if (lang, s_slug, ow_slug) in seen_ow_talks:
                    continue
                seen_ow_talks.add((lang, s_slug, ow_slug))

                skey = ensure_ow_series(lang, s_slug, rec.get("seriesTitle") or s_slug)
                ep = extract_ep_from_text(ow_slug, rec.get("title"))
                series_known_count[skey] += 1
                if ep:
                    series_expected_eps[skey].add(ep)
                skipped["unmatched_oshoworld_excluded"] += 1

    # 3. Register Archive.org folders not already linked to an OshoWorld series (as empty series)
    for (item, folder), mp3s in folder_mp3s.items():
        if (item, folder) in linked_archive_folders:
            continue
        if "short-disclosures" in folder.lower():
            skipped["archive_short_excluded"] += len(mp3s)
            continue
        lang = mp3s[0]["lang"]
        skey = ("ia", lang, item, folder)
        folder_name = folder.split("/")[-1] if folder else item
        series_map[skey] = {
            "title": clean_archive_series_title(folder_name),
            "lang": lang,
            "sources": {
                "archive": {
                    "url": archive_folder_url(item, folder),
                }
            },
            "_archive_rank": folder_order.get((item, folder), 10**9),
        }
        series_known_count[skey] = len(mp3s)
        for m in mp3s:
            ep = extract_ep_from_text(Path(m["file"]).stem)
            if ep:
                series_expected_eps[skey].add(ep)
        skipped["archive_only_audio_excluded"] += len(mp3s)

    # 4. Deterministic ordering: English -> Hindi, Archive folder order, then title A-Z
    lang_rank = {"en": 0, "hi": 1}
    ordered_skeys = sorted(
        series_map.keys(),
        key=lambda k: (
            lang_rank.get(series_map[k]["lang"], 9),
            series_map[k]["_archive_rank"],
            series_map[k]["title"].lower(),
        ),
    )

    tx_out_dir = lib_dir / "transcripts"
    tx_out_dir.mkdir(parents=True, exist_ok=True)

    series_out = []
    talks_out_lines = []
    next_talk_id = 1
    series_with_talks = 0
    total_lines = 0
    monotonic_clamps = 0

    for sid, skey in enumerate(ordered_skeys, 1):
        sinfo = series_map[skey]
        tlist = series_ready_talks[skey]
        tlist.sort(key=lambda t: (t["ep"] if t["ep"] is not None else 999999, t["title"].lower()))

        max_ep = max(series_expected_eps[skey]) if series_expected_eps[skey] else 0
        expected_talks = max(series_known_count[skey], len(tlist), max_ep)

        series_out.append({
            "id": sid,
            "title": sinfo["title"],
            "lang": sinfo["lang"],
            "expectedTalks": expected_talks,
            "sources": sinfo["sources"],
        })

        if tlist:
            series_with_talks += 1

        for t in tlist:
            tid = next_talk_id
            next_talk_id += 1
            dur = t["audio"]["dur"]
            max_b = t["audio"]["bytes"] - 1

            tsv_rows = []
            prev_t = 0.0
            prev_b = 0
            for (t0, _t1, b0, _b1), text in zip(t["timings"], t["lines"]):
                ct = round(max(0.0, min(dur, float(t0))), 2)
                cb = max(0, min(max_b, int(b0)))
                if ct < prev_t or cb < prev_b:
                    monotonic_clamps += 1
                    ct = max(ct, prev_t)
                    cb = max(cb, prev_b)
                prev_t, prev_b = ct, cb
                tsv_rows.append(f"{ct:.2f}\t{cb}\t{text}")

            (tx_out_dir / f"{tid}.tsv").write_text("\n".join(tsv_rows) + "\n", "utf-8")
            total_lines += len(tsv_rows)

            talk_rec = {
                "id": tid,
                "seriesId": sid,
                "ep": t["ep"],
                "title": t["title"],
                "lang": t["lang"],
                "lines": len(tsv_rows),
                "audio": t["audio"],
                "sources": t["sources"],
            }
            talks_out_lines.append(json.dumps(talk_rec, ensure_ascii=False, separators=(",", ":")))

    (lib_dir / "series.json").write_text(
        json.dumps(series_out, indent=2, ensure_ascii=False) + "\n",
        "utf-8",
    )
    (lib_dir / "talks.ndjson").write_text(
        "\n".join(talks_out_lines) + "\n",
        "utf-8",
    )

    print(f"Built {lib_dir}")
    print(
        f"  Series in series.json:          {len(series_out):,} "
        f"({series_with_talks:,} with talks, {len(series_out) - series_with_talks:,} coming soon)"
    )
    print(
        f"  Verified aligned talks written: {len(talks_out_lines):,} ({total_lines:,} total lines)"
    )
    print(f"  Monotonic clamps applied:       {monotonic_clamps:,}")
    print("  Left out of library/ (kept in osho-sync-pipeline/):")
    for k, v in sorted(skipped.items()):
        print(f"    {k}: {v:,}")


if __name__ == "__main__":
    main()