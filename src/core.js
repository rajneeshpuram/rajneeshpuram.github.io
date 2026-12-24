/* =============================================================================
   CORE LAYER: GLOBAL STATE (S), UTILITIES, DEXIE DB, INSTALLER, SEARCH & COLLECTIONS
   ============================================================================= */

// @STATE_START
window.S = {
  // Dexie IndexedDB instance
  db: null,

  // Catalog metadata, series table & LRU caches
  metaList: [],
  metaBySlug: new Map(),
  seriesList: [],
  seriesById: new Map(),
  textLru: new Map(),
  audioMapLru: new Map(),

  // User data & cached audio index
  userCollections: new Map(),
  likedSet: new Set(),
  cachedAudioMeta: new Map(),
  totalCachedBytes: 0,
  historyEvents: [],
  completedClipIds: new Set(),
  wordsCacheSig: '',
  wordsListenedCount: 0,
  durationCacheSig: '',
  secondsListenedCount: 0,
  catalogInstall: { phase: 'idle', received: 0, total: 0, pct: 0, message: '', promise: null },

  // Persistent preferences (synced to db.prefs)
  prefs: {
    speed: 1,
    searchHistory: [],
    pinnedCollections: [],
    catalogUrl: DEFAULT_CATALOG_URL,
    downloadMeta: null,
    offlineMigrationDone: false,
    searchEngineVersion: 0,
    contentLang: 'both',
    pwaBannerDismissed: false,
    onboardingDone: false,
  },

  // Discovery, search & PWA install state
  pendingDeepLink: null,
  dailyShuffleOffset: 0,
  exploreLang: 'all',
  activeSearchToken: 0,
  deferredInstallPrompt: null,
  pwaInstalled: false,
  refreshActiveSearch: null,

  // Audio playback & player feed state
  audio: null,
  previewAudio: null,
  previewBlobUrl: null,
  previewRequestToken: 0,
  autoplayBottomSheetAudio: false,
  activeCollection: null,
  loadedPageStart: 0,
  loadedPageEnd: 0,
  feedItems: [],
  currentPos: -1,
  currentLoading: false,
  playToken: 0,
  activeBlock: null,
  nextPrefetchedBlock: null,
  isTransitioningBlock: false,
  rowMap: new Map(),
  pendingTargetClipId: null,
  showTalkTag: false,
  autoScrollLocked: false,

  // Sleep timer
  sleepMode: 'off',
  sleepPreset: 'off',
  sleepEndMs: 0,

  // Offline download queue
  offlineCollections: new Map(),
  batchState: { jobs: new Map(), listeners: new Set() },
  offlineQueueReady: false,

  // Draggable spring sheet & gesture state
  sheetState: { progress: 0, target: 0, velocity: 0, rafId: null, lastFrameMs: 0, isDragging: false },
  drag: { active: false, engaged: false, source: null, startX: 0, startY: 0, startProgress: 0, lastY: 0, lastTime: 0, vyPxPerMs: 0, travel: 500, suppressClick: false },

  // 3-tab navigation state
  nav: {
    activeTab: 'home',
    tabHistory: ['home'],
    stacks: { home: [], explore: [], you: [] },
    playerExpanded: false,
    historyDepth: 0,
    ignoringPopstate: 0,
  },
  tabRendered: { home: false, explore: false, you: false },
};
// @STATE_END

window.FN = window.FN || {};

(function () {
  'use strict';

  const S = window.S;
  const FN = window.FN;

  /* ===========================================================================
     0. CONSUME DEEP LINK IMMEDIATELY & CLEAN ADDRESS BAR
     =========================================================================== */
  S.pendingDeepLink = (() => {
    const search = window.location.search || '';
    const hash = window.location.hash || '';
    if (!search && !hash) return null;
    const params = new URLSearchParams(search);
    const series = params.get('series');
    const collection = params.get('collection');
    const rawHash = hash.replace(/^#/, '').trim();
    try {
      const cleanUrl = window.location.protocol === 'file:'
        ? window.location.href.split(/[?#]/)[0]
        : `${window.location.origin}${window.location.pathname}`;
      history.replaceState(null, '', cleanUrl);
    } catch {}
    if (!series && !collection) return null;
    return { series, collection, rawHash };
  })();

  /* ===========================================================================
     1. UTILITIES, COMPACT METRICS, COPY LINK & ARTWORK HELPERS
     =========================================================================== */
  // Escape HTML special characters
  FN.esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  // Clamp numeric value between min and max
  FN.clamp = (v, min, max) => Math.max(min, Math.min(max, v));

  // Human-readable language label for discourse language code
  FN.langLabel = code => code === 'hi' ? 'Hindi' : code === 'en' ? 'English' : '';

  // Format seconds as MM:SS or H:MM:SS
  FN.fmtTime = sec => {
    if (!Number.isFinite(sec) || sec < 0) return '--:--';
    const t = Math.floor(sec);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = String(t % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${String(m).padStart(2, '0')}:${s}`;
  };

  // Format short duration (e.g. 42s, 2m 15s)
  FN.fmtDurShort = sec => {
    if (!Number.isFinite(sec) || sec < 1) return '';
    const s = Math.round(sec);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem ? `${m}m ${rem}s` : `${m}m`;
  };

  // Format byte count as KB / MB
  FN.fmtBytes = bytes => {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    const mb = bytes / 1048576;
    return mb < 0.1 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
  };

  // Format large counts compactly (e.g. 1.2K, 25K, 1.4M)
  FN.fmtCompact = n => {
    const num = Math.max(0, Math.floor(Number(n) || 0));
    if (num < 1000) return String(num);
    if (num < 10000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    if (num < 1000000) return `${Math.round(num / 1000)}K`;
    return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  };

  // Extract episode number or trailing discourse number from title
  FN.extractDiscourseNum = function (doc, fallbackNum) {
    if (Number.isInteger(doc?.e) && doc.e > 0) return String(doc.e);
    if (!doc?.t) return String(fallbackNum);
    const m = doc.t.match(/(?:#|\b)(\d+)\s*$/);
    return m ? m[1] : String(fallbackNum);
  };

  // Build canonical clip ID ("{talkId}#{lineIndex}")
  FN.makeClipId = function (slug, start, _end = start) {
    return `${slug}#${start}`;
  };

  // Parse clip ID into { slug, start, end }
  FN.parseClipId = function (clipId) {
    if (!clipId || typeof clipId !== 'string') return null;
    const hash = clipId.lastIndexOf('#');
    if (hash < 1) return null;
    const slug = clipId.slice(0, hash);
    const rangePart = clipId.slice(hash + 1);
    const dash = rangePart.indexOf('-');
    if (dash > 0) {
      const start = Number(rangePart.slice(0, dash));
      const end = Number(rangePart.slice(dash + 1));
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start) return { slug, start, end };
    } else {
      const idx = Number(rangePart);
      if (Number.isInteger(idx) && idx >= 0) return { slug, start: idx, end: idx };
    }
    return null;
  };

  function getAppBaseUrl() {
    if (window.location.protocol === 'file:') return window.location.href.split(/[?#]/)[0];
    return `${window.location.origin}${window.location.pathname}`;
  }

  // Build shareable deep-link URL for a series
  FN.buildSeriesUrl = function (seriesName) {
    return `${getAppBaseUrl()}?series=${encodeURIComponent(seriesName)}`;
  };

  // Build shareable deep-link URL for a discourse or curated collection
  FN.buildCollectionUrl = function (col) {
    if (!col) return null;
    if (col.kind === 'discourse') return `${getAppBaseUrl()}?collection=${encodeURIComponent(col.slug)}`;
    if (col.kind === 'curated') return `${getAppBaseUrl()}?collection=${encodeURIComponent(`curated:${col.id}`)}`;
    return null;
  };

  // Build shareable deep-link URL for a specific paragraph clip
  FN.buildClipUrl = function (item) {
    if (!item?.slug || !Number.isInteger(item.start)) return null;
    return `${getAppBaseUrl()}?collection=${encodeURIComponent(item.slug)}#${item.start}`;
  };

  // Copy URL to clipboard with fallback and toast
  FN.copyLink = async function (url) {
    if (!url) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        FN.showToast('Link copied');
        return;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      FN.showToast('Link copied');
    } catch {
      FN.showToast('Unable to copy link');
    }
  };

  function normalizeFetchUrl(url) {
    const m = String(url || '').trim().match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/(?:refs\/heads\/)?([^/]+)\/(.+)$/i);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
    return url;
  }

  // Deterministic 32-bit FNV-1a hash for cover themes and daily shuffles
  FN.hashSeed = function (seed) {
    const str = String(seed || 'OSHO');
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Math.abs(h);
  };

  function localDiscoveryDate() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  // Deterministic per-day Fisher-Yates shuffle
  FN.dailyShuffled = function (items, salt) {
    let state = FN.hashSeed(`${localDiscoveryDate()}:${salt}`) >>> 0;
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(state / 4294967296 * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };

  // Round-robin mixed picks across discovery shelves
  FN.mixedDiscoveryItems = function (limit, salt) {
    const shelves = Object.keys(DISCOVERY_SHELVES);
    const pools = shelves.map(shelf => FN.dailyShuffled(FN.preferDiscoveryLanguage(CURATED_COLLECTIONS.filter(item => item.shelf === shelf)), `${salt}:${shelf}`));
    const result = [];
    while (result.length < limit && pools.some(pool => pool.length)) {
      for (const pool of pools) {
        if (pool.length && result.length < limit) result.push(pool.shift());
      }
    }
    return result;
  };

  // Curated search recommendation chips
  FN.getRecommendedTopics = function () {
    return FN.mixedDiscoveryItems(12, 'search');
  };

  // Deterministic cover color palette + abstract pattern for a seed string
  FN.getCoverTheme = function (seed) {
    const h = FN.hashSeed(seed);
    return { ...COVER_THEMES[h % COVER_THEMES.length], pattern: ART_PATTERNS[(h >>> 4) % ART_PATTERNS.length] };
  };

  // Inline style attribute string for editorial artwork covers
  FN.coverStyleAttr = function (seed) {
    const t = FN.getCoverTheme(seed);
    return `background:${t.cover};--art-pattern:${t.pattern}`;
  };

  // Inner HTML for editorial artwork covers
  FN.coverInnerHtml = function (label, kicker = '') {
    return (kicker ? `<span class="art-kicker">${FN.esc(kicker)}</span>` : '<span></span>') + `<span class="art-title">${FN.esc(label)}</span>`;
  };

  // Show ephemeral top toast (optionally tappable via onClick)
  FN.showToast = function (msg, { onClick = null, duration = 2200 } = {}) {
    const host = document.getElementById('toastHost');
    if (!host) return;
    const el = document.createElement('div');
    el.className = onClick ? 'toast interactive' : 'toast';
    el.textContent = msg;
    const dismiss = () => {
      el.style.transition = 'opacity 0.22s ease, transform 0.22s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      setTimeout(() => el.remove(), 230);
    };
    if (onClick) {
      el.onclick = () => { onClick(); dismiss(); };
    }
    host.appendChild(el);
    if (duration > 0) setTimeout(dismiss, duration);
  };

  const artworkDataUrlCache = new Map();
  // Generate 256x256 PNG data URL artwork for OS Media Session lockscreen
  FN.getMediaSessionArtwork = function (title, seed) {
    const key = `${seed}|${title}`;
    if (artworkDataUrlCache.has(key)) return artworkDataUrlCache.get(key);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 256;
      const ctx = canvas.getContext('2d');
      const theme = FN.getCoverTheme(seed || title);
      const grad = ctx.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, theme.c1); grad.addColorStop(1, theme.c2);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, 256, 256);

      const glow = ctx.createRadialGradient(210, 44, 8, 210, 44, 150);
      glow.addColorStop(0, 'rgba(255,255,255,0.24)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 256, 256);

      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '700 16px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText('OSHO', 22, 42);

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 24px -apple-system, BlinkMacSystemFont, sans-serif';
      const words = String(title || 'Osho Discourse').split(/\s+/);
      const lines = [];
      let cur = '';
      for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(next).width > 212 && cur) { lines.push(cur); cur = w; if (lines.length === 3) break; }
        else cur = next;
      }
      if (cur && lines.length < 4) lines.push(cur);
      let y = 228 - (lines.length - 1) * 30;
      for (const ln of lines) { ctx.fillText(ln, 22, y); y += 30; }

      const url = canvas.toDataURL('image/png');
      if (artworkDataUrlCache.size > 24) artworkDataUrlCache.delete(artworkDataUrlCache.keys().next().value);
      artworkDataUrlCache.set(key, url);
      return url;
    } catch { return ''; }
  };

  // Bind Spotify-style scroll-driven floating header opacity & hero cover shrink
  FN.bindSpotifyScrollHeader = function (scrollEl, floatBar, artWrap) {
    const update = () => {
      const y = scrollEl.scrollTop;
      const barOp = FN.clamp((y - 125) / 90, 0, 1);
      const titleOp = FN.clamp((y - 165) / 70, 0, 1);
      const titleY = (1 - titleOp) * 6;
      floatBar.style.setProperty('--bar-op', barOp.toFixed(3));
      floatBar.style.setProperty('--title-op', titleOp.toFixed(3));
      floatBar.style.setProperty('--title-y', `${titleY.toFixed(2)}px`);
      if (artWrap) {
        const artP = FN.clamp(y / 215, 0, 1);
        artWrap.style.opacity = (1 - artP * 0.85).toFixed(3);
        artWrap.style.transform = `scale(${(1 - artP * 0.14).toFixed(4)})`;
      }
    };
    scrollEl.addEventListener('scroll', update, { passive: true });
    update();
    return update;
  };

  /* ===========================================================================
     2. UNIFIED SINGLE INDEXEDDB (OshoAppDB via Dexie)
     RULE: Never edit existing version(N) blocks — only append version(N + 1).
     =========================================================================== */
  const db = new Dexie('OshoAppDB');
  db.version(2).stores({
    catalog_meta:    'k, s, l',
    catalog_text:    'k',
    catalog_audio:   'k',
    audio_cache:     'clipId, slug, cachedAt',
    query_cache:     'query',
    download_chunks: '++idx',
    collections:     'id, kind, updatedAt',
    history:         '++id, at, clipId, slug, collectionKey',
    prefs:           'key',
  });
  db.version(3).stores({
    offline_collections: 'key, status, addedAt',
  });
  S.db = db;

  // Check whether the app is already running as an installed PWA
  FN.isPwaInstalled = function () {
    return S.pwaInstalled
      || window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
  };

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    S.deferredInstallPrompt = e;
    if (S.nav.activeTab === 'you') FN.renderYouRoot?.();
  });

  window.addEventListener('appinstalled', () => {
    S.deferredInstallPrompt = null;
    S.pwaInstalled = true;
    if (S.tabRendered.home) FN.renderHomeRoot?.();
    if (S.nav.activeTab === 'you') FN.renderYouRoot?.();
  });

  let persistRequested = false;
  // Silently request persistent browser storage so IndexedDB resists eviction
  FN.requestPersistentStorage = function () {
    if (persistRequested) return;
    persistRequested = true;
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(() => {});
      }
    } catch {}
  };

  // Persist a preference key/value to S.prefs and db.prefs
  FN.setPref = async function (key, value) {
    S.prefs[key] = value;
    await db.prefs.put({ key, value });
  };

  // Active content language preference ('both' | 'hi' | 'en')
  FN.getContentLang = function () {
    return ['both', 'hi', 'en'].includes(S.prefs.contentLang) ? S.prefs.contentLang : 'both';
  };

  // Check if a discourse metadata object or language code matches contentLang
  FN.matchesContentLang = function (docOrLang, lang = FN.getContentLang()) {
    if (lang === 'both') return true;
    const code = typeof docOrLang === 'string' ? docOrLang : docOrLang?.l;
    return !code || code === lang;
  };

  // Filter an array of clipIds by content language
  FN.filterClipIdsByLang = function (clipIds, lang = FN.getContentLang()) {
    if (lang === 'both' || !Array.isArray(clipIds)) return clipIds;
    return clipIds.filter(cid => {
      const doc = S.metaBySlug.get(FN.parseClipId(cid)?.slug);
      return doc && FN.matchesContentLang(doc, lang);
    });
  };

  // Human-readable content language setting label
  FN.contentLangLabel = function (lang = FN.getContentLang()) {
    return { both: 'Both', hi: 'Hindi', en: 'English' }[lang] || 'Both';
  };

  // Prefer curated discovery items matching selected content language
  FN.preferDiscoveryLanguage = function (items) {
    const lang = FN.getContentLang();
    if (lang === 'both') return items;
    const preferred = items.filter(item => !item.lang || item.lang === 'both' || item.lang === lang);
    return preferred.length ? preferred : items;
  };

  function lruSet(map, key, val, limit) {
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    if (map.size > limit) map.delete(map.keys().next().value);
  }

  // Batch-load discourse transcript line arrays into S.textLru
  FN.prefetchDiscourseLines = async function (slugs) {
    const missing = [...new Set(slugs)].filter(s => s && !S.textLru.has(s));
    if (!missing.length) return;
    const recs = await db.catalog_text.bulkGet(missing);
    for (let i = 0; i < missing.length; i++) {
      const lines = recs[i] ? String(recs[i].c || '').split('\n') : [];
      lruSet(S.textLru, missing[i], lines, MAX_TEXT_CACHE);
    }
  };

  // Decode 2-int delta-encoded [dt_ds, db] array into contiguous [t0, t1, b0, b1]
  function decodeAudioMap(pFlat, durDs = 0, totalBytes = 0) {
    if (!Array.isArray(pFlat) || !pFlat.length) return null;
    const n = (pFlat.length / 2) | 0;
    const startsT = new Float64Array(n);
    const startsB = new Array(n);
    let tDs = 0;
    let b = 0;
    for (let i = 0; i < n; i++) {
      tDs += Number(pFlat[i * 2] || 0);
      b += Number(pFlat[i * 2 + 1] || 0);
      startsT[i] = tDs / 10;
      startsB[i] = b;
    }
    const endT = durDs > 0 ? durDs / 10 : startsT[n - 1];
    const endB = totalBytes > 0 ? totalBytes - 1 : startsB[n - 1];
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const t0 = startsT[i];
      const t1 = i + 1 < n ? Math.max(t0, startsT[i + 1]) : Math.max(t0, endT);
      const b0 = startsB[i];
      const b1 = i + 1 < n ? Math.max(b0, startsB[i + 1] - 1) : Math.max(b0, endB);
      out[i] = [t0, t1, b0, b1];
    }
    return out;
  }

  // Batch-load decoded audio byte-range maps into S.audioMapLru
  FN.prefetchDiscourseAudioMaps = async function (slugs) {
    const missing = [...new Set(slugs)].filter(s => s && S.metaBySlug.get(s)?.a && !S.audioMapLru.has(s));
    if (!missing.length) return;
    const recs = await db.catalog_audio.bulkGet(missing);
    for (let i = 0; i < missing.length; i++) {
      const key = missing[i];
      const meta = S.metaBySlug.get(key);
      const decoded = recs[i]?.p ? decodeAudioMap(recs[i].p, meta?.d || 0, meta?.b || 0) : null;
      lruSet(S.audioMapLru, key, decoded, MAX_AUDIO_MAP_CACHE);
    }
  };

  function rebuildCompletedSetFromHistory() {
    S.completedClipIds.clear();
    for (const ev of S.historyEvents) {
      if (ev.event === 'completed') S.completedClipIds.add(ev.clipId);
      else if (ev.event === 'unmarked') S.completedClipIds.delete(ev.clipId);
    }
    S.wordsCacheSig = '';
    S.durationCacheSig = '';
  }

  // Check if clipId is marked listened
  FN.isClipCompleted = function (clipId) {
    return S.completedClipIds.has(clipId);
  };

  // Compute total words heard across completed clips (memoized)
  FN.computeWordsListened = async function () {
    const sig = `${S.completedClipIds.size}:${S.historyEvents.length}`;
    if (S.wordsCacheSig === sig) return S.wordsListenedCount;
    if (!S.completedClipIds.size) {
      S.wordsCacheSig = sig;
      S.wordsListenedCount = 0;
      return 0;
    }
    const bySlug = new Map();
    for (const cid of S.completedClipIds) {
      const p = FN.parseClipId(cid);
      if (!p || !S.metaBySlug.has(p.slug)) continue;
      if (!bySlug.has(p.slug)) bySlug.set(p.slug, []);
      bySlug.get(p.slug).push(p);
    }
    const slugs = [...bySlug.keys()];
    let totalWords = 0;
    const BATCH = 60;
    for (let i = 0; i < slugs.length; i += BATCH) {
      const chunk = slugs.slice(i, i + BATCH);
      const missing = chunk.filter(s => !S.textLru.has(s));
      const fetched = missing.length ? await db.catalog_text.bulkGet(missing) : [];
      const fetchedMap = new Map();
      for (let j = 0; j < missing.length; j++) {
        fetchedMap.set(missing[j], fetched[j] ? String(fetched[j].c || '').split('\n') : []);
      }
      for (const s of chunk) {
        const lines = S.textLru.get(s) || fetchedMap.get(s) || [];
        for (const p of bySlug.get(s)) {
          for (let li = p.start; li <= p.end && li < lines.length; li++) {
            const t = lines[li]?.trim();
            if (t) totalWords += t.split(/\s+/).length;
          }
        }
      }
    }
    S.wordsCacheSig = sig;
    S.wordsListenedCount = totalWords;
    return totalWords;
  };

  // Compute total audio seconds listened across completed clips (memoized)
  FN.computeSecondsListened = async function () {
    const sig = `${S.completedClipIds.size}:${S.historyEvents.length}`;
    if (S.durationCacheSig === sig) return S.secondsListenedCount;
    if (!S.completedClipIds.size) {
      S.durationCacheSig = sig;
      S.secondsListenedCount = 0;
      return 0;
    }
    const bySlug = new Map();
    for (const cid of S.completedClipIds) {
      const p = FN.parseClipId(cid);
      if (!p || !S.metaBySlug.has(p.slug)) continue;
      if (!bySlug.has(p.slug)) bySlug.set(p.slug, []);
      bySlug.get(p.slug).push(p);
    }
    const slugs = [...bySlug.keys()];
    let totalSec = 0;
    const BATCH = 60;
    for (let i = 0; i < slugs.length; i += BATCH) {
      const chunk = slugs.slice(i, i + BATCH);
      const missing = chunk.filter(s => !S.audioMapLru.has(s) && S.metaBySlug.get(s)?.a);
      const fetched = missing.length ? await db.catalog_audio.bulkGet(missing) : [];
      const fetchedMap = new Map();
      for (let j = 0; j < missing.length; j++) {
        const meta = S.metaBySlug.get(missing[j]);
        const decoded = fetched[j]?.p ? decodeAudioMap(fetched[j].p, meta?.d || 0, meta?.b || 0) : null;
        fetchedMap.set(missing[j], decoded);
      }
      for (const s of chunk) {
        const meta = S.metaBySlug.get(s);
        const audioMap = S.audioMapLru.get(s) || fetchedMap.get(s) || null;
        const clips = bySlug.get(s);
        if (audioMap) {
          for (const p of clips) {
            const rowStart = audioMap[p.start];
            const rowEnd = audioMap[p.end];
            if (rowStart && rowEnd && rowEnd[1] >= rowStart[0]) {
              totalSec += Math.max(0, rowEnd[1] - rowStart[0]);
            }
          }
        } else if (meta?.d && meta?.clipCount) {
          totalSec += (clips.length / meta.clipCount) * (meta.d / 10);
        }
      }
    }
    S.durationCacheSig = sig;
    S.secondsListenedCount = totalSec;
    return totalSec;
  };

  // Format listened duration in plain hours (0, 0.1-0.9 in first hour, then integer hours)
  FN.formatHoursListened = function (totalSec, completedCount = S.completedClipIds.size) {
    if (!completedCount || !Number.isFinite(totalSec) || totalSec <= 0) return '0';
    const hrs = totalSec / 3600;
    if (hrs < 1) {
      const tenth = Math.min(0.9, Math.max(0.1, Math.floor(hrs * 10) / 10));
      return tenth.toFixed(1);
    }
    return String(Math.floor(hrs));
  };

  // Append a started/completed/unmarked history event and sync UI badges
  FN.appendHistoryEvent = async function (clipId, collectionKey, event) {
    const parsed = FN.parseClipId(clipId);
    if (!parsed) return null;
    const row = {
      at: Date.now(),
      clipId,
      slug: parsed.slug,
      start: parsed.start,
      end: parsed.end,
      collectionKey: collectionKey || `discourse:${parsed.slug}`,
      event,
    };
    const id = await db.history.add(row);
    row.id = id;
    S.historyEvents.push(row);

    const hadCompleted = S.completedClipIds.size > 0;
    if (event === 'completed') { S.completedClipIds.add(clipId); S.wordsCacheSig = ''; }
    else if (event === 'unmarked') { S.completedClipIds.delete(clipId); S.wordsCacheSig = ''; }
    if (!hadCompleted && S.completedClipIds.size > 0 && S.tabRendered.home) FN.renderHomeRoot?.();

    FN.refreshClipStatusEverywhere?.(clipId);
    FN.updatePlayerProgressUI?.();
    return row;
  };

  // Bulk mark a list of clipIds as completed or unmarked
  FN.markClipIdsStatus = async function (clipIds, status, collectionKeyOrFn, { onProgress = null } = {}) {
    const now = Date.now();
    const rowsToAdd = [];
    for (const cid of clipIds) {
      const already = S.completedClipIds.has(cid);
      if (status === 'completed' && already) continue;
      if (status === 'unmarked' && !already) continue;
      const parsed = FN.parseClipId(cid);
      if (!parsed) continue;
      rowsToAdd.push({
        at: now,
        clipId: cid,
        slug: parsed.slug,
        start: parsed.start,
        end: parsed.end,
        collectionKey: typeof collectionKeyOrFn === 'function'
          ? collectionKeyOrFn(parsed)
          : (collectionKeyOrFn || `discourse:${parsed.slug}`),
        event: status,
      });
    }
    if (!rowsToAdd.length) return 0;

    const CHUNK = 2000;
    for (let i = 0; i < rowsToAdd.length; i += CHUNK) {
      const slice = rowsToAdd.slice(i, i + CHUNK);
      const keys = await db.history.bulkAdd(slice, { allKeys: true });
      for (let j = 0; j < slice.length; j++) {
        const row = { ...slice[j], id: keys[j] };
        S.historyEvents.push(row);
        if (status === 'completed') S.completedClipIds.add(row.clipId);
        else S.completedClipIds.delete(row.clipId);
      }
      if (onProgress) {
        onProgress(Math.min(rowsToAdd.length, i + slice.length), rowsToAdd.length);
        await new Promise(r => setTimeout(r, 0));
      }
    }
    S.wordsCacheSig = '';
    S.durationCacheSig = '';

    for (const row of S.rowMap.values()) {
      if (row.dataset.id) FN.refreshClipStatusEverywhere?.(row.dataset.id);
    }
    FN.updatePlayerProgressUI?.();
    if (S.tabRendered.home) FN.renderHomeRoot?.();
    if (S.tabRendered.you && S.nav.activeTab === 'you') FN.renderYouRoot?.();
    return rowsToAdd.length;
  };

  // Toggle completed/unmarked status for a single clip manually
  FN.toggleClipCompletedManual = async function (clipId, collectionKey) {
    const nowCompleted = !FN.isClipCompleted(clipId);
    await FN.appendHistoryEvent(clipId, collectionKey, nowCompleted ? 'completed' : 'unmarked');
    return nowCompleted;
  };

  async function ensureLikedCollection() {
    let liked = S.userCollections.get('liked');
    if (!liked) {
      liked = { id: 'liked', kind: 'manual', title: 'Liked', clipIds: [], createdAt: Date.now(), updatedAt: Date.now() };
      await db.collections.put(liked);
      S.userCollections.set('liked', liked);
    }
    S.likedSet = new Set(liked.clipIds || []);
    return liked;
  }

  // Toggle liked state for a clipId and refresh UI
  FN.toggleLikeClip = async function (clipId, { animateBtn = null } = {}) {
    const liked = await ensureLikedCollection();
    const exists = S.likedSet.has(clipId);
    if (exists) {
      liked.clipIds = (liked.clipIds || []).filter(id => id !== clipId);
      S.likedSet.delete(clipId);
    } else {
      liked.clipIds = [clipId, ...(liked.clipIds || []).filter(id => id !== clipId)];
      S.likedSet.add(clipId);
      FN.requestPersistentStorage();
    }
    liked.updatedAt = Date.now();
    await db.collections.put(liked);
    FN.refreshClipStatusEverywhere?.(clipId);
    if (!exists && animateBtn) {
      animateBtn.classList.remove('pop');
      void animateBtn.offsetWidth;
      animateBtn.classList.add('pop');
    }
    if (S.tabRendered.you && S.nav.activeTab === 'you') FN.renderYouRoot?.();
    return !exists;
  };

  function canonicalPinKey(collectionKey) {
    if (collectionKey && collectionKey.startsWith('discourse:')) {
      const slug = collectionKey.slice('discourse:'.length);
      const meta = S.metaBySlug.get(slug);
      if (meta?.s) return `series:${meta.s}`;
    }
    return collectionKey;
  }

  // Check if a collection key (or its parent series) is pinned to Home
  FN.isCollectionPinned = function (collectionKey) {
    const canon = canonicalPinKey(collectionKey);
    return S.prefs.pinnedCollections.some(k => k === canon || k === collectionKey || canonicalPinKey(k) === canon);
  };

  // Toggle pin state for a collection key (series-scoped for discourses in a series)
  FN.togglePinCollection = async function (collectionKey, label = '') {
    const canon = canonicalPinKey(collectionKey);
    const pinned = FN.isCollectionPinned(collectionKey);
    const cleaned = S.prefs.pinnedCollections.filter(k => k !== canon && k !== collectionKey && canonicalPinKey(k) !== canon);
    const next = pinned ? cleaned : [canon, ...cleaned];
    await FN.setPref('pinnedCollections', next);
    const display = canon.startsWith('series:') ? canon.slice('series:'.length) : label;
    FN.showToast(pinned ? `Unpinned from Home${display ? ` · ${display}` : ''}` : `Pinned on Home${display ? ` · ${display}` : ''}`);
    if (S.tabRendered.home) FN.renderHomeRoot?.();
    return !pinned;
  };

  // Load catalog metadata, user collections, history, prefs & audio index from IndexedDB
  FN.loadAllStateFromDb = async function () {
    const [metas, cols, hist, prefRows, audioRows] = await Promise.all([
      db.catalog_meta.toArray(),
      db.collections.toArray(),
      db.history.orderBy('id').toArray(),
      db.prefs.toArray(),
      db.audio_cache.toArray().then(rows => rows.map(r => ({
        clipId: r.clipId, slug: r.slug, start: r.start, end: r.end, bytes: r.bytes || r.blob?.size || 0, cachedAt: r.cachedAt || 0,
      }))),
    ]);

    // Auto-migrate numeric talk IDs in IndexedDB to string keys
    if (metas.length && typeof metas[0].k !== 'string') {
      const [texts, audios] = await Promise.all([db.catalog_text.toArray(), db.catalog_audio.toArray()]);
      const fixedMetas = metas.map(m => ({ ...m, k: String(m.k) }));
      const fixedTexts = texts.map(t => ({ ...t, k: String(t.k) }));
      const fixedAudios = audios.map(a => ({ ...a, k: String(a.k) }));
      await db.transaction('rw', db.catalog_meta, db.catalog_text, db.catalog_audio, db.query_cache, async () => {
        await db.catalog_meta.clear();
        await db.catalog_text.clear();
        await db.catalog_audio.clear();
        await db.query_cache.clear();
        await db.catalog_meta.bulkPut(fixedMetas);
        await db.catalog_text.bulkPut(fixedTexts);
        if (fixedAudios.length) await db.catalog_audio.bulkPut(fixedAudios);
      });
      metas.splice(0, metas.length, ...fixedMetas);
    }

    S.metaList = metas;
    S.metaBySlug = new Map(metas.map(m => [m.k, m]));

    let hasOnboardingPref = false;
    for (const p of prefRows) {
      if (p.key === 'onboardingDone') hasOnboardingPref = true;
      if (p.key in S.prefs) S.prefs[p.key] = p.value;
    }
    if (!hasOnboardingPref && metas.length > 0) S.prefs.onboardingDone = true;
    const seriesPref = prefRows.find(p => p.key === 'seriesCatalog');
    S.seriesList = Array.isArray(seriesPref?.value) ? seriesPref.value : [];
    S.seriesById = new Map(S.seriesList.map(sr => [sr.id, sr]));

    S.userCollections = new Map(cols.map(c => [c.id, c]));
    await ensureLikedCollection();

    S.historyEvents = hist;
    rebuildCompletedSetFromHistory();

    S.cachedAudioMeta.clear();
    S.totalCachedBytes = 0;
    for (const a of audioRows) {
      S.cachedAudioMeta.set(a.clipId, a);
      S.totalCachedBytes += a.bytes;
    }

    return S.metaList.length > 0;
  };

  // Export collections, history & preferences as downloadable JSON backup
  FN.exportUserBackupJson = async function () {
    const [collections, history, prefRows] = await Promise.all([
      db.collections.toArray(),
      db.history.orderBy('id').toArray(),
      db.prefs.toArray(),
    ]);
    const cleanCollections = collections.map(c => c.kind === 'query'
      ? { id: c.id, kind: c.kind, title: c.title, query: c.query, createdAt: c.createdAt, updatedAt: c.updatedAt }
      : c
    );
    const cleanPrefs = prefRows.filter(p => p.key !== 'downloadMeta' && p.key !== 'seriesCatalog');
    const payload = { format: 'osho-audio-backup', version: 1, exportedAt: new Date().toISOString(), collections: cleanCollections, history, prefs: cleanPrefs };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `osho-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    FN.showToast('Backup exported');
  };

  // Restore collections, history & preferences from a JSON backup file
  FN.importUserBackupJson = async function (file) {
    try {
      const data = JSON.parse(await file.text());
      if (data?.format !== 'osho-audio-backup' || !Array.isArray(data.collections) || !Array.isArray(data.history)) {
        throw new Error('Invalid backup file format');
      }
      const preservedSeries = await db.prefs.get('seriesCatalog');
      await db.transaction('rw', db.collections, db.history, db.prefs, db.query_cache, async () => {
        await db.collections.clear();
        await db.history.clear();
        await db.prefs.clear();
        await db.query_cache.clear();
        if (data.collections.length) await db.collections.bulkPut(data.collections);
        if (data.history.length) await db.history.bulkAdd(data.history.map(({ id, ...rest }) => rest));
        if (Array.isArray(data.prefs) && data.prefs.length) {
          await db.prefs.bulkPut(data.prefs.filter(p => p.key !== 'seriesCatalog'));
        }
        if (preservedSeries) await db.prefs.put(preservedSeries);
      });
      await FN.loadAllStateFromDb();
      if (S.audio) S.audio.playbackRate = S.prefs.speed || 1;
      FN.renderTabRoot?.(S.nav.activeTab);
      if (S.tabRendered.home && S.nav.activeTab !== 'home') FN.renderHomeRoot?.();
      FN.showToast('Backup restored');
    } catch (err) {
      FN.showToast(`Import failed: ${err.message}`);
    }
  };

  /* ===========================================================================
     3. MINIMAL FULL-SCREEN INSTALL OVERLAY & RESUMABLE CATALOG DOWNLOADER
     =========================================================================== */
  const setupScreenEl = document.getElementById('setupScreen');
  const setupEmblemEl = document.getElementById('setupEmblem');
  const setupTitleEl = document.getElementById('setupTitle');
  const setupProgressWrapEl = document.getElementById('setupProgressWrap');
  const setupProgressFillEl = document.getElementById('setupProgressFill');
  const setupMetricEl = document.getElementById('setupMetric');
  const setupActionsEl = document.getElementById('setupActions');

  // Display full-screen catalog setup overlay
  FN.showSetupScreen = function ({ title, metric = '', pct = null, indeterminate = false, pulsing = true, showProgress = true, done = false, actionsHtml = '' }) {
    window.__dismissSplash?.(true);
    setupScreenEl.classList.remove('leaving');
    setupScreenEl.classList.add('visible');
    setupEmblemEl.classList.toggle('pulsing', pulsing && !done);
    setupEmblemEl.classList.toggle('done', done);
    setupEmblemEl.innerHTML = done
      ? ICONS.checkLg
      : `<svg class="ic" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>`;
    setupTitleEl.textContent = title;
    setupProgressWrapEl.style.display = showProgress ? 'flex' : 'none';
    setupProgressFillEl.classList.toggle('indeterminate', indeterminate);
    if (!indeterminate && pct !== null) {
      setupProgressFillEl.style.width = `${FN.clamp(pct, 0, 100).toFixed(1)}%`;
    }
    setupMetricEl.textContent = metric;
    setupActionsEl.innerHTML = actionsHtml;
  };

  // Hide full-screen catalog setup overlay immediately
  FN.hideSetupScreen = function () {
    setupScreenEl.classList.remove('visible', 'leaving');
  };

  async function fadeOutSetupScreen() {
    setupScreenEl.classList.add('leaving');
    await new Promise(r => setTimeout(r, 340));
    FN.hideSetupScreen();
  }

  async function decompressBrotli(u8) {
    if (u8[0] === 0x7B || (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF)) return u8;
    try {
      const mod = await import('https://cdn.jsdelivr.net/npm/brotli-wasm@3.0.0/pkg.web/brotli_wasm.js');
      await mod.default();
      return mod.decompress(u8);
    } catch {
      const { default: brDec } = await import('https://esm.sh/brotli@1.3.3/decompress');
      return brDec(u8);
    }
  }

  function showSetupError(message) {
    const partial = S.prefs.downloadMeta?.receivedBytes || 0;
    const total = S.prefs.downloadMeta?.totalBytes || 0;
    FN.showSetupScreen({
      title: 'Paused',
      metric: partial > 0 && total > 0 ? `${FN.fmtBytes(partial)} of ${FN.fmtBytes(total)}` : (message || 'Offline'),
      showProgress: partial > 0,
      pct: total > 0 ? (partial / total) * 100 : 0,
      pulsing: false,
      actionsHtml:
        `<button class="btn primary" id="setupRetryBtn">${ICONS.download}<span>${partial > 0 ? 'Resume' : 'Retry'}</span></button>` +
        (IS_FILE_BUILD ? `<button class="btn ghost sm" id="setupPickLocalBtn">${ICONS.upload}<span>Use local .br file</span></button>` : ''),
    });
    document.getElementById('setupRetryBtn').onclick = () => FN.fetchAndInstallDefaultCatalog();
    document.getElementById('setupPickLocalBtn')?.addEventListener('click', () => document.getElementById('corpusFileInput').click());
  }

  // Decompress and ingest a .ndjson or .ndjson.br corpus Uint8Array into IndexedDB
  FN.installCorpusBytes = async function (brBytes, sourceUrl = S.prefs.catalogUrl || DEFAULT_CATALOG_URL, { background = false } = {}) {
    const inOnboarding = background || (document.getElementById('onboardingScreen')?.classList.contains('visible') ?? false);
    Object.assign(S.catalogInstall, { phase: 'extracting', pct: 100, message: '' });
    FN.onCatalogInstallUpdate?.();
    if (!inOnboarding) {
      FN.showSetupScreen({
        title: 'Extracting',
        metric: '',
        indeterminate: true,
      });
    }

    try {
      const rawBytes = await decompressBrotli(brBytes);
      const decoder = new TextDecoder('utf-8');
      const CHUNK = 4 * 1024 * 1024;
      let leftover = '';
      let metaBatch = [], textBatch = [], audioBatch = [];

      await db.transaction('rw', db.catalog_meta, db.catalog_text, db.catalog_audio, db.query_cache, async () => {
        await db.catalog_meta.clear();
        await db.catalog_text.clear();
        await db.catalog_audio.clear();
        await db.query_cache.clear();
      });
      S.textLru.clear(); S.audioMapLru.clear();
      S.metaList = []; S.metaBySlug.clear();
      S.seriesList = []; S.seriesById.clear();
      let seriesHeader = null;

      const flush = async () => {
        if (!metaBatch.length) return;
        const mB = metaBatch, tB = textBatch, aB = audioBatch;
        metaBatch = []; textBatch = []; audioBatch = [];
        await db.transaction('rw', db.catalog_meta, db.catalog_text, db.catalog_audio, async () => {
          await db.catalog_meta.bulkPut(mB);
          await db.catalog_text.bulkPut(tB);
          if (aB.length) await db.catalog_audio.bulkPut(aB);
        });
      };

      const ingestLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let rec;
        try { rec = JSON.parse(trimmed); } catch { return; }
        if (rec._meta && Array.isArray(rec.series)) {
          seriesHeader = rec.series;
          S.seriesList = seriesHeader;
          S.seriesById = new Map(seriesHeader.map(sr => [sr.id, sr]));
          return;
        }
        const seriesRec = S.seriesById.get(rec.s);
        const seriesTitle = seriesRec?.title || (typeof rec.s === 'string' ? rec.s : '');
        const rawText = String(rec.c || '');
        const clipCount = Number.isInteger(rec.n) && rec.n > 0 ? rec.n : (rawText ? rawText.split('\n').length : 0);
        const hasAudio = Boolean(rec.u) && Array.isArray(rec.p) && rec.p.length > 0;
        const k = String(rec.k);
        const meta = {
          k,
          t: rec.t || k,
          sId: rec.s,
          s: seriesTitle,
          e: rec.e ?? null,
          l: rec.l || seriesRec?.lang || '',
          u: rec.u || '',
          d: rec.d || 0,
          b: rec.b || 0,
          a: hasAudio,
          clipCount,
        };
        metaBatch.push(meta);
        textBatch.push({ k, c: rawText });
        if (hasAudio) audioBatch.push({ k, p: rec.p });
        S.metaList.push(meta);
        S.metaBySlug.set(meta.k, meta);
      };

      for (let off = 0; off < rawBytes.length; off += CHUNK) {
        const isLast = off + CHUNK >= rawBytes.length;
        const slice = rawBytes.subarray(off, Math.min(rawBytes.length, off + CHUNK));
        const piece = decoder.decode(slice, { stream: !isLast });
        const parts = (leftover + piece).split('\n');
        leftover = isLast ? '' : parts.pop();
        for (const p of parts) ingestLine(p);
        if (isLast && leftover) ingestLine(leftover);

        if (metaBatch.length >= 160) {
          await flush();
          await new Promise(r => setTimeout(r, 0));
        }
      }
      await flush();

      if (seriesHeader) await FN.setPref('seriesCatalog', seriesHeader);
      await db.download_chunks.clear();
      await FN.setPref('downloadMeta', null);
      await FN.setPref('catalogUrl', sourceUrl);
      FN.requestPersistentStorage();

      Object.assign(S.catalogInstall, {
        phase: 'done',
        pct: 100,
        message: `${S.metaList.length.toLocaleString()} discourses installed`,
      });
      FN.onCatalogInstallUpdate?.();
      if (!inOnboarding) {
        await FN.onCatalogReady?.();
        FN.showSetupScreen({
          title: 'Ready',
          metric: `${S.metaList.length.toLocaleString()} discourses installed`,
          pct: 100,
          indeterminate: false,
          pulsing: false,
          showProgress: false,
          done: true,
        });
        await new Promise(r => setTimeout(r, 700));
        await fadeOutSetupScreen();
      }
    } catch (err) {
      Object.assign(S.catalogInstall, { phase: 'error', message: `Installation failed (${err.message})` });
      FN.onCatalogInstallUpdate?.();
      if (!inOnboarding) showSetupError(`Installation failed (${err.message})`);
    }
  };

  // Resumably download and install the default remote catalog archive
  FN.fetchAndInstallDefaultCatalog = async function ({ background = false } = {}) {
    if (S.catalogInstall.promise) return S.catalogInstall.promise;
    const run = (async () => {
      const canonicalUrl = S.prefs.catalogUrl || DEFAULT_CATALOG_URL;
      const fetchUrl = normalizeFetchUrl(canonicalUrl);
      const inOnboarding = background || (document.getElementById('onboardingScreen')?.classList.contains('visible') ?? false);

      let savedChunks = [];
      let offset = 0;
      let totalBytes = 0;

      if (S.prefs.downloadMeta && S.prefs.downloadMeta.url === canonicalUrl) {
        const rows = await db.download_chunks.orderBy('idx').toArray();
        for (const r of rows) {
          if (r.chunk instanceof Uint8Array || r.chunk instanceof ArrayBuffer) {
            const u8 = r.chunk instanceof Uint8Array ? r.chunk : new Uint8Array(r.chunk);
            savedChunks.push(u8);
            offset += u8.byteLength;
          }
        }
        totalBytes = S.prefs.downloadMeta.totalBytes || 0;
      } else {
        await db.download_chunks.clear();
      }

      const updateDlUI = (received, total) => {
        const knownTotal = total > 0;
        const pct = knownTotal ? Math.min(100, (received / total) * 100) : 0;
        Object.assign(S.catalogInstall, {
          phase: 'downloading',
          received,
          total,
          pct,
          message: knownTotal ? `${FN.fmtBytes(received)} of ${FN.fmtBytes(total)}` : (received > 0 ? FN.fmtBytes(received) : ''),
        });
        FN.onCatalogInstallUpdate?.();
        if (!inOnboarding) {
          FN.showSetupScreen({
            title: 'Installing',
            metric: S.catalogInstall.message,
            pct,
            indeterminate: !knownTotal,
          });
        }
      };

      updateDlUI(offset, totalBytes);

      try {
        if (totalBytes > 0 && offset >= totalBytes) {
          const merged = new Uint8Array(offset);
          let p = 0;
          for (const c of savedChunks) { merged.set(c, p); p += c.byteLength; }
          await FN.installCorpusBytes(merged, canonicalUrl, { background: inOnboarding });
          return;
        }

        const headers = offset > 0 ? { Range: `bytes=${offset}-` } : {};
        const res = await fetch(fetchUrl, { headers });

        if (res.status === 416 && offset > 0) {
          const merged = new Uint8Array(offset);
          let p = 0;
          for (const c of savedChunks) { merged.set(c, p); p += c.byteLength; }
          await FN.installCorpusBytes(merged, canonicalUrl, { background: inOnboarding });
          return;
        }

        if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);

        if (res.status === 200 && offset > 0) {
          await db.download_chunks.clear();
          savedChunks = [];
          offset = 0;
        }

        const contentRange = res.headers.get('Content-Range');
        const contentLength = Number(res.headers.get('Content-Length') || 0);
        if (res.status === 206 && contentRange) {
          const m = contentRange.match(/\/(\d+)$/);
          if (m) totalBytes = Number(m[1]);
        } else if (contentLength > 0) {
          totalBytes = offset + contentLength;
        }

        await FN.setPref('downloadMeta', { url: canonicalUrl, totalBytes, receivedBytes: offset });

        if (!res.body || !res.body.getReader) {
          const arr = new Uint8Array(await res.arrayBuffer());
          await FN.installCorpusBytes(arr, canonicalUrl, { background: inOnboarding });
          return;
        }

        const reader = res.body.getReader();
        const FLUSH_SIZE = 2 * 1024 * 1024;
        let pendingParts = [];
        let pendingBytes = 0;
        let received = offset;
        let lastUiTick = 0;

        const flushPending = async () => {
          if (!pendingBytes) return;
          const merged = new Uint8Array(pendingBytes);
          let p = 0;
          for (const part of pendingParts) { merged.set(part, p); p += part.byteLength; }
          pendingParts = [];
          pendingBytes = 0;
          await db.download_chunks.add({ chunk: merged });
          savedChunks.push(merged);
          await FN.setPref('downloadMeta', { url: canonicalUrl, totalBytes, receivedBytes: received });
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            pendingParts.push(value);
            pendingBytes += value.byteLength;
            received += value.byteLength;
            const now = performance.now();
            if (now - lastUiTick > 100) {
              lastUiTick = now;
              updateDlUI(received, totalBytes);
            }
            if (pendingBytes >= FLUSH_SIZE) {
              await flushPending();
            }
          }
        }
        await flushPending();
        updateDlUI(received, totalBytes || received);

        const fullBytes = new Uint8Array(received);
        let pos = 0;
        for (const c of savedChunks) { fullBytes.set(c, pos); pos += c.byteLength; }
        savedChunks = [];

        await FN.installCorpusBytes(fullBytes, canonicalUrl, { background: inOnboarding });
      } catch {
        Object.assign(S.catalogInstall, { phase: 'error', message: 'Connection interrupted' });
        FN.onCatalogInstallUpdate?.();
        if (!inOnboarding) showSetupError('Connection interrupted');
      } finally {
        S.catalogInstall.promise = null;
      }
    })();
    S.catalogInstall.promise = run;
    return run;
  };

  /* ===========================================================================
     4. UNIFIED BILINGUAL STREAMING SEARCH ENGINE
     =========================================================================== */
  const normDevanagari = s =>
    s.toLowerCase()
      .replace(/[\u093C\u200C\u200D]/g, '')
      .replace(/[\u0901\u0902]|न्(?=[क-म])/g, 'ं');

  const hasDevanagari = s => /[\u0900-\u097F]/.test(s);

  function isOneEditAway(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else { i++; j++; }
    }
    return (edits + (a.length - i) + (b.length - j)) <= 1;
  }

  function makeTermTester(term) {
    if (/^[a-z]{1,4}$/.test(term)) {
      const pattern = new RegExp('\\b' + term + '\\b', 'i');
      return text => pattern.test(text);
    }
    return text => text.includes(term);
  }

  function compileMatcher(queryStr) {
    const q = (queryStr || '').trim();
    const qLow = q.toLowerCase();
    const useDeva = hasDevanagari(qLow);
    const qNorm = useDeva ? normDevanagari(qLow) : qLow;
    const wholeQueryVariants = SYNONYM_MAP.get(qLow);
    const tokens = qLow.split(/\s+/).filter(Boolean);
    const tokenVariants = (wholeQueryVariants ? [wholeQueryVariants] : tokens.map(tok => SYNONYM_MAP.get(tok) || [tok]))
      .map(variants => variants.map(makeTermTester));
    const matchesQuery = makeTermTester(qLow);
    const fuzzyTarget = (tokens.length === 1 && tokens[0].length >= 5 && /^[a-z]+$/.test(tokens[0])) ? tokens[0] : null;

    return function scoreText(raw) {
      const lLow = raw.toLowerCase();
      if (matchesQuery(lLow)) return 10;
      if (useDeva && normDevanagari(lLow).includes(qNorm)) return 10;
      let allHit = true;
      for (const vars of tokenVariants) {
        if (!vars.some(test => test(lLow))) { allHit = false; break; }
      }
      if (allHit) return 6;
      if (fuzzyTarget) {
        for (const w of lLow.split(/[^a-z]+/)) {
          if (w.length >= 4 && isOneEditAway(w, fuzzyTarget)) return 3;
        }
      }
      return 0;
    };
  }

  // Group discourses by series (including empty coming-soon series from S.seriesList)
  FN.getSeriesGroups = function (langFilter = 'all', applyContentLang = true) {
    const map = new Map();
    for (const sr of S.seriesList) {
      if (langFilter !== 'all' && sr.lang !== langFilter) continue;
      if (applyContentLang && langFilter === 'all' && FN.getContentLang() !== 'both' && sr.lang && sr.lang !== FN.getContentLang()) continue;
      if (!map.has(sr.title)) map.set(sr.title, []);
    }
    const preferredDocs = applyContentLang && langFilter === 'all' && FN.getContentLang() !== 'both'
      ? S.metaList.filter(doc => FN.matchesContentLang(doc)) : S.metaList;
    const docs = preferredDocs.length ? preferredDocs : S.metaList;
    for (const doc of docs) {
      if (langFilter !== 'all' && doc.l !== langFilter) continue;
      const name = doc.s || 'Individual Discourses';
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(doc);
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  };

  // Return episode-sorted discourses belonging to a series
  FN.getSortedDocsInSeries = function (seriesName) {
    return S.metaList
      .filter(d => (d.s || 'Individual Discourses') === seriesName)
      .sort((a, b) => (a.e ?? 999999) - (b.e ?? 999999) || a.t.localeCompare(b.t, undefined, { numeric: true }));
  };

  // Execute bilingual full-corpus query with IndexedDB query_cache
  FN.executeQueryClipIds = async function (queryStr, { checkAbort = null } = {}) {
    const normKey = (queryStr || '').trim().toLowerCase();
    if (!normKey || !S.metaList.length) return { clipIds: [], totalMatches: 0, discourseCount: 0, aborted: false };

    const cached = await db.query_cache.get(normKey);
    if (cached && Array.isArray(cached.clipIds) && (!cached.totalMatches || cached.clipIds.length >= cached.totalMatches)) {
      const slugs = new Set(cached.clipIds.map(id => FN.parseClipId(id)?.slug).filter(Boolean));
      return {
        clipIds: cached.clipIds,
        totalMatches: cached.clipIds.length,
        discourseCount: cached.discourseCount || slugs.size,
        aborted: false,
      };
    }

    const scoreText = compileMatcher(normKey);
    const scoredGroups = [];
    const allKeys = S.metaList.map(m => m.k);
    const BATCH = 200;

    for (let i = 0; i < allKeys.length; i += BATCH) {
      if (checkAbort?.()) return { clipIds: [], totalMatches: 0, discourseCount: 0, aborted: true };
      const recs = await db.catalog_text.bulkGet(allKeys.slice(i, i + BATCH));
      if (checkAbort?.()) return { clipIds: [], totalMatches: 0, discourseCount: 0, aborted: true };

      for (let j = 0; j < recs.length; j++) {
        const rec = recs[j];
        if (!rec?.c) continue;
        const lines = rec.c.split('\n');
        const matched = [];
        let docScore = 0;
        for (let li = 0; li < lines.length; li++) {
          const sc = scoreText(lines[li]);
          if (sc > 0) { matched.push({ li, sc }); docScore += sc; }
        }
        if (matched.length) scoredGroups.push({ slug: rec.k, matched, score: docScore });
      }
      await new Promise(r => setTimeout(r, 0));
    }

    scoredGroups.sort((a, b) => b.score - a.score || b.matched.length - a.matched.length);
    const allClipIds = [];
    for (const g of scoredGroups) {
      for (const m of g.matched) allClipIds.push(FN.makeClipId(g.slug, m.li, m.li));
    }

    const result = {
      query: normKey,
      clipIds: allClipIds,
      totalMatches: allClipIds.length,
      discourseCount: scoredGroups.length,
    };
    await db.query_cache.put(result);
    return { ...result, aborted: false };
  };

  // Run unified search across series, discourse titles, and full paragraph text
  FN.runFullSearch = async function (queryStr) {
    const q = (queryStr || '').trim();
    const token = ++S.activeSearchToken;
    if (!q || !S.metaList.length) {
      return { series: [], discourses: [], clipIds: [], totalMatches: 0, discourseCount: 0, aborted: false };
    }

    const scoreText = compileMatcher(q);
    const matchedSeries = [];
    for (const [seriesName, docs] of FN.getSeriesGroups('all')) {
      const matchingDocs = docs.filter(doc => FN.matchesContentLang(doc));
      if (docs.length > 0 && !matchingDocs.length) continue;
      const sc = scoreText(seriesName);
      if (sc > 0) matchedSeries.push({ name: seriesName, count: matchingDocs.length, score: sc });
    }
    matchedSeries.sort((a, b) => b.score - a.score || Number(b.count > 0) - Number(a.count > 0) || b.count - a.count || a.name.localeCompare(b.name));

    const matchedDiscourses = [];
    for (const doc of S.metaList) {
      const sc = scoreText(doc.t);
      if (sc > 0) matchedDiscourses.push({ doc, score: sc });
    }
    matchedDiscourses.sort((a, b) => b.score - a.score || a.doc.t.localeCompare(b.doc.t, undefined, { numeric: true }));

    const textRes = await FN.executeQueryClipIds(q, { checkAbort: () => token !== S.activeSearchToken });
    if (textRes.aborted || token !== S.activeSearchToken) {
      return { series: [], discourses: [], clipIds: [], totalMatches: 0, discourseCount: 0, aborted: true };
    }

    const discourses = matchedDiscourses.filter(x => FN.matchesContentLang(x.doc)).slice(0, 6).map(x => x.doc);
    const clipIds = FN.filterClipIdsByLang(textRes.clipIds);
    const discourseCount = new Set(clipIds.map(cid => FN.parseClipId(cid)?.slug).filter(Boolean)).size;
    return {
      series: matchedSeries.slice(0, 6),
      discourses,
      clipIds,
      totalMatches: clipIds.length,
      discourseCount,
      filteredOut: FN.getContentLang() !== 'both' && !matchedSeries.length && !discourses.length && !clipIds.length &&
        (matchedDiscourses.length > 0 || textRes.clipIds.length > 0 ||
          S.metaList.some(doc => scoreText(doc.s || 'Individual Discourses') > 0)),
      aborted: false,
    };
  };

  /* ===========================================================================
     5. UNIFIED COLLECTION RESOLVER, CONTINUE LISTENING & HYDRATION
     =========================================================================== */
  // Most recently played clipIds (deduplicated)
  FN.getRecentClipIds = function (limit = 50) {
    const seen = new Set();
    const out = [];
    for (let i = S.historyEvents.length - 1; i >= 0 && out.length < limit; i--) {
      const ev = S.historyEvents[i];
      if (ev.event === 'unmarked') continue;
      if (!seen.has(ev.clipId) && S.metaBySlug.has(ev.slug)) { seen.add(ev.clipId); out.push(ev.clipId); }
    }
    return out;
  };

  // All offline-cached clipIds sorted in catalog order
  FN.getOfflineClipIds = function () {
    const docOrder = new Map(S.metaList.map((d, idx) => [d.k, idx]));
    const list = [...S.cachedAudioMeta.values()].filter(a => S.metaBySlug.has(a.slug));
    list.sort((a, b) => (docOrder.get(a.slug) ?? 1e9) - (docOrder.get(b.slug) ?? 1e9) || a.start - b.start);
    return list.map(a => a.clipId);
  };

  // Resolve any collectionKey (discourse:, collection:, curated:, view:offline, view:recents)
  FN.resolveCollection = async function (collectionKey) {
    if (!collectionKey) return null;

    if (collectionKey.startsWith('discourse:')) {
      const slug = collectionKey.slice('discourse:'.length);
      const meta = S.metaBySlug.get(slug);
      if (!meta) return null;
      const clipIds = new Array(meta.clipCount);
      for (let i = 0; i < meta.clipCount; i++) clipIds[i] = FN.makeClipId(slug, i, i);
      return { key: collectionKey, kind: 'discourse', slug, lang: meta.l || '', title: meta.t, series: meta.s || '', kicker: 'Discourse', clipIds };
    }

    if (collectionKey.startsWith('collection:')) {
      const id = collectionKey.slice('collection:'.length);
      const col = S.userCollections.get(id);
      if (!col) return null;
      if (col.kind === 'manual') {
        const validIds = (col.clipIds || []).filter(cid => { const p = FN.parseClipId(cid); return p && S.metaBySlug.has(p.slug); });
        return { key: collectionKey, kind: 'manual', id: col.id, title: col.title, kicker: col.id === 'liked' ? 'Liked' : 'Collection', clipIds: validIds };
      }
      if (col.kind === 'query') {
        const res = await FN.executeQueryClipIds(col.query);
        const clipIds = FN.filterClipIdsByLang(res.clipIds);
        return { key: collectionKey, kind: 'query', id: col.id, query: col.query, title: col.title, kicker: 'Topic Collection', clipIds, totalMatches: clipIds.length, discourseCount: new Set(clipIds.map(cid => FN.parseClipId(cid)?.slug).filter(Boolean)).size };
      }
    }

    if (collectionKey.startsWith('curated:')) {
      const cid = collectionKey.slice('curated:'.length);
      const cur = CURATED_COLLECTIONS.find(c => c.id === cid);
      if (!cur) return null;
      const res = await FN.executeQueryClipIds(cur.query);
      const clipIds = FN.filterClipIdsByLang(res.clipIds);
      return { key: collectionKey, kind: 'curated', id: cur.id, query: cur.query, title: cur.title, sub: cur.sub, kicker: 'Curated Collection', clipIds, totalMatches: clipIds.length, discourseCount: new Set(clipIds.map(cid => FN.parseClipId(cid)?.slug).filter(Boolean)).size };
    }

    if (collectionKey === 'view:offline') {
      return { key: 'view:offline', kind: 'offline', title: 'Offline', kicker: 'Downloaded Audio', clipIds: FN.getOfflineClipIds() };
    }

    if (collectionKey === 'view:recents') {
      return { key: 'view:recents', kind: 'recents', title: 'Recents', kicker: 'Listening History', clipIds: FN.getRecentClipIds(50) };
    }

    return null;
  };

  // Synchronous lightweight metadata + progress summary for a collectionKey
  FN.describeCollectionQuick = function (collectionKey, queryCountMap = null) {
    if (!collectionKey) return null;
    if (collectionKey.startsWith('discourse:')) {
      const slug = collectionKey.slice('discourse:'.length);
      const meta = S.metaBySlug.get(slug);
      if (!meta) return null;
      let completed = 0;
      for (let i = 0; i < meta.clipCount; i++) if (S.completedClipIds.has(FN.makeClipId(slug, i, i))) completed++;
      return { key: collectionKey, kind: 'discourse', slug, series: meta.s || '', title: meta.t, total: meta.clipCount, completed };
    }
    if (collectionKey.startsWith('collection:')) {
      const id = collectionKey.slice('collection:'.length);
      const col = S.userCollections.get(id);
      if (!col) return null;
      if (col.kind === 'manual') {
        const ids = col.clipIds || [];
        let completed = 0;
        for (const cid of ids) if (S.completedClipIds.has(cid)) completed++;
        return { key: collectionKey, kind: 'manual', id, title: col.title, total: ids.length, completed };
      }
      let total = null, completed = 0;
      const cached = queryCountMap?.get(col.query.toLowerCase());
      if (cached) {
        total = cached.length;
        for (const cid of cached) if (S.completedClipIds.has(cid)) completed++;
      }
      return { key: collectionKey, kind: 'query', id, query: col.query, title: col.title, total, completed };
    }
    if (collectionKey.startsWith('curated:')) {
      const cid = collectionKey.slice('curated:'.length);
      const cur = CURATED_COLLECTIONS.find(c => c.id === cid);
      if (!cur) return null;
      let total = null, completed = 0;
      const cached = queryCountMap?.get(cur.query.toLowerCase());
      if (cached) {
        total = cached.length;
        for (const cid2 of cached) if (S.completedClipIds.has(cid2)) completed++;
      }
      return { key: collectionKey, kind: 'curated', id: cid, query: cur.query, title: cur.title, total, completed };
    }
    if (collectionKey === 'view:offline') return { key: 'view:offline', kind: 'offline', title: 'Offline', total: S.cachedAudioMeta.size, completed: 0 };
    if (collectionKey === 'view:recents') return { key: 'view:recents', kind: 'recents', title: 'Recents', total: FN.getRecentClipIds(50).length, completed: 0 };
    return null;
  };

  // Compute global clip index to resume from inside a resolved collection (context-strict)
  FN.computeResumeIndex = function (col) {
    if (!col || !col.clipIds.length || col.kind === 'recents') return 0;
    const indexMap = new Map();
    for (let i = 0; i < col.clipIds.length; i++) indexMap.set(col.clipIds[i], i);

    for (let i = S.historyEvents.length - 1; i >= 0; i--) {
      const ev = S.historyEvents[i];
      if (ev.event === 'unmarked') continue;
      if (ev.collectionKey === col.key && indexMap.has(ev.clipId)) {
        const idx = indexMap.get(ev.clipId);
        return ev.event === 'completed' ? Math.min(col.clipIds.length - 1, idx + 1) : idx;
      }
    }
    return 0;
  };

  // Compute pinned + recent Continue Listening shelf entries
  FN.computeContinueListening = function (queryCountMap = null, maxItems = 20) {
    const filteredCounts = new Map();
    const languageCounts = queryCountMap && FN.getContentLang() !== 'both' ? {
      get(query) {
        if (!filteredCounts.has(query)) filteredCounts.set(query, FN.filterClipIdsByLang(queryCountMap.get(query)));
        return filteredCounts.get(query);
      },
    } : queryCountMap;
    const seen = new Set();
    const out = [];
    const progressPercent = (completed, total) => total && completed ? Math.max(1, Math.round(completed / total * 100)) : 0;

    for (const rawKey of S.prefs.pinnedCollections) {
      const key = canonicalPinKey(rawKey);
      if (seen.has(key)) continue;
      if (key.startsWith('series:')) {
        const seriesName = key.slice('series:'.length);
        const docs = FN.getSortedDocsInSeries(seriesName);
        if (!docs.length) continue;
        seen.add(key);
        let total = 0, completed = 0, completedTalks = 0;
        for (const d of docs) {
          total += d.clipCount;
          let talkCompleted = 0;
          for (let li = 0; li < d.clipCount; li++) if (S.completedClipIds.has(FN.makeClipId(d.k, li, li))) { completed++; talkCompleted++; }
          if (d.clipCount > 0 && talkCompleted === d.clipCount) completedTalks++;
        }
        out.push({
          type: 'series',
          seriesName,
          title: seriesName,
          subtitle: `Series · ${docs.length} talks`,
          completedTalks,
          totalTalks: docs.length,
          kicker: 'Series',
          pinned: true,
          pct: progressPercent(completed, total),
        });
        continue;
      }
      const desc = FN.describeCollectionQuick(key, languageCounts);
      if (!desc) continue;
      seen.add(key);
      const pct = desc.total ? progressPercent(desc.completed, desc.total) : null;
      out.push({
        type: 'collection',
        collectionKey: key,
        title: desc.title,
        subtitle: desc.kind === 'discourse' ? (desc.series || 'Discourse') : desc.kind === 'curated' ? 'Curated' : 'Topic',
        kicker: desc.kind === 'discourse' ? 'Discourse' : 'Collection',
        pinned: true,
        pct,
      });
    }

    for (let i = S.historyEvents.length - 1; i >= 0 && out.length < maxItems; i--) {
      const ev = S.historyEvents[i];
      if (ev.event !== 'completed') continue;
      const cKey = ev.collectionKey || `discourse:${ev.slug}`;
      if (cKey.startsWith('view:') || cKey === 'collection:liked') continue;
      if (seen.has(cKey)) continue;

      if (cKey.startsWith('discourse:')) {
        const slug = cKey.slice('discourse:'.length);
        const meta = S.metaBySlug.get(slug);
        if (!meta) continue;
        if (meta.s) {
          const sKey = `series:${meta.s}`;
          if (seen.has(sKey)) continue;
          seen.add(sKey);
          const docs = FN.getSortedDocsInSeries(meta.s);
          let total = 0, completed = 0, completedTalks = 0;
          for (const d of docs) {
            total += d.clipCount;
            let talkCompleted = 0;
            for (let li = 0; li < d.clipCount; li++) if (S.completedClipIds.has(FN.makeClipId(d.k, li, li))) { completed++; talkCompleted++; }
            if (d.clipCount > 0 && talkCompleted === d.clipCount) completedTalks++;
          }
          out.push({
            type: 'series',
            seriesName: meta.s,
            title: meta.s,
            subtitle: `Series · ${docs.length} talks`,
            completedTalks,
            totalTalks: docs.length,
            kicker: 'Series',
            pinned: false,
            pct: progressPercent(completed, total),
          });
        } else {
          seen.add(cKey);
          const desc = FN.describeCollectionQuick(cKey, languageCounts);
          if (desc) {
            out.push({
              type: 'collection',
              collectionKey: cKey,
              title: desc.title,
              subtitle: 'Discourse',
              kicker: 'Discourse',
              pinned: false,
              pct: progressPercent(desc.completed, desc.total),
            });
          }
        }
      } else if (cKey.startsWith('collection:') || cKey.startsWith('curated:')) {
        const desc = FN.describeCollectionQuick(cKey, languageCounts);
        if (!desc) continue;
        seen.add(cKey);
        out.push({
          type: 'collection',
          collectionKey: cKey,
          title: desc.title,
          subtitle: desc.kind === 'curated' ? 'Curated' : 'Topic',
          kicker: desc.kind === 'curated' ? 'Curated' : 'Topic',
          pinned: false,
          pct: desc.total ? progressPercent(desc.completed, desc.total) : null,
        });
      }
    }

    for (const item of out) {
      let ids = [];
      if (item.type === 'series') {
        for (const doc of FN.getSortedDocsInSeries(item.seriesName)) {
          for (let i = 0; i < doc.clipCount; i++) ids.push(FN.makeClipId(doc.k, i, i));
        }
      } else if (item.collectionKey.startsWith('discourse:')) {
        const slug = item.collectionKey.slice('discourse:'.length);
        const doc = S.metaBySlug.get(slug);
        if (doc) for (let i = 0; i < doc.clipCount; i++) ids.push(FN.makeClipId(slug, i, i));
      } else {
        const desc = FN.describeCollectionQuick(item.collectionKey, queryCountMap);
        if (desc?.query) ids = queryCountMap?.get(desc.query.toLowerCase()) || [];
        else if (desc?.id) ids = S.userCollections.get(desc.id)?.clipIds || [];
      }
      let audioCount = 0, savedCount = 0;
      for (const id of ids) {
        const parsed = FN.parseClipId(id);
        if (!parsed) continue;
        if (S.metaBySlug.get(parsed.slug)?.a) {
          audioCount++;
          if (S.cachedAudioMeta.has(id)) savedCount++;
        }
      }
      item.offline = audioCount > 0 && savedCount === audioCount;
      item.subtitle = item.type === 'series'
        ? `${item.completedTalks.toLocaleString()}/${item.totalTalks.toLocaleString()} complete`
        : `${item.pct ?? 0}% complete`;
    }
    return out;
  };

  // Hydrate an array of clipIds with text, timestamps, and MP3 byte ranges
  FN.hydrateClipIds = async function (clipIds, posOffset = 0) {
    const parsedList = clipIds.map(id => ({ clipId: id, parsed: FN.parseClipId(id) })).filter(x => x.parsed && S.metaBySlug.has(x.parsed.slug));
    const slugs = [...new Set(parsedList.map(x => x.parsed.slug))];
    await Promise.all([FN.prefetchDiscourseLines(slugs), FN.prefetchDiscourseAudioMaps(slugs)]);

    const items = [];
    for (let i = 0; i < parsedList.length; i++) {
      const { clipId, parsed } = parsedList[i];
      const meta = S.metaBySlug.get(parsed.slug);
      const lines = S.textLru.get(parsed.slug) || [];
      const audioMap = S.audioMapLru.get(parsed.slug) || null;
      const text = lines.slice(parsed.start, parsed.end + 1).join('\n');

      const rowStart = audioMap ? audioMap[parsed.start] : null;
      const rowEnd = audioMap ? audioMap[parsed.end] : null;

      const b0 = rowStart ? rowStart[2] : NaN;
      const b1 = rowEnd ? rowEnd[3] : NaN;
      const tailEnd = b1;

      items.push({
        pos: posOffset + i,
        clipId,
        slug: parsed.slug,
        start: parsed.start,
        end: parsed.end,
        title: meta.t,
        series: meta.s || '',
        audioUrl: meta.u,
        text,
        t: rowStart ? rowStart[0] : 0,
        e: rowEnd ? rowEnd[1] : 0,
        b0, b1, tailEnd,
      });
    }
    return items;
  };
})();