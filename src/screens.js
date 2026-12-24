/* =============================================================================
   SCREENS LAYER: 3-TAB NAVIGATION, BOTTOM SHEETS, COLLECTION/SERIES/TAB SCREENS,
   DEEP-LINK ROUTER, SERVICE WORKER UPDATES & APP BOOTSTRAP
   ============================================================================= */

(function () {
  'use strict';

  const S = window.S;
  const FN = window.FN;
  const db = S.db;
  const audio = S.audio;

  const appFrameEl = document.getElementById('appFrame');
  const playerSheetEl = document.getElementById('playerSheet');
  const modalBackdrop = document.getElementById('modalBackdrop');
  const modalSheet = document.getElementById('modalSheet');

  /* ===========================================================================
     1. 3-TAB NAVIGATION & CLEAN BROWSER HISTORY SYNC
     =========================================================================== */
  // Push a history entry for back-button support
  FN.pushNavHistory = function () {
    try { S.nav.historyDepth++; history.pushState({ oshoDepth: S.nav.historyDepth }, ''); } catch {}
  };

  // Pop a synthetic history entry without re-triggering popstate handling
  FN.popNavHistory = function () {
    if (S.nav.historyDepth > 0) {
      S.nav.historyDepth--; S.nav.ignoringPopstate++;
      try { history.back(); } catch { S.nav.ignoringPopstate = Math.max(0, S.nav.ignoringPopstate - 1); }
    }
  };

  // Keep browser address bar query params synced with active Series / Collection screen
  FN.syncUrlToTopScreen = function () {
    try {
      const stack = S.nav.stacks[S.nav.activeTab] || [];
      const top = stack[stack.length - 1];
      const base = window.location.protocol === 'file:'
        ? window.location.href.split(/[?#]/)[0]
        : `${window.location.origin}${window.location.pathname}`;
      const nextUrl = top?.urlQuery ? `${base}?${top.urlQuery}` : base;
      if (window.location.href !== nextUrl) {
        history.replaceState(history.state, '', nextUrl);
      }
    } catch {}
  };

  // Switch active bottom tab ('home' | 'explore' | 'you')
  FN.selectTab = function (tab, { recordHistory = true } = {}) {
    FN.stopPreviewAudio();
    if (S.sheetState.progress > 0.5) FN.animateSheetTo(0, { syncHistory: true });
    if (S.nav.activeTab === tab) { if (S.nav.stacks[tab].length > 0) clearTabStack(tab); return; }

    document.getElementById(`pane-${S.nav.activeTab}`)?.querySelectorAll('.pushed-screen').forEach(s => s.classList.remove('enter-slide', 'enter-fade'));
    S.nav.activeTab = tab;
    if (recordHistory) {
      if (S.nav.tabHistory[S.nav.tabHistory.length - 1] !== tab) {
        S.nav.tabHistory.push(tab);
        if (S.nav.tabHistory.length > 20) S.nav.tabHistory.shift();
      }
      FN.pushNavHistory();
    }

    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${tab}`));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    FN.renderTabRoot(tab);
    FN.refreshTopPushedScreen(tab);
    FN.syncUrlToTopScreen();
  };

  // Push a sub-screen onto a tab's navigation stack
  FN.pushTabScreen = function (tab, screenSpec, { syncHistory = true } = {}) {
    FN.stopPreviewAudio();
    const pane = document.getElementById(`pane-${tab}`);
    const screenEl = document.createElement('div');
    const tr = screenSpec.transition || 'slide';
    screenEl.className = `pushed-screen${tr === 'none' ? '' : ` enter-${tr}`}`;
    if (tr !== 'none') screenEl.addEventListener('animationend', e => { if (e.target === screenEl) screenEl.classList.remove(`enter-${tr}`); }, { once: true });
    pane.appendChild(screenEl);
    const entry = { ...screenSpec, el: screenEl };
    S.nav.stacks[tab].push(entry);
    screenSpec.render.call(entry, screenEl);
    if (screenSpec.onRefresh && !entry.onRefresh) entry.onRefresh = screenSpec.onRefresh;
    if (syncHistory) FN.pushNavHistory();
    FN.syncUrlToTopScreen();
  };

  // Pop the top sub-screen from a tab's navigation stack
  FN.popTabScreen = function (tab, { syncHistory = true } = {}) {
    FN.stopPreviewAudio();
    const stack = S.nav.stacks[tab];
    if (!stack.length) return false;
    const top = stack.pop();
    top.onDestroy?.(); top.el?.remove();
    if (syncHistory) FN.popNavHistory();
    FN.refreshTopPushedScreen(tab);
    if (!stack.length) FN.renderTabRoot(tab);
    FN.syncUrlToTopScreen();
    setTimeout(() => FN.syncUrlToTopScreen(), 30);
    return true;
  };

  function clearTabStack(tab) {
    const stack = S.nav.stacks[tab];
    while (stack.length) { const top = stack.pop(); top.onDestroy?.(); top.el?.remove(); FN.popNavHistory(); }
    FN.renderTabRoot(tab);
    FN.syncUrlToTopScreen();
    setTimeout(() => FN.syncUrlToTopScreen(), 30);
  }

  // Trigger onRefresh on the top pushed screen of a tab if present
  FN.refreshTopPushedScreen = function (tab) {
    const stack = S.nav.stacks[tab];
    stack[stack.length - 1]?.onRefresh?.();
  };

  // Handle hardware/browser back or Escape across modal, player, stack & tabs
  FN.handleBackPress = function ({ fromPopstate = false } = {}) {
    if (modalBackdrop.classList.contains('open')) {
      FN.closeModal();
      if (fromPopstate) FN.pushNavHistory();
      return true;
    }
    if (S.sheetState.progress > 0.5 || S.sheetState.target === 1) { FN.collapsePlayer({ syncHistory: !fromPopstate }); return true; }
    if (FN.popTabScreen(S.nav.activeTab, { syncHistory: !fromPopstate })) return true;
    if (S.nav.tabHistory.length > 1) { S.nav.tabHistory.pop(); FN.selectTab(S.nav.tabHistory[S.nav.tabHistory.length - 1], { recordHistory: false }); return true; }
    return false;
  };

  window.addEventListener('popstate', () => {
    if (S.nav.ignoringPopstate > 0) { S.nav.ignoringPopstate--; FN.syncUrlToTopScreen(); return; }
    S.nav.historyDepth = Math.max(0, S.nav.historyDepth - 1);
    FN.handleBackPress({ fromPopstate: true });
    FN.syncUrlToTopScreen();
  });

  /* ===========================================================================
     2. CLEAN SPOTIFY BOTTOM SHEETS & MODALS
     =========================================================================== */
  // Open the modal bottom sheet
  FN.openModal = function () {
    modalSheet.scrollTop = 0;
    modalBackdrop.classList.add('open');
  };

  // Close the modal bottom sheet and stop any audio preview
  FN.closeModal = function () {
    FN.stopPreviewAudio();
    modalBackdrop.classList.remove('open');
  };

  modalBackdrop.addEventListener('click', e => { if (e.target === modalBackdrop) FN.closeModal(); });

  // Open a confirmation bottom sheet dialog
  FN.openConfirmModal = function ({ title, body, confirmLabel = 'Confirm', danger = false, onConfirm }) {
    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>${FN.esc(title)}</h3><p>${FN.esc(body)}</p>` +
      `<div class="modal-actions">` +
        `<button class="btn secondary" id="modalCancel">Cancel</button>` +
        `<button class="btn ${danger ? 'danger' : 'primary'}" id="modalConfirm">${FN.esc(confirmLabel)}</button>` +
      `</div>`;
    modalSheet.querySelector('#modalCancel').onclick = FN.closeModal;
    modalSheet.querySelector('#modalConfirm').onclick = () => { FN.closeModal(); onConfirm?.(); };
    FN.openModal();
  };

  async function exportClipAsMp3(item) {
    try {
      FN.showToast('Preparing MP3…');
      const mp3Bytes = await FN.getRawMp3ForSingleClip(item);
      const url = URL.createObjectURL(new Blob([mp3Bytes], { type: 'audio/mpeg' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(item.title || item.slug || 'osho-audio').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60)}-${FN.fmtTime(item.t).replace(/:/g, '-')}.mp3`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      FN.showToast('MP3 exported');
    } catch (err) { FN.showToast(`Export error: ${err.message}`); }
  }

  function openCollectionClipSheet(item, col, tab) {
    FN.stopPreviewAudio();
    const liked = S.likedSet.has(item.clipId);
    const listened = FN.isClipCompleted(item.clipId);
    const canAudio = FN.isItemPlayable(item);
    const linkUrl = FN.buildClipUrl(item);

    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<div class="sheet-clip-text">${FN.esc(item.text)}</div>` +
      `<div class="sheet-clip-meta">${FN.esc(item.title)} · ${FN.fmtTime(item.t)}</div>` +
      (canAudio ? (
        `<div class="sheet-preview-bar">` +
          `<button class="sheet-preview-toggle" id="sheetPrevBtn" aria-label="Preview audio">${ICONS.play}</button>` +
          `<div class="sheet-preview-scrub" id="sheetPrevScrub">` +
            `<div class="sheet-preview-track"><div class="sheet-preview-fill" id="sheetPrevFill"></div></div>` +
          `</div>` +
          `<span class="sheet-preview-time" id="sheetPrevTime">00:00</span>` +
        `</div>`
      ) : '') +
      `<div class="sheet-divider"></div>` +
      `<div class="sheet-menu-list">` +
        `<button class="sheet-menu-btn accent" data-act="play-player"><span class="sheet-menu-btn-left">${ICONS.play}<span class="sheet-menu-btn-label">Open in Player</span></span></button>` +
        `<button class="sheet-menu-btn" data-act="like"><span class="sheet-menu-btn-left">${ICONS.heart}<span class="sheet-menu-btn-label">${liked ? 'Remove like' : 'Like'}</span></span></button>` +
        `<button class="sheet-menu-btn" data-act="listened"><span class="sheet-menu-btn-left">${ICONS.check}<span class="sheet-menu-btn-label">${listened ? 'Mark as unlistened' : 'Mark as listened'}</span></span></button>` +
        (linkUrl ? `<button class="sheet-menu-btn" data-act="copy-link"><span class="sheet-menu-btn-left">${ICONS.link}<span class="sheet-menu-btn-label">Copy link</span></span></button>` : '') +
        (canAudio ? `<button class="sheet-menu-btn" data-act="export-mp3"><span class="sheet-menu-btn-left">${ICONS.exportFile}<span class="sheet-menu-btn-label">Export MP3</span></span></button>` : '') +
        (col.kind !== 'discourse' ? `<button class="sheet-menu-btn" data-act="parent"><span class="sheet-menu-btn-left">${ICONS.arrowRight}<span class="sheet-menu-btn-label">Open ${FN.esc(item.title)}</span></span></button>` : '') +
        `<button class="sheet-menu-btn" data-act="copy"><span class="sheet-menu-btn-left">${ICONS.copy}<span class="sheet-menu-btn-label">Copy text</span></span></button>` +
      `</div>`;

    const prevBtn = modalSheet.querySelector('#sheetPrevBtn');
    const clipTextEl = modalSheet.querySelector('.sheet-clip-text');
    if (prevBtn) {
      const scrubEl = modalSheet.querySelector('#sheetPrevScrub');
      const fillEl = modalSheet.querySelector('#sheetPrevFill');
      const timeEl = modalSheet.querySelector('#sheetPrevTime');
      const sheetToken = S.previewRequestToken;
      let preparePromise = null;
      let wantPlay = Boolean(S.autoplayBottomSheetAudio);

      const preparePreviewAudio = () => {
        if (preparePromise) return preparePromise;
        preparePromise = (async () => {
          const raw = await FN.getRawMp3ForSingleClip(item);
          if (sheetToken !== S.previewRequestToken) return null;
          const { mp4Blob } = FN.stitchMp3SlicesToMp4([raw]);
          S.previewBlobUrl = URL.createObjectURL(mp4Blob);
          const pAudio = new Audio(S.previewBlobUrl);
          pAudio.preload = 'auto';
          pAudio.playbackRate = S.prefs.speed || 1;
          pAudio.ontimeupdate = () => {
            if (S.previewAudio !== pAudio) return;
            const dur = pAudio.duration || 0, cur = pAudio.currentTime || 0;
            if (dur > 0) fillEl.style.width = `${FN.clamp((cur / dur) * 100, 0, 100).toFixed(1)}%`;
            timeEl.textContent = FN.fmtTime(cur);
          };
          pAudio.onended = () => {
            if (S.previewAudio !== pAudio) return;
            prevBtn.innerHTML = ICONS.play;
            fillEl.style.width = '100%';
          };
          S.previewAudio = pAudio;
          return pAudio;
        })();
        return preparePromise;
      };

      const startOrTogglePreview = async ({ manual = false } = {}) => {
        if (S.previewAudio && !S.previewAudio.paused) {
          wantPlay = false;
          S.autoplayBottomSheetAudio = false;
          S.previewAudio.pause();
          prevBtn.innerHTML = ICONS.play;
          return;
        }
        if (manual) S.autoplayBottomSheetAudio = true;
        wantPlay = true;
        if (!audio.paused) audio.pause();
        if (!S.previewAudio) prevBtn.innerHTML = `<div class="spinner light"></div>`;
        try {
          const pAudio = S.previewAudio || await preparePreviewAudio();
          if (!pAudio || sheetToken !== S.previewRequestToken || !wantPlay || !modalBackdrop.classList.contains('open')) {
            if (pAudio && !pAudio.paused) pAudio.pause();
            if (sheetToken === S.previewRequestToken) prevBtn.innerHTML = ICONS.play;
            return;
          }
          if (pAudio.ended) pAudio.currentTime = 0;
          pAudio.playbackRate = S.prefs.speed || 1;
          await pAudio.play();
          if (sheetToken !== S.previewRequestToken || !wantPlay || !modalBackdrop.classList.contains('open')) {
            pAudio.pause();
            return;
          }
          prevBtn.innerHTML = ICONS.pause;
        } catch (err) {
          if (sheetToken !== S.previewRequestToken) return;
          wantPlay = false;
          preparePromise = null;
          FN.stopPreviewAudio();
          prevBtn.innerHTML = ICONS.play;
          FN.showToast(`Preview failed: ${err.message}`);
        }
      };

      prevBtn.onclick = () => startOrTogglePreview({ manual: true });
      if (clipTextEl) {
        clipTextEl.style.cursor = 'pointer';
        clipTextEl.onclick = () => startOrTogglePreview({ manual: true });
      }

      let scrubbing = false;
      const seekPreview = clientX => {
        if (!S.previewAudio || !Number.isFinite(S.previewAudio.duration) || S.previewAudio.duration <= 0) return;
        const rect = scrubEl.getBoundingClientRect();
        const frac = FN.clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
        S.previewAudio.currentTime = frac * S.previewAudio.duration;
        fillEl.style.width = `${(frac * 100).toFixed(1)}%`;
        timeEl.textContent = FN.fmtTime(S.previewAudio.currentTime);
      };
      scrubEl.addEventListener('pointerdown', e => {
        if (!S.previewAudio) { startOrTogglePreview({ manual: true }); return; }
        e.preventDefault(); scrubbing = true;
        try { scrubEl.setPointerCapture(e.pointerId); } catch {}
        seekPreview(e.clientX);
      });
      scrubEl.addEventListener('pointermove', e => { if (scrubbing) seekPreview(e.clientX); });
      const endScrub = e => { if (scrubbing) { scrubbing = false; try { scrubEl.releasePointerCapture(e.pointerId); } catch {} } };
      scrubEl.addEventListener('pointerup', endScrub);
      scrubEl.addEventListener('pointercancel', endScrub);

      // Immediately pre-buffer & cache in background; auto-play only if flag is true
      preparePreviewAudio().catch(() => { preparePromise = null; });
      if (S.autoplayBottomSheetAudio) startOrTogglePreview();
    }

    modalSheet.querySelector('[data-act="play-player"]').onclick = () => {
      FN.closeModal();
      FN.openInExpandedPlayer(col.key, { expand: true, autoPlay: true, jumpToClipId: item.clipId });
    };
    modalSheet.querySelector('[data-act="like"]').onclick = async () => { FN.closeModal(); await FN.toggleLikeClip(item.clipId); };
    modalSheet.querySelector('[data-act="listened"]').onclick = async () => {
      FN.closeModal();
      const done = await FN.toggleClipCompletedManual(item.clipId, col.key);
      FN.showToast(done ? 'Marked as listened' : 'Marked as unlistened');
    };
    modalSheet.querySelector('[data-act="copy-link"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.copyLink(linkUrl);
    });
    modalSheet.querySelector('[data-act="export-mp3"]')?.addEventListener('click', () => { FN.closeModal(); exportClipAsMp3(item); });
    modalSheet.querySelector('[data-act="parent"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.pushCollectionScreen(`discourse:${item.slug}`, tab, { focusClipId: item.clipId });
    });
    modalSheet.querySelector('[data-act="copy"]').onclick = async () => {
      FN.closeModal();
      try { await navigator.clipboard.writeText(`${item.text}\n— Osho, ${item.title}`); FN.showToast('Text copied'); }
      catch { FN.showToast('Unable to copy'); }
    };

    FN.openModal();
  }

  // Open context menu sheet for a paragraph clip inside the expanded player
  FN.openPlayerClipMenu = function (item) {
    const listened = FN.isClipCompleted(item.clipId), liked = S.likedSet.has(item.clipId);
    const canAudio = FN.isItemPlayable(item);
    const meta = S.metaBySlug.get(item.slug);
    const linkUrl = FN.buildClipUrl(item);
    const collectionKey = S.activeCollection?.key;
    const clipIndex = S.activeCollection?.clipIds.indexOf(item.clipId) ?? -1;
    const throughHere = clipIndex > 0 ? S.activeCollection.clipIds.slice(0, clipIndex + 1) : [];
    const canMarkThroughHere = throughHere.some(id => !FN.isClipCompleted(id));

    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<div class="sheet-menu-list">` +
        `<button class="sheet-menu-btn" data-act="like"><span class="sheet-menu-btn-left">${ICONS.heart}<span class="sheet-menu-btn-label">${liked ? 'Remove like' : 'Like'}</span></span></button>` +
        `<button class="sheet-menu-btn" data-act="listened"><span class="sheet-menu-btn-left">${ICONS.check}<span class="sheet-menu-btn-label">${listened ? 'Mark as unlistened' : 'Mark as listened'}</span></span></button>` +
        (canMarkThroughHere ? `<button class="sheet-menu-btn" data-act="listened-through"><span class="sheet-menu-btn-left">${ICONS.listenedCheck}<span class="sheet-menu-btn-label">Mark all up to here as listened</span></span></button>` : '') +
        (linkUrl ? `<button class="sheet-menu-btn" data-act="copy-link"><span class="sheet-menu-btn-left">${ICONS.link}<span class="sheet-menu-btn-label">Copy link</span></span></button>` : '') +
        (canAudio ? `<button class="sheet-menu-btn" data-act="export-mp3"><span class="sheet-menu-btn-left">${ICONS.exportFile}<span class="sheet-menu-btn-label">Export MP3</span></span></button>` : '') +
        (S.activeCollection?.kind !== 'discourse' ? `<button class="sheet-menu-btn" data-act="parent"><span class="sheet-menu-btn-left">${ICONS.arrowRight}<span class="sheet-menu-btn-label">Open ${FN.esc(item.title)}</span></span></button>` : '') +
        `<button class="sheet-menu-btn" data-act="copy"><span class="sheet-menu-btn-left">${ICONS.copy}<span class="sheet-menu-btn-label">Copy text</span></span></button>` +
      `</div>`;

    modalSheet.querySelector('[data-act="like"]').onclick = async () => { FN.closeModal(); await FN.toggleLikeClip(item.clipId); };
    modalSheet.querySelector('[data-act="listened"]').onclick = async () => {
      FN.closeModal();
      const done = await FN.toggleClipCompletedManual(item.clipId, S.activeCollection?.key);
      FN.showToast(done ? 'Marked as listened' : 'Marked as unlistened');
    };
    modalSheet.querySelector('[data-act="listened-through"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Mark all up to here as listened?',
        body: 'Mark every quote from the beginning of this collection through this quote as listened?',
        confirmLabel: 'Mark listened',
        onConfirm: async () => {
          await FN.markClipIdsStatus(throughHere, 'completed', collectionKey);
          FN.showToast('Marked all up to here as listened');
        },
      });
    });
    modalSheet.querySelector('[data-act="copy-link"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.copyLink(linkUrl);
    });
    modalSheet.querySelector('[data-act="export-mp3"]')?.addEventListener('click', () => { FN.closeModal(); exportClipAsMp3(item); });
    modalSheet.querySelector('[data-act="parent"]')?.addEventListener('click', () => { FN.closeModal(); FN.jumpOutToParentDiscourse(item.slug, item.clipId); });
    modalSheet.querySelector('[data-act="copy"]').onclick = async () => {
      FN.closeModal();
      try { await navigator.clipboard.writeText(`${item.text}\n— Osho, ${item.title}`); FN.showToast('Text copied'); }
      catch { FN.showToast('Unable to copy'); }
    };
    FN.openModal();
  };

  function refreshContentLanguageViews() {
    FN.renderHomeRoot();
    FN.renderExploreRoot();
    FN.renderYouRoot();
    document.querySelectorAll('[data-content-lang-badge]').forEach(el => { el.textContent = FN.contentLangLabel(); });
    for (const tab of ['home', 'explore', 'you']) FN.refreshTopPushedScreen(tab);
    S.refreshActiveSearch?.();
  }

  // Open content language selector sheet ('both' | 'hi' | 'en')
  FN.openContentLangModal = function () {
    modalSheet.innerHTML =
      `<div class="modal-handle"></div><h3>Content Language</h3><div class="sheet-menu-list">` +
      [['both', 'Both'], ['hi', 'Hindi'], ['en', 'English']].map(([val, label]) => {
        const selected = FN.getContentLang() === val;
        return `<button class="sheet-menu-btn${selected ? ' selected' : ''}" data-lang="${val}" aria-pressed="${selected}"><span class="sheet-menu-btn-label">${label}</span>${selected ? ICONS.check : ''}</button>`;
      }).join('') + `</div>`;
    modalSheet.querySelectorAll('[data-lang]').forEach(btn => {
      btn.onclick = async () => {
        const val = btn.dataset.lang;
        await FN.setPref('contentLang', val);
        FN.closeModal();
        FN.showToast(`Content language: ${FN.contentLangLabel(val)}`);
        refreshContentLanguageViews();
      };
    });
    FN.openModal();
  };

  // Open playback speed selector sheet
  FN.openSpeedModal = function () {
    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>Playback Speed</h3>` +
      `<div class="sheet-menu-list" id="speedMenuList">` +
        SPEED_STEPS.map(spd => {
          const active = S.prefs.speed === spd;
          return (
            `<button class="sheet-menu-btn${active ? ' selected' : ''}" data-spd="${spd}">` +
              `<span class="sheet-menu-btn-left">${ICONS.speed}<span class="sheet-menu-btn-label">${spd}×${spd === 1 ? `<span class="sheet-menu-sub">Normal</span>` : ''}</span></span>` +
              `<span class="spd-check" style="display:${active ? 'inline-flex' : 'none'}">${ICONS.check}</span>` +
            `</button>`
          );
        }).join('') +
      `</div>`;

    modalSheet.querySelectorAll('[data-spd]').forEach(btn => {
      btn.onclick = async () => {
        const spd = Number(btn.dataset.spd);
        await FN.setPref('speed', spd);
        audio.playbackRate = spd;
        if (S.previewAudio) S.previewAudio.playbackRate = spd;

        modalSheet.querySelectorAll('[data-spd]').forEach(other => {
          const isSel = Number(other.dataset.spd) === spd;
          other.classList.toggle('selected', isSel);
          const ck = other.querySelector('.spd-check');
          if (ck) ck.style.display = isSel ? 'inline-flex' : 'none';
        });

        const youBadge = document.getElementById('youSpeedBadge');
        if (youBadge) youBadge.textContent = `${spd}×`;
      };
    });
    FN.openModal();
  };

  // Open sleep timer selector sheet
  FN.openSleepTimerModal = function () {
    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>Sleep Timer</h3><p>Pause playback automatically.</p>` +
      `<div class="sheet-menu-list">` +
        SLEEP_OPTIONS.map(opt => {
          const active = (opt.value === 'off' && S.sleepMode === 'off')
            || (S.sleepMode === 'minutes' && S.sleepPreset === opt.value);
          return (
            `<button class="sheet-menu-btn${active ? ' selected' : ''}" data-sleep="${opt.value}">` +
              `<span class="sheet-menu-btn-left">${ICONS.moon}<span class="sheet-menu-btn-label">${FN.esc(opt.label)}</span></span>` +
              (active
                ? (opt.value === 'off'
                  ? `<span>${ICONS.check}</span>`
                  : `<span class="badge green">${FN.esc(FN.getSleepTimerLabel())}</span>`)
                : '') +
            `</button>`
          );
        }).join('') +
      `</div>`;
    modalSheet.querySelectorAll('[data-sleep]').forEach(btn => { btn.onclick = () => { FN.setSleepTimer(btn.dataset.sleep); FN.closeModal(); }; });
    FN.openModal();
  };

  // Open expanded player top-right playback options sheet
  FN.openPlayerOptionsModal = function () {
    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>Playback Options</h3>` +
      `<div class="sheet-menu-list">` +
        `<button class="sheet-menu-btn" data-opt="speed"><span class="sheet-menu-btn-left">${ICONS.speed}<span class="sheet-menu-btn-label">Playback Speed</span></span><span class="badge green">${S.prefs.speed}×</span></button>` +
        `<button class="sheet-menu-btn" data-opt="sleep"><span class="sheet-menu-btn-left">${ICONS.moon}<span class="sheet-menu-btn-label">Sleep Timer</span></span><span class="badge ${S.sleepMode !== 'off' ? 'green' : ''}">${FN.esc(FN.getSleepTimerLabel())}</span></button>` +
        (S.activeCollection ? `<button class="sheet-menu-btn" data-opt="details"><span class="sheet-menu-btn-left">${ICONS.arrowRight}<span class="sheet-menu-btn-label">Go to ${FN.esc(S.activeCollection.title)}</span></span></button>` : '') +
      `</div>`;
    modalSheet.querySelector('[data-opt="speed"]').onclick = () => FN.openSpeedModal();
    modalSheet.querySelector('[data-opt="sleep"]').onclick = () => FN.openSleepTimerModal();
    modalSheet.querySelector('[data-opt="details"]')?.addEventListener('click', () => {
      const key = S.activeCollection.key; FN.closeModal(); FN.collapsePlayer(); FN.pushCollectionScreen(key, S.nav.activeTab);
    });
    FN.openModal();
  };

  async function createOrOpenQueryCollection(queryStr, tab = S.nav.activeTab) {
    const clean = (queryStr || '').trim();
    if (!clean) return;
    const id = `q:${clean.toLowerCase()}`;
    let col = S.userCollections.get(id);
    if (!col) {
      col = { id, kind: 'query', title: clean, query: clean, createdAt: Date.now(), updatedAt: Date.now() };
      await db.collections.put(col);
      S.userCollections.set(id, col);
      FN.showToast(`Created collection “${clean}”`);
    }
    if (S.tabRendered.home) FN.renderHomeRoot();
    FN.pushCollectionScreen(`collection:${id}`, tab);
  }

  async function deleteUserCollection(id) {
    if (id === 'liked') return;
    const key = `collection:${id}`;
    await db.collections.delete(id);
    S.userCollections.delete(id);
    if (FN.isCollectionPinned(key)) await FN.setPref('pinnedCollections', S.prefs.pinnedCollections.filter(k => k !== key));
    if (S.tabRendered.home) FN.renderHomeRoot();
    FN.showToast('Collection removed');
  }

  /* ===========================================================================
     3. COLLECTION DETAILS, OFFLINE LIBRARY & SERIES SCREENS
     =========================================================================== */
  function renderDownloadBtnHtml({ isCachingThis, allOffline, dlPct }) {
    if (isCachingThis) {
      const dashOffset = RING_CIRCUMFERENCE * (1 - FN.clamp(dlPct, 0, 100) / 100);
      return (
        `<button class="circle-action-btn downloading-ring" id="colOfflineBtn" title="Cancel download">` +
          `<svg class="ring-svg" viewBox="0 0 36 36">` +
            `<circle class="ring-bg" cx="18" cy="18" r="15.5"/>` +
            `<circle class="ring-fg" id="colRingFg" cx="18" cy="18" r="15.5" stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}"/>` +
          `</svg>` +
          `${ICONS.close}` +
        `</button>`
      );
    }
    if (allOffline) {
      return `<button class="circle-action-btn active" id="colOfflineBtn" title="Available offline" aria-label="Available offline">${ICONS.download}</button>`;
    }
    return `<button class="circle-action-btn" id="colOfflineBtn" title="Download offline">${ICONS.download}</button>`;
  }

  // Push collection detail screen (discourse, manual, query, curated, recents, liked)
  FN.pushCollectionScreen = function (collectionKey, tab = S.nav.activeTab, { focusClipId = null } = {}) {
    let batchListener = null;
    let wasCachingHere = false;
    let observer = null;
    const colUrlQuery = collectionKey.startsWith('discourse:')
      ? `collection=${encodeURIComponent(collectionKey.slice('discourse:'.length))}`
      : collectionKey.startsWith('curated:')
        ? `collection=${encodeURIComponent(collectionKey)}`
        : null;

    const screenSpec = {
      id: `col-${collectionKey}`,
      urlQuery: colUrlQuery,
      onDestroy() {
        if (batchListener) S.batchState.listeners.delete(batchListener);
        if (observer) { observer.disconnect(); observer = null; }
      },
      render(screenEl) {
        let currentCol = null;
        let renderedCount = 0;
        let appending = false;

        const draw = async () => {
          if (!screenEl.isConnected) return;
          const prevScroll = screenEl.querySelector('.scroll-area')?.scrollTop || 0;
          if (observer) { observer.disconnect(); observer = null; }

          if (!currentCol) {
            screenEl.innerHTML =
              `<header class="top-bar compact"><button class="icon-btn" id="colBackLoading" aria-label="Back">${ICONS.back}</button><div class="nav-bar-title"><strong>Loading…</strong></div></header>` +
              `<div class="scroll-area"><div class="empty-state"><p>Preparing collection…</p></div></div>`;
            screenEl.querySelector('#colBackLoading').onclick = () => FN.popTabScreen(tab);
          }

          const col = await FN.resolveCollection(collectionKey);
          if (!screenEl.isConnected) return;
          if (!col) {
            screenEl.innerHTML =
              `<header class="top-bar compact"><button class="icon-btn" id="colBackErr" aria-label="Back">${ICONS.back}</button><div class="nav-bar-title"><strong>Unavailable</strong></div></header>` +
              `<div class="scroll-area"><div class="empty-state"><h3>Collection not found</h3></div></div>`;
            screenEl.querySelector('#colBackErr').onclick = () => FN.popTabScreen(tab);
            return;
          }
          const prevRenderedCount = renderedCount;
          currentCol = col;
          renderedCount = 0;

          const theme = FN.getCoverTheme(col.title);
          const total = col.clipIds.length;
          let completed = 0, offlineCount = 0, audioCapable = 0;
          const slugs = new Set();
          for (const cid of col.clipIds) {
            const p = FN.parseClipId(cid);
            if (p) { slugs.add(p.slug); if (S.metaBySlug.get(p.slug)?.a) audioCapable++; }
            if (S.completedClipIds.has(cid)) completed++;
            if (S.cachedAudioMeta.has(cid)) offlineCount++;
          }
          const exactPct = total ? (completed / total) * 100 : 0;
          const pct = Math.round(exactPct);
          const allOffline = audioCapable > 0 && offlineCount >= audioCapable;
          const cacheJob = S.batchState.jobs.get(col.key);
          const isCachingThis = !!cacheJob && !cacheJob.abort;
          const dlPct = isCachingThis && cacheJob.total ? Math.round((cacheJob.done / cacheJob.total) * 100) : 0;
          wasCachingHere = isCachingThis;
          const pinned = FN.isCollectionPinned(col.key);
          const isVirtualView = col.kind === 'offline' || col.kind === 'recents' || col.id === 'liked';
          let segRunsHtml = '';
          if (!isVirtualView && total > 0) {
            let runStart = -1;
            for (let i = 0; i <= total; i++) {
              const done = i < total && S.completedClipIds.has(col.clipIds[i]);
              if (done && runStart < 0) runStart = i;
              else if (!done && runStart >= 0) {
                const left = (runStart / total) * 100;
                const width = ((i - runStart) / total) * 100;
                segRunsHtml += `<span class="seg-run" style="left:${left.toFixed(3)}%;width:${width.toFixed(3)}%"></span>`;
                runStart = -1;
              }
            }
          }
          const isPlayingThis = S.activeCollection?.key === col.key && S.currentPos >= 0 && !audio.paused;
          const linkUrl = FN.buildCollectionUrl(col);

          let coverHtml, heroBg = theme.hero, stickyBg = theme.sticky;
          if (col.id === 'liked') {
            coverHtml = `<div class="hero-icon-cover liked">${ICONS.heartFill}</div>`;
            heroBg = 'linear-gradient(180deg, rgba(60, 48, 92, 0.62) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)';
            stickyBg = '#241e35';
          } else if (col.kind === 'offline') {
            coverHtml = `<div class="hero-icon-cover offline">${ICONS.download}</div>`;
            heroBg = 'linear-gradient(180deg, rgba(28, 62, 49, 0.6) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)';
            stickyBg = '#172e25';
          } else if (col.kind === 'recents') {
            coverHtml = `<div class="hero-icon-cover recents">${ICONS.speed}</div>`;
            heroBg = 'linear-gradient(180deg, rgba(66, 44, 41, 0.58) 0%, rgba(18, 18, 18, 0.96) 86%, #121212 100%)';
            stickyBg = '#2b1e1c';
          } else {
            coverHtml = `<div class="artwork" style="${FN.coverStyleAttr(col.title)}">${FN.coverInnerHtml(col.title, col.kicker)}</div>`;
          }

          const metaParts = [];
          if (col.kind === 'discourse') {
            if (col.series) metaParts.push(col.series);
            const lName = FN.langLabel(col.lang);
            if (lName) metaParts.push(lName);
          } else if (slugs.size > 0) {
            metaParts.push(`Across ${slugs.size.toLocaleString()} discourse${slugs.size === 1 ? '' : 's'}`);
          }

          let linkedFooterHtml = '';
          let prevDoc = null, nextDoc = null;
          if (col.kind === 'discourse' && col.series) {
            const siblings = FN.getSortedDocsInSeries(col.series);
            const sIdx = siblings.findIndex(d => d.k === col.slug);
            prevDoc = sIdx > 0 ? siblings[sIdx - 1] : null;
            nextDoc = (sIdx >= 0 && sIdx < siblings.length - 1) ? siblings[sIdx + 1] : null;
            const prevNum = prevDoc ? FN.extractDiscourseNum(prevDoc, sIdx) : '—';
            const nextNum = nextDoc ? FN.extractDiscourseNum(nextDoc, sIdx + 2) : '—';

            linkedFooterHtml =
              `<div class="linked-footer">` +
                ((prevDoc || nextDoc) ? (
                  `<div class="linked-nav-grid">` +
                    `<button class="linked-nav-card prev" id="colLinkedPrev" ${prevDoc ? '' : 'disabled'}>` +
                      `<span class="linked-nav-kicker">${ICONS.arrowLeft}<span>Previous</span></span>` +
                      `<span class="linked-nav-num">${FN.esc(prevNum)}</span>` +
                    `</button>` +
                    `<button class="linked-nav-card next" id="colLinkedNext" ${nextDoc ? '' : 'disabled'}>` +
                      `<span class="linked-nav-kicker"><span>Next</span>${ICONS.arrowRight}</span>` +
                      `<span class="linked-nav-num">${FN.esc(nextNum)}</span>` +
                    `</button>` +
                  `</div>`
                ) : '') +
                `<button class="linked-series-card" id="colLinkedSeries">` +
                  `<div class="artwork linked-series-thumb" style="${FN.coverStyleAttr(col.series)}">${FN.coverInnerHtml(col.series)}</div>` +
                  `<div class="linked-series-info">` +
                    `<span class="linked-series-kicker">Open Series</span>` +
                    `<span class="linked-series-name">${FN.esc(col.series)}</span>` +
                  `</div>` +
                  `${ICONS.chevronRight}` +
                `</button>` +
              `</div>`;
          }

          screenEl.innerHTML =
            `<header class="top-bar spotify-float" id="colFloatBar" style="--sticky-bar-bg:${stickyBg}">` +
              `<button class="icon-btn" id="colBackBtn" aria-label="Back">${ICONS.back}</button>` +
              `<div class="spotify-bar-title">${FN.esc(col.title)}</div>` +
              `<button class="icon-btn" id="colMoreBtn" aria-label="Collection options">${ICONS.more}</button>` +
            `</header>` +
            `<div class="scroll-area" id="colDetailScroll">` +
              `<div class="collection-hero" style="--hero-bg:${heroBg}">` +
                `<div class="hero-art-wrap" id="colArtWrap">${coverHtml}</div>` +
                `<div class="collection-hero-info">` +
                  `<div class="collection-kicker">${FN.esc(col.kicker)}</div>` +
                  `<h1>${FN.esc(col.title)}</h1>` +
                  `<p class="collection-meta-line">${FN.esc(metaParts.join(' · '))}</p>` +
                  (!isVirtualView && total > 0 ? (
                    `<div class="collection-progress-row">` +
                      `<div class="segmented-progress-track">${segRunsHtml}</div>` +
                      `<span class="collection-progress-pct ${pct === 0 ? 'dim' : ''}">${pct}%</span>` +
                    `</div>`
                  ) : '') +
                  `<div class="spotify-action-bar">` +
                    `<div class="spotify-action-left">` +
                      (col.kind !== 'offline' && audioCapable > 0 ? renderDownloadBtnHtml({ isCachingThis, allOffline, dlPct }) : '') +
                      (!isVirtualView ? `<button class="circle-action-btn ${pinned ? 'active' : ''}" id="colPinBtn" title="${pinned ? 'Unpin from Home' : 'Pin to Home'}">${ICONS.pin}</button>` : '') +
                      (linkUrl ? `<button class="circle-action-btn" id="colCopyLinkBtn" title="Copy link" aria-label="Copy link">${ICONS.link}</button>` : '') +
                      `<button class="circle-action-btn" id="colHeroMore" title="More options">${ICONS.more}</button>` +
                    `</div>` +
                    `<button class="spotify-play-fab" id="colPlayBtn" aria-label="Play collection" ${total ? '' : 'disabled'}>${isPlayingThis ? ICONS.pause : ICONS.play}</button>` +
                  `</div>` +
                  `<div class="offline-banner ${isCachingThis ? 'visible' : ''}" id="colCacheBanner">` +
                    `<span id="colCacheLabel">Downloading ${dlPct}%</span>` +
                    `<button class="offline-manage" id="colCacheManage">Manage</button>` +
                  `</div>` +
                `</div>` +
              `</div>` +
              (linkedFooterHtml ? `<div class="linked-nav-top">${linkedFooterHtml}</div>` : '') +
              `<div id="colClipsHost" style="padding:4px 4px 0;"></div>` +
              `<div class="scroll-sentinel" id="colSentinel"></div>` +
              (total > 0 ? `<div class="scroll-top-wrap"><button class="btn secondary sm" id="colScrollTopBtn" type="button">${ICONS.arrowUp}<span>Scroll to top</span></button></div>` : '') +
            `</div>`;
          const scrollEl = screenEl.querySelector('#colDetailScroll');
          const floatBar = screenEl.querySelector('#colFloatBar');
          const artWrap = screenEl.querySelector('#colArtWrap');
          const host = screenEl.querySelector('#colClipsHost');
          const sentinel = screenEl.querySelector('#colSentinel');
          const syncHeader = FN.bindSpotifyScrollHeader(scrollEl, floatBar, artWrap);

          scrollEl.addEventListener('scroll', () => {
            if (!appending && renderedCount < col.clipIds.length && scrollEl.scrollHeight - (scrollEl.scrollTop + scrollEl.clientHeight) < 480) {
              appendMoreClips();
            }
          }, { passive: true });

          screenEl.querySelector('#colBackBtn').onclick = () => FN.popTabScreen(tab);
          const openOverflow = () => openCollectionOverflowSheet(col, { offlineCount, completedCount: completed, tab, onUpdate: draw });
          screenEl.querySelector('#colMoreBtn').onclick = openOverflow;
          screenEl.querySelector('#colHeroMore').onclick = openOverflow;

          screenEl.querySelector('#colOfflineBtn')?.addEventListener('click', () => {
            if (S.batchState.jobs.has(col.key)) {
              FN.removeOfflineQueueEntry(col.key);
              return;
            }
            if (allOffline) {
              FN.showToast('Already available offline');
              return;
            }
            FN.cacheCollectionOffline(col);
          });
          screenEl.querySelector('#colPinBtn')?.addEventListener('click', async () => { await FN.togglePinCollection(col.key, col.title); draw(); });
          screenEl.querySelector('#colCopyLinkBtn')?.addEventListener('click', () => FN.copyLink(linkUrl));
          screenEl.querySelector('#colCacheManage')?.addEventListener('click', () => FN.pushOfflineLibraryScreen(tab));
          screenEl.querySelector('#colPlayBtn').onclick = () => {
            if (S.activeCollection?.key === col.key && S.feedItems.length) { FN.toggleCurrentPlayPause(); FN.expandPlayer(); }
            else FN.openInExpandedPlayer(col.key, { expand: true, autoPlay: true });
          };

          screenEl.querySelector('#colLinkedPrev')?.addEventListener('click', () => {
            if (prevDoc) FN.pushCollectionScreen(`discourse:${prevDoc.k}`, tab);
          });
          screenEl.querySelector('#colLinkedNext')?.addEventListener('click', () => {
            if (nextDoc) FN.pushCollectionScreen(`discourse:${nextDoc.k}`, tab);
          });
          screenEl.querySelector('#colLinkedSeries')?.addEventListener('click', () => {
            FN.pushSeriesDetailScreen(col.series, tab);
          });
          screenEl.querySelector('#colScrollTopBtn')?.addEventListener('click', () => {
            scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
          });

          if (!col.clipIds.length) {
            const msg = col.id === 'liked' ? 'Tap the heart on any paragraph to save it here.'
              : col.kind === 'offline' ? 'Tap the download icon on any collection to listen offline.'
              : col.kind === 'recents' ? 'Passages you listen to will appear here automatically.'
              : 'Nothing available in this collection yet.';
            host.innerHTML = `<div class="empty-state"><h3>Nothing here yet</h3><p>${msg}</p></div>`;
            sentinel.style.display = 'none';
            return;
          }

          const appendMoreClips = async (batchSize = PREVIEW_PAGE_SIZE) => {
            if (appending || renderedCount >= col.clipIds.length || !screenEl.isConnected) return;
            appending = true;
            try {
              const startOffset = renderedCount;
              const nextEnd = Math.min(col.clipIds.length, renderedCount + batchSize);
              const slice = col.clipIds.slice(startOffset, nextEnd);
              const items = await FN.hydrateClipIds(slice, startOffset);
              if (!screenEl.isConnected) return;
              renderedCount = nextEnd;

              const playingClipId = S.currentPos >= 0 ? S.feedItems[S.currentPos]?.clipId : null;
              const isActiveNow = S.currentPos >= 0 && (!audio.paused || S.currentLoading || S.isTransitioningBlock);
              const frag = document.createDocumentFragment();
              let focusEl = null;

              for (const item of items) {
                const listened = FN.isClipCompleted(item.clipId), liked = S.likedSet.has(item.clipId), offline = S.cachedAudioMeta.has(item.clipId);
                const isPlaying = playingClipId === item.clipId;
                const durStr = (Number.isFinite(item.e) && Number.isFinite(item.t) && item.e > item.t) ? FN.fmtDurShort(item.e - item.t) : '';
                const timeStr = durStr ? `${FN.fmtTime(item.t)} · ${durStr}` : FN.fmtTime(item.t);

                const row = document.createElement('div');
                row.className = `clip-list-row${listened ? ' listened' : ''}${isPlaying ? ' playing' : ''}${isPlaying && !isActiveNow ? ' paused' : ''}`;
                row.dataset.clipId = item.clipId;
                row.innerHTML =
                  `<div class="clip-list-copy">` +
                    `<p>${FN.esc(item.text)}</p>` +
                    `<div class="clip-list-meta">` +
                      `<span class="eq-bars" aria-hidden="true"><span></span><span></span><span></span></span>` +
                      `<span class="status-badge offline" data-st-off style="display:${offline ? 'inline-flex' : 'none'}">${ICONS.badgeOffline}</span>` +
                      `<span class="status-badge listened" data-st-done style="display:${listened ? 'inline-flex' : 'none'}">${ICONS.badgeListened}</span>` +
                      `<span class="st-ic green" data-st-like style="display:${liked ? 'inline-flex' : 'none'}">${ICONS.heartFill}</span>` +
                      `<span>${timeStr}</span>` +
                      (col.kind !== 'discourse' ? `<span class="meta-src">${FN.esc(item.title)}</span>` : '') +
                    `</div>` +
                  `</div>` +
                  `<button class="clip-row-more" type="button" aria-label="More options">${ICONS.more}</button>`;

                const openSheet = e => { e.stopPropagation(); openCollectionClipSheet(item, col, tab); };
                row.onclick = openSheet;
                row.querySelector('.clip-row-more').onclick = openSheet;

                if (focusClipId && item.clipId === focusClipId) { focusEl = row; }
                frag.appendChild(row);
              }
              host.appendChild(frag);
              sentinel.style.display = renderedCount < col.clipIds.length ? 'flex' : 'none';
              if (focusEl) {
                focusClipId = null;
                requestAnimationFrame(() => {
                  focusEl.scrollIntoView({ block: 'center' });
                  syncHeader();
                  focusEl.classList.add('focus-breathe');
                  focusEl.addEventListener('animationend', () => focusEl.classList.remove('focus-breathe'), { once: true });
                });
              }
            } finally { appending = false; }
          };

          let initialBatch = Math.max(PREVIEW_PAGE_SIZE, prevRenderedCount);
          if (focusClipId) {
            const fIdx = col.clipIds.indexOf(focusClipId);
            if (fIdx >= initialBatch) initialBatch = Math.min(col.clipIds.length, fIdx + 16);
          }
          await appendMoreClips(initialBatch);

          if (prevScroll > 0 && !focusClipId && scrollEl.isConnected) {
            scrollEl.scrollTop = prevScroll;
            syncHeader();
          }

          if (typeof IntersectionObserver !== 'undefined' && renderedCount < col.clipIds.length) {
            observer = new IntersectionObserver(entries => {
              if (entries.some(e => e.isIntersecting)) appendMoreClips(PREVIEW_PAGE_SIZE);
            }, { root: scrollEl, rootMargin: '420px' });
            observer.observe(sentinel);
          }
        };

        batchListener = phase => {
          if (!screenEl.isConnected) return;
          const job = S.batchState.jobs.get(collectionKey);
          const activeHere = !!job && !job.abort;
          if (phase === 'start' && activeHere) {
            wasCachingHere = true;
            draw();
            return;
          }
          if (activeHere) {
            wasCachingHere = true;
            const pctNow = job.total ? Math.round((job.done / job.total) * 100) : 0;
            const banner = screenEl.querySelector('#colCacheBanner');
            if (banner) {
              banner.classList.add('visible');
              const lbl = screenEl.querySelector('#colCacheLabel');
              if (lbl) lbl.textContent = `Downloading ${pctNow}%`;
            }
            const ringFg = screenEl.querySelector('#colRingFg');
            if (ringFg) {
              const dashOffset = RING_CIRCUMFERENCE * (1 - FN.clamp(pctNow, 0, 100) / 100);
              ringFg.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));
            }
          } else if (phase === 'finish' && wasCachingHere) {
            wasCachingHere = false;
            draw();
          }
        };
        S.batchState.listeners.add(batchListener);

        this.onRefresh = draw;
        draw();
      },
    };

    FN.pushTabScreen(tab, screenSpec);
  };

  function openCollectionOverflowSheet(col, { offlineCount = 0, completedCount = 0, tab, onUpdate } = {}) {
    const pinned = FN.isCollectionPinned(col.key);
    const isVirtual = col.kind === 'offline' || col.kind === 'recents' || col.id === 'liked';
    const meta = col.kind === 'discourse' ? S.metaBySlug.get(col.slug) : null;
    const linkUrl = FN.buildCollectionUrl(col);
    const total = col.clipIds.length;
    const canMarkComplete = total > 0 && completedCount < total;
    const canMarkUnlistened = total > 0 && completedCount > 0;

    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>${FN.esc(col.title)}</h3>` +
      `<p style="margin-bottom:8px;">${FN.esc(col.series || col.kicker)}</p>` +
      `<div class="sheet-menu-list">` +
        (canMarkComplete ? `<button class="sheet-menu-btn" data-act="mark-complete"><span class="sheet-menu-btn-left">${ICONS.listenedCheck}<span class="sheet-menu-btn-label">Mark as complete</span></span></button>` : '') +
        (canMarkUnlistened && !canMarkComplete ? `<button class="sheet-menu-btn" data-act="mark-unlistened"><span class="sheet-menu-btn-left">${ICONS.reset}<span class="sheet-menu-btn-label">Mark as unlistened</span></span></button>` : '') +
        (linkUrl ? `<button class="sheet-menu-btn" data-act="copy-link"><span class="sheet-menu-btn-left">${ICONS.link}<span class="sheet-menu-btn-label">Copy link</span></span></button>` : '') +
        (!isVirtual ? `<button class="sheet-menu-btn" data-act="pin"><span class="sheet-menu-btn-left">${ICONS.pin}<span class="sheet-menu-btn-label">${pinned ? 'Unpin from Home' : 'Pin to Home'}</span></span></button>` : '') +
        (col.kind === 'curated' ? `<button class="sheet-menu-btn" data-act="save-curated"><span class="sheet-menu-btn-left">${ICONS.plus}<span class="sheet-menu-btn-label">Save to Your Collections</span></span></button>` : '') +
        (offlineCount > 0 ? `<button class="sheet-menu-btn" data-act="clear-offline"><span class="sheet-menu-btn-left">${ICONS.trash}<span class="sheet-menu-btn-label">Remove offline audio</span></span></button>` : '') +
        (col.kind === 'query' ? `<button class="sheet-menu-btn" data-act="delete-col"><span class="sheet-menu-btn-left">${ICONS.trash}<span class="sheet-menu-btn-label">Delete Collection</span></span></button>` : '') +
        (meta?.s ? `<button class="sheet-menu-btn" data-act="series"><span class="sheet-menu-btn-left">${ICONS.arrowRight}<span class="sheet-menu-btn-label">Open ${FN.esc(meta.s)}</span></span></button>` : '') +
      `</div>`;

    modalSheet.querySelector('[data-act="mark-complete"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Mark as complete?',
        body: `Mark all remaining passages in “${col.title}” as listened?`,
        confirmLabel: 'Mark complete',
        onConfirm: async () => {
          await FN.markClipIdsStatus(col.clipIds, 'completed', col.key);
          FN.showToast('Marked as complete');
          onUpdate?.();
        },
      });
    });

    modalSheet.querySelector('[data-act="mark-unlistened"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Mark as unlistened?',
        body: `Reset listening progress for “${col.title}”?`,
        confirmLabel: 'Reset progress',
        danger: true,
        onConfirm: async () => {
          await FN.markClipIdsStatus(col.clipIds, 'unmarked', col.key);
          FN.showToast('Progress reset');
          onUpdate?.();
        },
      });
    });

    modalSheet.querySelector('[data-act="copy-link"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.copyLink(linkUrl);
    });
    modalSheet.querySelector('[data-act="pin"]')?.addEventListener('click', async () => { FN.closeModal(); await FN.togglePinCollection(col.key, col.title); onUpdate?.(); });
    modalSheet.querySelector('[data-act="save-curated"]')?.addEventListener('click', async () => { FN.closeModal(); await createOrOpenQueryCollection(col.query, tab); });
    modalSheet.querySelector('[data-act="clear-offline"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Remove offline audio?',
        body: `Remove downloaded audio for “${col.title}”?`,
        confirmLabel: 'Remove',
        danger: true,
        onConfirm: async () => {
          if (S.offlineCollections.has(col.key)) await FN.removeOfflineCollection(col.key);
          else await FN.clearOfflineForClipIds(col.clipIds);
          onUpdate?.();
        },
      });
    });
    modalSheet.querySelector('[data-act="delete-col"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Delete collection?',
        body: `Remove “${col.title}” from Your Collections?`,
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: async () => { await deleteUserCollection(col.id); FN.popTabScreen(tab); },
      });
    });
    modalSheet.querySelector('[data-act="series"]')?.addEventListener('click', () => { FN.closeModal(); FN.pushSeriesDetailScreen(meta.s, tab); });
    FN.openModal();
  }

  function openSeriesOverflowSheet(seriesName, docs, { totalClips, completedClips, onUpdate } = {}) {
    const linkUrl = FN.buildSeriesUrl(seriesName);
    const allClipIds = [];
    for (const d of docs) {
      for (let i = 0; i < d.clipCount; i++) allClipIds.push(FN.makeClipId(d.k, i, i));
    }
    const canMarkComplete = totalClips > 0 && completedClips < totalClips;
    const canMarkUnlistened = totalClips > 0 && completedClips > 0;

    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>${FN.esc(seriesName)}</h3>` +
      `<p style="margin-bottom:8px;">${docs.length} discourse${docs.length === 1 ? '' : 's'}</p>` +
      `<div class="sheet-menu-list">` +
        (canMarkComplete ? `<button class="sheet-menu-btn" data-act="series-complete"><span class="sheet-menu-btn-left">${ICONS.listenedCheck}<span class="sheet-menu-btn-label">Mark series as complete</span></span></button>` : '') +
        (canMarkUnlistened && !canMarkComplete ? `<button class="sheet-menu-btn" data-act="series-unlistened"><span class="sheet-menu-btn-left">${ICONS.reset}<span class="sheet-menu-btn-label">Mark series as unlistened</span></span></button>` : '') +
        `<button class="sheet-menu-btn" data-act="copy-link"><span class="sheet-menu-btn-left">${ICONS.link}<span class="sheet-menu-btn-label">Copy link</span></span></button>` +
      `</div>`;

    modalSheet.querySelector('[data-act="series-complete"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Mark series as complete?',
        body: `Mark all ${docs.length} discourse${docs.length === 1 ? '' : 's'} in “${seriesName}” as listened?`,
        confirmLabel: 'Mark complete',
        onConfirm: async () => {
          const showProg = allClipIds.length > 1500;
          if (showProg) {
            modalSheet.innerHTML = `<div class="modal-handle"></div><h3>Updating series…</h3><p id="seriesProgTxt">0%</p>`;
            FN.openModal();
          }
          await FN.markClipIdsStatus(allClipIds, 'completed', p => `discourse:${p.slug}`, {
            onProgress: showProg ? (done, tot) => {
              const el = modalSheet.querySelector('#seriesProgTxt');
              if (el) el.textContent = `${Math.round((done / Math.max(1, tot)) * 100)}% (${done.toLocaleString()} / ${tot.toLocaleString()})`;
            } : null,
          });
          if (showProg) FN.closeModal();
          FN.showToast('Series marked as complete');
          onUpdate?.();
        },
      });
    });

    modalSheet.querySelector('[data-act="series-unlistened"]')?.addEventListener('click', () => {
      FN.closeModal();
      FN.openConfirmModal({
        title: 'Mark series as unlistened?',
        body: `Reset listening progress for all ${docs.length} discourse${docs.length === 1 ? '' : 's'} in “${seriesName}”?`,
        confirmLabel: 'Reset progress',
        danger: true,
        onConfirm: async () => {
          await FN.markClipIdsStatus(allClipIds, 'unmarked', p => `discourse:${p.slug}`);
          FN.showToast('Series progress reset');
          onUpdate?.();
        },
      });
    });

    modalSheet.querySelector('[data-act="copy-link"]').onclick = () => {
      FN.closeModal();
      FN.copyLink(linkUrl);
    };

    FN.openModal();
  }

  // Push Offline library & download queue management screen
  FN.pushOfflineLibraryScreen = function (tab = S.nav.activeTab) {
    let draw = null;
    FN.pushTabScreen(tab, {
      id: 'offline-library',
      onRefresh: () => draw?.(),
      render(screenEl) {
        const theme = FN.getCoverTheme('Offline');
        draw = () => {
          if (!screenEl.isConnected) return;
          const prevScroll = screenEl.querySelector('.scroll-area')?.scrollTop || 0;
          const entries = FN.offlineLibraryEntries();
          const summary = FN.offlineLibrarySummary();
          screenEl.innerHTML =
            `<header class="top-bar spotify-float" style="--sticky-bar-bg:#172e25">` +
              `<button class="icon-btn" id="offlineBack" aria-label="Back">${ICONS.back}</button>` +
              `<div class="spotify-bar-title">Offline</div>` +
            `</header>` +
            `<div class="scroll-area">` +
              `<div class="collection-hero" style="--hero-bg:${theme.hero}">` +
                `<div class="hero-art-wrap"><div class="hero-icon-cover offline">${ICONS.download}</div></div>` +
                `<div class="collection-hero-info">` +
                  `<div class="collection-kicker">Library</div>` +
                  `<h1>Offline</h1><p class="collection-meta-line">${FN.esc(summary.sub)}</p>` +
                `</div>` +
              `</div>` +
              `<div class="section-head tight"><h2>Collections (${entries.length.toLocaleString()})</h2></div>` +
              `<div class="media-list" id="offlineList"></div>` +
            `</div>`;
          screenEl.querySelector('#offlineBack').onclick = () => FN.popTabScreen(tab);
          const sc = screenEl.querySelector('.scroll-area');
          FN.bindSpotifyScrollHeader(sc, screenEl.querySelector('.spotify-float'), screenEl.querySelector('.hero-art-wrap'));
          const list = screenEl.querySelector('#offlineList');
          if (!entries.length) {
            list.innerHTML = `<div class="empty-state"><h3>No offline collections</h3><p>Save a collection from its details page to listen offline.</p></div>`;
          }
          for (const entry of entries) {
            const { done, total } = FN.offlineCollectionProgress(entry);
            const status = entry.status === 'offline' ? 'Offline' : entry.status === 'downloading' ? 'Downloading' : entry.status === 'failed' ? 'Needs retry' : 'Queued';
            const row = document.createElement('div');
            row.className = 'media-row';
            row.innerHTML =
              `<button class="offline-collection-open" style="display:flex;align-items:center;gap:12px;flex:1;min-width:0;background:none;border:0;text-align:left;padding:0">` +
                `<div class="artwork media-thumb" style="${FN.coverStyleAttr(entry.title)}">${FN.coverInnerHtml(entry.title)}</div>` +
                `<div class="media-info"><h4 class="media-title clamp-2">${FN.esc(entry.title)}</h4>` +
                  `<div class="media-sub"><span class="badge${status === 'Offline' ? ' green' : ''}">${status}</span>` +
                    (status === 'Downloading' && total ? `<span>${Math.round(done / total * 100)}%</span>` : '') +
                  `</div>` +
                `</div>` +
              `</button>` +
              (entry.status === 'failed' ? `<button class="btn secondary sm offline-queue-retry">Retry</button>` : '') +
              (status !== 'Offline' ? `<button class="icon-btn offline-queue-remove" aria-label="Remove from queue" title="Remove from queue">${ICONS.close}</button>` : '');
            row.querySelector('.offline-collection-open').onclick = () => FN.pushCollectionScreen(entry.key, tab);
            row.querySelector('.offline-queue-retry')?.addEventListener('click', async () => {
              if (S.offlineCollections.get(entry.key) !== entry || entry.status !== 'failed') return;
              entry.status = 'queued';
              await db.offline_collections.put(entry);
              FN.notifyBatchListeners('queue');
              FN.startOfflineWorker();
            });
            row.querySelector('.offline-queue-remove')?.addEventListener('click', () => {
              FN.openConfirmModal({
                title: 'Remove from offline queue?',
                body: `Stop saving “${entry.title}” for offline listening?`,
                confirmLabel: 'Remove', danger: true,
                onConfirm: () => FN.removeOfflineQueueEntry(entry.key),
              });
            });
            list.appendChild(row);
          }
          sc.scrollTop = prevScroll;
        };
        draw();
      },
    });
  };

  // Push Discourse Series detail screen
  FN.pushSeriesDetailScreen = function (seriesName, tab = S.nav.activeTab) {
    const theme = FN.getCoverTheme(seriesName);
    const linkUrl = FN.buildSeriesUrl(seriesName);
    const screenSpec = {
      id: `series-${seriesName}`,
      urlQuery: `series=${encodeURIComponent(seriesName)}`,
      render(screenEl) {
        let seriesFilter = 'all';
        const draw = () => {
          if (!screenEl.isConnected) return;
          const docs = FN.getSortedDocsInSeries(seriesName);
          const seriesRec = S.seriesList.find(sr => sr.title === seriesName) || null;
          const expectedTalks = seriesRec?.expectedTalks || docs.length;
          const totalSlots = Math.max(expectedTalks, docs.length);
          const seriesMetaLine = !docs.length
            ? (expectedTalks > 0 ? `${expectedTalks} discourse${expectedTalks === 1 ? '' : 's'} · Not available yet` : 'Not available yet')
            : (totalSlots > docs.length ? `${docs.length} of ${totalSlots} discourses available` : `${docs.length} discourse${docs.length === 1 ? '' : 's'}`);

          // Place available discourses into positional episode slots, reserving gaps for unavailable ones
          const slots = new Array(totalSlots).fill(null);
          const unplaced = [];
          for (const d of docs) {
            if (Number.isInteger(d.e) && d.e >= 1 && d.e <= totalSlots && !slots[d.e - 1]) slots[d.e - 1] = d;
            else unplaced.push(d);
          }
          let cursor = 0;
          for (const d of unplaced) {
            while (cursor < totalSlots && slots[cursor]) cursor++;
            if (cursor < totalSlots) slots[cursor++] = d;
          }

          let totalClips = 0, completedClips = 0, slotFractionSum = 0;
          const slugSet = new Set(docs.map(d => d.k));
          const docStats = new Map();
          for (const d of docs) {
            let done = 0, off = 0;
            totalClips += d.clipCount;
            for (let i = 0; i < d.clipCount; i++) {
              const cid = FN.makeClipId(d.k, i, i);
              if (S.completedClipIds.has(cid)) { done++; completedClips++; }
              if (S.cachedAudioMeta.has(cid)) off++;
            }
            const frac = d.clipCount ? done / d.clipCount : 0;
            docStats.set(d.k, { done, off, frac });
            slotFractionSum += frac;
          }
          const pct = totalSlots ? Math.round((slotFractionSum / totalSlots) * 100) : 0;
          const segSlotsHtml = slots.map(doc => {
            if (!doc) return `<div class="seg-slot unavailable"></div>`;
            const w = ((docStats.get(doc.k)?.frac || 0) * 100).toFixed(1);
            return `<div class="seg-slot"><div class="seg-slot-fill" style="width:${w}%"></div></div>`;
          }).join('');

          let resumeSlug = docs.find(d => d.a !== false)?.k || docs[0]?.k || null, foundHist = false;
          for (let i = S.historyEvents.length - 1; i >= 0; i--) {
            const ev = S.historyEvents[i];
            if (ev.event !== 'unmarked' && slugSet.has(ev.slug) && ev.collectionKey === `discourse:${ev.slug}`) {
              resumeSlug = ev.slug; foundHist = true; break;
            }
          }
          if (!foundHist) {
            for (const d of docs) {
              if (d.a === false) continue;
              if ((docStats.get(d.k)?.done || 0) < d.clipCount) { resumeSlug = d.k; break; }
            }
          }

          const hasUnavailable = totalSlots > docs.length;
          const prevScroll = screenEl.querySelector('.scroll-area')?.scrollTop || 0;
          screenEl.innerHTML =
            `<header class="top-bar spotify-float" id="seriesFloatBar" style="--sticky-bar-bg:${theme.sticky}">` +
              `<button class="icon-btn" id="seriesBack" aria-label="Back">${ICONS.back}</button>` +
              `<div class="spotify-bar-title">${FN.esc(seriesName)}</div>` +
              `<button class="icon-btn" id="seriesTopMore" aria-label="Series options">${ICONS.more}</button>` +
            `</header>` +
            `<div class="scroll-area" id="seriesScroll">` +
              `<div class="collection-hero" style="--hero-bg:${theme.hero}">` +
                `<div class="hero-art-wrap" id="seriesArtWrap"><div class="artwork" style="${FN.coverStyleAttr(seriesName)}">${FN.coverInnerHtml(seriesName, 'Series')}</div></div>` +
                `<div class="collection-hero-info">` +
                  `<div class="collection-kicker">Discourse Series</div>` +
                  `<h1>${FN.esc(seriesName)}</h1>` +
                  `<p class="collection-meta-line">${FN.esc(seriesMetaLine)}</p>` +
                  (totalSlots > 0 ? (
                    `<div class="collection-progress-row">` +
                      `<div class="segmented-progress-track series-seg">${segSlotsHtml}</div>` +
                      `<span class="collection-progress-pct ${pct === 0 ? 'dim' : ''}">${pct}%</span>` +
                    `</div>`
                  ) : '') +
                  `<div class="spotify-action-bar">` +
                    `<div class="spotify-action-left">` +
                      `<button class="circle-action-btn" id="seriesCopyLinkBtn" title="Copy link" aria-label="Copy link">${ICONS.link}</button>` +
                    `</div>` +
                    `<button class="spotify-play-fab" id="seriesPlayBtn" aria-label="Play series" ${resumeSlug ? '' : 'disabled'}>${ICONS.play}</button>` +
                  `</div>` +
                `</div>` +
              `</div>` +
              `<div class="section-head tight"><h2>Discourses (${seriesFilter === 'available' ? docs.length : totalSlots})</h2></div>` +
              (hasUnavailable ? (
                `<div class="pill-row" id="seriesFilterRow">` +
                  `<button class="pill ${seriesFilter === 'all' ? 'active' : ''}" data-sf="all">All (${totalSlots})</button>` +
                  `<button class="pill ${seriesFilter === 'available' ? 'active' : ''}" data-sf="available">Available (${docs.length})</button>` +
                `</div>`
              ) : '') +
              `<div class="media-list" id="seriesList"></div>` +
            `</div>`;

          const sc = screenEl.querySelector('#seriesScroll');
          const floatBar = screenEl.querySelector('#seriesFloatBar');
          const artWrap = screenEl.querySelector('#seriesArtWrap');
          const syncHeader = FN.bindSpotifyScrollHeader(sc, floatBar, artWrap);

          screenEl.querySelector('#seriesBack').onclick = () => FN.popTabScreen(tab);
          screenEl.querySelector('#seriesCopyLinkBtn').onclick = () => FN.copyLink(linkUrl);
          screenEl.querySelector('#seriesTopMore').onclick = () => openSeriesOverflowSheet(seriesName, docs, { totalClips, completedClips, onUpdate: draw });
          screenEl.querySelector('#seriesPlayBtn').onclick = () => { if (resumeSlug) FN.openInExpandedPlayer(`discourse:${resumeSlug}`, { expand: true, autoPlay: true }); };
          screenEl.querySelectorAll('[data-sf]').forEach(btn => {
            btn.onclick = () => { seriesFilter = btn.dataset.sf; draw(); };
          });

          const list = screenEl.querySelector('#seriesList');
          if (!totalSlots || (seriesFilter === 'available' && !docs.length)) {
            list.innerHTML = `<div class="empty-state"><h3>Not available yet</h3><p>This Osho series is recognized in the catalog, but its synced audio and transcripts haven’t been added yet.</p></div>`;
          } else {
            for (let si = 0; si < slots.length; si++) {
              const doc = slots[si];
              if (!doc) {
                if (seriesFilter === 'available') continue;
                const ep = si + 1;
                const row = document.createElement('button');
                row.className = 'media-row unavailable-row';
                row.innerHTML =
                  `<div class="artwork media-thumb unavailable-thumb"><span>#${ep}</span></div>` +
                  `<div class="media-info">` +
                    `<h4 class="media-title clamp-2">${FN.esc(`${seriesName} #${ep}`)}</h4>` +
                    `<div class="media-sub"><span>Unavailable for now</span></div>` +
                  `</div>`;
                row.onclick = () => {
                  modalSheet.innerHTML =
                    `<div class="modal-handle"></div>` +
                    `<h3>Unavailable for now</h3>` +
                    `<p>Discourse #${ep} of “${FN.esc(seriesName)}” is not available in the catalog yet.</p>` +
                    `<div class="modal-actions"><button class="btn primary" id="unavailOk">OK</button></div>`;
                  modalSheet.querySelector('#unavailOk').onclick = FN.closeModal;
                  FN.openModal();
                };
                list.appendChild(row);
                continue;
              }
              const st = docStats.get(doc.k) || { done: 0, off: 0, frac: 0 };
              const dPct = Math.round(st.frac * 100);
              const isActive = S.activeCollection?.key === `discourse:${doc.k}`;
              const lName = FN.langLabel(doc.l) || `Discourse ${si + 1}`;
              const row = document.createElement('button');
              row.className = 'media-row';
              row.innerHTML =
                `<div class="artwork media-thumb" style="${FN.coverStyleAttr(doc.t)}">${FN.coverInnerHtml(doc.t)}</div>` +
                `<div class="media-info">` +
                  `<h4 class="media-title clamp-2 ${isActive ? 'playing' : ''}">${FN.esc(doc.t)}</h4>` +
                  `<div class="media-sub">` +
                    `<span>${FN.esc(lName)}</span>` +
                    (st.off > 0 && st.off >= doc.clipCount ? `<span class="badge">Offline</span>` : '') +
                    (dPct > 0 ? `<span class="badge green">${dPct === 100 ? 'Done' : `${dPct}%`}</span>` : '') +
                    (!doc.a ? `<span class="badge">Text</span>` : '') +
                  `</div>` +
                `</div>`;
              row.onclick = () => FN.pushCollectionScreen(`discourse:${doc.k}`, tab);
              list.appendChild(row);
            }
          }
          if (prevScroll > 0) { sc.scrollTop = prevScroll; syncHeader(); }
        };
        this.onRefresh = draw;
        draw();
      },
    };
    FN.pushTabScreen(tab, screenSpec);
  };

  /* ===========================================================================
     4. 3-TAB ROOT RENDERERS (HOME, EXPLORE/SEARCH, YOU + SUB-SCREENS)
     =========================================================================== */
  function pushHomeContinueListScreen() {
    FN.pushTabScreen('home', {
      id: 'home-continue-all',
      render(screenEl) {
        const draw = async () => {
          if (!screenEl.isConnected) return;
          const queryCacheRows = await db.query_cache.toArray();
          if (!screenEl.isConnected) return;
          const queryCountMap = new Map(queryCacheRows.map(r => [r.query, r.clipIds || []]));
          const items = FN.computeContinueListening(queryCountMap, 50);

          screenEl.innerHTML =
            `<header class="top-bar compact">` +
              `<button class="icon-btn" id="contBack" aria-label="Back">${ICONS.back}</button>` +
              `<div class="nav-bar-title"><strong>Continue Listening</strong><span>Pinned &amp; recent</span></div>` +
            `</header>` +
            `<div class="scroll-area"><div class="media-list" id="contListHost" style="padding-top:8px;"></div></div>`;
          screenEl.querySelector('#contBack').onclick = () => FN.popTabScreen('home');

          const host = screenEl.querySelector('#contListHost');
          if (!items.length) {
            host.innerHTML = `<div class="empty-state"><h3>Nothing in progress</h3><p>Collections and series you listen to or pin will appear here.</p></div>`;
            return;
          }
          for (const item of items) {
            const isPlaying = item.type === 'series'
              ? (S.activeCollection?.kind === 'discourse' && S.activeCollection.series === item.seriesName)
              : (S.activeCollection?.key === item.collectionKey);
            const row = document.createElement('button');
            row.className = 'media-row';
            row.innerHTML =
              `<div class="artwork media-thumb" style="${FN.coverStyleAttr(item.title)}">${FN.coverInnerHtml(item.title)}</div>` +
              `<div class="media-info">` +
                `<h4 class="media-title ${isPlaying ? 'playing' : ''}">${FN.esc(item.title)}</h4>` +
                `<div class="media-sub">${item.pinned ? `<span class="pin-ic">${ICONS.pinFill}</span>` : ''}${item.offline ? `<span class="status-badge offline continue-offline-badge" role="img" aria-label="Available offline" title="Available offline">${ICONS.badgeOffline}</span>` : ''}<span>${FN.esc(item.subtitle)}</span></div>` +
                (item.pct ? `<div class="media-prog"><span style="width:${item.pct}%"></span></div>` : '') +
              `</div>`;
            row.onclick = () => {
              if (item.type === 'series') FN.pushSeriesDetailScreen(item.seriesName, 'home');
              else FN.pushCollectionScreen(item.collectionKey, 'home');
            };
            host.appendChild(row);
          }
        };
        this.onRefresh = draw;
        draw();
      },
    });
  }

  function pushHomeCuratedListScreen(shelf = null) {
    const heading = DISCOVERY_SHELVES[shelf] || { title: 'Curated Collections', sub: 'Essential themes' };
    FN.pushTabScreen('home', {
      id: `home-curated-${shelf || 'all'}`,
      render(screenEl) {
        screenEl.innerHTML =
          `<header class="top-bar compact">` +
            `<button class="icon-btn" id="curBack" aria-label="Back">${ICONS.back}</button>` +
            `<div class="nav-bar-title"><strong>${FN.esc(heading.title)}</strong><span>${FN.esc(heading.sub)}</span></div>` +
          `</header>` +
          `<div class="scroll-area"><div class="media-list" id="curListHost" style="padding-top:8px;"></div></div>`;
        screenEl.querySelector('#curBack').onclick = () => FN.popTabScreen('home');

        const host = screenEl.querySelector('#curListHost');
        for (const cur of FN.preferDiscoveryLanguage(CURATED_COLLECTIONS.filter(item => !shelf || item.shelf === shelf))) {
          const isPlaying = S.activeCollection?.key === `curated:${cur.id}`;
          const row = document.createElement('button');
          row.className = 'media-row';
          row.innerHTML =
            `<div class="artwork media-thumb" style="${FN.coverStyleAttr(cur.title)}">${FN.coverInnerHtml(cur.title)}</div>` +
            `<div class="media-info">` +
              `<h4 class="media-title ${isPlaying ? 'playing' : ''}">${FN.esc(cur.title)}</h4>` +
              `<div class="media-sub"><span>${FN.esc(cur.sub)}</span></div>` +
            `</div>`;
          row.onclick = () => FN.pushCollectionScreen(`curated:${cur.id}`, 'home');
          host.appendChild(row);
        }
      },
    });
  }

  // ---- TAB 1: HOME ----
  let homeRenderSeq = 0;

  // Render Home tab shelves (Continue Listening, Your Collections, Discovery, Popular Series)
  FN.renderHomeRoot = async function () {
    S.tabRendered.home = true;
    const seq = ++homeRenderSeq;
    const root = document.getElementById('root-home');

    if (!root.querySelector('#homeScroll')) {
      root.innerHTML =
        `<header class="top-bar"><h1 class="page-title">Home</h1></header>` +
        `<div class="scroll-area" id="homeScroll"></div>`;
    }
    if (!S.metaList.length) return;

    const queryCacheRows = await db.query_cache.toArray();
    if (seq !== homeRenderSeq) return;

    const body = root.querySelector('#homeScroll');
    if (!body || !body.isConnected) return;

    const prevScrollTop = body.scrollTop;
    const prevRailLefts = [...body.querySelectorAll('.card-rail')].map(r => r.scrollLeft);

    const queryCountMap = new Map(queryCacheRows.map(r => [r.query, r.clipIds || []]));
    const frag = document.createDocumentFragment();
    let hasTopSection = false;

    // 0. High-intent PWA Install Banner (after >=1 clip listened, dismissible)
    if (!FN.isPwaInstalled() && !S.prefs.pwaBannerDismissed && S.completedClipIds.size > 0) {
      const banner = document.createElement('div');
      banner.className = 'home-pwa-banner';
      banner.innerHTML =
        `<div class="home-pwa-icon" aria-hidden="true">` +
          `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="22" fill="#1DB954"/><path d="M26 21v22l17-11z" fill="#000000"/></svg>` +
        `</div>` +
        `<div class="home-pwa-copy">` +
          `<strong>Install App</strong>` +
          `<span>Add to home screen</span>` +
        `</div>` +
        `<div class="home-pwa-actions">` +
          `<button class="btn primary sm home-pwa-install" type="button">Install</button>` +
          `<button class="icon-btn home-pwa-close" type="button" aria-label="Dismiss">${ICONS.close}</button>` +
        `</div>`;
      banner.querySelector('.home-pwa-install').onclick = () => handlePwaInstallClick();
      banner.querySelector('.home-pwa-close').onclick = async () => {
        banner.remove();
        await FN.setPref('pwaBannerDismissed', true);
        FN.showToast('You can install anytime from the You tab');
      };
      frag.appendChild(banner);
    }

    // 1. Continue Listening
    const contItems = FN.computeContinueListening(queryCountMap, 10);
    if (contItems.length) {
      hasTopSection = true;
      const h = document.createElement('div');
      h.className = 'section-head tight';
      h.innerHTML = `<button class="section-head-btn" id="homeContHead"><h2>Continue Listening</h2>${ICONS.chevronRight}</button>`;
      h.querySelector('#homeContHead').onclick = () => pushHomeContinueListScreen();
      frag.appendChild(h);

      const rail = document.createElement('div');
      rail.className = 'card-rail';
      for (const item of contItems) {
        const isPlaying = item.type === 'series'
          ? (S.activeCollection?.kind === 'discourse' && S.activeCollection.series === item.seriesName)
          : (S.activeCollection?.key === item.collectionKey);
        const card = document.createElement('button');
        card.className = 'shelf-card';
        card.innerHTML =
          `<div class="artwork" style="${FN.coverStyleAttr(item.title)}">${FN.coverInnerHtml(item.title, item.kicker)}</div>` +
          `<span class="shelf-card-title ${isPlaying ? 'playing' : ''}">${FN.esc(item.title)}</span>` +
          `<span class="shelf-card-meta">${item.pinned ? `<span class="pin-ic">${ICONS.pinFill}</span>` : ''}${item.offline ? `<span class="status-badge offline continue-offline-badge" role="img" aria-label="Available offline" title="Available offline">${ICONS.badgeOffline}</span>` : ''}<span>${FN.esc(item.subtitle)}</span></span>` +
          (item.pct ? `<div class="shelf-card-prog"><span style="width:${item.pct}%"></span></div>` : '');
        card.onclick = () => {
          if (item.type === 'series') FN.pushSeriesDetailScreen(item.seriesName, 'home');
          else FN.pushCollectionScreen(item.collectionKey, 'home');
        };
        rail.appendChild(card);
      }
      frag.appendChild(rail);
    }

    // 2. User-created Topic Collections
    const customCols = [...S.userCollections.values()]
      .filter(c => c.id !== 'liked')
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

    if (customCols.length) {
      const yh = document.createElement('div');
      yh.className = hasTopSection ? 'section-head' : 'section-head tight';
      yh.innerHTML = `<h2>Your Collections</h2>`;
      frag.appendChild(yh);
      hasTopSection = true;

      const yourList = document.createElement('div');
      yourList.className = 'media-list';

      for (const col of customCols) {
        const key = `collection:${col.id}`;
        const isPlaying = S.activeCollection?.key === key;
        const pinned = FN.isCollectionPinned(key);
        let total = null, completed = 0, discCount = 0;
        if (col.kind === 'query') {
          const qKey = col.query.toLowerCase();
          const ids = FN.filterClipIdsByLang(queryCountMap.get(qKey));
          discCount = new Set((ids || []).map(id => FN.parseClipId(id)?.slug).filter(Boolean)).size;
          if (ids) { total = ids.length; for (const id of ids) if (S.completedClipIds.has(id)) completed++; }
        } else if (col.kind === 'manual') {
          total = col.clipIds?.length || 0;
          for (const id of (col.clipIds || [])) if (S.completedClipIds.has(id)) completed++;
        }
        const pct = total ? Math.round((completed / total) * 100) : null;
        const sub = col.kind === 'query' && total === 0 && FN.getContentLang() !== 'both'
          ? `Topic · (0 in selected language)`
          : discCount > 0
          ? `Topic · ${discCount.toLocaleString()} discourse${discCount === 1 ? '' : 's'}${pct ? ` · ${pct}%` : ''}`
          : `Topic · “${col.query}”${pct ? ` · ${pct}%` : ''}`;

        const row = document.createElement('button');
        row.className = 'media-row';
        row.innerHTML =
          `<div class="artwork media-thumb" style="${FN.coverStyleAttr(col.title)}">${FN.coverInnerHtml(col.title)}</div>` +
          `<div class="media-info">` +
            `<h4 class="media-title ${isPlaying ? 'playing' : ''}">${FN.esc(col.title)}</h4>` +
            `<div class="media-sub">${pinned ? `<span class="pin-ic">${ICONS.pinFill}</span>` : ''}<span>${FN.esc(sub)}</span></div>` +
            (pct ? `<div class="media-prog"><span style="width:${pct}%"></span></div>` : '') +
          `</div>`;
        row.onclick = () => FN.pushCollectionScreen(key, 'home');
        yourList.appendChild(row);
      }
      frag.appendChild(yourList);
    }

    function appendDiscoveryRail(items) {
      const rail = document.createElement('div');
      rail.className = 'card-rail';
      for (const cur of items) {
        const isPlaying = S.activeCollection?.key === `curated:${cur.id}`;
        const card = document.createElement('button');
        card.className = 'shelf-card';
        card.innerHTML =
          `<div class="artwork" style="${FN.coverStyleAttr(cur.title)}">${FN.coverInnerHtml(cur.title, 'Curated')}</div>` +
          `<span class="shelf-card-title ${isPlaying ? 'playing' : ''}">${FN.esc(cur.title)}</span>` +
          `<span class="shelf-card-meta"><span>${FN.esc(cur.sub)}</span></span>`;
        card.onclick = () => FN.pushCollectionScreen(`curated:${cur.id}`, 'home');
        rail.appendChild(card);
      }
      frag.appendChild(rail);
    }

    // 3. Today's Picks & Curated Discovery Shelves
    const picks = FN.mixedDiscoveryItems(8, `picks:${S.dailyShuffleOffset}`);
    if (picks.length) {
      const head = document.createElement('div');
      head.className = hasTopSection ? 'section-head' : 'section-head tight';
      head.innerHTML = `<h2>Today's Picks</h2><button class="section-link">Shuffle</button>`;
      head.querySelector('button').onclick = () => { S.dailyShuffleOffset++; FN.renderHomeRoot(); };
      frag.appendChild(head);
      appendDiscoveryRail(picks);
      hasTopSection = true;
    }
    for (const [shelf, info] of Object.entries(DISCOVERY_SHELVES)) {
      const items = FN.dailyShuffled(FN.preferDiscoveryLanguage(CURATED_COLLECTIONS.filter(item => item.shelf === shelf)), shelf).slice(0, 12);
      if (!items.length) continue;
      const head = document.createElement('div');
      head.className = 'section-head';
      head.innerHTML = `<button class="section-head-btn"><span><h2>${FN.esc(info.title)}</h2><span class="media-sub">${FN.esc(info.sub)}</span></span>${ICONS.chevronRight}</button>`;
      head.querySelector('button').onclick = () => pushHomeCuratedListScreen(shelf);
      frag.appendChild(head);
      appendDiscoveryRail(items);
    }

    // 4. Popular Series Shelf
    const rankedSeries = FN.getSeriesGroups('all', false).filter(([name, docs]) => {
      if (name === 'Individual Discourses' || !docs.length) return false;
      if (FN.getContentLang() === 'both') return true;
      const counts = new Map();
      for (const doc of docs) if (doc.l) counts.set(doc.l, (counts.get(doc.l) || 0) + 1);
      if (!counts.size) return true;
      const max = Math.max(...counts.values());
      return (counts.get(FN.getContentLang()) || 0) === max;
    });
    const popularSeries = [...rankedSeries.slice(0, 4), ...FN.dailyShuffled(rankedSeries.slice(4), 'popular-series').slice(0, 10)];
    if (popularSeries.length) {
      const popHead = document.createElement('div');
      popHead.className = 'section-head';
      popHead.innerHTML = `<button class="section-head-btn" id="homePopHead"><h2>Popular Series</h2>${ICONS.chevronRight}</button>`;
      popHead.querySelector('#homePopHead').onclick = () => FN.selectTab('explore');
      frag.appendChild(popHead);

      const popRail = document.createElement('div');
      popRail.className = 'card-rail';
      for (const [seriesName, docs] of popularSeries) {
        const isPlaying = S.activeCollection?.kind === 'discourse' && S.activeCollection.series === seriesName;
        const card = document.createElement('button');
        card.className = 'shelf-card';
        card.innerHTML =
          `<div class="artwork" style="${FN.coverStyleAttr(seriesName)}">${FN.coverInnerHtml(seriesName, 'Series')}</div>` +
          `<span class="shelf-card-title ${isPlaying ? 'playing' : ''}">${FN.esc(seriesName)}</span>` +
          `<span class="shelf-card-meta"><span>${docs.length} discourse${docs.length === 1 ? '' : 's'}</span></span>`;
        card.onclick = () => FN.pushSeriesDetailScreen(seriesName, 'home');
        popRail.appendChild(card);
      }
      frag.appendChild(popRail);
    }

    body.replaceChildren(frag);
    body.scrollTop = prevScrollTop;
    const newRails = body.querySelectorAll('.card-rail');
    for (let i = 0; i < Math.min(prevRailLefts.length, newRails.length); i++) {
      newRails[i].scrollLeft = prevRailLefts[i];
    }
  };

  // ---- TAB 2: EXPLORE & INFINITE-PAGINATED SEARCH ----
  let searchDebounceTimer = null;

  async function rememberSearch(q) {
    const clean = (q || '').trim();
    if (!clean) return;
    await FN.setPref('searchHistory', [clean, ...S.prefs.searchHistory.filter(x => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6));
  }

  // Push unified bilingual Search screen onto Explore tab
  FN.pushSearchScreen = function () {
    clearTimeout(searchDebounceTimer);
    S.activeSearchToken++;
    const state = { query: '', searching: false, results: null };
    let linesObserver = null;

    FN.pushTabScreen('explore', {
      id: 'search',
      transition: 'fade',
      onDestroy() {
        S.refreshActiveSearch = null;
        if (linesObserver) { linesObserver.disconnect(); linesObserver = null; }
      },
      render(screenEl) {
        screenEl.innerHTML =
          `<header class="search-top-bar">` +
            `<button class="icon-btn" id="searchBackBtn" aria-label="Back">${ICONS.back}</button>` +
            `<div class="search-input-wrap">` +
              `${ICONS.search}` +
              `<input id="searchInput" type="search" placeholder="Search concepts, talks, or series…" autocomplete="off"/>` +
              `<button class="search-clear" id="searchClear" type="button" aria-label="Clear">${ICONS.close}</button>` +
            `</div>` +
          `</header>` +
          `<div class="scroll-area" id="searchScroll"></div>`;

        screenEl.querySelector('#searchBackBtn').onclick = () => FN.popTabScreen('explore');
        const input = screenEl.querySelector('#searchInput');
        const clearBtn = screenEl.querySelector('#searchClear');
        const body = screenEl.querySelector('#searchScroll');

        let linesRendered = 0;
        let linesAppending = false;
        let activeLinesHost = null;
        let activeLinesSentinel = null;
        let activeClipIds = [];
        let activeQueryStr = '';

        const appendMoreLines = async () => {
          if (linesAppending || !activeLinesHost || !activeLinesHost.isConnected || linesRendered >= activeClipIds.length) return;
          linesAppending = true;
          const thisQuery = activeQueryStr;
          try {
            const nextEnd = Math.min(activeClipIds.length, linesRendered + SEARCH_PAGE_SIZE);
            const slice = activeClipIds.slice(linesRendered, nextEnd);
            const hydrated = await FN.hydrateClipIds(slice, linesRendered);
            if (!activeLinesHost.isConnected || activeQueryStr !== thisQuery) return;
            linesRendered = nextEnd;

            const frag = document.createDocumentFragment();
            for (const clip of hydrated) {
              const row = document.createElement('div');
              row.className = 'clip-list-row search-preview';
              row.innerHTML =
                `<div class="clip-list-copy">` +
                  `<p>${FN.esc(clip.text)}</p>` +
                  `<div class="clip-list-meta"><span>${FN.fmtTime(clip.t)}</span><span class="meta-src">${FN.esc(clip.title)}</span></div>` +
                `</div>`;
              row.onclick = () => {
                rememberSearch(thisQuery);
                input.blur();
                openCollectionClipSheet(clip, { key: `discourse:${clip.slug}`, kind: 'search', title: clip.title }, 'explore');
              };
              frag.appendChild(row);
            }
            activeLinesHost.appendChild(frag);
            if (activeLinesSentinel) {
              activeLinesSentinel.style.display = linesRendered < activeClipIds.length ? 'flex' : 'none';
            }
          } finally {
            linesAppending = false;
          }
        };

        body.addEventListener('scroll', () => {
          if (!linesAppending && activeLinesHost && linesRendered < activeClipIds.length && body.scrollHeight - (body.scrollTop + body.clientHeight) < 480) {
            appendMoreLines();
          }
        }, { passive: true });

        const runQuery = raw => {
          const clean = raw.trim();
          state.query = raw;
          clearBtn.classList.toggle('visible', Boolean(clean));
          clearTimeout(searchDebounceTimer);
          if (!clean) { S.activeSearchToken++; state.searching = false; state.results = null; renderResults(); return; }
          state.searching = true; state.results = null; renderResults();
          searchDebounceTimer = setTimeout(async () => {
            const res = await FN.runFullSearch(clean);
            if (res.aborted || !screenEl.isConnected || state.query.trim() !== clean) return;
            state.searching = false; state.results = res; renderResults();
          }, 180);
        };

        const pickQuery = q => { rememberSearch(q); input.value = q.trim(); runQuery(q.trim()); };

        const renderResults = () => {
          if (linesObserver) { linesObserver.disconnect(); linesObserver = null; }
          activeLinesHost = null;
          activeLinesSentinel = null;
          activeClipIds = [];
          linesRendered = 0;
          linesAppending = false;

          body.replaceChildren();
          const q = state.query.trim();
          activeQueryStr = q;

          if (!q) {
            if (S.prefs.searchHistory.length) {
              const rh = document.createElement('div');
              rh.className = 'section-head tight';
              rh.innerHTML = `<h2>Recent searches</h2><button class="section-link" id="clearSearchHist">Clear</button>`;
              rh.querySelector('#clearSearchHist').onclick = async () => { await FN.setPref('searchHistory', []); renderResults(); };
              body.appendChild(rh);

              const list = document.createElement('div');
              list.className = 'search-history-list';
              for (const hq of S.prefs.searchHistory) {
                const row = document.createElement('div');
                row.className = 'search-history-row';
                row.innerHTML = `<button class="search-history-btn">${ICONS.speed}<span>${FN.esc(hq)}</span></button><button class="icon-btn" aria-label="Remove">${ICONS.close}</button>`;
                row.querySelector('.search-history-btn').onclick = () => pickQuery(hq);
                row.querySelector('.icon-btn').onclick = async () => { await FN.setPref('searchHistory', S.prefs.searchHistory.filter(x => x !== hq)); renderResults(); };
                list.appendChild(row);
              }
              body.appendChild(list);
            }

            const recHead = document.createElement('div');
            recHead.className = 'section-head';
            recHead.innerHTML = `<h2>Try searching</h2>`;
            body.appendChild(recHead);
            const recs = document.createElement('div');
            recs.className = 'search-recommendations';
            for (const topic of FN.getRecommendedTopics()) {
              const chip = document.createElement('button');
              chip.className = 'pill'; chip.textContent = topic.query;
              chip.onclick = () => pickQuery(topic.query);
              recs.appendChild(chip);
            }
            const surpriseItems = FN.preferDiscoveryLanguage(CURATED_COLLECTIONS);
            if (surpriseItems.length) {
              const surprise = document.createElement('button');
              surprise.className = 'pill active';
              surprise.textContent = 'Surprise me';
              surprise.onclick = () => {
                const item = surpriseItems[Math.floor(Math.random() * surpriseItems.length)];
                input.blur();
                FN.pushCollectionScreen('curated:' + item.id, 'explore');
              };
              recs.appendChild(surprise);
            }
            body.appendChild(recs);
            return;
          }

          if (state.searching || !state.results) {
            body.innerHTML = `<div class="empty-state"><p>Searching ${S.metaList.length.toLocaleString()} discourses…</p></div>`;
            return;
          }

          const res = state.results;

          if (res.series.length) {
            const h = document.createElement('div'); h.className = 'section-head tight'; h.innerHTML = `<h2>Series</h2>`; body.appendChild(h);
            const list = document.createElement('div'); list.className = 'media-list';
            for (const s of res.series) {
              const row = document.createElement('button'); row.className = 'media-row';
              row.innerHTML = `<div class="artwork media-thumb" style="${FN.coverStyleAttr(s.name)}">${FN.coverInnerHtml(s.name)}</div><div class="media-info"><h4 class="media-title">${FN.esc(s.name)}</h4><div class="media-sub"><span>Series · ${s.count ? `${s.count} discourse${s.count === 1 ? '' : 's'}` : 'Not available yet'}</span></div></div>`;
              row.onclick = () => { rememberSearch(q); input.blur(); FN.pushSeriesDetailScreen(s.name, 'explore'); };
              list.appendChild(row);
            }
            body.appendChild(list);
          }

          if (res.discourses.length) {
            const h = document.createElement('div'); h.className = res.series.length ? 'section-head' : 'section-head tight'; h.innerHTML = `<h2>Discourses</h2>`; body.appendChild(h);
            const list = document.createElement('div'); list.className = 'media-list';
            for (const doc of res.discourses) {
              const lName = FN.langLabel(doc.l);
              const subText = [doc.s || 'Discourse', lName].filter(Boolean).join(' · ');
              const row = document.createElement('button'); row.className = 'media-row';
              row.innerHTML = `<div class="artwork media-thumb" style="${FN.coverStyleAttr(doc.t)}">${FN.coverInnerHtml(doc.t)}</div><div class="media-info"><h4 class="media-title">${FN.esc(doc.t)}</h4><div class="media-sub"><span>${FN.esc(subText)}</span></div></div>`;
              row.onclick = () => { rememberSearch(q); input.blur(); FN.pushCollectionScreen(`discourse:${doc.k}`, 'explore'); };
              list.appendChild(row);
            }
            body.appendChild(list);
          }

          if (res.clipIds.length) {
            const h = document.createElement('div');
            h.className = (res.series.length || res.discourses.length) ? 'section-head' : 'section-head tight';
            h.innerHTML = `<h2>Matching Passages</h2>`;
            body.appendChild(h);

            const existingId = `q:${q.toLowerCase()}`, exists = S.userCollections.has(existingId);
            const summary = document.createElement('div');
            summary.className = 'search-summary';
            summary.innerHTML =
              `<div class="search-summary-text">` +
                `<strong>${res.clipIds.length.toLocaleString()} match${res.clipIds.length === 1 ? '' : 'es'}</strong>` +
                `<span>Across ${res.discourseCount.toLocaleString()} discourse${res.discourseCount === 1 ? '' : 's'}</span>` +
              `</div>` +
              `<button class="btn primary sm" id="searchCreateCol">${exists ? ICONS.arrowRight : ICONS.plus}<span>${exists ? 'Open Collection' : 'Save & Open'}</span></button>`;
            summary.querySelector('#searchCreateCol').onclick = () => {
              rememberSearch(q);
              input.blur();
              if (!exists && res.clipIds.length > LARGE_COLLECTION_CONFIRM_THRESHOLD) {
                FN.openConfirmModal({
                  title: 'Create large collection?',
                  body: `“${q}” matches ${res.clipIds.length.toLocaleString()} passages across ${res.discourseCount.toLocaleString()} discourses. Do you still want to create this collection?`,
                  confirmLabel: 'Create Collection',
                  onConfirm: () => createOrOpenQueryCollection(q, 'explore'),
                });
              } else {
                createOrOpenQueryCollection(q, 'explore');
              }
            };
            body.appendChild(summary);

            activeClipIds = res.clipIds;
            activeLinesHost = document.createElement('div');
            activeLinesSentinel = document.createElement('div');
            activeLinesSentinel.className = 'scroll-sentinel';
            body.appendChild(activeLinesHost);
            body.appendChild(activeLinesSentinel);

            appendMoreLines();

            if (typeof IntersectionObserver !== 'undefined') {
              linesObserver = new IntersectionObserver(entries => {
                if (entries.some(e => e.isIntersecting)) appendMoreLines();
              }, { root: body, rootMargin: '420px' });
              linesObserver.observe(activeLinesSentinel);
            }
          }

          if (!res.series.length && !res.discourses.length && !res.clipIds.length) {
            body.innerHTML = res.filteredOut
              ? `<div class="empty-state"><p>Matches exist in the other content language.</p><button class="pill active" id="searchBothLang">Show both languages</button></div>`
              : `<div class="empty-state"><h3>No matches for “${FN.esc(q)}”</h3><p>Try another Hindi or English word, or browse the original discourse series.</p></div>`;
            body.querySelector('#searchBothLang')?.addEventListener('click', async () => {
              await FN.setPref('contentLang', 'both');
              FN.showToast('Content language: Both');
              refreshContentLanguageViews();
            });
          }
        };

        input.addEventListener('input', () => runQuery(input.value));
        S.refreshActiveSearch = () => { if (screenEl.isConnected) runQuery(input.value); };
        clearBtn.onclick = () => { input.value = ''; runQuery(''); input.focus(); };
        renderResults();
        setTimeout(() => input.focus(), 100);
      },
    });
  };

  // Render Explore tab (search trigger + filterable Discourse Series list)
  FN.renderExploreRoot = function () {
    S.tabRendered.explore = true;
    const root = document.getElementById('root-explore');
    if (!root.querySelector('#exploreSearchTrigger')) {
      root.innerHTML =
        `<header class="top-bar"><h1 class="page-title">Explore</h1></header>` +
        `<div class="search-shell"><button class="search-field" id="exploreSearchTrigger" type="button">${ICONS.search}<span class="search-placeholder">Search concepts, talks, or series…</span></button></div>` +
        `<div class="scroll-area" id="exploreScroll"></div>`;
      root.querySelector('#exploreSearchTrigger').onclick = () => FN.pushSearchScreen();
    }

    const body = root.querySelector('#exploreScroll');
    const prevScroll = body.scrollTop;
    if (!S.metaList.length) return;

    const frag = document.createDocumentFragment();
    const groups = FN.getSeriesGroups(S.exploreLang);
    const head = document.createElement('div');
    head.className = 'section-head tight';
    head.innerHTML = `<h2>Discourse Series (${groups.length})</h2>`;
    frag.appendChild(head);

    const pills = document.createElement('div');
    pills.className = 'pill-row';
    for (const [val, label] of [['all', 'All'], ['hi', 'Hindi'], ['en', 'English']]) {
      const p = document.createElement('button');
      p.className = `pill ${S.exploreLang === val ? 'active' : ''}`;
      p.textContent = label;
      p.onclick = () => { S.exploreLang = val; body.scrollTop = 0; FN.renderExploreRoot(); };
      pills.appendChild(p);
    }
    frag.appendChild(pills);

    const list = document.createElement('div');
    list.className = 'media-list';
    for (const [seriesName, docs] of groups) {
      const row = document.createElement('button');
      row.className = 'media-row';
      row.innerHTML =
        `<div class="artwork media-thumb" style="${FN.coverStyleAttr(seriesName)}">${FN.coverInnerHtml(seriesName)}</div>` +
        `<div class="media-info">` +
          `<h4 class="media-title">${FN.esc(seriesName)}</h4>` +
          `<div class="media-sub"><span>${docs.length ? `${docs.length} discourse${docs.length === 1 ? '' : 's'}` : 'Not available yet'}</span></div>` +
        `</div>`;
      row.onclick = () => FN.pushSeriesDetailScreen(seriesName, 'explore');
      list.appendChild(row);
    }
    frag.appendChild(list);

    body.replaceChildren(frag);
    body.scrollTop = prevScroll;
  };

  // ---- TAB 3: YOU + MANAGE DATA + ABOUT/FAQS + FILE-ONLY DEBUG TOOLS ----
  function pushManageDataScreen() {
    FN.pushTabScreen('you', {
      id: 'manage-data',
      render(screenEl) {
        screenEl.innerHTML =
          `<header class="top-bar compact">` +
            `<button class="icon-btn" id="mdBack" aria-label="Back">${ICONS.back}</button>` +
            `<div class="nav-bar-title"><strong>Manage Data</strong><span>Backup &amp; restore</span></div>` +
          `</header>` +
          `<div class="scroll-area">` +
            `<div class="section-head"><h2>Backup &amp; Restore</h2></div>` +
            `<div class="flat-settings">` +
              `<button class="setting-row" id="mdExportBtn"><div class="setting-row-left">${ICONS.backup}<div><strong>Export User Data</strong><small>Save collections, history &amp; preferences as JSON</small></div></div>${ICONS.chevronRight}</button>` +
              `<button class="setting-row" id="mdImportBtn"><div class="setting-row-left">${ICONS.upload}<div><strong>Import User Data</strong><small>Restore from a saved JSON backup</small></div></div>${ICONS.chevronRight}</button>` +
            `</div>` +
          `</div>`;
        screenEl.querySelector('#mdBack').onclick = () => FN.popTabScreen('you');
        screenEl.querySelector('#mdExportBtn').onclick = () => FN.exportUserBackupJson();
        screenEl.querySelector('#mdImportBtn').onclick = () => document.getElementById('backupFileInput').click();
      },
    });
  }

  function isIosDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function openPwaInstallHelpModal() {
    const ios = isIosDevice();
    modalSheet.innerHTML =
      `<div class="modal-handle"></div>` +
      `<h3>Install Rajneeshpuram</h3>` +
      `<p>${ios
        ? 'Safari doesn’t support one-tap install prompts. Add the app to your home screen in two steps:'
        : 'Automatic install isn’t available in this browser right now. You can still install manually:'}</p>` +
      `<ol class="pwa-steps">` +
        (ios
          ? `<li>Tap the <strong>Share</strong> button in Safari’s toolbar.</li><li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>`
          : `<li>Open your browser menu (<strong>⋮</strong> or the address bar install icon).</li><li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>`) +
      `</ol>` +
      `<div class="modal-actions"><button class="btn primary" id="pwaHelpDone">Got it</button></div>`;
    modalSheet.querySelector('#pwaHelpDone').onclick = FN.closeModal;
    FN.openModal();
  }

  async function handlePwaInstallClick() {
    if (IS_FILE_BUILD) {
      FN.showToast('Install isn’t supported in local file:// mode');
      return;
    }
    if (FN.isPwaInstalled()) {
      FN.showToast('App is already installed');
      return;
    }
    if (S.deferredInstallPrompt) {
      const promptEvent = S.deferredInstallPrompt;
      S.deferredInstallPrompt = null;
      try {
        await promptEvent.prompt();
        const res = await promptEvent.userChoice;
        if (res?.outcome === 'accepted') {
          S.pwaInstalled = true;
          FN.showToast('App installed');
        }
      } catch {
        FN.showToast('Could not open install prompt');
      }
      if (S.tabRendered.home) FN.renderHomeRoot();
      if (S.tabRendered.you) FN.renderYouRoot();
      return;
    }
    openPwaInstallHelpModal();
  }

  function pushAboutScreen() {
    FN.pushTabScreen('you', {
      id: 'about-screen',
      render(screenEl) {
        const buildId = window.__BUILD_ID__ || '';
        screenEl.innerHTML =
          `<header class="top-bar compact">` +
            `<button class="icon-btn" id="aboutBack" aria-label="Back">${ICONS.back}</button>` +
            `<div class="nav-bar-title"><strong>About</strong><span>Player &amp; FAQs</span></div>` +
          `</header>` +
          `<div class="scroll-area">` +
            `<div class="about-intro">` +
              `<h2>Osho Audio Player</h2>` +
              (buildId ? `<div class="about-build">Build ${FN.esc(buildId)}</div>` : '') +
              `<p>An offline-first audio player for Osho’s Hindi and English discourses with synchronized paragraph transcripts, instant bilingual search, and private local progress tracking—with zero accounts or tracking.</p>` +
            `</div>` +
            `<div class="section-head"><h2>Frequently Asked Questions</h2></div>` +
            `<div class="faq-list" id="aboutFaqList">` +
              ABOUT_FAQS.map((f, idx) =>
                `<div class="faq-item${idx === 0 ? ' open' : ''}">` +
                  `<button class="faq-q" type="button"><span>${FN.esc(f.q)}</span>${ICONS.chevronRight}</button>` +
                  `<div class="faq-a">${FN.esc(f.a)}</div>` +
                `</div>`
              ).join('') +
            `</div>` +
          `</div>`;
        screenEl.querySelector('#aboutBack').onclick = () => FN.popTabScreen('you');
        screenEl.querySelectorAll('.faq-q').forEach(btn => {
          btn.onclick = () => btn.closest('.faq-item').classList.toggle('open');
        });
      },
    });
  }

  function pushDebugToolsScreen() {
    FN.pushTabScreen('you', {
      id: 'debug-tools',
      render(screenEl) {
        screenEl.innerHTML =
          `<header class="top-bar compact"><button class="icon-btn" id="dbgBack" aria-label="Back">${ICONS.back}</button><div class="nav-bar-title"><strong>Debug Tools</strong><span>Local file mode</span></div></header>` +
          `<div class="scroll-area">` +
            `<div class="section-head"><h2>Developer</h2></div>` +
            `<div class="flat-settings">` +
              `<button class="setting-row" id="dbgLoadCorpus"><div class="setting-row-left">${ICONS.upload}<div><strong>Upload Catalog Archive</strong><small>${FN.esc(S.prefs.catalogUrl || DEFAULT_CATALOG_URL)}</small></div></div>${ICONS.chevronRight}</button>` +
              `<button class="setting-row" id="dbgResetAll"><div class="setting-row-left">${ICONS.reset}<div><strong>Reset Everything</strong><small>Wipe local database and reload</small></div></div></button>` +
            `</div>` +
          `</div>`;
        screenEl.querySelector('#dbgBack').onclick = () => FN.popTabScreen('you');
        screenEl.querySelector('#dbgLoadCorpus').onclick = () => document.getElementById('corpusFileInput').click();
        screenEl.querySelector('#dbgResetAll').onclick = () => {
          FN.openConfirmModal({
            title: 'Reset everything?',
            body: 'Deletes all local data in OshoAppDB and reloads the app.',
            confirmLabel: 'Reset',
            danger: true,
            onConfirm: async () => { FN.stopPlayback(); await db.delete(); location.reload(); },
          });
        };
      },
    });
  }

  // Render You tab (stats strip, Library rows, Playback settings, Data/About/PWA install)
  FN.renderYouRoot = function () {
    S.tabRendered.you = true;
    const root = document.getElementById('root-you');
    if (!root.querySelector('#youScroll')) {
      root.innerHTML =
        `<header class="top-bar"><h1 class="page-title">You</h1></header>` +
        `<div class="scroll-area" id="youScroll"></div>`;
    }

    const body = root.querySelector('#youScroll');
    const prevScroll = body.scrollTop;

    const sleepLabel = FN.getSleepTimerLabel();
    const isStandalone = FN.isPwaInstalled();
    const recentCount = FN.getRecentClipIds(50).length;
    const offlineSummary = FN.offlineLibrarySummary();
    const totalCatalogSec = S.metaList.reduce((acc, m) => acc + ((m.d || 0) / 10), 0);
    const totalCatalogHours = Math.round(totalCatalogSec / 3600);

    const libraryRows = [
      { key: 'collection:liked', cls: 'liked', title: 'Liked', sub: 'Saved passages', count: S.likedSet.size, icon: ICONS.heart },
      { key: 'view:offline', cls: 'offline', title: 'Offline', sub: offlineSummary.sub, count: offlineSummary.count, icon: ICONS.download },
      { key: 'view:recents', cls: 'recents', title: 'Recents', sub: 'Listening history', count: recentCount, icon: ICONS.speed },
    ];

    body.innerHTML =
      `<div class="you-hero">` +
        `<div class="you-identity">` +
          `<div class="you-avatar">${ICONS.user}</div>` +
          `<div class="you-id-text">` +
            `<strong>Listener</strong>` +
          `</div>` +
        `</div>` +
        `<div class="you-stats-strip">` +
          `<div class="you-stat-col">` +
            `<span class="you-stat-num accent" id="youHoursVal">${FN.formatHoursListened(S.secondsListenedCount)}</span>` +
            `<span class="you-stat-label">Hours listened</span>` +
          `</div>` +
          `<div class="you-stat-col">` +
            `<span class="you-stat-num">${S.metaList.length.toLocaleString()}</span>` +
            `<span class="you-stat-label">Discourses</span>` +
          `</div>` +
          `<div class="you-stat-col">` +
            `<span class="you-stat-num">${totalCatalogHours.toLocaleString()}</span>` +
            `<span class="you-stat-label">Catalog hours</span>` +
          `</div>` +
        `</div>` +
      `</div>` +

      `<div class="section-head"><h2>Library</h2></div>` +
      `<div class="flat-settings">` +
        libraryRows.map(item => {
          const isPlaying = S.activeCollection?.key === item.key;
          return (
            `<button class="setting-row${isPlaying ? ' playing-lib' : ''}" data-you-col="${item.key}">` +
              `<div class="setting-row-left">` +
                `<span class="lib-row-icon ${item.cls}">${item.icon}</span>` +
                `<div><strong>${FN.esc(item.title)}</strong><small>${FN.esc(item.sub)}</small></div>` +
              `</div>` +
              `<span class="lib-row-right">` +
                (item.count > 0 ? `<span class="lib-row-count">${item.count.toLocaleString()}</span>` : '') +
                `${ICONS.chevronRight}` +
              `</span>` +
            `</button>`
          );
        }).join('') +
      `</div>` +

      `<div class="section-head"><h2>Playback</h2></div>` +
      `<div class="flat-settings">` +
        `<button class="setting-row" id="youSpeedBtn"><div class="setting-row-left">${ICONS.speed}<div><strong>Playback Speed</strong><small>Choose listening speed</small></div></div><span class="badge green" id="youSpeedBadge">${S.prefs.speed}×</span></button>` +
        `<button class="setting-row" id="youSleepBtn"><div class="setting-row-left">${ICONS.moon}<div><strong>Sleep Timer</strong><small>Pause playback automatically</small></div></div><span class="badge ${S.sleepMode !== 'off' ? 'green' : ''}" id="youSleepBadge">${FN.esc(sleepLabel)}</span></button>` +
        `<button class="setting-row" id="youContentLangBtn"><div class="setting-row-left">${ICONS.settings}<div><strong>Content Language</strong><small>Choose your preferred language</small></div></div><span class="badge green" data-content-lang-badge>${FN.contentLangLabel()}</span></button>` +
      `</div>` +

      `<div class="section-head"><h2>More</h2></div>` +
      `<div class="flat-settings">` +
        `<button class="setting-row" id="youInstallPwaBtn"><div class="setting-row-left">${ICONS.install}<div><strong>Install App</strong><small>${isStandalone ? 'Installed on this device' : 'Add to home screen'}</small></div></div></button>` +
        `<button class="setting-row" id="youManageDataBtn"><div class="setting-row-left">${ICONS.database}<div><strong>Manage Data</strong><small>Export or restore your library</small></div></div>${ICONS.chevronRight}</button>` +
        `<button class="setting-row" id="youAboutBtn"><div class="setting-row-left">${ICONS.info}<div><strong>About</strong><small>How it works &amp; FAQs</small></div></div>${ICONS.chevronRight}</button>` +
        (IS_FILE_BUILD ? `<button class="setting-row" id="youDebugBtn"><div class="setting-row-left">${ICONS.settings}<div><strong>Debug Tools</strong><small>Local catalog &amp; IndexedDB controls</small></div></div>${ICONS.chevronRight}</button>` : '') +
      `</div>`;

    body.scrollTop = prevScroll;

    FN.computeSecondsListened().then(sec => {
      const el = root.querySelector('#youHoursVal');
      if (el) el.textContent = FN.formatHoursListened(sec);
    });

    body.querySelectorAll('[data-you-col]').forEach(btn => {
      btn.onclick = () => btn.dataset.youCol === 'view:offline'
        ? FN.pushOfflineLibraryScreen('you')
        : FN.pushCollectionScreen(btn.dataset.youCol, 'you');
    });

    body.querySelector('#youSpeedBtn').onclick = () => FN.openSpeedModal();
    body.querySelector('#youSleepBtn').onclick = () => FN.openSleepTimerModal();
    body.querySelector('#youContentLangBtn').onclick = () => FN.openContentLangModal();
    body.querySelector('#youInstallPwaBtn').onclick = () => handlePwaInstallClick();
    body.querySelector('#youManageDataBtn').onclick = () => pushManageDataScreen();
    body.querySelector('#youAboutBtn').onclick = () => pushAboutScreen();
    body.querySelector('#youDebugBtn')?.addEventListener('click', () => pushDebugToolsScreen());
  };

  // Render the root view for a given tab
  FN.renderTabRoot = function (tab) {
    if (tab === 'home') FN.renderHomeRoot();
    else if (tab === 'explore') FN.renderExploreRoot();
    else if (tab === 'you') FN.renderYouRoot();
  };

  /* ===========================================================================
     5. DEEP-LINK ROUTER (CONSUMED ONCE AT BOOT)
     =========================================================================== */
  function handleIncomingDeepLink() {
    const link = S.pendingDeepLink;
    if (!link) return false;
    S.pendingDeepLink = null;

    if (link.series && link.series.trim()) {
      const target = link.series.trim();
      const groups = FN.getSeriesGroups('all', false);
      const found = groups.find(([name]) => name === target)
        || groups.find(([name]) => name.toLowerCase() === target.toLowerCase());
      if (found) {
        FN.selectTab('explore', { recordHistory: false });
        FN.pushSeriesDetailScreen(found[0], 'explore');
        return true;
      }
      FN.showToast('Series not found');
      return false;
    }

    if (link.collection && link.collection.trim()) {
      let colId = link.collection.trim();
      let lineNum = null;

      const inlineHash = colId.indexOf('#');
      if (inlineHash > 0) {
        const tail = colId.slice(inlineHash + 1);
        colId = colId.slice(0, inlineHash);
        const m = tail.match(/^(\d+)/);
        if (m) lineNum = Number(m[1]);
      } else if (link.rawHash) {
        const m = link.rawHash.match(/^(\d+)/);
        if (m) lineNum = Number(m[1]);
      }

      const curatedKey = colId.startsWith('curated:') ? colId.slice('curated:'.length) : colId;
      const curated = CURATED_COLLECTIONS.find(c => c.id === curatedKey);
      if (curated) {
        FN.selectTab('home', { recordHistory: false });
        FN.pushCollectionScreen(`curated:${curated.id}`, 'home');
        return true;
      }

      let meta = S.metaBySlug.get(colId);
      if (!meta) meta = S.metaList.find(d => d.v === colId) || null;
      if (meta) {
        const focusClipId = (Number.isInteger(lineNum) && lineNum >= 0 && lineNum < meta.clipCount)
          ? FN.makeClipId(meta.k, lineNum, lineNum)
          : null;
        FN.selectTab('explore', { recordHistory: false });
        FN.pushCollectionScreen(`discourse:${meta.k}`, 'explore', { focusClipId });
        return true;
      }

      FN.showToast('Collection not found');
      return false;
    }

    return false;
  }

  /* ===========================================================================
     6. SERVICE WORKER REGISTRATION (NON-DISRUPTIVE UPDATES)
     =========================================================================== */
  function registerServiceWorker() {
    if (IS_FILE_BUILD || !('serviceWorker' in navigator)) return;
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      refreshing = true;
      location.reload();
    });

    const promptUpdate = worker => {
      if (!worker) return;
      const showNotice = () => {
        FN.showToast('Update ready — tap to reload', {
          duration: 6000,
          onClick: () => worker.postMessage({ type: 'SKIP_WAITING' }),
        });
      };
      // Never interrupt active listening; wait until paused or next cold launch
      if (audio.paused) showNotice();
      else audio.addEventListener('pause', showNotice, { once: true });
    };

    navigator.serviceWorker.register('./sw.js', { scope: './' }).then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) {
        promptUpdate(reg.waiting);
      }
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            promptUpdate(next);
          }
        });
      });
    }).catch(() => {});
  }

  /* ===========================================================================
     7. GLOBAL DOM WIRING, KEYBOARD SHORTCUTS, FILE DROP & BOOTSTRAP
     =========================================================================== */
  document.querySelectorAll('.tab-btn').forEach(btn => { btn.onclick = () => FN.selectTab(btn.dataset.tab); });

  document.getElementById('playerCollapseBtn').onclick = () => FN.collapsePlayer();
  document.getElementById('playerHeadingBtn').onclick = () => {
    if (S.drag.suppressClick || !S.activeCollection) return;
    const key = S.activeCollection.key; FN.collapsePlayer(); FN.pushCollectionScreen(key, S.nav.activeTab);
  };
  document.getElementById('playerOptionsBtn').onclick = () => FN.openPlayerOptionsModal();
  document.getElementById('miniPlayBtn').onclick = e => { e.stopPropagation(); FN.toggleCurrentPlayPause(); };
  document.getElementById('fabPlayBtn').onclick = () => FN.toggleCurrentPlayPause();
  document.getElementById('followPill').onclick = () => {
    FN.clearRefocusTimer();
    S.autoScrollLocked = true;
    FN.scrollActiveClipIntoCenter(true);
    FN.syncPlaybackUI();
  };

  document.getElementById('corpusFileInput').addEventListener('change', async e => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (file) await FN.installCorpusBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  });
  document.getElementById('backupFileInput').addEventListener('change', async e => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (file) await FN.importUserBackupJson(file);
  });

  let dragCounter = 0;
  window.addEventListener('dragenter', e => { e.preventDefault(); if (++dragCounter === 1) document.body.classList.add('dragging'); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('dragleave', () => { if (--dragCounter <= 0) { dragCounter = 0; document.body.classList.remove('dragging'); } });
  window.addEventListener('drop', async e => {
    e.preventDefault(); dragCounter = 0; document.body.classList.remove('dragging');
    const file = e.dataTransfer?.files?.[0];
    if (file) await FN.installCorpusBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  });

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (FN.handleBackPress()) e.preventDefault(); return; }
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'BUTTON'].includes(document.activeElement?.tagName)) {
      if (S.feedItems.length) { e.preventDefault(); FN.toggleCurrentPlayPause(); }
    }
  });

  // Finalize UI & restore previous session after catalog is installed or loaded
  FN.onCatalogReady = async function () {
    if (S.prefs.searchEngineVersion !== 2) {
      await db.query_cache.clear();
      await FN.setPref('searchEngineVersion', 2);
    }
    await FN.loadOfflineCollections();
    FN.startOfflineWorker();
    audio.playbackRate = S.prefs.speed || 1;
    FN.renderTabRoot(S.nav.activeTab);

    if (S.historyEvents.length) {
      const latest = S.historyEvents[S.historyEvents.length - 1];
      if (latest?.collectionKey) {
        const col = await FN.resolveCollection(latest.collectionKey);
        if (col && col.clipIds.length) {
          await FN.openInExpandedPlayer(latest.collectionKey, { expand: false, autoPlay: false });
          if (S.nav.activeTab === 'home') FN.renderHomeRoot();
        }
      }
    }

    handleIncomingDeepLink();
  };

  FN.startOnboarding = function () {
    const el = document.getElementById('onboardingScreen');
    const viewport = document.getElementById('onbViewport');
    const dotsEl = document.getElementById('onbDots');
    const actionsEl = document.getElementById('onbActions');
    let step = 0;
    let finishing = false;
    const TOTAL_INTRO_SLIDES = 3;

    el.classList.remove('exiting', 'done');
    el.classList.add('visible');

    // Start downloading ~35 MB catalog in background immediately
    if (S.metaList.length) {
      Object.assign(S.catalogInstall, { phase: 'done', pct: 100, message: `${S.metaList.length.toLocaleString()} discourses installed` });
    } else {
      FN.setPref('onboardingDone', false).catch(() => {});
      FN.fetchAndInstallDefaultCatalog({ background: true });
    }

    const completeOnboarding = async () => {
      if (finishing) return;
      finishing = true;
      renderSlide();
      await FN.setPref('onboardingDone', true);
      await FN.onCatalogReady();
      await new Promise(r => setTimeout(r, 650));
      el.classList.add('exiting');
      setTimeout(() => {
        el.classList.remove('visible', 'exiting');
        el.classList.add('done');
        FN.onCatalogInstallUpdate = null;
      }, 1050);
    };

    const renderGate = () => {
      const st = S.catalogInstall;
      const isDone = st.phase === 'done' || S.metaList.length > 0;
      const isError = st.phase === 'error' && !isDone;
      const title = isDone ? 'Ready' : isError ? 'Download paused' : st.phase === 'extracting' ? 'Finishing installation' : 'Finishing installation';
      const metric = isDone
        ? `${S.metaList.length.toLocaleString()} discourses ready`
        : isError
          ? (st.message || 'Connection interrupted')
          : st.phase === 'extracting'
            ? 'Unpacking catalog…'
            : (st.message || 'Downloading catalog…');

      viewport.innerHTML =
        `<div class="onb-slide">` +
          `<div class="setup-emblem ${isDone ? 'done' : isError ? '' : 'pulsing'}">` +
            (isDone ? ICONS.checkLg : `<svg class="ic" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>`) +
          `</div>` +
          `<h2>${FN.esc(title)}</h2>` +
          (!isDone ? (
            `<div class="onb-progress-wrap">` +
              `<div class="setup-progress-track"><div class="setup-progress-fill${st.phase === 'extracting' || !st.total ? ' indeterminate' : ''}" style="width:${FN.clamp(st.pct || 0, 0, 100).toFixed(1)}%"></div></div>` +
            `</div>`
          ) : '') +
          `<p class="onb-sub">${FN.esc(metric)}</p>` +
        `</div>`;
      dotsEl.innerHTML = '';
      actionsEl.innerHTML = isError
        ? `<button class="btn primary" id="onbRetryBtn">${ICONS.download}<span>Resume</span></button>` +
          (IS_FILE_BUILD ? `<button class="btn ghost sm" id="onbPickLocalBtn">${ICONS.upload}<span>Use local .br file</span></button>` : '')
        : '';
      actionsEl.querySelector('#onbRetryBtn')?.addEventListener('click', () => FN.fetchAndInstallDefaultCatalog({ background: true }));
      actionsEl.querySelector('#onbPickLocalBtn')?.addEventListener('click', () => document.getElementById('corpusFileInput').click());
      if (isDone && !finishing) completeOnboarding();
    };

    const renderSlide = () => {
      if (step >= TOTAL_INTRO_SLIDES) { renderGate(); return; }
      const dotsHtml = Array.from({ length: TOTAL_INTRO_SLIDES }, (_, i) =>
        `<span class="onb-dot${i === step ? ' active' : ''}"></span>`
      ).join('');
      dotsEl.innerHTML = dotsHtml;

      if (step === 0) {
        viewport.innerHTML =
          `<div class="onb-slide">` +
            `<div class="onb-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 5v14l11-7z"/></svg></div>` +
            `<h2>Welcome to Rajneeshpuram</h2>` +
            `<p class="onb-sub">An offline-first audio player for Osho’s Hindi and English discourses.</p>` +
            `<ul class="onb-features">` +
              `<li>Thousands of discourses with synchronized paragraph transcripts</li>` +
              `<li>Instant local bilingual search across the entire archive</li>` +
              `<li>Download collections for offline listening — zero accounts or tracking</li>` +
            `</ul>` +
          `</div>`;
        actionsEl.innerHTML = `<button class="btn primary onb-next" id="onbNextBtn">Next</button>`;
      } else if (step === 1) {
        const curLang = FN.getContentLang();
        viewport.innerHTML =
          `<div class="onb-slide">` +
            `<h2>Choose your language</h2>` +
            `<p class="onb-sub">You can change this anytime in the You tab.</p>` +
            `<div class="onb-lang-list">` +
              [['both', 'Both', 'Hindi & English discourses'], ['en', 'English', 'English discourses only'], ['hi', 'Hindi', 'Hindi discourses only']].map(([val, lbl, desc]) =>
                `<button class="onb-lang-card${curLang === val ? ' active' : ''}" data-onb-lang="${val}" type="button">` +
                  `<div><strong>${lbl}</strong><span>${desc}</span></div>` +
                  `${curLang === val ? ICONS.check : ''}` +
                `</button>`
              ).join('') +
            `</div>` +
          `</div>`;
        viewport.querySelectorAll('[data-onb-lang]').forEach(btn => {
          btn.onclick = async () => {
            await FN.setPref('contentLang', btn.dataset.onbLang);
            renderSlide();
          };
        });
        actionsEl.innerHTML =
          `<button class="btn secondary" id="onbPrevBtn">Back</button>` +
          `<button class="btn primary onb-next" id="onbNextBtn">Next</button>`;
      } else if (step === 2) {
        const installed = FN.isPwaInstalled();
        viewport.innerHTML =
          `<div class="onb-slide">` +
            `<div class="onb-icon-circle">${ICONS.install}</div>` +
            `<h2>Built for offline</h2>` +
            `<p class="onb-sub">Install Rajneeshpuram to your home screen for a full-screen app experience and offline access.</p>` +
            `<button class="btn secondary onb-install-btn" id="onbInstallBtn" type="button">${ICONS.install}<span>${installed ? 'Already Installed' : 'Install App'}</span></button>` +
          `</div>`;
        viewport.querySelector('#onbInstallBtn').onclick = () => handlePwaInstallClick();
        actionsEl.innerHTML =
          `<button class="btn secondary" id="onbPrevBtn">Back</button>` +
          `<button class="btn primary onb-next" id="onbNextBtn">Get Started</button>`;
      }

      actionsEl.querySelector('#onbPrevBtn')?.addEventListener('click', () => { step = Math.max(0, step - 1); renderSlide(); });
      actionsEl.querySelector('#onbNextBtn')?.addEventListener('click', () => { step++; renderSlide(); });
    };

    FN.onCatalogInstallUpdate = () => {
      if (step >= TOTAL_INTRO_SLIDES) renderGate();
    };

    renderSlide();
    window.__dismissSplash?.();
  };

  async function boot() {
    FN.setSheetRestState(0);
    registerServiceWorker();
    const loaded = await FN.loadAllStateFromDb();
    if (loaded && S.prefs.onboardingDone) {
      FN.hideSetupScreen();
      await FN.onCatalogReady();
      window.__dismissSplash?.();
      return;
    }
    FN.hideSetupScreen();
    FN.startOnboarding();
  }

  boot();
})();