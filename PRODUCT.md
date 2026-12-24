# PRODUCT.md — Rajneeshpuram (Osho Audio Player)
> Behavioral & functional source of truth. Feed this alongside `AI_MAP.md` when auditing features, verifying edge cases, or writing patches.

## 1. Product Philosophy & Scope
- **Offline-first, single-file PWA:** Runs as a zero-account, zero-tracking static web app hosted on GitHub Pages (`./` relative paths) and as a standalone local `file://` HTML build.
- **Single local store:** All catalog data, transcripts, alignment maps, cached MP3 blobs, user collections, listening history, and preferences live in one IndexedDB (`OshoAppDB`).
- **Out of scope (deferred):**
  - Incremental / remote catalog archive updates.
  - Remote dynamic feed updates for Home.
  - Bulk downloading an entire Series at once.
  - Dedicated "Background Audio" toggle in settings.

---

## 2. Boot Lifecycle

### 2.1 Splash Screen
- **Always shown** on cold launch while HTML/JS/DB initialize.
- **First-packet paint (2G-safe):** Splash markup and critical CSS live at the very top of `shell.html` before main styles/scripts.
- **Zero background flash:** `html`, `body`, `manifest.webmanifest`, and `.splash-cover` must share the same base background (`#121212`) so the viewport never flashes `#000000` before painting the splash.
- **Hold duration:** Minimum **1000 ms** visibility regardless of how fast the page/DB loads; stays visible longer if boot or HTML streaming takes >1000 ms.
- **Exit transition:** Circular **ripple reveal** into the next screen:
  - If `onboardingDone` is `false` → ripple reveals into **Onboarding**.
  - If `onboardingDone` is `true` → ripple reveals into **Main App**.
- **Pre-boot crash watchdog:** If startup throws an unhandled error or hangs >8s after `DOMContentLoaded`, dismiss splash and show `#bootFallback` (Reload, Reset App Cache, Copy Error) without wiping IndexedDB history.

### 2.2 First-Run Onboarding & Catalog Setup
- Tracked by a persisted boolean preference (`onboardingDone`).
- **Background download starts immediately** when onboarding begins so the ~30–36 MB `.ndjson.br` catalog downloads and extracts while the user moves through the slides.
- **Layout:** Horizontal step/slide flow with bottom dot indicators (active dot / total dots).
- **Slides:**
  1. **Welcome & Value Prop:** Introduces Rajneeshpuram and core features (catalog size, synchronized transcripts, offline downloads, private local library).
  2. **Content Language:** User selects `English`, `Hindi`, or `Both` (writes `prefs.contentLang`).
  3. **Offline & Install App:** Explains offline support and offers to install the PWA (triggers native install prompt if available, or manual instructions).
  4. **Catalog Finishing Gate:**
     - If background download/extraction is still running when the user finishes the slides, hold on a progress screen (`Finishing installation…` with resumable byte progress and Retry/Resume on network drop; local `.br` file picker available on `file://`).
     - User cannot enter the main app until catalog ingestion completes.
     - Upon completion, display the success checkmark state, set `onboardingDone = true`, and **ripple-reveal** into the Main App (matching the splash ripple transition).

---

## 3. Navigation, History & URL Sync
- **3 primary tabs:** `Home`, `Explore`, `You` — each maintaining an independent pushed-screen stack.
- **Back-press priority** (hardware back, browser back, or `Escape`):
  1. Close open modal / bottom sheet.
  2. Collapse expanded Player sheet.
  3. Pop top pushed screen in active tab.
  4. Step back through tab visit history.
- **Live URL query-parameter sync:**
  - Opening a **Series Detail** screen updates the URL to `?series=<seriesName>`.
  - Opening a **Collection Detail** screen (discourse or curated) updates the URL to `?collection=<id>`.
  - Navigating back removes the query parameter and restores the clean base URL.
  - Ensures users copying directly from the browser address bar get valid shareable links.
- **Deep-link boot routing:** Incoming `?series=`, `?collection=`, or `?collection=<slug>#<lineIndex>` URLs are parsed on boot and route directly to the target screen (with paragraph focus/highlight if `#lineIndex` is present).
- **Cold-boot session restore:** If listening history exists, restore the most recently played collection into the **collapsed mini-player** (paused, never auto-playing on launch).

---

## 4. Screen Specifications

### 4.1 Home Tab
- **Purpose:** Curated discovery feed and quick resumption.
- **Reactive to Content Language:** Changing `contentLang` updates shelves, picks, and series lists accordingly.
- **Sections:**
  1. **Continue Listening** (horizontal rail + "See all" sub-screen): Pinned items first, then recently completed collections/series.
     - **Series-level deduplication:** If a discourse belongs to a series, Continue Listening represents the **series** (never multiple cards for different discourses of the same series).
  2. **Your Collections:** User-saved Topic (query) collections, sorted by recency.
  3. **Today's Picks & Curated Shelves:** Daily deterministically shuffled collections (`Today's Picks` with Shuffle action, plus themed shelves like `Unconventional & Real World`, `People, Places & History`, `Inner Alchemy`).
  4. **Popular Series:** Ranked/shuffled discourse series linking to Series Detail.

### 4.2 Explore Tab & Bilingual Search
- **Explore Root:**
  - Top search bar trigger (`Search concepts, talks, or series…`).
  - Filterable list of all Discourse Series (including "Not available yet" series from `seriesCatalog`).
  - Language filter chips (`All`, `Hindi`, `English`). *(See Open Decision #1.)*
- **Search Screen:**
  - **Empty state:** Recent searches (removable/clearable) + "Try searching" curated topic chips (respecting `contentLang`) + `Surprise me` chip.
  - **Matching engine:** Local bilingual search (Hindi Devanagari normalization + English + cross-language synonym map + 1-edit typo tolerance for >=5-char English terms), cached in `db.query_cache`.
  - **Results sections (filtered by `contentLang`):**
    1. **Series** matches → opens Series Detail.
    2. **Discourse title** matches → opens Collection Detail.
    3. **Matching Passages:**
       - Summary header: `X matches across Y discourses`.
       - Primary CTA: `Save & Open` if no saved query collection exists for this query (with confirmation modal if >3,000 matches); `Open Collection` if a query collection for this query is already saved.
       - **Infinite scroll pagination:** Auto-loads additional matching passages as the user scrolls toward the bottom.
       - **Row tap behavior:** Tapping a matching passage opens the **Clip Preview Bottom Sheet** directly (does NOT push the parent discourse page).
  - **Filtered-out empty state:** If 0 matches exist in the selected language but matches exist in the other language, display a quick button to switch Content Language to `Both`.

### 4.3 Series Detail Screen
- **Header & Hero:** Floating Spotify-style scroll header, cover art, `Discourse Series` kicker, series title, availability count (e.g., `4 of 20 discourses available`).
- **Actions:** Play/Resume FAB (resumes latest listened or first incomplete playable discourse), Copy link, Overflow menu (`Mark series as complete` / `Mark series as unlistened`, `Copy link`). Avoid redundant duplicate menu actions where unnecessary.
  - `Mark series as complete`: Marks every clip across all available discourses in the series as listened. If the operation takes noticeable time, display progress feedback.
  - No bulk "Download series" button.
- **Segmented Series Progress Bar:**
  - **No entry animation.**
  - Divided into `expectedTalks` positional slots (reserving blank/unfilled slots for unavailable discourses so future additions fit in place).
  - Each available discourse occupies its own slot:
    - Completed discourse → full slot filled green.
    - Partially listened discourse → slot fills proportionally from the left edge of *that slot* (e.g., 50% of discourse 2/2 fills the 50%–75% band of the full bar, regardless of which clips inside discourse 2 were played).
    - Unlistened / unavailable discourse → slot remains unfilled.
- **Discourse List & Filter:**
  - Filter chips: `All` | `Available`.
  - **Available discourses:** Show cover, title, language, Offline badge (if fully cached), completion badge (`Done` / `X%`), or `Text` badge if unaligned. Tapping opens Collection Detail.
  - **Unavailable discourses:** Deduced from missing episode slots up to `expectedTalks`. Displayed dimmed (`Unavailable for now`). Tapping opens an informational bottom sheet explaining the discourse is not yet available with an `OK` button.

### 4.4 Collection Details Screen
Supports: **Discourse** (part of a series or standalone), **Query (Topic) Collection**, **Curated Collection**, **Manual / Liked**, and **Recents**.
- **Header & Hero:** Cover, type kicker, title, parent series + language (or `Across X discourses`).
- **Segmented Clip Progress Bar** (hidden on virtual views `Liked` / `Recents` / `Offline`):
  - **No entry animation.**
  - Download-manager-style **positional segment map**: each listened clip lights up its exact relative position in green rather than accumulating left-to-right.
- **Action Bar:**
  - **Download button:** Queues collection for offline MP3 caching; shows live ring progress (`Downloading X%` + `Manage` link to Offline screen); turns green/active when 100% of audio-capable clips are cached.
  - **Pin button (`Pin to Home` / `Unpin from Home`):**
    - Toast copy: `Pinned on Home` / `Unpinned from Home`.
    - **Series-scoped pinning:** For discourses belonging to a series, pinning applies to the parent series—every sibling discourse in that series reflects the pinned state, and Home Continue Listening displays one entry for the series. For query/curated/standalone collections, pinning applies to that collection.
  - **Copy link** (for shareable collections: discourse & curated).
  - **Overflow menu:** `Mark as complete` / `Mark as unlistened`, `Copy link`, `Pin to Home` / `Unpin from Home`, `Save to Your Collections` (curated only), `Remove offline audio` (if any cached), `Delete Collection` (query only), `Open [Parent Series]` (discourse in series).
  - **Play FAB:** Opens collection in Expanded Player and starts playback (or toggles current session).
- **Series Navigation & Scroll-to-Top:**
  - Previous discourse, Next discourse, and Open Series card for series discourses, plus a **Scroll to top** control. *(Exact top vs. bottom placement: see Open Decision #2.)*
- **Transcript Clip List:**
  - Infinite-scroll hydrated list of paragraphs.
  - **Full text always visible** (never truncated or line-clamped).
  - Metadata row per clip:
    - Active equalizer animation when currently playing.
    - **Offline icon** (shown only when clip audio is cached locally).
    - **Listened icon** (shown only when marked listened).
    - **Liked icon** (shown only when liked).
    - **Timestamp & duration** (e.g., `04:12 · 38s`).
    - Source discourse title (shown on multi-discourse collections).
  - Tapping the row or its `...` button opens the **Clip Preview Bottom Sheet**.

### 4.5 Clip Preview Bottom Sheet
Opened from Collection Details clip rows and Search matching passages.
- **Content:** Full clip text, discourse title + timestamp, inline audio preview player (play/pause button, scrub bar, elapsed time), and action menu.
- **Preview Audio & Autoplay State Machine:**
  - **Immediate pre-buffering:** As soon as the bottom sheet opens for a playable clip, begin fetching/caching the clip's MP3 bytes in the background regardless of whether autoplay is enabled.
  - **Main player interaction:** Starting preview audio pauses the main player (`#primaryAudio`). It does not auto-resume the main player on dismiss.
  - **Text tap:** Tapping the clip text inside the sheet toggles preview play/pause.
  - **Session autoplay flag (`S.autoplayBottomSheetAudio`):**
    - Defaults to **`false`** on every fresh app load.
    - When user manually clicks Play (or taps text to play), flag flips to **`true`**.
    - While `true`, opening any subsequent Clip Preview Bottom Sheet starts playing automatically (eliminates 2-click friction while browsing clips).
    - Flag resets to **`false`** **only** when the user manually clicks Pause (dismissing the sheet while playing keeps it `true`).
- **Menu Actions:**
  - `Open in Player` (loads parent collection in Expanded Player at this clip and plays).
  - `Like` / `Remove like`.
  - `Mark as listened` / `Mark as unlistened`.
  - `Copy link` (direct paragraph URL `?collection=<slug>#<lineIndex>`).
  - `Export MP3` (downloads raw MP3 slice).
  - `Open [Parent Discourse]` (shown when opened from Search or multi-discourse collections).
  - `Copy text` (copies quote + attribution).

### 4.6 Persistent Audio Player Sheet (Mini-bar & Expanded Player)
- **Sheet Physics:** Unified spring-physics sheet resting at collapsed (`0`, floating mini-bar above tab bar) or expanded (`1`, full-screen player). Supports tap, collapse button, and vertical swipe gestures on mini-bar, header, and top of feed.
- **Expanded Player Header:**
  - Left: Collapse chevron button.
  - Center: Collection title + subtitle (series/kicker + completion %); tapping collapses player and opens Collection Details.
  - Right (`...` Options): `Playback Speed`, `Sleep Timer`, `Go to [Collection]`. (**No `Copy link` button here.**)
- **Player Transcript Feed:**
  - Hydrated infinite-scrolling feed (supports bidirectional paging for large collections).
  - Each clip row displays: speaker/discourse tag (on multi-discourse collections when discourse changes), timestamp, offline & listened badges, Like button, `...` menu, full paragraph text, and an inline scrubbable progress bar on the active clip.
  - **Clip `...` menu:** `Like` / `Remove like`, `Mark as listened` / `Mark as unlistened`, `Mark all up to here as listened` (with confirm modal), `Copy link`, `Export MP3`, `Open [Parent Discourse]` (non-discourse collections), `Copy text`.
  - Play/Pause floating action button (FAB).
- **Focus & Auto-Scroll State Machine:**
  - **Focused (`autoScrollLocked = true` while playing):** Active clip is bright/highlighted; surrounding clips are dimmed; advancing to the next clip smoothly centers it.
  - **Unfocused (paused OR user manually scrolls):** Dimming lifts so all paragraphs are clearly readable; auto-scroll pauses.
  - **Auto-refocus:** When the user scrolls back so that the active clip is at least partially visible again, re-engage focus (`autoScrollLocked = true`).
  - **Follow pill (`Back to playing`):** Appears with directional arrow whenever the active clip is scrolled out of the viewport; tapping jumps back and re-locks focus.
- **Audio Engine & Playback Invariants:**
  - Fetches raw MP3 byte ranges, caches per-clip MP3s into `db.audio_cache`, and remuxes contiguous same-format clips into gapless MP4/M4A blobs with silent AudioContext transition keep-alive.
  - Automatically skips unaligned/text-only paragraphs.
  - Syncs OS lockscreen / notification **Media Session** (title, artist, album, generated artwork, play/pause, prev/next, seek).
  - **End-of-Collection Behavior (Strict Stop):** When the last playable clip in the active collection finishes, playback **stops cleanly**. Do **not** auto-advance to the next discourse in a series. Previous/Next boundary cards at the top/bottom of a discourse feed remain available for **manual** navigation and manual play.

### 4.7 You Tab & Sub-Screens
- **Header:** `Listener` identity header **without** the `"Local library · X talks explored"` subtitle.
- **Stats Strip (3 metrics):**
  1. **Hours listened:** Calculated from actual audio durations of completed clips. Always displayed in hours (plain numbers, no `K`/`M` suffixes). Whole integers for `>= 1` hour (`1`, `2`, `100`, `1000`); fractional 1-decimal display (`0.1`–`0.9`, where `0.1h` = 6 min) below 1 hour so early listeners see immediate progress.
  2. **Total discourses:** Total discourses in the installed catalog.
  3. **Total audio duration:** Total hours of audio available across the installed catalog. *(See Open Decision #5.)*
- **Library:**
  - `Liked` → opens `collection:liked`.
  - `Offline` → opens Offline Library & Download Queue screen (shows active/queued/failed downloads with progress, retry, cancel; saved collections; max 3 concurrent download jobs; pauses cleanly on `QuotaExceededError`).
  - `Recents` → opens `view:recents` (last 50 played clips, deduplicated).
- **Playback Settings:**
  - `Playback Speed`: `0.85×`, `1×`, `1.15×`, `1.25×`, `1.5×`, `1.75×` (applies live to main player and preview audio).
  - `Sleep Timer`: `Off`, `10m`, `15m`, `30m`, `45m`, `60m` (live countdown badge; pauses playback on expiry).
  - `Content Language`: `Both`, `Hindi`, `English` (reactively refreshes Home, Explore, Search, and open collections).
- **More:**
  - `Install App`: **Always visible** regardless of install state, browser support, or `file://` mode. Tapping triggers native install prompt if available, manual install instructions sheet if unsupported, or toast (`App is already installed` / `Install isn't supported in local file:// mode`).
  - `Manage Data`: Export / Import user data as JSON (collections, history, preferences; preserves `seriesCatalog`).
  - `About`: Title (`Osho Audio Player`), Build ID (when available), concise description, and collapsible FAQs. **Must NOT include Content Preferences.**
  - `Debug Tools` (**visible ONLY when loaded via `file://`**):
    1. `Upload / Replace Catalog Archive` (opens `.br`/`.ndjson` picker).
    2. `Reset / Wipe Everything` (with confirmation; deletes `OshoAppDB` and reloads).

---

## 5. Non-Functional Invariants
- **Service Worker updates:** Non-disruptive toast (`Update ready — tap to reload`). Never interrupts active audio; defers prompt until paused or next cold launch. Never registers on `file://`.
- **Keyboard & gesture ergonomics:** `Space` toggles play/pause (outside inputs); `Escape` triggers back navigation; pinch-zoom disabled; desktop mouse drag-to-scroll and native overscroll stretch supported.