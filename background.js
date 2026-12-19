import { DEFAULT_SETTINGS, normalizeSettings } from './presets.js';
import { resolveLocale, t } from './i18n.js';

const ATTACHED_TABS = new Set();
const FROZEN_TABS = new Map(); // tabId -> { nodeIds: number[], metrics: object }
const DEBUGGER_VERSION = '1.3';
const HISTORY_KEY = 'captureHistory';
const HISTORY_LIMIT = 20;
const busyTabs = new Map();

async function getHistory() {
  const stored = await chrome.storage.local.get({ [HISTORY_KEY]: [] });
  return Array.isArray(stored[HISTORY_KEY]) ? stored[HISTORY_KEY] : [];
}

async function setHistory(list) {
  await chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, HISTORY_LIMIT) });
}

function base64ToBlob(base64, mime) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function cropBase64Image(base64, mime, sx, sy, sw, sh) {
  const blob = base64ToBlob(base64, mime);
  const bmp = await createImageBitmap(blob);
  try {
    const x = Math.max(0, Math.min(bmp.width - 1, Math.round(sx)));
    const y = Math.max(0, Math.min(bmp.height - 1, Math.round(sy)));
    const w = Math.max(1, Math.min(bmp.width - x, Math.round(sw)));
    const h = Math.max(1, Math.min(bmp.height - y, Math.round(sh)));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(bmp, x, y, w, h, 0, 0, w, h);
    const opts = mime === 'image/jpeg' ? { type: mime, quality: 0.92 } : { type: 'image/png' };
    const outBlob = await canvas.convertToBlob(opts);
    return { base64: await blobToBase64(outBlob), width: w, height: h };
  } finally {
    bmp.close();
  }
}

async function makeThumbnail(base64, mime, maxW = 600, maxH = 1400) {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    return '';
  }
  const blob = base64ToBlob(base64, mime);
  const bmp = await createImageBitmap(blob);
  try {
    const ratio = Math.min(1, maxW / bmp.width, maxH / bmp.height);
    const w = Math.max(1, Math.round(bmp.width * ratio));
    const h = Math.max(1, Math.round(bmp.height * ratio));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(bmp, 0, 0, w, h);
    const thumbBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    return `data:image/jpeg;base64,${await blobToBase64(thumbBlob)}`;
  } finally {
    bmp.close();
  }
}

async function saveHistoryEntryNow(entry) {
  try {
    const list = await getHistory();
    list.unshift({ ...entry, thumb: '' });
    await setHistory(list);
  } catch (err) {
    console.warn('saveHistoryEntryNow failed:', err);
  }
}

async function attachHistoryThumbnail(entryId, base64, mime) {
  try {
    const thumb = await makeThumbnail(base64, mime);
    if (!thumb) return;
    const list = await getHistory();
    const idx = list.findIndex((item) => item.id === entryId);
    if (idx === -1) return;
    list[idx] = { ...list[idx], thumb };
    await setHistory(list);
  } catch (err) {
    console.warn('attachHistoryThumbnail failed:', err);
  }
}

async function captureStitched(tabId, { width, height, scale, mime, quality, clip, locale }) {
  const incomplete = () => new Error(t(locale, 'errIncomplete'));
  const tooLarge = () => new Error(t(locale, 'errTooLarge'));
  const inspect = () => execInTab(tabId, () => window.__penguinShotContent.scrollInfo());
  const move = async (y, x, hide) => {
    await execInTab(tabId, (top, left, pinned) =>
      window.__penguinShotContent.scrollSlice(top, left, pinned), [y, x, hide]);
    await waitFrames(tabId, 2);
    await sleep(125);
    return inspect();
  };
  let canvas;
  try {
    const start = await execInTab(tabId, () => window.__penguinShotContent.beginScroll());
    if (!start || start.bottom <= start.top || start.top < 0 || start.bottom > start.viewport) {
      throw incomplete();
    }
    const x0 = clip?.x ?? 0;
    const y0 = clip?.y ?? 0;
    const cssW = clip?.width ?? start.width;
    let end = clip ? y0 + clip.height : start.height;
    if (x0 + cssW > start.width + 1 || end > start.height + 1) throw incomplete();
    const outW = Math.max(1, Math.round(cssW * scale));
    const pixels = v => Math.round(v * scale);
    let ctx;
    function allocate() {
      const h = Math.max(1, pixels(end - y0));
      if (outW * h > 100_000_000 || outW > 32767 || h > 32767) throw tooLarge();
      const next = new OffscreenCanvas(outW, h);
      const context = next.getContext('2d');
      if (!context) throw incomplete();
      if (canvas) {
        context.drawImage(canvas, 0, 0);
        canvas.width = 0;
      }
      canvas = next;
      ctx = context;
    }
    allocate();

    // Each tile must contain the next undrawn document pixel. Never advance
    // from a requested scroll offset without verifying where the page landed.
    let y = y0;
    let tiles = 0;
    let growths = 0;
    while (y < end) {
      let nextY = end;
      let x = x0;
      let info;
      while (x < x0 + cssW) {
        if (++tiles > 240) throw incomplete();
        const top = Math.min(Math.max(0, y - start.top), Math.max(0, end - start.viewport));
        const left = start.isDoc ? Math.min(x, Math.max(0, start.width - width)) : start.x;
        info = await move(top, left, tiles > 1 || y0 > start.top);
        if (!info || info.viewport !== start.viewport || info.top !== start.top ||
            info.bottom !== start.bottom || info.height < end - 1) throw incomplete();

        const offsetX = start.isDoc ? info.x : 0;
        const srcX = x - offsetX;
        const srcY = y - info.y;
        const bottom = info.y >= info.max - 0.5 ? info.viewport : info.bottom;
        if (srcX < -0.5 || srcY < (info.y > 0 ? info.top : 0) - 0.5) throw incomplete();
        const right = Math.min(x0 + cssW, Math.round(offsetX + info.viewWidth));
        const until = Math.min(end, Math.round(info.y + bottom));
        if (right <= x || until <= y) throw incomplete();
        nextY = Math.min(nextY, until);

        const shot = await sendCDP(tabId, 'Page.captureScreenshot', { format: 'png', fromSurface: true });
        if (!shot?.data) throw incomplete();
        const bmp = await createImageBitmap(base64ToBlob(shot.data, 'image/png'));
        try {
          const after = await inspect();
          if (after.y !== info.y || after.x !== info.x) throw incomplete();
          const dx = pixels(x - x0);
          const dy = pixels(y - y0);
          const dw = (right === x0 + cssW ? outW : pixels(right - x0)) - dx;
          const dh = (until === end ? canvas.height : pixels(until - y0)) - dy;
          if (dw > 0 && dh > 0) {
            const rx = bmp.width / width;
            const ry = bmp.height / height;
            ctx.drawImage(bmp, Math.max(0, srcX) * rx, Math.max(0, srcY) * ry,
              (right - x) * rx, (until - y) * ry, dx, dy, dw, dh);
          }
        } finally {
          bmp.close();
        }
        x = right;
      }
      y = nextY;
      if (!clip && y >= end) {
        // Allow deferred loaders to add another finite batch at the bottom.
        await sleep(250);
        const latest = await inspect();
        if (latest.height > end) {
          if (++growths > 8) throw incomplete();
          end = latest.height;
          allocate();
        }
      }
    }
    if (y !== end || ctx.isContextLost?.()) throw incomplete();
    const blob = await canvas.convertToBlob({ type: mime, quality: quality ?? 0.92 });
    return { base64: await blobToBase64(blob), width: outW, height: canvas.height,
      cssWidth: cssW, cssHeight: end - y0 };
  } finally {
    if (canvas) canvas.width = 0;
    await execInTab(tabId, () => window.__penguinShotContent?.endScroll()).catch(() => {});
  }
}

async function ensureDownloadExists(downloadId, locale) {
  if (downloadId == null) throw new Error(t(locale, 'historyFileMissing'));
  const items = await chrome.downloads.search({ id: Number(downloadId) });
  const item = items && items[0];
  if (!item || item.exists === false) {
    throw new Error(t(locale, 'historyFileMissing'));
  }
  return item;
}

async function getLocale() {
  const { language } = await chrome.storage.local.get({ language: DEFAULT_SETTINGS.language });
  return resolveLocale(language);
}

async function runExclusive(tabId, action) {
  if (busyTabs.has(tabId)) throw new Error(t(await getLocale(), 'errBusy'));
  const task = Promise.resolve().then(action);
  busyTabs.set(tabId, task);
  try {
    return await task;
  } finally {
    busyTabs.delete(tabId);
  }
}

async function recoverFrozenTab(tabId, state) {
  // Let an interrupted capture finish its cleanup before touching the page.
  while (busyTabs.has(tabId)) await busyTabs.get(tabId).catch(() => {});
  if (state && FROZEN_TABS.get(tabId) === state) {
    await runExclusive(tabId, () => unfreezeTab(tabId));
  }
}

chrome.debugger.onDetach.addListener((source) => {
  if (source.tabId != null) {
    ATTACHED_TABS.delete(source.tabId);
    void recoverFrozenTab(source.tabId, FROZEN_TABS.get(source.tabId)).catch(console.warn);
  }
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading' && FROZEN_TABS.has(tabId)) {
    void recoverFrozenTab(tabId, FROZEN_TABS.get(tabId)).catch(console.warn);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  ATTACHED_TABS.delete(tabId);
  FROZEN_TABS.delete(tabId);
});

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return normalizeSettings({ ...DEFAULT_SETTINGS, ...stored });
}

async function saveSettings(patch) {
  const locale = await getLocale();
  await chrome.storage.local.set(normalizeSettings(patch, { strict: true, locale }));
  return getSettings();
}

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('view-source:') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  );
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });
}

async function execInTab(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func,
    args
  });
  return results && results[0] ? results[0].result : undefined;
}

async function showToast(tabId, message, durationMs = 2200, isError = false) {
  try {
    await ensureContentScript(tabId);
    await execInTab(
      tabId,
      (msg, ms, err) => window.__penguinShotContent?.showToast(msg, ms, err),
      [message, durationMs, isError]
    );
  } catch {
    // Ignore on restricted pages
  }
}

function attachDebugger(tabId) {
  return new Promise((resolve, reject) => {
    if (ATTACHED_TABS.has(tabId)) {
      resolve();
      return;
    }
    chrome.debugger.attach({ tabId }, DEBUGGER_VERSION, () => {
      if (chrome.runtime.lastError) {
        const msg = chrome.runtime.lastError.message || '';
        reject(new Error(msg));
        return;
      }
      ATTACHED_TABS.add(tabId);
      resolve();
    });
  });
}

function detachDebugger(tabId) {
  return new Promise((resolve) => {
    if (!ATTACHED_TABS.has(tabId)) {
      resolve();
      return;
    }
    chrome.debugger.detach({ tabId }, () => {
      ATTACHED_TABS.delete(tabId);
      resolve();
    });
  });
}

function sendCDP(tabId, method, params = {}) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message || method + ' failed'));
        return;
      }
      resolve(result);
    });
  });
}

async function applyForcedPseudoStates(tabId, targets) {
  if (!targets || targets.length === 0) return [];
  const stateMap = new Map(targets.map((t) => [String(t.id), t.states]));

  await sendCDP(tabId, 'DOM.enable');
  await sendCDP(tabId, 'CSS.enable');

  const { root } = await sendCDP(tabId, 'DOM.getDocument', { depth: 1 });
  const { nodeIds } = await sendCDP(tabId, 'DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: '[data-ps-id]'
  });

  const forcedNodeIds = [];
  for (const nodeId of nodeIds || []) {
    try {
      const { attributes } = await sendCDP(tabId, 'DOM.getAttributes', { nodeId });
      let psId = null;
      let pseudoAttr = null;
      for (let i = 0; i < (attributes || []).length; i += 2) {
        if (attributes[i] === 'data-ps-id') psId = attributes[i + 1];
        if (attributes[i] === 'data-ps-pseudo') pseudoAttr = attributes[i + 1];
      }
      const states =
        (psId && stateMap.get(psId)) ||
        (pseudoAttr ? pseudoAttr.split(',').filter(Boolean) : []);
      if (states.length > 0) {
        await sendCDP(tabId, 'CSS.forcePseudoState', {
          nodeId,
          forcedPseudoClasses: states
        });
        forcedNodeIds.push(nodeId);
      }
    } catch {
      // Skip detached or unmodifiable nodes
    }
  }
  return forcedNodeIds;
}

async function clearForcedPseudoStates(tabId, nodeIds) {
  if (!ATTACHED_TABS.has(tabId) || !nodeIds || nodeIds.length === 0) return;
  for (const nodeId of nodeIds) {
    try {
      await sendCDP(tabId, 'CSS.forcePseudoState', {
        nodeId,
        forcedPseudoClasses: []
      });
    } catch {
      // Ignore stale nodeIds
    }
  }
}

async function waitFrames(tabId, count = 2) {
  await execInTab(
    tabId,
    (n) =>
      new Promise((resolve) => {
        let i = 0;
        // Hidden tabs may stop receiving animation frames.
        const timer = setTimeout(resolve, 1200);
        const step = () => {
          if (++i >= n) {
            clearTimeout(timer);
            resolve();
          } else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    [count]
  );
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getWindowMetrics(tabId) {
  return await execInTab(tabId, () => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    devicePixelRatio: window.devicePixelRatio
  }));
}

async function resizeViewportWindow(tabId, targetW, targetH) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab || isRestrictedUrl(tab.url)) {
    throw new Error(t(await getLocale(), 'errRestrictedResize'));
  }

  const win = await chrome.windows.get(tab.windowId);
  if (win.state === 'maximized' || win.state === 'fullscreen' || win.state === 'minimized') {
    await chrome.windows.update(win.id, { state: 'normal' });
    await sleep(80);
  }

  const m1 = await getWindowMetrics(tabId);
  const chromeW = Math.max(0, m1.outerWidth - m1.innerWidth);
  const chromeH = Math.max(0, m1.outerHeight - m1.innerHeight);

  await chrome.windows.update(tab.windowId, {
    width: Math.round(targetW + chromeW),
    height: Math.round(targetH + chromeH)
  });

  await sleep(100);
  const m2 = await getWindowMetrics(tabId);
  const diffW = targetW - m2.innerWidth;
  const diffH = targetH - m2.innerHeight;

  if (Math.abs(diffW) > 0 || Math.abs(diffH) > 0) {
    const win2 = await chrome.windows.get(tab.windowId);
    await chrome.windows.update(tab.windowId, {
      width: Math.round(win2.width + diffW),
      height: Math.round(win2.height + diffH)
    });
    await sleep(80);
  }

  const finalMetrics = await getWindowMetrics(tabId);
  return {
    actualWidth: finalMetrics.innerWidth,
    actualHeight: finalMetrics.innerHeight,
    targetWidth: targetW,
    targetHeight: targetH,
    clamped: finalMetrics.innerWidth !== targetW || finalMetrics.innerHeight !== targetH
  };
}

async function freezeTab(tabId) {
  const locale = await getLocale();
  const tab = await chrome.tabs.get(tabId);
  if (!tab || isRestrictedUrl(tab.url)) {
    throw new Error(t(locale, 'errRestrictedFreeze'));
  }

  await ensureContentScript(tabId);

  // Step 1: Capture pseudo-states & freeze events BEFORE debugger attaches (zero 56px shift!)
  const wasAttached = ATTACHED_TABS.has(tabId);
  try {
    const snap = await execInTab(
      tabId,
      (badgeText) => window.__penguinShotContent?.freeze(badgeText),
      [t(locale, 'badgeFrozen')]
    );
    if (!snap?.metrics) throw new Error(t(locale, 'errFreezeFailed'));
    const state = { nodeIds: [], metrics: snap.metrics, targets: snap.targets };
    FROZEN_TABS.set(tabId, state);
    await attachDebugger(tabId);
    state.nodeIds = await applyForcedPseudoStates(tabId, state.targets);
    return { frozen: true, lockedNodes: state.nodeIds.length, metrics: state.metrics };
  } catch (err) {
    await unfreezeTab(tabId, !wasAttached);
    throw err;
  }
}

async function unfreezeTab(tabId, forceDetach = false) {
  const state = FROZEN_TABS.get(tabId);

  if (state && state.nodeIds && state.nodeIds.length > 0) {
    await clearForcedPseudoStates(tabId, state.nodeIds);
  }
  FROZEN_TABS.delete(tabId);

  try {
    await ensureContentScript(tabId);
    await execInTab(tabId, () => window.__penguinShotContent?.unfreeze());
  } catch {
    // Page may have navigated or be restricted
  }

  if (forceDetach || !(await getSettings()).keepAttached) {
    await detachDebugger(tabId);
  }

  return { frozen: false };
}

function formatTimestamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
    d.getMinutes()
  )}${pad(d.getSeconds())}`;
}

function buildFilename(w, h, scale, format) {
  const scaleStr = String(scale).replace(/\.0+$/, '');
  const ext = format === 'jpeg' ? 'jpg' : 'png';
  return `penguin-shot_${w}x${h}_${scaleStr}x_${formatTimestamp()}.${ext}`;
}

async function captureTab(tabId, options = {}) {
  const current = await getSettings();
  const locale = resolveLocale(options.language || current.language);
  const tab = await chrome.tabs.get(tabId);
  if (!tab || isRestrictedUrl(tab.url)) {
    throw new Error(t(locale, 'errRestrictedCapture'));
  }

  const settings = normalizeSettings({ ...current, ...options }, { strict: true, locale });
  const { width: targetW, height: targetH, scale } = settings;
  const format = settings.format === 'jpeg' ? 'jpeg' : 'png';

  const wasAlreadyFrozen = FROZEN_TABS.has(tabId);
  let didFreezeForCapture = false;
  let forcedNodeIds = [];
  let preMetrics = null;
  let prevOverlays = null;

  await ensureContentScript(tabId);
  await execInTab(tabId, pane => window.__penguinShotContent.rememberPosition(pane),
    [Boolean(options.fullPage || options.clip)]);

  try {
    // 1. Capture pre-attach metrics and freeze hover/active BEFORE the 56px infobar appears
    if (settings.lockStates && !wasAlreadyFrozen) {
      didFreezeForCapture = true;
      const snap = await execInTab(
        tabId,
        (badgeText) => window.__penguinShotContent?.freeze(badgeText),
        [t(locale, 'badgeFrozen')]
      );
      preMetrics = snap?.metrics || (await getWindowMetrics(tabId));
      FROZEN_TABS.set(tabId, {
        nodeIds: [],
        metrics: preMetrics,
        targets: snap?.targets || []
      });
    } else if (wasAlreadyFrozen) {
      const existing = FROZEN_TABS.get(tabId);
      preMetrics = existing?.metrics || (await getWindowMetrics(tabId));
    } else {
      preMetrics = await getWindowMetrics(tabId);
    }

    // 2. Hide our own freeze badge / toast so screenshot is completely spotless
    prevOverlays = await execInTab(tabId, () => window.__penguinShotContent?.hideOverlays());

    // 3. Attach debugger (if not already attached)
    await attachDebugger(tabId);

    // 4. Lock CSS pseudo-states natively via CDP
    if (didFreezeForCapture) {
      const targets = FROZEN_TABS.get(tabId)?.targets || [];
      forcedNodeIds = await applyForcedPseudoStates(tabId, targets);
      if (FROZEN_TABS.has(tabId)) {
        FROZEN_TABS.get(tabId).nodeIds = forcedNodeIds;
      }
    }

    // 5. Set the target viewport and device scale.
    const rawClip = options.clip;
    const clip =
      rawClip &&
      Number.isFinite(Number(rawClip.width)) &&
      Number.isFinite(Number(rawClip.height)) &&
      Number(rawClip.width) >= 1 &&
      Number(rawClip.height) >= 1
        ? {
            x: Math.max(0, Number(rawClip.x) || 0),
            y: Math.max(0, Number(rawClip.y) || 0),
            vx: rawClip.vx != null && Number.isFinite(Number(rawClip.vx)) ? Number(rawClip.vx) : null,
            vy: rawClip.vy != null && Number.isFinite(Number(rawClip.vy)) ? Number(rawClip.vy) : null,
            width: Math.max(1, Math.round(Number(rawClip.width))),
            height: Math.max(1, Math.round(Number(rawClip.height)))
          }
        : null;

    const isFullPage = Boolean(options.fullPage) && !clip;

    // Keep current viewport layout when capturing a clip so picked coordinates never shift.
    const captureW = !clip && settings.enforceViewport ? targetW : preMetrics.innerWidth;
    const captureH = !clip && settings.enforceViewport ? targetH : preMetrics.innerHeight;
    let logicalW = clip ? clip.width : captureW;
    let logicalH = clip ? clip.height : captureH;
    const canLocalCrop =
      Boolean(clip) &&
      clip.vx !== null &&
      clip.vy !== null &&
      clip.vx >= 0 &&
      clip.vy >= 0 &&
      clip.vx + clip.width <= captureW + 1 &&
      clip.vy + clip.height <= captureH + 1 &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof createImageBitmap !== 'undefined';

    if (!isFullPage) {
      const surfacePixels = (canLocalCrop ? captureW * captureH : logicalW * logicalH) * scale ** 2;
      if (surfacePixels > 100_000_000) {
        throw new Error(t(locale, 'errTooLarge'));
      }
    }
    const isMobile = !clip && settings.enforceViewport ? Boolean(settings.mobilePreset) : false;

    await sendCDP(tabId, 'Emulation.setDeviceMetricsOverride', {
      width: captureW,
      height: captureH,
      deviceScaleFactor: scale,
      mobile: isMobile,
      screenWidth: captureW,
      screenHeight: captureH
    });

    // Wait for compositor to render exact viewport & forced pseudo-states
    await waitFrames(tabId, 2);

    // 6. A pair of rAF callbacks can precede Chrome's surface resize.
    // Reading the old surface tiles its top-left region across the output.
    await sleep(350);

    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    let data = '';
    let outW = Math.round(logicalW * scale);
    let outH = Math.round(logicalH * scale);

    if (isFullPage || (clip && !canLocalCrop)) {
      const stitched = await captureStitched(tabId, { width: captureW, height: captureH,
        scale, mime, clip, locale });
      data = stitched.base64;
      logicalW = stitched.cssWidth;
      logicalH = stitched.cssHeight;
      outW = stitched.width;
      outH = stitched.height;
    } else {
      const captureParams = { format, fromSurface: true };
      if (format === 'jpeg') {
        captureParams.quality = 92;
      }
      const rawShot = await sendCDP(tabId, 'Page.captureScreenshot', captureParams);
      data = rawShot?.data;
      if (!data) {
        throw new Error(t(locale, 'errEmptyCapture'));
      }
    }

    // 7. Restore device metrics override right away
    try {
      await sendCDP(tabId, 'Emulation.clearDeviceMetricsOverride');
    } catch {
      // Ignore
    }

    if (clip && canLocalCrop) {
      const cropped = await cropBase64Image(
        data,
        mime,
        clip.vx * scale,
        clip.vy * scale,
        clip.width * scale,
        clip.height * scale
      );
      data = cropped.base64;
      outW = cropped.width;
      outH = cropped.height;
    }

    // 8. Save file via Downloads API
    const filename = buildFilename(logicalW, logicalH, scale, format);
    const downloadId = await chrome.downloads.download({
      url: `data:${mime};base64,${data}`,
      filename,
      saveAs: false,
      conflictAction: 'uniquify'
    });

    const statusText = t(locale, 'statusSavedShotWithScale', { w: outW, h: outH, scale });

    const historyEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      downloadId,
      filename,
      title: tab.title || '',
      url: tab.url || '',
      width: outW,
      height: outH,
      scale,
      mode: isFullPage ? 'fullpage' : clip ? (options.mode === 'element' ? 'element' : 'region') : 'viewport',
      createdAt: Date.now()
    };
    await saveHistoryEntryNow(historyEntry);
    void attachHistoryThumbnail(historyEntry.id, data, mime);

    // 9. Clean up temporary freeze state (keep frozen if user manually froze before capturing)
    if (didFreezeForCapture) {
      await clearForcedPseudoStates(tabId, forcedNodeIds);
      FROZEN_TABS.delete(tabId);
      try {
        await execInTab(tabId, () => window.__penguinShotContent?.unfreeze());
      } catch {
        // Ignore
      }
      if (!settings.keepAttached) {
        await detachDebugger(tabId);
      }
    } else if (!wasAlreadyFrozen && !settings.keepAttached) {
      await detachDebugger(tabId);
    }

    if (prevOverlays && wasAlreadyFrozen) {
      await execInTab(
        tabId,
        (p) => window.__penguinShotContent?.restoreOverlays(p),
        [prevOverlays]
      );
    }

    await showToast(tabId, statusText, 2200, false);

    return {
      ok: true,
      filename,
      width: logicalW,
      height: logicalH,
      outputWidth: outW,
      outputHeight: outH,
      scale,
      lockedNodes: forcedNodeIds.length
    };
  } catch (err) {
    // Best-effort cleanup on failure
    try {
      if (ATTACHED_TABS.has(tabId)) {
        await sendCDP(tabId, 'Emulation.clearDeviceMetricsOverride');
      }
    } catch {
      // Ignore
    }
    if (didFreezeForCapture) {
      await clearForcedPseudoStates(tabId, forcedNodeIds);
      FROZEN_TABS.delete(tabId);
      try {
        await execInTab(tabId, () => window.__penguinShotContent?.unfreeze());
      } catch {
        // Ignore
      }
    }
    if (!wasAlreadyFrozen && !settings.keepAttached) {
      await detachDebugger(tabId);
    }
    if (wasAlreadyFrozen && prevOverlays) {
      await execInTab(tabId, (p) => window.__penguinShotContent?.restoreOverlays(p),
        [prevOverlays]).catch(() => {});
    }
    throw err;
  } finally {
    await execInTab(tabId, () => window.__penguinShotContent?.restorePosition()).catch(() => {});
  }
}

async function captureFullPagePreview(tabId, locale) {
  const settings = await getSettings();
  const wasAlreadyFrozen = FROZEN_TABS.has(tabId);
  let didFreeze = false;
  let forcedNodeIds = [];
  let preMetrics = null;
  let prevOverlays = null;

  await ensureContentScript(tabId);
  await execInTab(tabId, () => window.__penguinShotContent.rememberPosition(true));

  try {
    if (settings.lockStates && !wasAlreadyFrozen) {
      didFreeze = true;
      const snap = await execInTab(
        tabId,
        (badgeText) => window.__penguinShotContent?.freeze(badgeText),
        [t(locale, 'badgeFrozen')]
      );
      preMetrics = snap?.metrics || (await getWindowMetrics(tabId));
      FROZEN_TABS.set(tabId, {
        nodeIds: [],
        metrics: preMetrics,
        targets: snap?.targets || []
      });
    } else if (wasAlreadyFrozen) {
      preMetrics = FROZEN_TABS.get(tabId)?.metrics || (await getWindowMetrics(tabId));
    } else {
      preMetrics = await getWindowMetrics(tabId);
    }

    prevOverlays = await execInTab(tabId, () => window.__penguinShotContent?.hideOverlays());
    await attachDebugger(tabId);

    if (didFreeze) {
      const targets = FROZEN_TABS.get(tabId)?.targets || [];
      forcedNodeIds = await applyForcedPseudoStates(tabId, targets);
      if (FROZEN_TABS.has(tabId)) {
        FROZEN_TABS.get(tabId).nodeIds = forcedNodeIds;
      }
    }

    const baseW = preMetrics.innerWidth;
    const baseH = preMetrics.innerHeight;
    await sendCDP(tabId, 'Emulation.setDeviceMetricsOverride', {
      width: baseW,
      height: baseH,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: baseW,
      screenHeight: baseH
    });

    await waitFrames(tabId, 2);
    await sleep(350);

    const stitched = await captureStitched(tabId, {
      width: baseW,
      height: baseH,
      scale: 1,
      mime: 'image/jpeg',
      quality: 0.78,
      locale
    });

    return {
      base64: stitched.base64,
      mime: 'image/jpeg',
      fullW: stitched.cssWidth,
      fullH: stitched.cssHeight
    };
  } finally {
    try {
      if (ATTACHED_TABS.has(tabId)) {
        await sendCDP(tabId, 'Emulation.clearDeviceMetricsOverride');
      }
    } catch {
      // Ignore
    }
    if (didFreeze) {
      await clearForcedPseudoStates(tabId, forcedNodeIds);
      FROZEN_TABS.delete(tabId);
      try {
        await execInTab(tabId, () => window.__penguinShotContent?.unfreeze());
      } catch {
        // Ignore
      }
    }
    if (!wasAlreadyFrozen && !settings.keepAttached) {
      await detachDebugger(tabId);
    }
    if (wasAlreadyFrozen && prevOverlays) {
      await execInTab(
        tabId,
        (p) => window.__penguinShotContent?.restoreOverlays(p),
        [prevOverlays]
      ).catch(() => {});
    }
    await execInTab(tabId, () => window.__penguinShotContent?.restorePosition()).catch(() => {});
  }
}

async function startPickerOnTab(tabId, mode) {
  const locale = await getLocale();
  const tab = await chrome.tabs.get(tabId);
  if (!tab || isRestrictedUrl(tab.url)) {
    throw new Error(t(locale, 'errRestrictedCapture'));
  }
  const pickerMode = mode === 'element' ? 'element' : 'region';
  await ensureContentScript(tabId);

  if (mode === 'preview') {
    const preview = await captureFullPagePreview(tabId, locale);
    const labels = {
      hint: t(locale, 'cropperHint'),
      selectAll: t(locale, 'cropperSelectAll'),
      fit: t(locale, 'cropperFit'),
      cancel: t(locale, 'cropperCancel'),
      confirm: t(locale, 'cropperConfirm')
    };
    const started = await execInTab(
      tabId,
      (payload) => {
        if (typeof window.__penguinShotContent?.openFullPageCropper !== 'function') return false;
        window.__penguinShotContent.openFullPageCropper(payload);
        return true;
      },
      [{ ...preview, labels }]
    );
    if (!started) {
      throw new Error(t(locale, 'errActionFailed'));
    }
    return { ok: true, mode: 'region' };
  }

  const hint = t(locale, pickerMode === 'region' ? 'pickerRegionHint' : 'pickerElementHint');
  const started = await execInTab(
    tabId,
    (m, h) => {
      if (typeof window.__penguinShotContent?.startPicker !== 'function') return false;
      window.__penguinShotContent.startPicker(m, h);
      return true;
    },
    [pickerMode, hint]
  );
  if (!started) {
    throw new Error(t(locale, 'errActionFailed'));
  }
  return { ok: true, mode: pickerMode };
}

// Global keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  const tab = await getActiveTab();
  if (!tab || tab.id == null) return;

  try {
    if (command === 'capture-screenshot') {
      await dispatch(tab, { type: 'CAPTURE' });
    } else if (command === 'toggle-freeze') {
      await dispatch(tab, { type: 'TOGGLE_FREEZE' });
    } else if (command === 'capture-region') {
      await dispatch(tab, { type: 'START_PICKER', mode: 'region' });
    } else if (command === 'capture-element') {
      await dispatch(tab, { type: 'START_PICKER', mode: 'element' });
    } else if (command === 'capture-fullpage') {
      await dispatch(tab, { type: 'CAPTURE', options: { fullPage: true } });
    }
  } catch (err) {
    const locale = await getLocale();
    const prefix =
      command === 'capture-screenshot' || command === 'capture-fullpage'
        ? t(locale, 'errCapturePrefix')
        : '';
    if (!busyTabs.has(tab.id)) {
      await showToast(tab.id, prefix + (err.message || t(locale, 'errActionFailed')), 2800, true);
    }
  }
});

async function dispatch(tab, msg) {
  if (['CAPTURE', 'RESIZE_WINDOW', 'TOGGLE_FREEZE', 'TOGGLE_ATTACH', 'START_PICKER'].includes(msg?.type)) {
    if (tab?.id == null) throw new Error(t(await getLocale(), 'errNoTab'));
    return runExclusive(tab.id, () => handleMessage(tab, msg));
  }
  return handleMessage(tab, msg);
}

async function handleMessage(tab, msg) {
  switch (msg?.type) {
    case 'GET_STATE': {
      const settings = await getSettings();
      let currentMetrics = null;
      if (tab?.id != null && !isRestrictedUrl(tab.url)) {
        try {
          currentMetrics = FROZEN_TABS.get(tab.id)?.metrics || await getWindowMetrics(tab.id);
        } catch {
          // Ignore
        }
      }
      return {
        ok: true,
        settings,
        tabId: tab?.id ?? null,
        restricted: !tab || isRestrictedUrl(tab.url),
        frozen: tab?.id != null ? FROZEN_TABS.has(tab.id) : false,
        attached: tab?.id != null ? ATTACHED_TABS.has(tab.id) : false,
        currentMetrics
      };
    }

    case 'SAVE_SETTINGS': {
      const settings = await saveSettings(msg.patch || {});
      return { ok: true, settings };
    }

    case 'RESIZE_WINDOW': {
      if (tab?.id == null) throw new Error(t(await getLocale(), 'errNoTab'));
      const settings = await saveSettings({
        width: msg.width,
        height: msg.height,
        ...(typeof msg.mobilePreset === 'boolean' ? { mobilePreset: msg.mobilePreset } : {})
      });
      const res = await resizeViewportWindow(tab.id, settings.width, settings.height);
      const frozen = FROZEN_TABS.get(tab.id);
      if (frozen) {
        frozen.metrics.innerWidth = res.actualWidth;
        frozen.metrics.innerHeight = res.actualHeight;
      }
      return { ok: true, ...res };
    }

    case 'CAPTURE': {
      if (tab?.id == null) throw new Error(t(await getLocale(), 'errNoTab'));
      const res = await captureTab(tab.id, msg.options || {});
      return res;
    }

    case 'START_PICKER': {
      if (tab?.id == null) throw new Error(t(await getLocale(), 'errNoTab'));
      return startPickerOnTab(tab.id, msg.mode);
    }

    case 'PICKER_RESULT': {
      if (tab?.id == null) throw new Error(t(await getLocale(), 'errNoTab'));
      try {
        return await dispatch(tab, { type: 'CAPTURE', options: { clip: msg.clip, mode: msg.mode } });
      } catch (err) {
        const locale = await getLocale();
        if (!busyTabs.has(tab.id)) {
          await showToast(
            tab.id,
            t(locale, 'errCapturePrefix') + (err.message || t(locale, 'errCaptureFailed')),
            3000,
            true
          );
        }
        throw err;
      }
    }

    case 'TOGGLE_FREEZE': {
      const locale = await getLocale();
      if (!tab?.id) throw new Error(t(locale, 'errNoTab'));
      if (FROZEN_TABS.has(tab.id)) {
        const res = await unfreezeTab(tab.id);
        await showToast(tab.id, t(locale, 'statusUnfrozen'), 1500, false);
        return { ok: true, ...res, attached: ATTACHED_TABS.has(tab.id) };
      } else {
        const res = await freezeTab(tab.id);
        await showToast(tab.id, t(locale, 'statusFrozenNodes', { count: res.lockedNodes }), 1800, false);
        return { ok: true, ...res, attached: ATTACHED_TABS.has(tab.id) };
      }
    }

    case 'TOGGLE_ATTACH': {
      const locale = await getLocale();
      if (!tab?.id) throw new Error(t(locale, 'errNoTab'));
      if (isRestrictedUrl(tab.url)) {
        throw new Error(t(locale, 'errRestrictedReady'));
      }
      const enabled = Boolean(msg.enabled);
      const frozen = FROZEN_TABS.has(tab.id);
      if (enabled) {
        await attachDebugger(tab.id);
      } else if (!frozen) {
        await detachDebugger(tab.id);
      }
      await saveSettings({ keepAttached: enabled });
      return { ok: true, attached: ATTACHED_TABS.has(tab.id), frozen, keepAttached: enabled };
    }

    case 'OPEN_SHORTCUTS': {
      await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
      return { ok: true };
    }

    case 'GET_HISTORY': {
      return { ok: true, items: await getHistory() };
    }

    case 'OPEN_HISTORY_ITEM': {
      const locale = await getLocale();
      const item = await ensureDownloadExists(msg.downloadId, locale);
      if (chrome.downloads.open) {
        try {
          chrome.downloads.open(item.id);
        } catch {
          chrome.downloads.show(item.id);
        }
      } else {
        chrome.downloads.show(item.id);
      }
      return { ok: true };
    }

    case 'SHOW_HISTORY_ITEM': {
      const locale = await getLocale();
      const item = await ensureDownloadExists(msg.downloadId, locale);
      chrome.downloads.show(item.id);
      return { ok: true };
    }

    case 'DELETE_HISTORY_ITEM': {
      const list = (await getHistory()).filter((item) => item.id !== msg.id);
      await setHistory(list);
      return { ok: true, items: list };
    }

    case 'CLEAR_HISTORY': {
      await setHistory([]);
      return { ok: true, items: [] };
    }

    default:
      return { ok: false, error: t(await getLocale(), 'errUnknownMsg') };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabPromise = msg?.type === 'PICKER_RESULT' && sender?.tab ? Promise.resolve(sender.tab) : getActiveTab();
  tabPromise
    .then(tab => dispatch(tab, msg))
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true;
});
