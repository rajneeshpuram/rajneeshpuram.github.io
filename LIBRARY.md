# LIBRARY.md — Canonical Osho Discourse Library Specification

> Authoritative schema and agent handover for `library/`. Read this before touching any file under `library/` or `scripts/`.

## 1. Purpose & Core Philosophy

`library/` is the **Git-tracked canonical source of truth** for every Osho series, discourse, transcript, and audio-to-transcript alignment in this project.

- **Not a production artifact:** The web app (`docs/`) never reads `library/` directly. A build compiler (`scripts/pack.py`) transforms `library/` into compressed, size-optimized bundles (`dist/`).
- **Source-agnostic identity:** Every series and talk owns a permanent integer ID minted here. External platforms (Archive.org, OshoWorld, future hosts) are recorded strictly as provenance under `sources` or media mirrors under `audio.urls`—never as primary keys.
- **Clarity over compression:** Files in `library/` are plain UTF-8 JSON, NDJSON, and TSV with full human-readable URLs and titles so diffs are inspectable in Git and editable in any text editor.
- **Binary production publish rule:** `library/` may hold incomplete or unaligned entries (for tracking worklists and displaying "Not available yet" in the app), but **only talks with `audioAligned: true` (verified audio + transcript + exact alignment) are compiled into playable production audio.**

---

## 2. Directory Layout

```text
rajneeshpuram.github.io/
  LIBRARY.md                 # This specification
  library/                   # Canonical source of truth (Git-tracked)
    series.json              # All known Osho series (pretty JSON array)
    talks.ndjson             # All known discourses (1 JSON object per line)
    transcripts/
      1.tsv                  # Talk #1: paragraph timings + byte ranges + text
      2.tsv
      ...
  scripts/                   # Data pipeline & build scripts
    bootstrap_library.py     # One-time import from legacy osho-sync-pipeline
    pack.py                  # Compiles library/ -> dist/ production bundles
  src/                       # Web app source
  docs/                      # GitHub Pages publish root (built app)