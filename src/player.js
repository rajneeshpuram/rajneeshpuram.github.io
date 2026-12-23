/* =============================================================================
   PLAYER LAYER: GAPLESS AUDIO ENGINE, MP3->MP4 STITCHER, OFFLINE QUEUE,
   SPRING-PHYSICS SHEET, PLAYER FEED & TOUCH/MOUSE SCROLL GESTURES
   ============================================================================= */

(function () {
  'use strict';

  const S = window.S;
  const FN = window.FN;
  const db = S.db;

  const audio = document.getElementById('primaryAudio');
  S.audio = audio;

  const appFrameEl = document.getElementById('appFrame');
  const playerSheetEl = document.getElementById('playerSheet');
  const sheetMiniBarEl = document.getElementById('sheetMiniBar');
  const sheetFullContentEl = document.getElementById('sheetFullContent');
  const playerHeaderEl = document.getElementById('playerHeader');
  const tabBarEl = document.getElementById('tabBar');
  const playerFeedEl = document.getElementById('playerFeed');
  const followPillEl = document.getElementById('followPill');

  /* ===========================================================================
     1. GAPLESS BACKGROUND-SAFE AUDIO ENGINE + AUTO-SKIP + OS MEDIA SESSION
     =========================================================================== */
  const inflightRangeFetches = new Map();
  let keepAliveCtx = null;
  let keepAliveNode = null;
  let sleepTickTimer = null;
  let prefetchInFlightPos = -1;
  let storageQuotaHit = false;

  function unlockKeepAliveAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!keepAliveCtx) keepAliveCtx = new Ctx();
      if (keepAliveCtx.state === 'suspended') keepAliveCtx.resume().catch(() => {});
    } catch {}
  }

  function startTransitionKeepAlive() {
    try {
      if (!keepAliveCtx) return;
      if (keepAliveCtx.state === 'suspended') keepAliveCtx.resume().catch(() => {});
      if (keepAliveNode) return;
      const gain = keepAliveCtx.createGain();
      gain.gain.value = 0.00001;
      const osc = keepAliveCtx.createOscillator();
      osc.frequency.value = 1;
      osc.connect(gain);
      gain.connect(keepAliveCtx.destination);
      osc.start();
      keepAliveNode = { osc, gain };
    } catch {}
  }

  function stopTransitionKeepAlive() {
    if (!keepAliveNode) return;
    try {
      keepAliveNode.osc.stop();
      keepAliveNode.osc.disconnect();
      keepAliveNode.gain.disconnect();
    } catch {}
    keepAliveNode = null;
  }

  // Check if a hydrated clip item has valid audio URL and byte range (>= 1 MP3 frame)
  FN.isItemPlayable = function (item) {
    return Boolean(item && item.audioUrl && Number.isFinite(item.b0) && Number.isFinite(item.tailEnd) && (item.tailEnd - item.b0 + 1) >= 28);
  };

  // Find next playable position in S.feedItems (loading next page if needed)
  FN.findNextPlayablePos = async function (fromPos) {
    let p = Math.max(0, fromPos);
    while (true) {
      while (p < S.feedItems.length) {
        if (FN.isItemPlayable(S.feedItems[p])) return p;
        p++;
      }
      if (!S.activeCollection || S.loadedPageEnd >= S.activeCollection.clipIds.length) return -1;
      const prevLen = S.feedItems.length;
      await appendNextFeedPage();
      if (S.feedItems.length === prevLen) return -1;
    }
  };

  // Find previous playable position in S.feedItems
  FN.findPrevPlayablePos = function (fromPos) {
    for (let p = Math.min(fromPos, S.feedItems.length - 1); p >= 0; p--) {
      if (FN.isItemPlayable(S.feedItems[p])) return p;
    }
    return -1;
  };

  // Human-readable remaining sleep timer label
  FN.getSleepTimerLabel = function () {
    if (S.sleepMode === 'off') return 'Off';
    const remSec = Math.max(0, Math.ceil((S.sleepEndMs - Date.now()) / 1000));
    if (remSec <= 0) return 'Off';
    return `${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, '0')}`;
  };

  // Set or cancel playback sleep timer ('off' or minutes string)
  FN.setSleepTimer = function (val) {
    clearInterval(sleepTickTimer); sleepTickTimer = null;
    if (val === 'off') {
      S.sleepMode = 'off';
      S.sleepPreset = 'off';
      S.sleepEndMs = 0;
      FN.showToast('Sleep timer off');
    } else {
      const mins = Number(val);
      S.sleepMode = 'minutes';
      S.sleepPreset = String(mins);
      S.sleepEndMs = Date.now() + mins * 60 * 1000;
      FN.showToast(`Sleep timer set for ${mins}m`);
      sleepTickTimer = setInterval(() => {
        if (S.sleepMode !== 'minutes') return;
        if (Date.now() >= S.sleepEndMs) {
          clearInterval(sleepTickTimer); sleepTickTimer = null;
          S.sleepMode = 'off'; S.sleepPreset = 'off'; S.sleepEndMs = 0;
          stopTransitionKeepAlive();
          if (!audio.paused) audio.pause();
          FN.showToast('Sleep timer paused playback');
          if (S.nav.activeTab === 'you') FN.renderYouRoot?.();
        } else if (S.nav.activeTab === 'you') {
          const b = document.getElementById('youSleepBadge');
          if (b) b.textContent = FN.getSleepTimerLabel();
        }
      }, 1000);
    }
    if (S.nav.activeTab === 'you') FN.renderYouRoot?.();
  };

  // Stop and release bottom-sheet clip preview audio
  FN.stopPreviewAudio = function () {
    S.previewRequestToken++;
    if (S.previewAudio) { S.previewAudio.pause(); S.previewAudio.removeAttribute('src'); S.previewAudio = null; }
    if (S.previewBlobUrl) { URL.revokeObjectURL(S.previewBlobUrl); S.previewBlobUrl = null; }
  };

  function parseMp3Header(b, o) {
    if (o + 4 > b.length || b[o] !== 0xFF || (b[o + 1] & 0xE0) !== 0xE0) return null;
    const ver = (b[o + 1] >> 3) & 3;
    const layer = (b[o + 1] >> 1) & 3;
    const brI = (b[o + 2] >> 4) & 15;
    const srI = (b[o + 2] >> 2) & 3;
    const pad = (b[o + 2] >> 1) & 1;
    if (ver === 1 || layer !== 1 || brI === 0 || brI === 15 || srI === 3) return null;
    const mpeg1 = ver === 3;
    const brTbl = mpeg1
      ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
      : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
    const srTbl = ver === 3 ? [44100, 48000, 32000] : ver === 2 ? [22050, 24000, 16000] : [11025, 12000, 8000];
    const br = brTbl[brI] * 1000;
    const sr = srTbl[srI];
    const spf = mpeg1 ? 1152 : 576;
    const len = Math.floor(((spf / 8) * br) / sr) + pad;
    return (len >= 24 && o + len <= b.length)
      ? { ver, mpeg1, br, sr, spf, ch: ((b[o + 3] >> 6) & 3) === 3 ? 1 : 2, len }
      : null;
  }

  function probeMp3Format(bytes) {
    if (!bytes || bytes.length < 28) return null;
    for (let o = 0; o + 4 < bytes.length; o++) {
      const h = parseMp3Header(bytes, o);
      if (h && (o + h.len === bytes.length || parseMp3Header(bytes, o + h.len))) {
        return { ver: h.ver, sr: h.sr, ch: h.ch };
      }
    }
    return null;
  }

  // Remux raw MP3 byte slices into a gapless MP4/M4A Blob with exact segment timings
  FN.stitchMp3SlicesToMp4 = function (rawSlices) {
    let first = null;
    const allFrameChunks = [];
    const sliceTimings = [];
    let totalBytes = 0, totalFrames = 0, maxBr = 0, cumSec = 0;

    for (const bytes of rawSlices) {
      let o = 0;
      const sliceStartFrames = totalFrames;
      if (!first) {
        while (o + 4 < bytes.length) {
          const h = parseMp3Header(bytes, o);
          if (h && (o + h.len === bytes.length || parseMp3Header(bytes, o + h.len))) { first = h; break; }
          o++;
        }
        if (!first) throw new Error('Invalid MP3 audio slice');
      }
      while (o + 4 <= bytes.length) {
        const h = parseMp3Header(bytes, o);
        if (!h || h.ver !== first.ver || h.sr !== first.sr || h.ch !== first.ch) { o++; continue; }
        if (o + h.len > bytes.length) break;
        allFrameChunks.push(bytes.subarray(o, o + h.len));
        totalBytes += h.len; totalFrames++;
        if (h.br > maxBr) maxBr = h.br;
        o += h.len;
      }
      const durSec = ((totalFrames - sliceStartFrames) * first.spf) / first.sr;
      sliceTimings.push({ startSec: cumSec, endSec: cumSec + durSec });
      cumSec += durSec;
    }

    if (!first || totalFrames === 0) throw new Error('No playable MP3 frames');

    const payload = new Uint8Array(totalBytes);
    const relOff = new Uint32Array(totalFrames);
    let pos = 0;
    for (let i = 0; i < totalFrames; i++) {
      relOff[i] = pos;
      payload.set(allFrameChunks[i], pos);
      pos += allFrameChunks[i].length;
    }

    const u16 = v => new Uint8Array([(v >>> 8) & 255, v & 255]);
    const u32 = v => new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
    const str = s => Uint8Array.from(s, c => c.charCodeAt(0));
    const cat = arr => { const out = new Uint8Array(arr.reduce((a, b) => a + b.length, 0)); let p = 0; for (const a of arr) { out.set(a, p); p += a.length; } return out; };
    const box = (t, parts) => cat([u32(8 + parts.reduce((a, b) => a + b.length, 0)), str(t), ...parts]);
    const fbox = (t, v, fl, parts) => box(t, [u32(((v & 255) << 24) | (fl & 0xFFFFFF)), ...parts]);
    const mat = cat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);

    const { sr, spf, ch, mpeg1 } = first;
    const totalSamples = totalFrames * spf;
    const avgBr = Math.round((totalBytes * 8) / Math.max(0.05, totalSamples / sr));
    const ftyp = box('ftyp', [str('isom'), u32(0x200), str('isomiso2mp41M4A ')]);

    const buildMoov = (mdatOff) => {
      const stszB = new Uint8Array(8 + totalFrames * 4), stszV = new DataView(stszB.buffer);
      stszV.setUint32(4, totalFrames);
      const stcoB = new Uint8Array(4 + totalFrames * 4), stcoV = new DataView(stcoB.buffer);
      stcoV.setUint32(0, totalFrames);
      for (let i = 0; i < totalFrames; i++) {
        stszV.setUint32(8 + i * 4, allFrameChunks[i].length);
        stcoV.setUint32(4 + i * 4, mdatOff + relOff[i]);
      }
      const esds = fbox('esds', 0, 0, [
        new Uint8Array([3, 21, 0, 1, 0, 4, 13, mpeg1 ? 0x6B : 0x69, 0x15, 0, 0x18, 0]),
        u32(maxBr), u32(avgBr), new Uint8Array([6, 1, 2])
      ]);
      const mp4a = box('mp4a', [new Uint8Array(6), u16(1), new Uint8Array(8), u16(ch), u16(16), u32(0), u32((sr << 16) >>> 0), esds]);
      const stbl = box('stbl', [fbox('stsd', 0, 0, [u32(1), mp4a]), fbox('stts', 0, 0, [u32(1), u32(totalFrames), u32(spf)]), fbox('stsc', 0, 0, [u32(1), u32(1), u32(1), u32(1)]), fbox('stsz', 0, 0, [stszB]), fbox('stco', 0, 0, [stcoB])]);
      const minf = box('minf', [fbox('smhd', 0, 0, [u32(0)]), box('dinf', [fbox('dref', 0, 0, [u32(1), fbox('url ', 0, 1, [])])]), stbl]);
      const mdia = box('mdia', [fbox('mdhd', 0, 0, [u32(0), u32(0), u32(sr), u32(totalSamples), u16(0x55C4), u16(0)]), fbox('hdlr', 0, 0, [u32(0), str('soun'), new Uint8Array(12), str('SoundHandler\0')]), minf]);
      const tkhd = fbox('tkhd', 0, 3, [u32(0), u32(0), u32(1), u32(0), u32(totalSamples), new Uint8Array(8), u16(0), u16(1), u16(0x100), u16(0), mat, u32(0), u32(0)]);
      const mvhd = fbox('mvhd', 0, 0, [u32(0), u32(0), u32(sr), u32(totalSamples), u32(0x10000), u16(0x100), new Uint8Array(10), mat, new Uint8Array(24), u32(2)]);
      return box('moov', [mvhd, box('trak', [tkhd, mdia])]);
    };

    const moov = buildMoov(ftyp.length + buildMoov(0).length + 8);
    return { mp4Blob: new Blob([ftyp, moov, cat([u32(8 + payload.length), str('mdat')]), payload], { type: 'audio/mp4' }), sliceTimings, totalDurationSec: cumSec };
  };

  async function saveRawMp3ToCache(item, mp3Bytes, { throwOnQuota = false } = {}) {
    const blob = new Blob([mp3Bytes], { type: 'audio/mpeg' });
    const rec = { clipId: item.clipId, slug: item.slug, start: item.start, end: item.end, blob, bytes: mp3Bytes.byteLength, cachedAt: Date.now() };
    try {
      await db.audio_cache.put(rec);
    } catch (err) {
      const isQuota = err?.name === 'QuotaExceededError' || /quota/i.test(err?.message || '');
      if (isQuota) {
        if (!storageQuotaHit) {
          storageQuotaHit = true;
          FN.showToast('Device storage low — caching paused');
        }
        for (const job of S.batchState.jobs.values()) job.abort = true;
        if (throwOnQuota) throw err;
        return;
      }
      throw err;
    }
    storageQuotaHit = false;
    const prev = S.cachedAudioMeta.get(item.clipId);
    if (prev) S.totalCachedBytes -= prev.bytes;
    S.cachedAudioMeta.set(item.clipId, { clipId: rec.clipId, slug: rec.slug, start: rec.start, end: rec.end, bytes: rec.bytes, cachedAt: rec.cachedAt });
    S.totalCachedBytes += rec.bytes;
    FN.refreshClipStatusEverywhere(item.clipId);
  }

  async function ensureRawMp3ForRun(items, { throwOnQuota = false } = {}) {
    if (!items.length) return [];
    const results = new Array(items.length);
    const cachedRecs = await db.audio_cache.bulkGet(items.map(it => it.clipId));
    const missingIndices = [];
    for (let i = 0; i < items.length; i++) {
      if (cachedRecs[i]?.blob) results[i] = new Uint8Array(await cachedRecs[i].blob.arrayBuffer());
      else missingIndices.push(i);
    }
    if (!missingIndices.length) return results;

    const subRuns = [];
    let curRun = [missingIndices[0]];
    for (let k = 1; k < missingIndices.length; k++) {
      const prev = items[missingIndices[k - 1]];
      const cur = items[missingIndices[k]];
      const prevEnd = Number.isFinite(prev.tailEnd) ? prev.tailEnd : prev.b1;
      const curEnd = Number.isFinite(cur.tailEnd) ? cur.tailEnd : cur.b1;
      const contiguous = cur.audioUrl === prev.audioUrl && Number.isFinite(cur.b0) && Number.isFinite(prevEnd)
        && cur.b0 >= prev.b0 && (cur.b0 - prevEnd) <= 32768 && (curEnd - items[curRun[0]].b0) <= 2400000;
      if (contiguous) curRun.push(missingIndices[k]);
      else { subRuns.push(curRun); curRun = [missingIndices[k]]; }
    }
    subRuns.push(curRun);

    for (const run of subRuns) {
      const firstItem = items[run[0]], lastItem = items[run[run.length - 1]];
      if (!Number.isFinite(firstItem.b0) || lastItem.tailEnd < firstItem.b0) throw new Error('Audio alignment unavailable');
      const rangeStart = firstItem.b0, rangeEnd = lastItem.tailEnd;
      const fetchKey = `${firstItem.audioUrl}:${rangeStart}-${rangeEnd}`;

      let promise = inflightRangeFetches.get(fetchKey);
      if (!promise) {
        promise = (async () => {
          const res = await fetch(firstItem.audioUrl, { headers: { Range: `bytes=${rangeStart}-${rangeEnd}` } });
          if (res.status !== 206 && !res.ok) throw new Error(`HTTP ${res.status}`);
          return new Uint8Array(await res.arrayBuffer());
        })();
        inflightRangeFetches.set(fetchKey, promise);
        promise.finally(() => inflightRangeFetches.delete(fetchKey));
      }
      const buf = await promise;
      for (const idx of run) {
        const it = items[idx];
        const slice = buf.slice(Math.max(0, it.b0 - rangeStart), Math.min(buf.byteLength, (it.tailEnd - rangeStart) + 1));
        results[idx] = slice;
        await saveRawMp3ToCache(it, slice, { throwOnQuota });
      }
    }
    return results;
  }

  // Fetch or read cached raw MP3 bytes for a single hydrated clip item
  FN.getRawMp3ForSingleClip = async function (item) {
    const [bytes] = await ensureRawMp3ForRun([item]);
    return bytes;
  };

  async function buildStitchedBlock(startPos, { maxLen = 24, maxBytes = 3 * 1024 * 1024 } = {}) {
    const candidates = [];
    let estBytes = 0;

    for (let p = startPos; p < S.feedItems.length && candidates.length < maxLen; p++) {
      const cand = S.feedItems[p];
      if (!FN.isItemPlayable(cand)) continue;
      const clipBytes = Math.max(0, cand.tailEnd - cand.b0 + 1);
      if (candidates.length > 0 && estBytes + clipBytes > maxBytes) break;
      candidates.push(cand);
      estBytes += clipBytes;
    }

    if (!candidates.length) throw new Error('Audio alignment unavailable');

    const rawSlices = await ensureRawMp3ForRun(candidates);

    let baseFmt = null;
    const validItems = [];
    const validSlices = [];
    let nextSearchPos = candidates[candidates.length - 1].pos + 1;

    for (let i = 0; i < candidates.length; i++) {
      const fmt = probeMp3Format(rawSlices[i]);
      if (!fmt) continue;
      if (!baseFmt) {
        baseFmt = fmt;
      } else if (fmt.ver !== baseFmt.ver || fmt.sr !== baseFmt.sr || fmt.ch !== baseFmt.ch) {
        nextSearchPos = candidates[i].pos;
        break;
      }
      validItems.push(candidates[i]);
      validSlices.push(rawSlices[i]);
    }

    if (!validItems.length) throw new Error('No playable MP3 frames');

    const { mp4Blob, sliceTimings, totalDurationSec } = FN.stitchMp3SlicesToMp4(validSlices);
    const blobUrl = URL.createObjectURL(mp4Blob);
    return {
      requestedFromPos: startPos,
      startPos: validItems[0].pos,
      endPos: validItems[validItems.length - 1].pos,
      nextSearchPos,
      segments: validItems.map((item, idx) => ({
        pos: item.pos,
        item,
        startSec: sliceTimings[idx].startSec,
        endSec: sliceTimings[idx].endSec,
      })),
      blobUrl,
      totalDurationSec,
      completedInPass: new Set(),
    };
  }

  function disposeBlock(blk) { if (blk?.blobUrl) URL.revokeObjectURL(blk.blobUrl); }
  function clearPrefetchedBlock() { if (S.nextPrefetchedBlock) { disposeBlock(S.nextPrefetchedBlock); S.nextPrefetchedBlock = null; } }

  // Halt active playback, cancel inflight loads, and release prefetched audio
  FN.stopPlayback = function () {
    S.playToken++;
    S.currentLoading = false;
    S.isTransitioningBlock = false;
    stopTransitionKeepAlive();
    audio.pause();
    clearPrefetchedBlock();
    FN.syncPlaybackUI();
  };

  // Look up the stitched MP4 timing segment for a feed position
  FN.findSegmentInActiveBlock = function (pos) {
    return S.activeBlock?.segments.find(s => s.pos === pos) || null;
  };

  // Sync OS lockscreen / notification Media Session metadata and position
  FN.updateMediaSession = function (item, seg = null, { forcePlaying = false } = {}) {
    if (!('mediaSession' in navigator) || !item) return;
    try {
      const artSeed = S.activeCollection?.title || item.series || item.title;
      const artUrl = FN.getMediaSessionArtwork(artSeed, artSeed);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: item.text.slice(0, 80),
        artist: item.title || 'Osho',
        album: S.activeCollection?.title || item.series || 'Osho Discourses',
        artwork: artUrl ? [{ src: artUrl, sizes: '256x256', type: 'image/png' }] : [],
      });
      const playing = forcePlaying || S.isTransitioningBlock || !audio.paused;
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
      if (seg && typeof navigator.mediaSession.setPositionState === 'function') {
        const dur = Math.max(0.1, seg.endSec - seg.startSec);
        navigator.mediaSession.setPositionState({ duration: dur, playbackRate: S.prefs.speed || 1, position: FN.clamp(audio.currentTime - seg.startSec, 0, dur) });
      }
    } catch {}
  };

  function maybePrefetchNextBlock(token) {
    if (!S.activeBlock) return;
    const searchFrom = S.activeBlock.nextSearchPos;
    if (S.nextPrefetchedBlock?.requestedFromPos === searchFrom || prefetchInFlightPos === searchFrom) return;
    prefetchInFlightPos = searchFrom;

    (async () => {
      try {
        if (searchFrom >= S.feedItems.length - 14 && S.loadedPageEnd < (S.activeCollection?.clipIds.length || 0)) {
          await appendNextFeedPage();
        }
        if (token !== S.playToken) return;
        const nextPlayable = await FN.findNextPlayablePos(searchFrom);
        if (nextPlayable < 0 || token !== S.playToken) return;

        const blk = await buildStitchedBlock(nextPlayable, { maxLen: 24, maxBytes: 3 * 1024 * 1024 });
        if (token !== S.playToken) { disposeBlock(blk); return; }
        blk.requestedFromPos = searchFrom;
        clearPrefetchedBlock();
        S.nextPrefetchedBlock = blk;
      } catch {
      } finally {
        if (prefetchInFlightPos === searchFrom) prefetchInFlightPos = -1;
      }
    })();
  }

  // Play clip at local feed position pos (auto-skips text-only paragraphs)
  FN.playClipAt = async function (pos, { lockScroll = true, seamless = false, _skipCount = 0 } = {}) {
    unlockKeepAliveAudio();
    FN.stopPreviewAudio();
    FN.clearRefocusTimer();

    const targetPos = await FN.findNextPlayablePos(pos);
    if (targetPos < 0) {
      S.isTransitioningBlock = false;
      stopTransitionKeepAlive();
      S.currentLoading = false;
      FN.syncPlaybackUI();
      FN.showToast('No playable audio remaining');
      return;
    }
    pos = targetPos;
    const item = S.feedItems[pos];

    const existingSeg = FN.findSegmentInActiveBlock(pos);
    if (existingSeg && audio.src === S.activeBlock.blobUrl) {
      S.currentPos = pos; S.currentLoading = false; S.isTransitioningBlock = false;
      if (lockScroll) S.autoScrollLocked = true;
      S.activeBlock.completedInPass.delete(item.clipId);
      audio.currentTime = existingSeg.startSec + 0.01;
      audio.playbackRate = S.prefs.speed || 1;
      FN.appendHistoryEvent(item.clipId, S.activeCollection?.key, 'started');
      updateActiveRowClasses(); FN.syncPlaybackUI();
      await audio.play().catch(() => {});
      stopTransitionKeepAlive();
      FN.updateMediaSession(item, existingSeg, { forcePlaying: true });
      if (!document.hidden && S.autoScrollLocked && S.sheetState.progress > 0.5) FN.scrollActiveClipIntoCenter(true);
      maybePrefetchNextBlock(S.playToken);
      return;
    }

    const token = ++S.playToken;
    S.currentPos = pos; S.currentLoading = true;
    if (lockScroll) S.autoScrollLocked = true;

    if (seamless) {
      S.isTransitioningBlock = true;
      startTransitionKeepAlive();
    } else {
      audio.pause();
    }

    updateActiveRowClasses(); FN.syncPlaybackUI();
    if (!document.hidden && S.autoScrollLocked && S.sheetState.progress > 0.5) FN.scrollActiveClipIntoCenter(true);
    if (pos >= S.feedItems.length - 10 && S.loadedPageEnd < (S.activeCollection?.clipIds.length || 0)) appendNextFeedPage();

    try {
      let blk;
      if (S.nextPrefetchedBlock && (S.nextPrefetchedBlock.startPos === pos || S.nextPrefetchedBlock.requestedFromPos === pos)) {
        blk = S.nextPrefetchedBlock;
        S.nextPrefetchedBlock = null;
      } else {
        clearPrefetchedBlock();
        const isCached = S.cachedAudioMeta.has(item.clipId);
        blk = await buildStitchedBlock(pos, {
          maxLen: isCached ? 24 : 4,
          maxBytes: isCached ? 3 * 1024 * 1024 : 650 * 1024,
        });
      }
      if (token !== S.playToken) { disposeBlock(blk); return; }

      const prevBlk = S.activeBlock;
      S.activeBlock = blk;
      S.currentPos = blk.segments[0].pos;
      S.currentLoading = false;
      S.isTransitioningBlock = true;
      audio.src = blk.blobUrl;
      audio.playbackRate = S.prefs.speed || 1;
      if (prevBlk) setTimeout(() => disposeBlock(prevBlk), 300);

      FN.appendHistoryEvent(blk.segments[0].item.clipId, S.activeCollection?.key, 'started');
      updateActiveRowClasses();
      await audio.play();
      if (token !== S.playToken) return;
      S.isTransitioningBlock = false;
      stopTransitionKeepAlive();
      FN.updateMediaSession(blk.segments[0].item, blk.segments[0], { forcePlaying: true });
      FN.syncPlaybackUI();
      maybePrefetchNextBlock(token);
    } catch (err) {
      if (token !== S.playToken) return;
      const isClipUnplayableErr = /Invalid MP3|No playable MP3|Audio alignment/i.test(err?.message || '');
      if (isClipUnplayableErr && _skipCount < 25) {
        return FN.playClipAt(pos + 1, { lockScroll, seamless: true, _skipCount: _skipCount + 1 });
      }
      if (seamless && _skipCount === 0) {
        await new Promise(r => setTimeout(r, 1200));
        if (token === S.playToken) return FN.playClipAt(pos, { lockScroll, seamless: true, _skipCount: 1 });
        return;
      }
      S.isTransitioningBlock = false;
      stopTransitionKeepAlive();
      S.currentLoading = false;
      updateActiveRowClasses();
      FN.syncPlaybackUI();
      FN.showToast(`Audio error: ${err.message}`);
    }
  };

  // Toggle play/pause at a specific local feed position
  FN.togglePlayPauseAt = function (pos) {
    if (pos < 0 || pos >= S.feedItems.length) return;
    unlockKeepAliveAudio();
    if (S.currentPos !== pos) { FN.playClipAt(pos, { lockScroll: true }); return; }
    if (S.currentLoading) { FN.stopPlayback(); return; }
    if (audio.paused || audio.ended) {
      FN.stopPreviewAudio();
      FN.clearRefocusTimer();
      if (isActiveClipVisibleInFeed()) S.autoScrollLocked = true;
      if (!FN.findSegmentInActiveBlock(pos)) { FN.playClipAt(pos, { lockScroll: true }); }
      else {
        audio.playbackRate = S.prefs.speed || 1;
        audio.play().catch(() => {});
        FN.updateMediaSession(S.feedItems[pos], FN.findSegmentInActiveBlock(pos), { forcePlaying: true });
        FN.syncPlaybackUI();
      }
    } else {
      S.isTransitioningBlock = false;
      stopTransitionKeepAlive();
      FN.clearRefocusTimer();
      audio.pause();
      FN.updateMediaSession(S.feedItems[pos], FN.findSegmentInActiveBlock(pos));
      FN.syncPlaybackUI();
    }
  };

  // Toggle play/pause for the active or resume clip
  FN.toggleCurrentPlayPause = function () {
    if (!S.feedItems.length) return;
    unlockKeepAliveAudio();
    if (S.currentPos >= 0) FN.togglePlayPauseAt(S.currentPos);
    else {
      const resumeGlobal = S.activeCollection ? FN.computeResumeIndex(S.activeCollection) : 0;
      FN.playClipAt(FN.clamp(resumeGlobal - S.loadedPageStart, 0, Math.max(0, S.feedItems.length - 1)), { lockScroll: true });
    }
  };

  audio.addEventListener('timeupdate', () => {
    if (!S.activeBlock || S.currentPos < 0 || S.currentLoading) return;
    const nowSec = audio.currentTime;
    let seg = S.activeBlock.segments[0];
    for (let i = 0; i < S.activeBlock.segments.length; i++) {
      if (nowSec >= S.activeBlock.segments[i].startSec - 0.05) seg = S.activeBlock.segments[i];
      else break;
    }

    if (seg && seg.pos !== S.currentPos) {
      for (const s of S.activeBlock.segments) {
        if (s.pos < seg.pos && !S.activeBlock.completedInPass.has(s.item.clipId)) {
          S.activeBlock.completedInPass.add(s.item.clipId);
          FN.appendHistoryEvent(s.item.clipId, S.activeCollection?.key, 'completed');
        }
      }
      S.currentPos = seg.pos;
      FN.appendHistoryEvent(seg.item.clipId, S.activeCollection?.key, 'started');
      updateActiveRowClasses(); FN.updateMediaSession(seg.item, seg, { forcePlaying: true }); FN.syncPlaybackUI();
      if (!document.hidden && S.autoScrollLocked && S.sheetState.progress > 0.5) FN.scrollActiveClipIntoCenter(true);
      else if (!document.hidden && !S.autoScrollLocked && !isFeedInteracting && S.sheetState.progress > 0.7 && isActiveClipVisibleInFeed()) {
        scheduleRefocusCheck();
      }
      maybePrefetchNextBlock(S.playToken);
      if (S.currentPos >= S.feedItems.length - 10 && S.loadedPageEnd < (S.activeCollection?.clipIds.length || 0)) appendNextFeedPage();
    }

    if (document.hidden) return;
    const activeSeg = FN.findSegmentInActiveBlock(S.currentPos);
    if (activeSeg) {
      const dur = Math.max(0.1, activeSeg.endSec - activeSeg.startSec);
      const elapsed = FN.clamp(nowSec - activeSeg.startSec, 0, dur);
      const row = S.rowMap.get(S.currentPos);
      if (row) {
        row.style.setProperty('--prog', `${FN.clamp((elapsed / dur) * 100, 0, 100).toFixed(2)}%`);
        const elEl = row.querySelector('.scrub-elapsed'), totEl = row.querySelector('.scrub-total');
        if (elEl) elEl.textContent = FN.fmtTime(elapsed);
        if (totEl) totEl.textContent = FN.fmtTime(dur);
      }
    }
  });

  audio.addEventListener('ended', () => {
    if (!S.activeBlock) return;
    for (const s of S.activeBlock.segments) {
      if (!S.activeBlock.completedInPass.has(s.item.clipId)) {
        S.activeBlock.completedInPass.add(s.item.clipId);
        FN.appendHistoryEvent(s.item.clipId, S.activeCollection?.key, 'completed');
      }
    }

    const searchFrom = S.activeBlock.nextSearchPos;

    if (S.nextPrefetchedBlock && S.nextPrefetchedBlock.requestedFromPos === searchFrom) {
      const blk = S.nextPrefetchedBlock;
      S.nextPrefetchedBlock = null;
      const prevBlk = S.activeBlock;
      S.activeBlock = blk;
      S.currentPos = blk.segments[0].pos;
      S.currentLoading = false;
      S.isTransitioningBlock = true;

      audio.src = blk.blobUrl;
      audio.playbackRate = S.prefs.speed || 1;
      const playPromise = audio.play();
      if (prevBlk) setTimeout(() => disposeBlock(prevBlk), 300);

      const firstItem = blk.segments[0].item;
      FN.appendHistoryEvent(firstItem.clipId, S.activeCollection?.key, 'started');
      updateActiveRowClasses();
      FN.updateMediaSession(firstItem, blk.segments[0], { forcePlaying: true });
      FN.syncPlaybackUI();
      if (!document.hidden && S.autoScrollLocked && S.sheetState.progress > 0.5) FN.scrollActiveClipIntoCenter(true);

      const tok = S.playToken;
      playPromise.then(() => {
        if (tok !== S.playToken) return;
        S.isTransitioningBlock = false;
        stopTransitionKeepAlive();
        maybePrefetchNextBlock(tok);
      }).catch(() => {
        if (tok !== S.playToken) return;
        FN.playClipAt(S.currentPos, { lockScroll: S.autoScrollLocked, seamless: true });
      });
      return;
    }

    S.isTransitioningBlock = true;
    startTransitionKeepAlive();
    const tok = S.playToken;

    (async () => {
      const nextPlayable = await FN.findNextPlayablePos(searchFrom);
      if (tok !== S.playToken) return;
      if (nextPlayable >= 0) {
        FN.playClipAt(nextPlayable, { lockScroll: S.autoScrollLocked, seamless: true });
        return;
      }
      if (S.activeCollection?.kind === 'discourse' && S.activeCollection.series) {
        const siblings = FN.getSortedDocsInSeries(S.activeCollection.series);
        const idx = siblings.findIndex(d => d.k === S.activeCollection.slug);
        const nextSiblings = siblings.slice(idx + 1).filter(doc => doc.a !== false);
        const nextSibling = nextSiblings.find(doc => FN.matchesContentLang(doc)) || nextSiblings[0];
        if (nextSibling) {
          FN.openInExpandedPlayer(`discourse:${nextSibling.k}`, {
            expand: S.sheetState.progress > 0.5,
            autoPlay: true,
            seamless: true,
          });
          return;
        }
      }
      S.isTransitioningBlock = false;
      stopTransitionKeepAlive();
      FN.syncPlaybackUI();
      FN.showToast('Finished collection');
    })();
  });

  audio.addEventListener('play', () => {
    S.isTransitioningBlock = false;
    stopTransitionKeepAlive();
    if (S.currentPos >= 0) FN.updateMediaSession(S.feedItems[S.currentPos], FN.findSegmentInActiveBlock(S.currentPos), { forcePlaying: true });
    FN.syncPlaybackUI();
  });

  audio.addEventListener('pause', () => {
    if (S.isTransitioningBlock || audio.ended) return;
    if (S.currentPos >= 0) FN.updateMediaSession(S.feedItems[S.currentPos], FN.findSegmentInActiveBlock(S.currentPos));
    FN.syncPlaybackUI();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      updateActiveRowClasses();
      FN.syncPlaybackUI();
      if (S.currentPos >= 0 && S.autoScrollLocked && S.sheetState.progress > 0.7) {
        FN.scrollActiveClipIntoCenter(false);
      }
    }
  });

  if ('mediaSession' in navigator) {
    const setHandler = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch {} };
    setHandler('play', () => { if (audio.paused) FN.toggleCurrentPlayPause(); });
    setHandler('pause', () => { if (!audio.paused) FN.toggleCurrentPlayPause(); });
    setHandler('previoustrack', () => {
      const prevP = FN.findPrevPlayablePos(S.currentPos - 1);
      if (prevP >= 0) FN.playClipAt(prevP, { lockScroll: true, seamless: !audio.paused });
    });
    setHandler('nexttrack', async () => {
      const nextP = await FN.findNextPlayablePos(S.currentPos + 1);
      if (nextP >= 0) FN.playClipAt(nextP, { lockScroll: true, seamless: !audio.paused });
    });
    setHandler('seekbackward', d => {
      const seg = FN.findSegmentInActiveBlock(S.currentPos); if (!seg) return;
      audio.currentTime = Math.max(seg.startSec, audio.currentTime - (d.seekOffset || 10));
      FN.updateMediaSession(S.feedItems[S.currentPos], seg);
    });
    setHandler('seekforward', d => {
      const seg = FN.findSegmentInActiveBlock(S.currentPos); if (!seg) return;
      audio.currentTime = Math.min(seg.endSec - 0.1, audio.currentTime + (d.seekOffset || 10));
      FN.updateMediaSession(S.feedItems[S.currentPos], seg);
    });
    setHandler('seekto', d => {
      const seg = FN.findSegmentInActiveBlock(S.currentPos); if (!seg || !Number.isFinite(d.seekTime)) return;
      audio.currentTime = FN.clamp(seg.startSec + d.seekTime, seg.startSec, seg.endSec - 0.05);
      FN.updateMediaSession(S.feedItems[S.currentPos], seg);
    });
  }

  /* ===========================================================================
     2. COLLECTION-LEVEL OFFLINE DOWNLOAD QUEUE & CACHE MANAGEMENT
     =========================================================================== */
  const MAX_OFFLINE_COLLECTIONS = 3;
  let lastOfflineLibraryRefresh = 0;

  function refreshOfflineLibrary() {
    const stack = S.nav.stacks.you;
    const top = stack[stack.length - 1];
    if (top?.id === 'offline-library') top.onRefresh?.();
  }

  // Notify collection/offline screens about download queue changes
  FN.notifyBatchListeners = function (phase = 'progress') {
    for (const fn of S.batchState.listeners) { try { fn(phase); } catch {} }
    if (S.tabRendered.you && S.nav.activeTab === 'you' && phase !== 'progress') FN.renderYouRoot?.();
    if (phase !== 'progress' || Date.now() - lastOfflineLibraryRefresh > 750) {
      lastOfflineLibraryRefresh = Date.now();
      refreshOfflineLibrary();
    }
  };

  // Count cached clips vs total clips for an offline queue entry
  FN.offlineCollectionProgress = function (entry) {
    let done = 0;
    for (const cid of entry.clipIds) if (S.cachedAudioMeta.has(cid)) done++;
    return { done, total: entry.clipIds.length };
  };

  // Sorted list of offline collections (active/queued first, then saved)
  FN.offlineLibraryEntries = function () {
    return [...S.offlineCollections.values()].sort((a, b) => {
      const aSaved = a.status === 'offline', bSaved = b.status === 'offline';
      return Number(aSaved) - Number(bSaved) || (b.addedAt || 0) - (a.addedAt || 0);
    });
  };

  // Summary count & subtitle for You tab Offline library row
  FN.offlineLibrarySummary = function () {
    let saved = 0, downloading = 0, queued = 0;
    for (const entry of S.offlineCollections.values()) {
      if (entry.status === 'offline') saved++;
      else if (entry.status === 'downloading') downloading++;
      else queued++;
    }
    const collections = n => `${n.toLocaleString()} collection${n === 1 ? '' : 's'}`;
    const parts = [];
    if (saved) parts.push(`${collections(saved)} saved on device`);
    if (downloading) parts.push(`${collections(downloading)} downloading`);
    if (queued) parts.push(`${collections(queued)} queued`);
    return { count: saved + downloading + queued, sub: parts.join(' · ') || 'No collections saved or queued' };
  };

  // Load offline collection records from IndexedDB and migrate legacy clips once
  FN.loadOfflineCollections = async function () {
    const rows = await db.offline_collections.toArray();
    S.offlineCollections.clear();
    for (const row of rows) {
      if (!row?.key || !Array.isArray(row.clipIds)) continue;
      if (row.status === 'downloading') row.status = 'queued';
      S.offlineCollections.set(row.key, row);
    }
    if (!S.prefs.offlineMigrationDone) {
      const counts = new Map();
      for (const clip of S.cachedAudioMeta.values()) counts.set(clip.slug, (counts.get(clip.slug) || 0) + 1);
      const recovered = [];
      for (const meta of S.metaList) {
        const key = `discourse:${meta.k}`;
        if (!meta.a || !meta.clipCount || counts.get(meta.k) !== meta.clipCount || S.offlineCollections.has(key)) continue;
        const clipIds = Array.from({ length: meta.clipCount }, (_, i) => FN.makeClipId(meta.k, i, i));
        if (!clipIds.every(id => S.cachedAudioMeta.has(id))) continue;
        recovered.push({ key, title: meta.t, kind: 'discourse', clipIds, status: 'offline', addedAt: Date.now() });
      }
      if (recovered.length) {
        await db.offline_collections.bulkPut(recovered);
        for (const entry of recovered) S.offlineCollections.set(entry.key, entry);
      }
      await FN.setPref('offlineMigrationDone', true);
    }
    S.offlineQueueReady = true;
  };

  // Cancel and remove a queued/downloading/failed offline collection entry
  FN.removeOfflineQueueEntry = async function (key) {
    const entry = S.offlineCollections.get(key);
    if (!entry || entry.status === 'offline') return;
    const job = S.batchState.jobs.get(key);
    if (job) job.abort = true;
    S.offlineCollections.delete(key);
    await db.offline_collections.delete(key);
    FN.notifyBatchListeners('finish');
    FN.showToast('Removed from offline queue');
  };

  async function runOfflineCollection(entry, job) {
    entry.status = 'downloading';
    await db.offline_collections.put(entry);
    let progress = FN.offlineCollectionProgress(entry);
    job.done = progress.done;
    job.total = progress.total;
    FN.notifyBatchListeners('start');
    let failed = false;
    try {
      const remaining = entry.clipIds.filter(cid => !S.cachedAudioMeta.has(cid));
      for (let i = 0; i < remaining.length && !job.abort; i += 8) {
        const ids = remaining.slice(i, i + 8);
        const items = (await FN.hydrateClipIds(ids)).filter(FN.isItemPlayable);
        if (items.length !== ids.length) failed = true;
        try {
          await ensureRawMp3ForRun(items, { throwOnQuota: true });
        } catch (err) {
          if (err?.name === 'QuotaExceededError' || /quota/i.test(err?.message || '')) {
            job.abort = true;
            failed = true;
            break;
          }
          for (const item of items) {
            if (job.abort) break;
            try { await ensureRawMp3ForRun([item], { throwOnQuota: true }); }
            catch (innerErr) {
              failed = true;
              if (innerErr?.name === 'QuotaExceededError' || /quota/i.test(innerErr?.message || '')) {
                job.abort = true;
                break;
              }
            }
          }
        }
        for (const cid of ids) if (S.cachedAudioMeta.has(cid)) job.done++;
        FN.notifyBatchListeners('progress');
      }
    } catch { failed = true; }
    if (S.offlineCollections.get(entry.key) === entry) {
      progress = FN.offlineCollectionProgress(entry);
      if (progress.done === progress.total) {
        entry.status = 'offline';
        await db.offline_collections.put(entry);
        FN.showToast('Available offline');
      } else if (!job.abort || storageQuotaHit) {
        entry.status = 'failed';
        await db.offline_collections.put(entry);
        if (!storageQuotaHit) FN.showToast('Some audio could not be saved');
      }
    }
  }

  // Pump queued offline downloads up to MAX_OFFLINE_COLLECTIONS concurrently
  FN.startOfflineWorker = function () {
    if (!S.offlineQueueReady) return;
    while (S.batchState.jobs.size < MAX_OFFLINE_COLLECTIONS) {
      const entry = [...S.offlineCollections.values()].find(e => e.status === 'queued' && !S.batchState.jobs.has(e.key));
      if (!entry) return;
      const job = { abort: false, done: 0, total: 0, promise: null };
      S.batchState.jobs.set(entry.key, job);
      job.promise = runOfflineCollection(entry, job).catch(async err => {
        console.error('Offline collection failed', err);
        if (S.offlineCollections.get(entry.key) === entry && !job.abort) {
          entry.status = 'failed';
          await db.offline_collections.put(entry);
        }
      }).finally(() => {
        S.batchState.jobs.delete(entry.key);
        FN.notifyBatchListeners('finish');
        if (!storageQuotaHit) FN.startOfflineWorker();
      });
    }
  };

  // Queue a resolved collection for offline MP3 download
  FN.cacheCollectionOffline = async function (col) {
    if (!col?.clipIds.length) return;
    const existing = S.offlineCollections.get(col.key);
    if (existing?.status === 'queued' || existing?.status === 'downloading') {
      FN.showToast(existing.status === 'queued' ? 'Already queued for offline' : 'Already downloading');
      return;
    }
    const clipIds = [...new Set(col.clipIds.filter(cid => {
      const p = FN.parseClipId(cid);
      return p && S.metaBySlug.get(p.slug)?.a;
    }))];
    if (!clipIds.length) { FN.showToast('No aligned audio available'); return; }
    storageQuotaHit = false;
    FN.requestPersistentStorage();
    const progress = FN.offlineCollectionProgress({ clipIds });
    const entry = {
      key: col.key, title: col.title, kind: col.kind, clipIds,
      status: progress.done === progress.total ? 'offline' : 'queued',
      addedAt: existing?.addedAt || Date.now(),
    };
    await db.offline_collections.put(entry);
    S.offlineCollections.set(entry.key, entry);
    FN.notifyBatchListeners('queue');
    if (entry.status === 'offline') { FN.showToast('Already available offline'); return; }
    FN.showToast('Added to offline queue');
    FN.startOfflineWorker();
  };

  // Delete cached audio blobs for specific clipIds
  FN.clearOfflineForClipIds = async function (clipIds) {
    const keys = clipIds.filter(id => S.cachedAudioMeta.has(id));
    if (!keys.length) { FN.showToast('No offline audio here'); return; }
    await db.audio_cache.bulkDelete(keys);
    for (const k of keys) {
      const m = S.cachedAudioMeta.get(k);
      if (m) S.totalCachedBytes = Math.max(0, S.totalCachedBytes - m.bytes);
      S.cachedAudioMeta.delete(k);
      FN.refreshClipStatusEverywhere(k);
    }
    for (const entry of S.offlineCollections.values()) {
      if (entry.status === 'offline' && entry.clipIds.some(id => !S.cachedAudioMeta.has(id))) {
        entry.status = 'failed';
        await db.offline_collections.put(entry);
      }
    }
    storageQuotaHit = false;
    FN.showToast('Removed offline audio');
    FN.notifyBatchListeners('finish');
  };

  // Abort all jobs and wipe every cached MP3 blob + offline collection record
  FN.clearAllOfflineAudio = async function () {
    const jobs = [...S.batchState.jobs.values()];
    for (const job of jobs) job.abort = true;
    S.offlineCollections.clear();
    await db.offline_collections.clear();
    await Promise.allSettled(jobs.map(job => job.promise));
    await db.audio_cache.clear();
    const prev = [...S.cachedAudioMeta.keys()];
    S.cachedAudioMeta.clear(); S.totalCachedBytes = 0;
    storageQuotaHit = false;
    for (const k of prev) FN.refreshClipStatusEverywhere(k);
    FN.showToast('Cleared all offline audio');
    FN.notifyBatchListeners('finish');
  };

  // Remove a saved offline collection and its cached audio
  FN.removeOfflineCollection = async function (key) {
    const entry = S.offlineCollections.get(key);
    if (!entry) return;
    if (entry.status !== 'offline') {
      await FN.removeOfflineQueueEntry(key);
      return;
    }
    S.offlineCollections.delete(key);
    await db.offline_collections.delete(key);
    await FN.clearOfflineForClipIds(entry.clipIds);
    FN.notifyBatchListeners('finish');
  };

  /* ===========================================================================
     3. DRAGGABLE SPRING-PHYSICS EXPANDED PLAYER SHEET
     =========================================================================== */
  function getSheetGeometry() {
    const appH = appFrameEl.clientHeight || window.innerHeight;
    const tabH = tabBarEl.getBoundingClientRect().height || 58;
    return { appH, tabH, miniH: 58, gap: 8, yCollapsed: Math.max(80, appH - tabH - 58 - 8) };
  }

  function clearInlineSheetStyles() {
    for (const prop of ['transform', 'height', 'left', 'right', 'borderRadius']) playerSheetEl.style[prop] = '';
    sheetMiniBarEl.style.opacity = ''; sheetMiniBarEl.style.pointerEvents = '';
    sheetFullContentEl.style.opacity = ''; sheetFullContentEl.style.pointerEvents = ''; sheetFullContentEl.style.height = '';
    tabBarEl.style.transform = ''; tabBarEl.style.visibility = ''; tabBarEl.style.pointerEvents = '';
  }

  // Snap player sheet cleanly into collapsed (0) or expanded (1) resting state
  FN.setSheetRestState = function (goal) {
    const expanded = goal >= 0.5;
    S.sheetState.progress = expanded ? 1 : 0;
    S.sheetState.target = expanded ? 1 : 0;
    S.sheetState.velocity = 0;
    clearInlineSheetStyles();
    playerSheetEl.classList.remove('is-morphing', 'is-collapsed', 'is-expanded');
    playerSheetEl.classList.add(expanded ? 'is-expanded' : 'is-collapsed');
    appFrameEl.classList.remove('player-collapsed', 'player-expanded');
    appFrameEl.classList.add(expanded ? 'player-expanded' : 'player-collapsed');
    S.nav.playerExpanded = expanded;
  };

  function applySheetProgress(p) {
    const prog = FN.clamp(p, 0, 1);
    S.sheetState.progress = prog;
    if (appFrameEl.scrollTop !== 0) appFrameEl.scrollTop = 0;

    playerSheetEl.classList.remove('is-collapsed', 'is-expanded');
    playerSheetEl.classList.add('is-morphing');
    appFrameEl.classList.remove('player-collapsed', 'player-expanded');

    const { appH, tabH, miniH, gap, yCollapsed } = getSheetGeometry();
    const top = (1 - prog) * yCollapsed;
    const height = Math.max(miniH, appH - top - (1 - prog) * (tabH + gap));
    const insetX = (1 - FN.clamp(prog / 0.28, 0, 1)) * 8;
    const radius = prog >= 0.995 ? 0 : (prog <= 0.005 ? 8 : Math.round(8 + Math.sin(prog * Math.PI) * 8));

    playerSheetEl.style.transform = `translate3d(0, ${top.toFixed(2)}px, 0)`;
    playerSheetEl.style.height = `${height.toFixed(2)}px`;
    playerSheetEl.style.left = `${insetX.toFixed(2)}px`;
    playerSheetEl.style.right = `${insetX.toFixed(2)}px`;
    playerSheetEl.style.borderRadius = `${radius}px`;
    sheetFullContentEl.style.height = `${appH}px`;

    sheetMiniBarEl.style.opacity = FN.clamp(1 - prog * 3.1, 0, 1).toFixed(3);
    sheetMiniBarEl.style.pointerEvents = prog < 0.35 ? 'auto' : 'none';
    sheetFullContentEl.style.opacity = FN.clamp((prog - 0.14) / 0.56, 0, 1).toFixed(3);
    sheetFullContentEl.style.pointerEvents = prog > 0.55 ? 'auto' : 'none';

    tabBarEl.style.transform = `translate3d(0, ${(prog * (tabH + 6)).toFixed(2)}px, 0)`;
    tabBarEl.style.visibility = prog >= 0.96 ? 'hidden' : 'visible';
    tabBarEl.style.pointerEvents = prog >= 0.25 ? 'none' : 'auto';
    S.nav.playerExpanded = prog > 0.5;
  }

  function cancelSheetAnimation() {
    if (S.sheetState.rafId !== null) { cancelAnimationFrame(S.sheetState.rafId); S.sheetState.rafId = null; }
  }

  let skipRefreshOnCollapse = false;

  function onSheetSettled(goal) {
    if (goal === 1) {
      FN.syncPlaybackUI();
      if (S.pendingTargetClipId) {
        const targetPos = S.feedItems.findIndex(it => it.clipId === S.pendingTargetClipId);
        if (targetPos >= 0) scrollFeedToPos(targetPos, true);
        S.pendingTargetClipId = null;
      } else if (S.currentPos >= 0 && S.autoScrollLocked) {
        FN.scrollActiveClipIntoCenter(true);
      } else if (S.currentPos >= 0 && !S.autoScrollLocked && isActiveClipVisibleInFeed()) {
        scheduleRefocusCheck();
      }
    } else {
      const skip = skipRefreshOnCollapse;
      skipRefreshOnCollapse = false;
      FN.clearRefocusTimer();
      FN.syncPlaybackUI();
      if (skip) return;
      if (S.nav.stacks[S.nav.activeTab].length > 0) {
        FN.refreshTopPushedScreen?.(S.nav.activeTab);
      } else {
        FN.renderTabRoot?.(S.nav.activeTab);
      }
    }
  }

  // Spring-animate player sheet to 0 (collapsed) or 1 (expanded)
  FN.animateSheetTo = function (target, { initialVelocity = 0, syncHistory = true } = {}) {
    const goal = target >= 0.5 ? 1 : 0;
    const wasExpanded = S.sheetState.target === 1 || S.sheetState.progress > 0.5;
    S.sheetState.target = goal; S.sheetState.velocity = initialVelocity;
    cancelSheetAnimation();

    if (goal === 0 && wasExpanded && S.currentPos >= 0 && !S.autoScrollLocked && isActiveClipVisibleInFeed()) {
      S.autoScrollLocked = true;
    }
    if (goal === 1 && !wasExpanded && syncHistory) FN.pushNavHistory?.();
    if (goal === 0 && wasExpanded && syncHistory) FN.popNavHistory?.();
    if (goal === 1 && document.activeElement?.tagName === 'INPUT') document.activeElement.blur();

    const stiffness = 320, damping = 2.08 * Math.sqrt(stiffness);
    S.sheetState.lastFrameMs = performance.now();

    function step(now) {
      const dt = Math.min(0.032, Math.max(0.001, (now - S.sheetState.lastFrameMs) / 1000));
      S.sheetState.lastFrameMs = now;
      S.sheetState.velocity += (-stiffness * (S.sheetState.progress - goal) - damping * S.sheetState.velocity) * dt;
      const nextP = S.sheetState.progress + S.sheetState.velocity * dt;
      if (Math.abs(goal - nextP) < 0.002 && Math.abs(S.sheetState.velocity) < 0.015) {
        S.sheetState.rafId = null; FN.setSheetRestState(goal); onSheetSettled(goal); return;
      }
      applySheetProgress(nextP);
      S.sheetState.rafId = requestAnimationFrame(step);
    }
    applySheetProgress(S.sheetState.progress);
    if (goal === 1 && !wasExpanded && S.currentPos >= 0 && S.autoScrollLocked && !S.pendingTargetClipId) {
      scrollFeedToPos(S.currentPos, false);
    }
    S.sheetState.rafId = requestAnimationFrame(step);
  };

  // Expand the full-screen audio player sheet
  FN.expandPlayer = function ({ syncHistory = true } = {}) {
    if (playerSheetEl.classList.contains('has-session')) FN.animateSheetTo(1, { syncHistory });
  };

  // Collapse the player sheet back into the mini bar
  FN.collapsePlayer = function ({ syncHistory = true, skipRefresh = false } = {}) {
    if (S.sheetState.progress <= 0.05 && S.sheetState.target === 0) return false;
    if (skipRefresh) skipRefreshOnCollapse = true;
    FN.animateSheetTo(0, { syncHistory });
    return true;
  };

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (playerSheetEl.classList.contains('is-morphing')) applySheetProgress(S.sheetState.progress);
    }).observe(appFrameEl);
  }

  let suppressClickResetTimer = null;
  function armSuppressClick() {
    S.drag.suppressClick = true;
    clearTimeout(suppressClickResetTimer);
    suppressClickResetTimer = setTimeout(() => { S.drag.suppressClick = false; }, 120);
  }

  window.addEventListener('click', e => {
    if (S.drag.suppressClick) {
      e.preventDefault();
      e.stopImmediatePropagation();
      S.drag.suppressClick = false;
      clearTimeout(suppressClickResetTimer);
    }
  }, true);

  function beginDragSession(source, x, y) {
    cancelSheetAnimation();
    Object.assign(S.drag, {
      active: true, engaged: false, source,
      startX: x, startY: y, lastY: y, lastTime: performance.now(),
      vyPxPerMs: 0, startProgress: S.sheetState.progress, travel: getSheetGeometry().yCollapsed,
    });
  }

  function updateDragSession(x, y) {
    if (!S.drag.active) return false;
    const dx = x - S.drag.startX, dy = y - S.drag.startY;
    if (!S.drag.engaged) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return false;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) { S.drag.active = false; return false; }
      if (S.drag.source === 'feed' && (dy <= 0 || playerFeedEl.scrollTop > 2)) { S.drag.active = false; return false; }
      S.drag.engaged = true; S.sheetState.isDragging = true; S.drag.startY = y; S.drag.startProgress = S.sheetState.progress;
    }
    const now = performance.now();
    S.drag.vyPxPerMs = S.drag.vyPxPerMs * 0.55 + ((y - S.drag.lastY) / Math.max(1, now - S.drag.lastTime)) * 0.45;
    S.drag.lastY = y; S.drag.lastTime = now;
    applySheetProgress(FN.clamp(S.drag.startProgress - (y - S.drag.startY) / S.drag.travel, 0, 1));
    return true;
  }

  function endDragSession() {
    if (!S.drag.active) return;
    const { engaged, source, vyPxPerMs, travel } = S.drag;
    S.drag.active = false; S.drag.engaged = false; S.sheetState.isDragging = false;
    if (!engaged) { if (source === 'mini' && S.sheetState.progress < 0.5) FN.animateSheetTo(1); return; }
    armSuppressClick();
    const target = vyPxPerMs < -0.32 ? 1 : (vyPxPerMs > 0.32 ? 0 : (S.sheetState.progress >= 0.42 ? 1 : 0));
    FN.animateSheetTo(target, { initialVelocity: FN.clamp((-vyPxPerMs * 1000) / travel, -5, 5) });
  }

  function attachBarDrag(el, source, ignoreSelector) {
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (ignoreSelector && e.target.closest(ignoreSelector)) return;
      beginDragSession(source, e.clientX, e.clientY);
      try { el.setPointerCapture(e.pointerId); } catch {}
    });
    el.addEventListener('pointermove', e => {
      if (S.drag.active && S.drag.source === source) updateDragSession(e.clientX, e.clientY);
    });
    el.addEventListener('pointerup', e => {
      if (!S.drag.active || S.drag.source !== source) return;
      try { el.releasePointerCapture(e.pointerId); } catch {}
      endDragSession();
    });
    el.addEventListener('pointercancel', () => {
      if (S.drag.active && S.drag.source === source) endDragSession();
    });
  }

  attachBarDrag(sheetMiniBarEl, 'mini', '#miniPlayBtn');
  attachBarDrag(playerHeaderEl, 'header', '#playerCollapseBtn, #playerOptionsBtn');

  playerFeedEl.addEventListener('touchstart', e => { if (e.touches.length === 1 && S.sheetState.progress >= 0.95 && playerFeedEl.scrollTop <= 2) beginDragSession('feed', e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  playerFeedEl.addEventListener('touchmove', e => { if (S.drag.active && S.drag.source === 'feed' && e.touches.length === 1 && updateDragSession(e.touches[0].clientX, e.touches[0].clientY)) e.preventDefault(); }, { passive: false });
  playerFeedEl.addEventListener('touchend', () => { if (S.drag.active && S.drag.source === 'feed') endDragSession(); }, { passive: true });
  playerFeedEl.addEventListener('touchcancel', () => { if (S.drag.active && S.drag.source === 'feed') endDragSession(); }, { passive: true });

  /* ===========================================================================
     4. EXPANDED PLAYER FEED (SPOTIFY LYRICS TONE + 3S RE-FOCUS + INFINITE SCROLL)
     =========================================================================== */
  let isProgrammaticScroll = false;
  let programmaticScrollTimer = null;
  let dynamicPagingBusy = false;
  let isFeedInteracting = false;
  let refocusTimer = null;

  // Cancel pending 3-second auto-scroll refocus timer
  FN.clearRefocusTimer = function () {
    if (refocusTimer !== null) {
      clearTimeout(refocusTimer);
      refocusTimer = null;
    }
  };

  function isActiveClipVisibleInFeed() {
    if (S.currentPos < 0) return false;
    const el = S.rowMap.get(S.currentPos);
    if (!el) return false;
    const feedRect = playerFeedEl.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const visTop = Math.max(feedRect.top, elRect.top);
    const visBottom = Math.min(feedRect.bottom, elRect.bottom);
    const visH = Math.max(0, visBottom - visTop);
    return visH >= Math.min(40, elRect.height * 0.35);
  }

  function scheduleRefocusCheck() {
    FN.clearRefocusTimer();
    if (S.currentPos < 0 || S.autoScrollLocked || S.sheetState.progress <= 0.7 || isFeedInteracting || S.sheetState.isDragging) return;

    refocusTimer = setTimeout(() => {
      refocusTimer = null;
      if (S.currentPos < 0 || S.autoScrollLocked || S.sheetState.progress <= 0.7 || isFeedInteracting || S.sheetState.isDragging) return;
      if (isActiveClipVisibleInFeed()) {
        S.autoScrollLocked = true;
        FN.scrollActiveClipIntoCenter(true);
        FN.syncPlaybackUI();
      }
    }, 550);
  }

  function finishProgrammaticScroll() {
    clearTimeout(programmaticScrollTimer);
    programmaticScrollTimer = null;
    isProgrammaticScroll = false;
    updateFollowPill();
  }

  playerFeedEl.addEventListener('scrollend', () => {
    if (isProgrammaticScroll) {
      finishProgrammaticScroll();
      return;
    }
    if (!isFeedInteracting && !S.autoScrollLocked && S.sheetState.progress > 0.7 && isActiveClipVisibleInFeed()) {
      scheduleRefocusCheck();
    }
  }, { passive: true });

  function scrollFeedToPos(pos, smooth = false) {
    const el = S.rowMap.get(pos);
    if (!el) return;
    const targetTop = Math.max(0, el.offsetTop - Math.max(0, (playerFeedEl.clientHeight - el.offsetHeight) * 0.38));
    if (Math.abs(playerFeedEl.scrollTop - targetTop) < 2) {
      finishProgrammaticScroll();
      return;
    }
    isProgrammaticScroll = true;
    clearTimeout(programmaticScrollTimer);
    playerFeedEl.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'instant' });
    programmaticScrollTimer = setTimeout(finishProgrammaticScroll, smooth ? 1200 : 140);
  }

  // Scroll the active paragraph row to center of the player feed
  FN.scrollActiveClipIntoCenter = function (smooth = true) {
    if (S.currentPos >= 0) scrollFeedToPos(S.currentPos, smooth);
  };

  function applyCollectionTheme(seed) {
    const theme = FN.getCoverTheme(seed);
    playerSheetEl.style.setProperty('--sheet-bg', theme.sheet);
    playerSheetEl.style.setProperty('--mini-bg', theme.mini);
  }

  // Load a collection into the player session and optionally expand/autoplay
  FN.openInExpandedPlayer = async function (collectionKey, { expand = true, autoPlay = false, jumpToClipId = null, seamless = false } = {}) {
    FN.stopPreviewAudio();
    if (expand && document.activeElement?.tagName === 'INPUT') document.activeElement.blur();

    const col = await FN.resolveCollection(collectionKey);
    if (!col || !col.clipIds.length) { FN.showToast('This collection is empty'); return; }

    if (!seamless) {
      FN.stopPlayback();
    } else {
      S.playToken++;
      clearPrefetchedBlock();
    }
    if (S.activeBlock) { const old = S.activeBlock; S.activeBlock = null; setTimeout(() => disposeBlock(old), 200); }

    S.activeCollection = col;
    S.pendingTargetClipId = null;
    S.currentPos = -1;
    S.showTalkTag = col.kind !== 'discourse';

    applyCollectionTheme(col.title);
    playerSheetEl.classList.add('has-session');
    appFrameEl.classList.add('has-mini');

    document.getElementById('playerTitle').textContent = col.title;
    document.getElementById('playerSubtitle').textContent = 'Loading…';

    if (expand) FN.expandPlayer();
    else FN.setSheetRestState(0);

    let targetGlobalIdx = FN.computeResumeIndex(col);
    if (jumpToClipId) {
      const found = col.clipIds.indexOf(jumpToClipId);
      if (found >= 0) targetGlobalIdx = found;
    }

    if (col.kind === 'discourse') {
      S.loadedPageStart = 0; S.loadedPageEnd = col.clipIds.length;
    } else {
      S.loadedPageStart = Math.floor(targetGlobalIdx / DYNAMIC_PAGE_SIZE) * DYNAMIC_PAGE_SIZE;
      S.loadedPageEnd = Math.min(col.clipIds.length, S.loadedPageStart + DYNAMIC_PAGE_SIZE);
    }

    S.feedItems = await FN.hydrateClipIds(col.clipIds.slice(S.loadedPageStart, S.loadedPageEnd), 0);
    const localIdx = FN.clamp(targetGlobalIdx - S.loadedPageStart, 0, Math.max(0, S.feedItems.length - 1));
    const targetClipId = S.feedItems[localIdx]?.clipId || null;
    S.currentPos = S.feedItems.length > 0 ? localIdx : -1;
    S.autoScrollLocked = true;

    renderFeedDOM();
    FN.updatePlayerProgressUI();
    FN.syncPlaybackUI();

    if (targetClipId) {
      S.pendingTargetClipId = targetClipId;
      requestAnimationFrame(() => scrollFeedToPos(localIdx, S.sheetState.progress >= 0.98));
      if (S.sheetState.progress >= 0.98) S.pendingTargetClipId = null;
    }
    if (autoPlay && S.feedItems.length > 0) {
      FN.playClipAt(localIdx, { lockScroll: true, seamless });
    }
  };

  async function appendNextFeedPage() {
    if (dynamicPagingBusy || !S.activeCollection || S.loadedPageEnd >= S.activeCollection.clipIds.length) return;
    dynamicPagingBusy = true;
    try {
      const nextEnd = Math.min(S.activeCollection.clipIds.length, S.loadedPageEnd + DYNAMIC_PAGE_SIZE);
      const newItems = await FN.hydrateClipIds(S.activeCollection.clipIds.slice(S.loadedPageEnd, nextEnd), S.feedItems.length);
      S.loadedPageEnd = nextEnd;
      const frag = document.createDocumentFragment();
      for (const item of newItems) {
        S.feedItems.push(item);
        const row = buildFeedClipRow(item);
        S.rowMap.set(item.pos, row);
        frag.appendChild(row);
      }
      playerFeedEl.appendChild(frag);
    } finally { dynamicPagingBusy = false; }
  }

  async function prependPrevFeedPage() {
    if (dynamicPagingBusy || !S.activeCollection || S.loadedPageStart <= 0) return;
    dynamicPagingBusy = true;
    try {
      const prevStart = Math.max(0, S.loadedPageStart - DYNAMIC_PAGE_SIZE);
      const added = S.loadedPageStart - prevStart;
      const prevItems = await FN.hydrateClipIds(S.activeCollection.clipIds.slice(prevStart, S.loadedPageStart), 0);
      const prevScrollH = playerFeedEl.scrollHeight, prevScrollTop = playerFeedEl.scrollTop;

      S.loadedPageStart = prevStart;
      S.feedItems = [...prevItems, ...S.feedItems];
      for (let i = 0; i < S.feedItems.length; i++) S.feedItems[i].pos = i;
      if (S.currentPos >= 0) S.currentPos += added;
      if (S.activeBlock) {
        S.activeBlock.startPos += added;
        S.activeBlock.endPos += added;
        S.activeBlock.nextSearchPos += added;
        for (const s of S.activeBlock.segments) s.pos += added;
      }
      clearPrefetchedBlock();

      renderFeedDOM();
      isProgrammaticScroll = true;
      playerFeedEl.scrollTop = prevScrollTop + (playerFeedEl.scrollHeight - prevScrollH);
      setTimeout(() => { isProgrammaticScroll = false; }, 120);
    } finally { dynamicPagingBusy = false; }
  }

  function buildFeedClipRow(item) {
    const block = document.createElement('div');
    block.className = 'clip-item';
    block.dataset.pos = item.pos; block.dataset.id = item.clipId;

    const listened = FN.isClipCompleted(item.clipId);
    const offline = S.cachedAudioMeta.has(item.clipId);
    const liked = S.likedSet.has(item.clipId);
    if (listened) block.classList.add('listened');
    if (item.pos === S.currentPos) { block.classList.add('active'); if (S.currentLoading) block.classList.add('loading'); }

    const prevItem = item.pos > 0 ? S.feedItems[item.pos - 1] : null;
    const shouldRenderTag = S.showTalkTag && (!prevItem || prevItem.slug !== item.slug);

    block.innerHTML =
      `<div class="clip-head">` +
        `<div class="clip-head-left">` +
          (shouldRenderTag ? `<span class="clip-speaker-tag">${FN.esc(item.title)}</span>` : '') +
          `<span class="clip-time">${FN.fmtTime(item.t)}</span>` +
          `<span class="status-badge offline status-offline" style="display:${offline ? 'inline-flex' : 'none'}">${ICONS.badgeOffline}</span>` +
          `<span class="status-badge listened status-listened" style="display:${listened ? 'inline-flex' : 'none'}">${ICONS.badgeListened}</span>` +
        `</div>` +
        `<div class="clip-actions">` +
          `<button class="clip-btn like-btn ${liked ? 'liked' : ''}" type="button" aria-label="Like">${ICONS.heart}</button>` +
          `<button class="clip-btn more-btn" type="button" aria-label="More options">${ICONS.more}</button>` +
        `</div>` +
      `</div>` +
      `<p class="clip-text">${FN.esc(item.text)}</p>` +
      `<div class="clip-line-progress">` +
        `<div class="clip-line-progress-hit"></div>` +
        `<div class="clip-line-progress-track"><div class="clip-line-progress-fill"></div></div>` +
        `<div class="clip-scrub-readout"><span class="scrub-elapsed">00:00</span><span class="scrub-total">--:--</span></div>` +
      `</div>`;

    const progressBar = block.querySelector('.clip-line-progress');
    let isSeeking = false;
    const seekFromPointer = clientX => {
      const seg = FN.findSegmentInActiveBlock(item.pos);
      if (S.currentPos !== item.pos || !seg) return;
      const dur = Math.max(0.1, seg.endSec - seg.startSec);
      const rect = progressBar.getBoundingClientRect();
      const frac = FN.clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      audio.currentTime = seg.startSec + frac * dur;
      block.style.setProperty('--prog', `${(frac * 100).toFixed(2)}%`);
    };
    progressBar.addEventListener('pointerdown', e => {
      if ((e.pointerType === 'mouse' && e.button !== 0) || S.currentPos !== item.pos || !FN.findSegmentInActiveBlock(item.pos)) return;
      e.preventDefault(); e.stopPropagation(); isSeeking = true;
      try { progressBar.setPointerCapture(e.pointerId); } catch {}
      seekFromPointer(e.clientX);
    });
    progressBar.addEventListener('pointermove', e => { if (isSeeking) { e.preventDefault(); e.stopPropagation(); seekFromPointer(e.clientX); } });
    const stopSeek = e => { if (isSeeking) { e.stopPropagation(); isSeeking = false; try { progressBar.releasePointerCapture(e.pointerId); } catch {} } };
    progressBar.addEventListener('pointerup', stopSeek);
    progressBar.addEventListener('pointercancel', stopSeek);
    progressBar.addEventListener('click', e => e.stopPropagation());

    block.onclick = () => { if (S.drag.suppressClick || S.sheetState.isDragging) return; FN.clearRefocusTimer(); S.autoScrollLocked = true; FN.togglePlayPauseAt(item.pos); };
    const likeBtn = block.querySelector('.like-btn');
    likeBtn.onclick = e => { e.stopPropagation(); FN.toggleLikeClip(item.clipId, { animateBtn: likeBtn }); };
    block.querySelector('.more-btn').onclick = e => { e.stopPropagation(); FN.openPlayerClipMenu?.(item); };
    block.addEventListener('contextmenu', e => { e.preventDefault(); FN.openPlayerClipMenu?.(item); });

    return block;
  }

  function renderFeedDOM() {
    S.rowMap.clear();
    playerFeedEl.replaceChildren();
    if (!S.feedItems.length) {
      playerFeedEl.innerHTML = `<div class="empty-state"><h3>Nothing here yet</h3><p>No transcript available here.</p></div>`;
      return;
    }

    const frag = document.createDocumentFragment();

    if (S.activeCollection?.kind === 'discourse' && S.activeCollection.series) {
      const siblings = FN.getSortedDocsInSeries(S.activeCollection.series);
      const idx = siblings.findIndex(d => d.k === S.activeCollection.slug);
      if (idx > 0) {
        const prevDoc = siblings[idx - 1];
        const hdr = document.createElement('button');
        hdr.className = 'boundary-btn header';
        hdr.innerHTML = `<div class="boundary-btn-text"><span class="boundary-btn-kicker">Previous in ${FN.esc(S.activeCollection.series)} (${idx}/${siblings.length})</span><span class="boundary-btn-title">${FN.esc(prevDoc.t)}</span></div>${ICONS.arrowUp}`;
        hdr.onclick = () => FN.openInExpandedPlayer(`discourse:${prevDoc.k}`, { expand: true, autoPlay: false });
        frag.appendChild(hdr);
      }
    }

    for (let i = 0; i < S.feedItems.length; i++) {
      const row = buildFeedClipRow(S.feedItems[i]);
      S.rowMap.set(i, row);
      frag.appendChild(row);
    }

    if (S.activeCollection?.kind === 'discourse' && S.activeCollection.series) {
      const siblings = FN.getSortedDocsInSeries(S.activeCollection.series);
      const idx = siblings.findIndex(d => d.k === S.activeCollection.slug);
      if (idx >= 0 && idx < siblings.length - 1) {
        const nextDoc = siblings[idx + 1];
        const ftr = document.createElement('button');
        ftr.className = 'boundary-btn footer';
        ftr.innerHTML = `<div class="boundary-btn-text"><span class="boundary-btn-kicker">Next in ${FN.esc(S.activeCollection.series)} (${idx + 2}/${siblings.length})</span><span class="boundary-btn-title">${FN.esc(nextDoc.t)}</span></div>${ICONS.arrowRight}`;
        ftr.onclick = () => FN.openInExpandedPlayer(`discourse:${nextDoc.k}`, { expand: true, autoPlay: false });
        frag.appendChild(ftr);
      }
    }

    playerFeedEl.appendChild(frag);
  }

  // Update mini-bar progress track and expanded player header subtitle
  FN.updatePlayerProgressUI = function () {
    if (!S.activeCollection) return;
    const total = S.activeCollection.clipIds.length;
    let completed = 0;
    for (const cid of S.activeCollection.clipIds) if (S.completedClipIds.has(cid)) completed++;
    const pct = total ? Math.round((completed / total) * 100) : 0;
    document.getElementById('miniBarFill').style.setProperty('--mini-prog', `${total ? ((completed / total) * 100).toFixed(2) : 0}%`);
    document.getElementById('playerTitle').textContent = S.activeCollection.title;
    const ctx = S.activeCollection.series || S.activeCollection.kicker;
    const isVirtual = S.activeCollection.kind === 'offline' || S.activeCollection.kind === 'recents' || S.activeCollection.id === 'liked';
    document.getElementById('playerSubtitle').textContent = !total
      ? 'Empty'
      : isVirtual
        ? ctx
        : (ctx ? `${ctx} · ${pct}%` : `${pct}% listened`);
  };

  // Sync listened/offline/liked status icons for a clipId in player feed and tracklists
  FN.refreshClipStatusEverywhere = function (clipId) {
    const listened = FN.isClipCompleted(clipId), offline = S.cachedAudioMeta.has(clipId), liked = S.likedSet.has(clipId);
    for (const row of S.rowMap.values()) {
      if (row.dataset.id === clipId) {
        row.classList.toggle('listened', listened);
        const offEl = row.querySelector('.status-offline'), lisEl = row.querySelector('.status-listened');
        if (offEl) offEl.style.display = offline ? 'inline-flex' : 'none';
        if (lisEl) lisEl.style.display = listened ? 'inline-flex' : 'none';
        row.querySelector('.like-btn')?.classList.toggle('liked', liked);
      }
    }
    for (const row of document.querySelectorAll('.clip-list-row[data-clip-id]')) {
      if (row.dataset.clipId !== clipId) continue;
      row.classList.toggle('listened', listened);
      const lEl = row.querySelector('[data-st-like]'), oEl = row.querySelector('[data-st-off]'), cEl = row.querySelector('[data-st-done]');
      if (lEl) lEl.style.display = liked ? 'inline-flex' : 'none';
      if (oEl) oEl.style.display = offline ? 'inline-flex' : 'none';
      if (cEl) cEl.style.display = listened ? 'inline-flex' : 'none';
    }
  };

  function syncTracklistPlayingState(isActive) {
    const playingClipId = S.currentPos >= 0 ? S.feedItems[S.currentPos]?.clipId : null;
    const paused = !isActive;
    for (const row of document.querySelectorAll('.clip-list-row[data-clip-id]')) {
      const isThis = Boolean(playingClipId && row.dataset.clipId === playingClipId);
      row.classList.toggle('playing', isThis);
      row.classList.toggle('paused', isThis && paused);
    }
  }

  function updateActiveRowClasses() {
    const isActive = S.currentPos >= 0 && (!audio.paused || S.currentLoading || S.isTransitioningBlock);
    for (const [pos, row] of S.rowMap.entries()) {
      const isAct = pos === S.currentPos;
      row.classList.toggle('active', isAct);
      row.classList.toggle('loading', isAct && S.currentLoading);
      if (!isAct) row.style.removeProperty('--prog');
    }
    syncTracklistPlayingState(isActive);
  }

  function yieldAutoScroll({ fromTouchMove = false } = {}) {
    if (isProgrammaticScroll || S.sheetState.progress < 0.95 || S.sheetState.isDragging || S.drag.active) return;
    FN.clearRefocusTimer();
    if (S.autoScrollLocked) {
      S.autoScrollLocked = false;
      FN.syncPlaybackUI();
    } else if (S.currentPos >= 0) {
      updateFollowPill();
    }
    if (!fromTouchMove && !isFeedInteracting) {
      scheduleRefocusCheck();
    }
  }

  playerFeedEl.addEventListener('touchstart', () => {
    isFeedInteracting = true;
    FN.clearRefocusTimer();
  }, { passive: true });

  playerFeedEl.addEventListener('touchmove', () => {
    if (!S.drag.active && !S.drag.engaged) yieldAutoScroll({ fromTouchMove: true });
  }, { passive: true });

  const onFeedTouchEnd = () => {
    if (!isFeedInteracting) return;
    isFeedInteracting = false;
    if (!S.autoScrollLocked) scheduleRefocusCheck();
  };
  playerFeedEl.addEventListener('touchend', onFeedTouchEnd, { passive: true });
  playerFeedEl.addEventListener('touchcancel', onFeedTouchEnd, { passive: true });

  playerFeedEl.addEventListener('wheel', () => yieldAutoScroll(), { passive: true });

  playerFeedEl.addEventListener('scroll', () => {
    if (isProgrammaticScroll) {
      clearTimeout(programmaticScrollTimer);
      programmaticScrollTimer = setTimeout(finishProgrammaticScroll, 180);
    } else {
      yieldAutoScroll();
    }
    if (!dynamicPagingBusy && S.activeCollection) {
      if (S.loadedPageEnd < S.activeCollection.clipIds.length && playerFeedEl.scrollHeight - (playerFeedEl.scrollTop + playerFeedEl.clientHeight) < 420) {
        appendNextFeedPage();
      } else if (S.loadedPageStart > 0 && playerFeedEl.scrollTop < 180) {
        prependPrevFeedPage();
      }
    }
  }, { passive: true });

  function updateFollowPill() {
    const show = S.sheetState.progress > 0.7 && S.currentPos >= 0 && !isProgrammaticScroll && !isActiveClipVisibleInFeed();
    followPillEl.classList.toggle('visible', show);
    if (!show) return;
    const el = S.rowMap.get(S.currentPos);
    const arrow = (el && (el.offsetTop + el.offsetHeight * 0.5) < (playerFeedEl.scrollTop + playerFeedEl.clientHeight * 0.5)) ? ICONS.arrowUp : ICONS.arrowDown;
    followPillEl.innerHTML = `${arrow}<span>Back to playing</span>`;
  }

  for (const evName of ['pointerdown', 'touchstart']) {
    followPillEl.addEventListener(evName, e => e.stopPropagation(), { passive: true });
  }

  // Synchronize mini-bar, FAB, feed focus dimming, follow pill & tracklist badges
  FN.syncPlaybackUI = function () {
    const hasSession = S.feedItems.length > 0;
    const isActive = S.currentPos >= 0 && (!audio.paused || S.currentLoading || S.isTransitioningBlock);
    const resumeLocal = S.activeCollection ? FN.clamp(FN.computeResumeIndex(S.activeCollection) - S.loadedPageStart, 0, Math.max(0, S.feedItems.length - 1)) : 0;
    const activeItem = S.currentPos >= 0 ? S.feedItems[S.currentPos] : (S.feedItems[resumeLocal] || S.feedItems[0]);

    playerFeedEl.classList.toggle('focus-dim', isActive && S.autoScrollLocked);
    updateFollowPill();
    syncTracklistPlayingState(isActive);
    playerSheetEl.classList.toggle('has-session', hasSession);
    appFrameEl.classList.toggle('has-mini', hasSession);

    if (hasSession && activeItem) {
      const artSeed = S.activeCollection?.title || activeItem.series || activeItem.title;
      applyCollectionTheme(artSeed);
      const miniArt = document.getElementById('miniArt');
      miniArt.setAttribute('style', FN.coverStyleAttr(artSeed));
      miniArt.innerHTML = FN.coverInnerHtml(artSeed);
      document.getElementById('miniTitle').textContent = S.currentLoading ? `Buffering · ${activeItem.text}` : activeItem.text;
      document.getElementById('miniSub').textContent = `${activeItem.title} · ${FN.fmtTime(activeItem.t)}`;
      document.getElementById('miniPlayBtn').innerHTML = S.currentLoading ? `<div class="spinner light"></div>` : (isActive ? ICONS.pause : ICONS.play);
    }
    document.getElementById('fabPlayBtn').innerHTML = S.currentLoading ? `<div class="spinner"></div>` : (isActive ? ICONS.pause : ICONS.play);
    FN.updatePlayerProgressUI();
  };

  // Collapse player and open a clip's parent discourse inside Explore
  FN.jumpOutToParentDiscourse = function (slug, focusClipId = null) {
    FN.collapsePlayer({ skipRefresh: true });
    FN.selectTab?.('explore');
    FN.pushCollectionScreen?.(`discourse:${slug}`, 'explore', { focusClipId });
  };

  /* ===========================================================================
     5. TOUCHSCREEN-EMULATED MOUSE DRAG SCROLL + NATIVE STRETCH + NO ZOOM
     =========================================================================== */
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', e => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => {
    if (e.touches.length > 1 && e.cancelable) e.preventDefault();
  }, { passive: false });
  window.addEventListener('wheel', e => {
    if (e.ctrlKey && e.cancelable) e.preventDefault();
  }, { passive: false });

  document.body.addEventListener('touchstart', () => {}, { passive: true });
  appFrameEl.addEventListener('dragstart', e => e.preventDefault());

  appFrameEl.addEventListener('contextmenu', e => {
    if (e.target.closest('input, textarea, .clip-item')) return;
    e.preventDefault();
  });

  (function setupDesktopTouchDragScroll() {
    let active = false;
    let axis = null; // 'x' | 'y' | 'sheet'
    let vTarget = null;
    let hTarget = null;
    let startX = 0, startY = 0;
    let anchorX = 0, anchorY = 0;
    let anchorScrollLeft = 0, anchorScrollTop = 0;
    let lastX = 0, lastY = 0, lastTime = 0;
    let vx = 0, vy = 0;
    let momentumRaf = null;

    function stopMomentum() {
      if (momentumRaf !== null) {
        cancelAnimationFrame(momentumRaf);
        momentumRaf = null;
      }
    }

    function findScrollableVertical(el) {
      let cur = el;
      while (cur && cur !== document.body) {
        if (cur.matches('.sheet-clip-text, .modal-sheet, .player-feed, .scroll-area')) {
          if (cur === playerFeedEl || cur.scrollHeight > cur.clientHeight + 1) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }

    function findScrollableHorizontal(el) {
      let cur = el;
      while (cur && cur !== document.body) {
        if (cur.matches('.card-rail, .pill-row') && cur.scrollWidth > cur.clientWidth + 1) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    appFrameEl.addEventListener('wheel', stopMomentum, { passive: true });

    appFrameEl.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      stopMomentum();
      if (e.target.closest('input, textarea, .clip-line-progress, .sheet-preview-scrub, .sheet-mini-bar, .player-header')) return;

      vTarget = findScrollableVertical(e.target);
      hTarget = findScrollableHorizontal(e.target);
      if (!vTarget && !hTarget) return;

      active = true;
      axis = null;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      lastTime = performance.now();
      vx = 0; vy = 0;
    });

    window.addEventListener('pointermove', e => {
      if (!active) return;
      const x = e.clientX, y = e.clientY;
      const dx = x - startX, dy = y - startY;

      if (!axis) {
        if (Math.hypot(dx, dy) < 6) return;
        if (hTarget && Math.abs(dx) > Math.abs(dy) * 1.1) {
          axis = 'x';
          anchorX = x;
          anchorScrollLeft = hTarget.scrollLeft;
        } else if (vTarget) {
          if (vTarget === playerFeedEl && S.sheetState.progress >= 0.95 && playerFeedEl.scrollTop <= 2 && dy > 0) {
            axis = 'sheet';
            beginDragSession('feed', startX, startY);
            updateDragSession(x, y);
            return;
          }
          axis = 'y';
          anchorY = y;
          anchorScrollTop = vTarget.scrollTop;
          if (vTarget === playerFeedEl) {
            isFeedInteracting = true;
            FN.clearRefocusTimer();
          }
        } else if (hTarget) {
          axis = 'x';
          anchorX = x;
          anchorScrollLeft = hTarget.scrollLeft;
        } else {
          active = false;
          return;
        }
        lastX = x; lastY = y; lastTime = performance.now();
        armSuppressClick();
      }

      if (axis === 'sheet') {
        updateDragSession(x, y);
        return;
      }

      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      if (axis === 'x' && hTarget) {
        vx = vx * 0.5 + ((x - lastX) / dt) * 0.5;
        hTarget.scrollLeft = anchorScrollLeft - (x - anchorX);
      } else if (axis === 'y' && vTarget) {
        vy = vy * 0.5 + ((y - lastY) / dt) * 0.5;
        if (vTarget === playerFeedEl) yieldAutoScroll({ fromTouchMove: true });
        vTarget.scrollTop = anchorScrollTop - (y - anchorY);
      }
      lastX = x; lastY = y; lastTime = now;
    });

    function finishMouseDrag() {
      if (!active) return;
      const usedAxis = axis;
      const target = usedAxis === 'x' ? hTarget : vTarget;
      const elapsedSinceMove = performance.now() - lastTime;
      const initVel = elapsedSinceMove > 90 ? 0 : (usedAxis === 'x' ? vx : vy);

      active = false;
      axis = null;
      vTarget = null;
      hTarget = null;

      if (usedAxis === 'sheet') {
        endDragSession();
        return;
      }

      if (usedAxis) {
        armSuppressClick();
      }

      if (usedAxis === 'y' && target === playerFeedEl) {
        isFeedInteracting = false;
      }

      if ((usedAxis === 'x' || usedAxis === 'y') && target && Math.abs(initVel) > 0.12) {
        let vel = FN.clamp(initVel, -3.5, 3.5);
        let prevT = performance.now();
        const step = now => {
          const dt = Math.min(32, Math.max(1, now - prevT));
          prevT = now;
          const prevPos = usedAxis === 'x' ? target.scrollLeft : target.scrollTop;
          if (usedAxis === 'x') target.scrollLeft -= vel * dt;
          else target.scrollTop -= vel * dt;
          const afterPos = usedAxis === 'x' ? target.scrollLeft : target.scrollTop;
          vel *= Math.pow(0.945, dt / 16.67);
          if (Math.abs(vel) < 0.03 || Math.abs(afterPos - prevPos) < 0.1) {
            momentumRaf = null;
            if (usedAxis === 'y' && target === playerFeedEl && !S.autoScrollLocked) scheduleRefocusCheck();
            return;
          }
          momentumRaf = requestAnimationFrame(step);
        };
        momentumRaf = requestAnimationFrame(step);
      } else if (usedAxis === 'y' && target === playerFeedEl && !S.autoScrollLocked) {
        scheduleRefocusCheck();
      }
    }

    window.addEventListener('pointerup', finishMouseDrag);
    window.addEventListener('pointercancel', finishMouseDrag);
  })();

  (function setupNativeStretchOverscroll() {
    let target = null;
    let startX = 0, startY = 0;
    let anchorY = 0;
    let mode = null;
    let isHorizontal = false;
    let resetTimer = null;

    const atTopEdge = el => el.scrollTop <= 1;
    const atBottomEdge = el => el.scrollTop + el.clientHeight >= el.scrollHeight - 2;

    function release() {
      if (!target) return;
      const el = target;
      const engaged = mode !== null;
      target = null;
      mode = null;
      isHorizontal = false;
      if (!engaged) return;

      el.style.transition = 'transform 0.36s cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 0, 0) scaleY(1)';
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        if (target !== el) {
          el.style.transition = '';
          el.style.transform = '';
          el.style.transformOrigin = '';
          el.style.willChange = '';
        }
      }, 380);
    }

    appFrameEl.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) { release(); return; }
      const sc = e.target.closest('.scroll-area, .player-feed');
      if (!sc || e.target.closest('.clip-line-progress, .sheet-preview-scrub')) return;
      if (target && target !== sc) release();
      clearTimeout(resetTimer);
      target = sc;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      anchorY = startY;
      mode = null;
      isHorizontal = false;
      target.style.transition = '';
    }, { passive: true });

    appFrameEl.addEventListener('touchmove', e => {
      if (!target || e.touches.length !== 1 || S.sheetState.isDragging) {
        if (mode) release();
        return;
      }
      const x = e.touches[0].clientX;
      const y = e.touches[0].clientY;
      const dx = x - startX;
      const dy = y - startY;

      if (!mode) {
        if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
          isHorizontal = true;
          return;
        }
        if (isHorizontal) return;

        const isPlayerFeed = target === playerFeedEl;
        if (!isPlayerFeed && atTopEdge(target) && dy > 4) {
          mode = 'top';
          anchorY = y;
          target.style.willChange = 'transform';
          target.style.transformOrigin = '50% 0%';
        } else if (atBottomEdge(target) && dy < -4) {
          mode = 'bottom';
          anchorY = y;
          target.style.willChange = 'transform';
          target.style.transformOrigin = '50% 100%';
        } else {
          startY = y;
          return;
        }
      }

      const pullDelta = mode === 'top' ? (y - anchorY) : (anchorY - y);
      if (pullDelta <= 0) {
        target.style.transform = 'translate3d(0, 0, 0) scaleY(1)';
        mode = null;
        startY = y;
        return;
      }

      if (e.cancelable) e.preventDefault();
      const shift = 14 * (1 - Math.exp(-pullDelta / 220));
      const scale = 1 + 0.055 * (1 - Math.exp(-pullDelta / 280));
      const signedShift = mode === 'top' ? shift : -shift;
      target.style.transform = `translate3d(0, ${signedShift.toFixed(2)}px, 0) scaleY(${scale.toFixed(4)})`;
    }, { passive: false });

    appFrameEl.addEventListener('touchend', release, { passive: true });
    appFrameEl.addEventListener('touchcancel', release, { passive: true });
  })();
})();