import { DEFAULT_SETTINGS, normalizeSettings, SCALE_PRESETS, VIEWPORT_PRESET_GROUPS } from './presets.js';
import { COPYRIGHT_HOLDER, COPYRIGHT_YEAR, getLanguageMeta, resolveLocale, SUPPORTED_LANGUAGES, t } from './i18n.js';

const el = {
  app: document.getElementById('app'),
  currentSize: document.getElementById('currentSize'),
  historyTrigger: document.getElementById('historyTrigger'),
  historyPopover: document.getElementById('historyPopover'),
  historyList: document.getElementById('historyList'),
  clearHistoryBtn: document.getElementById('clearHistoryBtn'),
  settingsTrigger: document.getElementById('settingsTrigger'),
  attachDot: document.getElementById('attachDot'),
  sizeHint: document.getElementById('sizeHint'),
  sizeTrigger: document.getElementById('sizeTrigger'),
  sizeValue: document.getElementById('sizeValue'),
  sizeBadge: document.getElementById('sizeBadge'),
  resizeBtn: document.getElementById('resizeBtn'),
  outputPreview: document.getElementById('outputPreview'),
  scaleSegment: document.getElementById('scaleSegment'),
  captureSplit: document.getElementById('captureSplit'),
  captureBtn: document.getElementById('captureBtn'),
  captureLabel: document.getElementById('captureLabel'),
  captureMenuTrigger: document.getElementById('captureMenuTrigger'),
  capturePopover: document.getElementById('capturePopover'),
  modeViewportBtn: document.getElementById('modeViewportBtn'),
  modeFullPageBtn: document.getElementById('modeFullPageBtn'),
  modeRegionBtn: document.getElementById('modeRegionBtn'),
  modeElementBtn: document.getElementById('modeElementBtn'),
  freezeBtn: document.getElementById('freezeBtn'),
  freezeLabel: document.getElementById('freezeLabel'),
  statusToast: document.getElementById('statusToast'),
  statusText: document.getElementById('statusText'),
  backdrop: document.getElementById('backdrop'),
  sizePopover: document.getElementById('sizePopover'),
  scalePopover: document.getElementById('scalePopover'),
  settingsPopover: document.getElementById('settingsPopover'),
  widthInput: document.getElementById('widthInput'),
  heightInput: document.getElementById('heightInput'),
  swapBtn: document.getElementById('swapBtn'),
  presetTabs: document.getElementById('presetTabs'),
  presetGrid: document.getElementById('presetGrid'),
  savePresetForm: document.getElementById('savePresetForm'),
  presetNameInput: document.getElementById('presetNameInput'),
  cancelSavePresetBtn: document.getElementById('cancelSavePresetBtn'),
  savePresetTrigger: document.getElementById('savePresetTrigger'),
  popoverResizeBtn: document.getElementById('popoverResizeBtn'),
  popoverCaptureBtn: document.getElementById('popoverCaptureBtn'),
  popoverCaptureLabel: document.getElementById('popoverCaptureLabel'),
  scaleForm: document.getElementById('scaleForm'),
  scaleInput: document.getElementById('scaleInput'),
  lockStatesInput: document.getElementById('lockStatesInput'),
  enforceViewportInput: document.getElementById('enforceViewportInput'),
  keepAttachedInput: document.getElementById('keepAttachedInput'),
  attachHint: document.getElementById('attachHint'),
  langTrigger: document.getElementById('langTrigger'),
  langValue: document.getElementById('langValue'),
  subBackdrop: document.getElementById('subBackdrop'),
  langPopover: document.getElementById('langPopover'),
  closeLangPopover: document.getElementById('closeLangPopover'),
  langList: document.getElementById('langList'),
  previewPopover: document.getElementById('previewPopover'),
  previewTitle: document.getElementById('previewTitle'),
  closePreviewPopover: document.getElementById('closePreviewPopover'),
  previewStage: document.getElementById('previewStage'),
  previewImg: document.getElementById('previewImg'),
  previewMeta: document.getElementById('previewMeta'),
  previewShowBtn: document.getElementById('previewShowBtn'),
  previewOpenBtn: document.getElementById('previewOpenBtn'),
  shortcutsLink: document.getElementById('shortcutsLink'),
  copyrightText: document.getElementById('copyrightText'),
  versionText: document.getElementById('versionText')
};

const POPOVERS = {
  size: { panel: el.sizePopover, trigger: el.sizeTrigger, sheetClass: 'sheet-size' },
  capture: { panel: el.capturePopover, trigger: el.captureMenuTrigger, liftEl: el.captureSplit, sheetClass: '' },
  scale: { panel: el.scalePopover, trigger: null, sheetClass: '' },
  history: { panel: el.historyPopover, trigger: el.historyTrigger, sheetClass: 'sheet-history' },
  settings: { panel: el.settingsPopover, trigger: el.settingsTrigger, sheetClass: 'sheet-settings' }
};

let state = {
  settings: { ...DEFAULT_SETTINGS },
  locale: resolveLocale(DEFAULT_SETTINGS.language),
  activeGroup: 'ratio',
  activePopover: null,
  activeTriggerEl: null,
  activeLiftEl: null,
  langPopoverOpen: false,
  previewItem: null,
  lastTrigger: null,
  capturing: false,
  frozen: false,
  attached: false,
  restricted: false,
  currentMetrics: null
};

function tr(key, vars = null) {
  return t(state.locale, key, vars);
}

function applyStaticI18n() {
  document.documentElement.lang = state.locale;
  document.documentElement.dir = getLanguageMeta(state.locale).dir;
  document.title = tr('appName');
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = tr(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll('[data-i18n-aria]')) {
    node.setAttribute('aria-label', tr(node.dataset.i18nAria));
  }
  el.copyrightText.textContent = tr('copyright', { year: COPYRIGHT_YEAR, holder: COPYRIGHT_HOLDER });
  const version = chrome.runtime.getManifest?.().version || '1.0.0';
  el.versionText.textContent = `v${version}`;
  el.captureLabel.textContent = tr(state.capturing ? 'capturing' : 'capture');
  el.popoverCaptureLabel.textContent = tr(state.capturing ? 'capturing' : 'capture');

  const isMac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || '');
  for (const kbd of document.querySelectorAll('[data-shortcut-key]')) {
    const k = kbd.dataset.shortcutKey;
    kbd.textContent = isMac ? `⌥⇧${k}` : `Alt+Shift+${k}`;
  }
}

let toastTimer = null;

function showStatus(text, type = '', durationMs = type === 'error' ? 3200 : 2000) {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  el.statusText.textContent = text;
  el.statusToast.className = `status-toast${type ? ` is-${type}` : ''}`;
  el.statusToast.hidden = false;
  el.app.classList.add('has-status');
  if (durationMs > 0) {
    toastTimer = setTimeout(() => {
      el.statusToast.hidden = true;
      el.app.classList.remove('has-status');
      toastTimer = null;
    }, durationMs);
  }
}

function clearStatus() {
  if (state.restricted) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  el.statusToast.hidden = true;
  el.app.classList.remove('has-status');
}

function send(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: tr('errNoResponse') });
    });
  });
}

function readInputs(fields) {
  try {
    const values = Object.fromEntries(fields.map((key) => [key, el[`${key}Input`].value]));
    return normalizeSettings(values, { strict: true, locale: state.locale });
  } catch (err) {
    showStatus(err.message, 'error');
    return null;
  }
}

function formatScale(scale) {
  return `${Number(Number(scale).toFixed(3))}×`;
}

function getCustomPresets() {
  return Array.isArray(state.settings.customPresets) ? state.settings.customPresets : [];
}

function autoPresetLabel(w, h) {
  let a = Math.abs(Math.round(w));
  let b = Math.abs(Math.round(h));
  while (b) {
    const t = b;
    b = a % b;
    a = t;
  }
  const rw = Math.round(w / (a || 1));
  const rh = Math.round(h / (a || 1));
  return rw <= 32 && rh <= 32 ? `${rw}:${rh}` : `${w}×${h}`;
}

function findPresetLabel(width, height, mobilePreset) {
  const custom = getCustomPresets().find(
    (item) => item.width === width && item.height === height
  );
  if (custom) return custom.label;

  let fallback = '';
  for (const group of VIEWPORT_PRESET_GROUPS) {
    for (const item of group.items) {
      if (item.width === width && item.height === height) {
        if (Boolean(item.mobile) === Boolean(mobilePreset)) return item.label;
        if (!fallback) fallback = item.label;
      }
    }
  }
  return fallback;
}

function openSavePresetRow() {
  const inputs = readInputs(['width', 'height']);
  if (!inputs) return;
  el.presetNameInput.value = '';
  el.presetNameInput.placeholder = tr('presetNamePlaceholder', {
    label: autoPresetLabel(inputs.width, inputs.height)
  });
  el.savePresetForm.hidden = false;
  el.app.classList.add('is-saving-preset');
  requestAnimationFrame(() => el.presetNameInput.focus());
}

function closeSavePresetRow() {
  if (el.savePresetForm.hidden) return;
  el.savePresetForm.hidden = true;
  el.app.classList.remove('is-saving-preset');
  el.presetNameInput.value = '';
}

function openPopover(name, triggerOverride = null) {
  if (state.activePopover === name) {
    closePopover(true);
    return;
  }
  if (state.activePopover) {
    closePopover(false);
  }

  const target = POPOVERS[name];
  if (!target) return;

  const triggerEl = triggerOverride || target.trigger || null;
  const liftEl = target.liftEl || triggerEl;
  state.activePopover = name;
  state.lastTrigger = triggerEl || document.activeElement;
  state.activeTriggerEl = triggerEl;
  state.activeLiftEl = liftEl;

  if (triggerEl) {
    triggerEl.setAttribute('aria-expanded', 'true');
  }
  if (liftEl && name !== 'size') {
    liftEl.classList.add('is-popover-trigger');
  }
  if (target.sheetClass) {
    el.app.classList.add(target.sheetClass);
  }
  el.backdrop.hidden = false;
  target.panel.hidden = false;

  if (name === 'size') {
    closeSavePresetRow();
    el.widthInput.value = state.settings.width;
    el.heightInput.value = state.settings.height;
    renderPresetTabs(true);
    renderPresetGrid();
  } else if (name === 'scale') {
    el.scaleInput.value = state.settings.scale;
    requestAnimationFrame(() => {
      el.scaleInput.focus();
      el.scaleInput.select();
    });
  } else if (name === 'settings') {
    renderLangValue();
  } else if (name === 'history') {
    void loadAndRenderHistory();
  }
}

function closePopover(restoreFocus = true) {
  const name = state.activePopover;
  if (!name) return;

  if (state.langPopoverOpen) {
    closeLangPopover(false);
  }
  if (state.previewItem) {
    closePreviewPopover(false);
  }

  const target = POPOVERS[name];
  if (state.activeLiftEl) {
    state.activeLiftEl.classList.remove('is-popover-trigger');
    state.activeLiftEl = null;
  }
  if (state.activeTriggerEl) {
    state.activeTriggerEl.classList.remove('is-popover-trigger');
    state.activeTriggerEl.setAttribute('aria-expanded', 'false');
    state.activeTriggerEl = null;
  }

  if (target) {
    target.panel.hidden = true;
    if (target.trigger) {
      target.trigger.setAttribute('aria-expanded', 'false');
    }
    if (target.sheetClass) {
      el.app.classList.remove(target.sheetClass);
    }
  }

  if (name === 'size') {
    closeSavePresetRow();
  }

  el.backdrop.hidden = true;
  state.activePopover = null;

  if (restoreFocus && state.lastTrigger && typeof state.lastTrigger.focus === 'function') {
    state.lastTrigger.focus();
  }
  state.lastTrigger = null;
}

function renderSizeSummary() {
  const { width, height, mobilePreset } = state.settings;
  el.sizeValue.textContent = `${width} × ${height}`;
  const label = findPresetLabel(width, height, mobilePreset);
  el.sizeBadge.textContent = label;
  el.sizeBadge.hidden = !label;
}

function updateOutputPreview() {
  const { width, height, scale } = state.settings;
  const useCurrent = !state.settings.enforceViewport;
  if (useCurrent && !state.currentMetrics) {
    el.outputPreview.textContent = tr('followCurrentSize');
    return;
  }
  const w = useCurrent ? state.currentMetrics.innerWidth : width;
  const h = useCurrent ? state.currentMetrics.innerHeight : height;
  el.outputPreview.textContent = `${Math.round(w * scale)} × ${Math.round(h * scale)}`;
}

function syncSegmentIndicator(container, immediate = false) {
  const indicator = container.querySelector('.segment-indicator');
  const activeBtn = container.querySelector('button.is-active');
  if (!indicator || !activeBtn) return;

  const width = activeBtn.offsetWidth;
  if (!width) return;

  const left = activeBtn.offsetLeft;
  const shouldSnap = immediate || !indicator.classList.contains('is-ready');
  if (shouldSnap) {
    indicator.classList.add('no-transition');
  }
  indicator.style.width = `${width}px`;
  indicator.style.transform = `translateX(${left}px)`;
  indicator.classList.add('is-ready');
  if (shouldSnap) {
    void indicator.offsetWidth;
    indicator.classList.remove('no-transition');
  }
}

const PRESET_TAB_KEYS = {
  ratio: 'tabRatio',
  desktop: 'tabDesktop',
  iphone: 'tabIphone',
  custom: 'tabCustom'
};

function renderPresetTabs(immediate = false) {
  const groups = [
    ...VIEWPORT_PRESET_GROUPS.map((g) => g.id),
    'custom'
  ];

  if (!el.presetTabs.querySelector('.segment-indicator')) {
    el.presetTabs.innerHTML = '';
    const indicator = document.createElement('span');
    indicator.className = 'segment-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    el.presetTabs.appendChild(indicator);

    for (const id of groups) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.groupId = id;
      btn.setAttribute('role', 'tab');
      btn.addEventListener('click', () => {
        state.activeGroup = id;
        renderPresetTabs(false);
        renderPresetGrid();
      });
      el.presetTabs.appendChild(btn);
    }
  }

  for (const btn of el.presetTabs.querySelectorAll('button[data-group-id]')) {
    const id = btn.dataset.groupId;
    btn.textContent = tr(PRESET_TAB_KEYS[id]);
    const active = state.activeGroup === id;
    btn.setAttribute('aria-selected', String(active));
    btn.classList.toggle('is-active', active);
  }

  syncSegmentIndicator(el.presetTabs, immediate);
}

let resizing = false;
let queuedResize = false;

async function ensurePopoverDimsCommitted() {
  const changed =
    el.widthInput.value === '' ||
    el.heightInput.value === '' ||
    Number(el.widthInput.value) !== state.settings.width ||
    Number(el.heightInput.value) !== state.settings.height;
  return changed ? commitCustomDimensions(false) : true;
}

async function performResize(fromPopover = false) {
  if (fromPopover && !(await ensurePopoverDimsCommitted())) return;
  if (state.restricted) return;
  if (resizing) {
    queuedResize = true;
    return;
  }

  resizing = true;
  el.resizeBtn.disabled = true;
  el.popoverResizeBtn.disabled = true;

  try {
    do {
      queuedResize = false;
      const { width, height, mobilePreset } = state.settings;
      const res = await send({
        type: 'RESIZE_WINDOW',
        width,
        height,
        mobilePreset: Boolean(mobilePreset)
      });

      if (res.ok) {
        state.currentMetrics = { innerWidth: res.actualWidth, innerHeight: res.actualHeight };
        renderCurrentMetrics();
        updateOutputPreview();
        if (!queuedResize) {
          if (res.clamped) {
            showStatus(tr('statusClamped', { w: res.actualWidth, h: res.actualHeight }));
          } else {
            showStatus(tr('statusResized', { w: res.actualWidth, h: res.actualHeight }), 'ok');
          }
        }
      } else if (!queuedResize) {
        showStatus(res.error || tr('errResizeFailed'), 'error');
      }
    } while (queuedResize);
  } finally {
    resizing = false;
    el.resizeBtn.disabled = state.restricted;
    el.popoverResizeBtn.disabled = state.restricted;
  }
}

async function selectPreset(item) {
  const patch = {
    width: item.width,
    height: item.height,
    mobilePreset: Boolean(item.mobile)
  };
  Object.assign(state.settings, patch);
  el.widthInput.value = item.width;
  el.heightInput.value = item.height;
  renderSizeSummary();
  renderPresetGrid();
  updateOutputPreview();
  clearStatus();
  if (state.restricted) {
    await send({ type: 'SAVE_SETTINGS', patch });
    return;
  }
  await performResize(false);
}

async function deleteCustomPreset(id) {
  const next = getCustomPresets().filter((item) => item.id !== id);
  state.settings.customPresets = next;
  renderPresetGrid();
  renderSizeSummary();
  await send({ type: 'SAVE_SETTINGS', patch: { customPresets: next } });
}

function renderPresetGrid() {
  const isCustomTab = state.activeGroup === 'custom';
  const group = VIEWPORT_PRESET_GROUPS.find((g) => g.id === state.activeGroup) || VIEWPORT_PRESET_GROUPS[0];
  const items = isCustomTab ? getCustomPresets() : group.items;
  const { width, height, mobilePreset } = state.settings;
  el.presetGrid.innerHTML = '';

  if (isCustomTab && items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'preset-empty';
    const title = document.createElement('span');
    title.textContent = tr('emptyCustomTitle');
    const hint = document.createElement('small');
    hint.textContent = tr('emptyCustomHint');
    empty.appendChild(title);
    empty.appendChild(hint);
    el.presetGrid.appendChild(empty);
    return;
  }

  for (const item of items) {
    const selected = isCustomTab
      ? width === item.width && height === item.height
      : width === item.width && height === item.height && Boolean(item.mobile) === Boolean(mobilePreset);

    const card = document.createElement('div');
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.className = `preset-item${isCustomTab ? ' is-custom' : ''}${selected ? ' is-selected' : ''}`;

    const labelEl = document.createElement('span');
    labelEl.className = 'p-label';
    labelEl.textContent = item.label;

    const subEl = document.createElement('span');
    subEl.className = 'p-sub';
    subEl.textContent = item.sub || `${item.width}×${item.height}`;

    card.appendChild(labelEl);
    card.appendChild(subEl);

    card.addEventListener('click', () => void selectPreset(item));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void selectPreset(item);
      }
    });

    if (isCustomTab) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'preset-del';
      del.setAttribute('aria-label', tr('deletePresetAria', { label: item.label }));
      del.innerHTML =
        '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        void deleteCustomPreset(item.id);
      });
      card.appendChild(del);
    }

    el.presetGrid.appendChild(card);
  }
}

function renderScaleSegment(immediate = false) {
  const cur = state.settings.scale;
  const isPreset = SCALE_PRESETS.some((s) => Math.abs(s - cur) < 0.001);

  if (!el.scaleSegment.querySelector('.segment-indicator')) {
    el.scaleSegment.innerHTML = '';
    const indicator = document.createElement('span');
    indicator.className = 'segment-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    el.scaleSegment.appendChild(indicator);

    for (const s of SCALE_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.scale = String(s);
      btn.setAttribute('role', 'radio');
      btn.textContent = `${s}×`;
      btn.addEventListener('click', async () => {
        state.settings.scale = s;
        el.scaleInput.value = s;
        renderScaleSegment(false);
        updateOutputPreview();
        clearStatus();
        await send({ type: 'SAVE_SETTINGS', patch: { scale: s } });
      });
      el.scaleSegment.appendChild(btn);
    }

    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.dataset.scale = 'custom';
    customBtn.setAttribute('role', 'radio');
    customBtn.setAttribute('aria-haspopup', 'dialog');
    customBtn.addEventListener('click', () => {
      openPopover('scale', customBtn);
    });
    el.scaleSegment.appendChild(customBtn);
  }

  for (const btn of el.scaleSegment.querySelectorAll('button[data-scale]')) {
    const val = btn.dataset.scale;
    if (val === 'custom') {
      btn.setAttribute('aria-checked', String(!isPreset));
      btn.classList.toggle('is-active', !isPreset);
      btn.textContent = isPreset ? tr('custom') : formatScale(cur);
    } else {
      const active = Math.abs(Number(val) - cur) < 0.001;
      btn.setAttribute('aria-checked', String(active));
      btn.classList.toggle('is-active', active);
    }
  }

  syncSegmentIndicator(el.scaleSegment, immediate);
}

function openDownloadFile(downloadId) {
  if (downloadId == null) {
    showStatus(tr('historyFileMissing'), 'error');
    return;
  }
  const id = Number(downloadId);
  try {
    chrome.downloads.open(id, () => {
      const err = chrome.runtime.lastError;
      if (!err) return;
      if (/exist|deleted|removed|not found|invalid/i.test(err.message || '')) {
        showStatus(tr('historyFileMissing'), 'error');
      } else {
        chrome.downloads.show(id);
      }
    });
  } catch {
    chrome.downloads.show(id);
  }
}

function showDownloadInFolder(downloadId) {
  if (downloadId == null) {
    showStatus(tr('historyFileMissing'), 'error');
    return;
  }
  chrome.downloads.search({ id: Number(downloadId) }, (results) => {
    const found = results && results[0];
    if (!found || found.exists === false) {
      showStatus(tr('historyFileMissing'), 'error');
      return;
    }
    chrome.downloads.show(found.id);
  });
}

function openPreviewPopover(item) {
  if (!item || !item.thumb) {
    openDownloadFile(item?.downloadId);
    return;
  }
  state.previewItem = item;
  el.previewTitle.textContent = `${item.width} × ${item.height} · ${formatScale(item.scale)}`;
  const timeStr = formatRelativeTime(item.createdAt || Date.now());
  const label = (item.title || '').trim() || item.filename || '';
  el.previewMeta.textContent = label ? `${timeStr} · ${label}` : timeStr;
  el.previewStage.classList.toggle('is-tall', item.height > item.width * 1.15);
  el.previewStage.scrollTop = 0;
  el.previewImg.src = item.thumb;
  el.subBackdrop.hidden = false;
  el.previewPopover.hidden = false;
}

function closePreviewPopover(restoreFocus = false) {
  if (!state.previewItem) return;
  state.previewItem = null;
  el.previewPopover.hidden = true;
  if (!state.langPopoverOpen) {
    el.subBackdrop.hidden = true;
  }
  el.previewImg.removeAttribute('src');
  if (restoreFocus) {
    el.historyTrigger.focus();
  }
}

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return tr('historyJustNow');
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return tr('historyMinsAgo', { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return tr('historyHoursAgo', { n: hours });
  return tr('historyDaysAgo', { n: Math.floor(hours / 24) });
}

function renderHistoryList(items) {
  el.historyList.innerHTML = '';
  el.clearHistoryBtn.hidden = items.length === 0;

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.innerHTML =
      '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-6 6-2-2-5 5"/></svg>';
    const title = document.createElement('span');
    title.textContent = tr('historyEmptyTitle');
    const hint = document.createElement('small');
    hint.textContent = tr('historyEmptyHint');
    empty.appendChild(title);
    empty.appendChild(hint);
    el.historyList.appendChild(empty);
    return;
  }

  const folderSvg =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>';
  const closeSvg =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  const imgSvg =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-6 6"/></svg>';

  const zoomSvg =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/><path d="M11 8v6M8 11h6"/></svg>';

  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'history-item';
    row.setAttribute('role', 'button');
    row.tabIndex = 0;

    if (item.thumb) {
      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'history-thumb-btn';
      thumbBtn.setAttribute('aria-label', tr('historyPreviewAria'));
      const img = document.createElement('img');
      img.className = 'history-thumb';
      img.src = item.thumb;
      img.alt = '';
      const overlay = document.createElement('span');
      overlay.className = 'history-thumb-overlay';
      overlay.setAttribute('aria-hidden', 'true');
      overlay.innerHTML = zoomSvg;
      thumbBtn.appendChild(img);
      thumbBtn.appendChild(overlay);
      thumbBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openPreviewPopover(item);
      });
      row.appendChild(thumbBtn);
    } else {
      const ph = document.createElement('div');
      ph.className = 'history-thumb-placeholder';
      ph.innerHTML = imgSvg;
      row.appendChild(ph);
    }

    const info = document.createElement('div');
    info.className = 'history-info';

    const top = document.createElement('div');
    top.className = 'history-top';

    const dim = document.createElement('span');
    dim.className = 'history-dim';
    dim.textContent = `${item.width}×${item.height} · ${formatScale(item.scale)}`;
    top.appendChild(dim);

    if (item.mode === 'region' || item.mode === 'element' || item.mode === 'fullpage') {
      const tag = document.createElement('span');
      tag.className = 'history-tag';
      const key =
        item.mode === 'element'
          ? 'modeShortElement'
          : item.mode === 'fullpage'
            ? 'modeShortFullPage'
            : 'modeShortRegion';
      tag.textContent = tr(key);
      top.appendChild(tag);
    }

    const sub = document.createElement('div');
    sub.className = 'history-sub';
    const timeStr = formatRelativeTime(item.createdAt || Date.now());
    const label = (item.title || '').trim() || item.filename || '';
    sub.textContent = label ? `${timeStr} · ${label}` : timeStr;

    info.appendChild(top);
    info.appendChild(sub);
    row.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'history-actions';

    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.className = 'history-act-btn';
    showBtn.setAttribute('aria-label', tr('historyShowFolderAria'));
    showBtn.innerHTML = folderSvg;
    showBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showDownloadInFolder(item.downloadId);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'history-act-btn is-danger';
    delBtn.setAttribute('aria-label', tr('historyDeleteAria'));
    delBtn.innerHTML = closeSvg;
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const stored = await chrome.storage.local.get({ captureHistory: [] });
      const next = (Array.isArray(stored.captureHistory) ? stored.captureHistory : []).filter(
        (entry) => entry.id !== item.id
      );
      await chrome.storage.local.set({ captureHistory: next });
      renderHistoryList(next);
    });

    actions.appendChild(showBtn);
    actions.appendChild(delBtn);
    row.appendChild(actions);

    const openItem = () => openDownloadFile(item.downloadId);
    row.addEventListener('click', () => openItem());
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openItem();
      }
    });

    el.historyList.appendChild(row);
  }
}

async function loadAndRenderHistory() {
  const stored = await chrome.storage.local.get({ captureHistory: [] });
  const items = Array.isArray(stored.captureHistory) ? stored.captureHistory : [];
  renderHistoryList(items);
}

function renderLangValue() {
  const saved = state.settings.language || 'auto';
  const meta = getLanguageMeta(state.locale);
  el.langValue.textContent =
    saved === 'auto' ? tr('langAutoValue', { name: meta.native }) : meta.native;
}

function renderLangList() {
  const cur = state.settings.language || 'auto';
  el.langList.innerHTML = '';

  const checkSvg =
    '<svg class="lang-check" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';

  const addOption = (value, label) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'option');
    const selected = cur === value;
    btn.setAttribute('aria-selected', String(selected));
    btn.className = `lang-item${selected ? ' is-selected' : ''}`;
    btn.innerHTML = `<span>${label}</span>${checkSvg}`;
    btn.addEventListener('click', async () => {
      state.settings.language = value;
      state.locale = resolveLocale(value);
      applyStaticI18n();
      renderLangValue();
      renderScaleSegment(true);
      renderCurrentMetrics();
      renderConnectionAndFreeze();
      updateOutputPreview();
      if (state.restricted) {
        showStatus(tr('statusRestricted'), 'error', 0);
      }
      closeLangPopover(true);
      await send({ type: 'SAVE_SETTINGS', patch: { language: value } });
    });
    el.langList.appendChild(btn);
    return btn;
  };

  addOption('auto', tr('langAuto'));
  const divider = document.createElement('div');
  divider.className = 'lang-divider';
  el.langList.appendChild(divider);

  let selectedBtn = null;
  for (const lang of SUPPORTED_LANGUAGES) {
    const btn = addOption(lang.code, lang.native);
    if (cur === lang.code) selectedBtn = btn;
  }

  if (selectedBtn) {
    requestAnimationFrame(() => selectedBtn.scrollIntoView({ block: 'nearest' }));
  }
}

function openLangPopover() {
  if (state.langPopoverOpen) {
    closeLangPopover(true);
    return;
  }
  state.langPopoverOpen = true;
  el.langTrigger.setAttribute('aria-expanded', 'true');
  renderLangList();
  el.subBackdrop.hidden = false;
  el.langPopover.hidden = false;
}

function closeLangPopover(restoreFocus = true) {
  if (!state.langPopoverOpen) return;
  state.langPopoverOpen = false;
  el.langPopover.hidden = true;
  el.subBackdrop.hidden = true;
  el.langTrigger.setAttribute('aria-expanded', 'false');
  if (restoreFocus) {
    el.langTrigger.focus();
  }
}

function renderConnectionAndFreeze() {
  el.freezeBtn.setAttribute('aria-pressed', String(state.frozen));
  el.freezeLabel.textContent = tr(state.frozen ? 'unfreeze' : 'freeze');
  el.sizeHint.textContent = state.frozen ? tr('frozenTag') : '';
  el.sizeHint.style.color = state.frozen ? 'var(--primary)' : '';

  el.attachDot.hidden = !state.attached;
  el.keepAttachedInput.checked = Boolean(state.settings.keepAttached);
  el.attachHint.textContent = state.attached
    ? tr('optKeepReadyHintOn')
    : state.settings.keepAttached
      ? tr('optKeepReadyHintPending')
      : tr('optKeepReadyHintOff');
}

function renderCurrentMetrics() {
  if (state.currentMetrics) {
    el.currentSize.textContent = `${state.currentMetrics.innerWidth}×${state.currentMetrics.innerHeight}`;
  } else {
    el.currentSize.textContent = state.restricted ? tr('restrictedShort') : '--×--';
  }
}

function syncFormFromState() {
  const { settings } = state;
  state.locale = resolveLocale(settings.language);
  applyStaticI18n();

  el.widthInput.value = settings.width;
  el.heightInput.value = settings.height;
  el.scaleInput.value = settings.scale;
  el.lockStatesInput.checked = Boolean(settings.lockStates);
  el.enforceViewportInput.checked = Boolean(settings.enforceViewport);

  // Switch active preset tab to match current preset when applicable
  if (getCustomPresets().some((i) => i.width === settings.width && i.height === settings.height)) {
    state.activeGroup = 'custom';
  } else {
    for (const group of VIEWPORT_PRESET_GROUPS) {
      if (group.items.some((i) => i.width === settings.width && i.height === settings.height && Boolean(i.mobile) === Boolean(settings.mobilePreset))) {
        state.activeGroup = group.id;
        break;
      }
    }
  }

  renderCurrentMetrics();
  renderSizeSummary();
  renderScaleSegment(true);
  renderConnectionAndFreeze();
  renderLangValue();
  updateOutputPreview();

  if (state.restricted) {
    el.resizeBtn.disabled = true;
    el.captureBtn.disabled = true;
    el.captureMenuTrigger.disabled = true;
    el.popoverResizeBtn.disabled = true;
    el.popoverCaptureBtn.disabled = true;
    el.freezeBtn.disabled = true;
    el.keepAttachedInput.disabled = true;
    showStatus(tr('statusRestricted'), 'error', 0);
  }
}

async function refreshMetrics() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const res = await send({ type: 'GET_STATE' });
  if (!res.ok) return;
  state.attached = Boolean(res.attached);
  state.frozen = Boolean(res.frozen);
  if (res.currentMetrics) {
    state.currentMetrics = res.currentMetrics;
    renderCurrentMetrics();
  }
  renderConnectionAndFreeze();
  updateOutputPreview();
}

async function commitCustomDimensions(preserveMobile = false) {
  const inputs = readInputs(['width', 'height']);
  if (!inputs) return false;
  const mobilePreset = preserveMobile && Boolean(state.settings.mobilePreset);
  const patch = { width: inputs.width, height: inputs.height, mobilePreset };
  Object.assign(state.settings, patch);
  el.widthInput.value = inputs.width;
  el.heightInput.value = inputs.height;
  renderSizeSummary();
  renderPresetGrid();
  updateOutputPreview();
  clearStatus();
  await send({ type: 'SAVE_SETTINGS', patch });
  return true;
}

function bindEvents() {
  el.sizeTrigger.addEventListener('click', () => openPopover('size'));
  el.captureMenuTrigger.addEventListener('click', () => openPopover('capture'));
  el.historyTrigger.addEventListener('click', () => openPopover('history'));
  el.clearHistoryBtn.addEventListener('click', async () => {
    await chrome.storage.local.set({ captureHistory: [] });
    renderHistoryList([]);
  });
  el.settingsTrigger.addEventListener('click', () => openPopover('settings'));
  el.langTrigger.addEventListener('click', () => openLangPopover());
  el.subBackdrop.addEventListener('click', () => {
    if (state.previewItem) closePreviewPopover(false);
    if (state.langPopoverOpen) closeLangPopover(true);
  });
  el.closeLangPopover.addEventListener('click', () => closeLangPopover(true));
  el.closePreviewPopover.addEventListener('click', () => closePreviewPopover(false));
  el.previewShowBtn.addEventListener('click', () => {
    if (state.previewItem) showDownloadInFolder(state.previewItem.downloadId);
  });
  el.previewOpenBtn.addEventListener('click', () => {
    if (state.previewItem) openDownloadFile(state.previewItem.downloadId);
  });
  el.backdrop.addEventListener('click', () => closePopover(true));

  async function startPicker(mode) {
    closePopover(false);
    if (mode === 'preview') {
      el.captureBtn.disabled = true;
      el.captureMenuTrigger.disabled = true;
      el.captureLabel.textContent = tr('preparingPreview');
    }
    const res = await send({ type: 'START_PICKER', mode });
    if (res.ok) {
      window.close();
      return;
    }
    if (mode === 'preview') {
      el.captureBtn.disabled = state.restricted;
      el.captureMenuTrigger.disabled = state.restricted;
      el.captureLabel.textContent = tr('capture');
    }
    showStatus(res.error || tr('errCaptureFailed'), 'error');
  }

  el.modeViewportBtn.addEventListener('click', () => {
    closePopover(false);
    void performCapture(false);
  });
  el.modeFullPageBtn.addEventListener('click', () => {
    closePopover(false);
    void performCapture(false, { fullPage: true });
  });
  el.modeRegionBtn.addEventListener('click', e => void startPicker(e.shiftKey ? 'preview' : 'region'));
  el.modeElementBtn.addEventListener('click', () => void startPicker('element'));

  for (const btn of document.querySelectorAll('[data-close-popover]')) {
    btn.addEventListener('click', () => closePopover(true));
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.previewItem) {
        e.preventDefault();
        e.stopPropagation();
        closePreviewPopover(false);
        return;
      }
      if (state.langPopoverOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeLangPopover(true);
        return;
      }
      if (!el.savePresetForm.hidden) {
        e.preventDefault();
        e.stopPropagation();
        closeSavePresetRow();
        el.savePresetTrigger.focus();
        return;
      }
      if (state.activePopover) {
        e.preventDefault();
        e.stopPropagation();
        closePopover(true);
      }
    }
  });

  el.widthInput.addEventListener('change', () => void commitCustomDimensions(false));
  el.heightInput.addEventListener('change', () => void commitCustomDimensions(false));

  const onDimKeydown = async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (await commitCustomDimensions(false)) {
        closePopover(true);
      }
    }
  };
  el.widthInput.addEventListener('keydown', onDimKeydown);
  el.heightInput.addEventListener('keydown', onDimKeydown);

  el.swapBtn.addEventListener('click', async () => {
    const w = el.widthInput.value;
    el.widthInput.value = el.heightInput.value;
    el.heightInput.value = w;
    await commitCustomDimensions(true);
  });

  el.savePresetTrigger.addEventListener('click', () => {
    if (el.savePresetForm.hidden) {
      openSavePresetRow();
    } else {
      closeSavePresetRow();
    }
  });

  el.cancelSavePresetBtn.addEventListener('click', () => {
    closeSavePresetRow();
    el.savePresetTrigger.focus();
  });

  el.savePresetForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!(await commitCustomDimensions(true))) return;
    const { width, height, mobilePreset } = state.settings;
    const rawName = el.presetNameInput.value.trim();
    const label = rawName || autoPresetLabel(width, height);
    const list = getCustomPresets().slice();
    const existingIdx = list.findIndex((item) => item.width === width && item.height === height);
    if (existingIdx >= 0) {
      list[existingIdx] = { ...list[existingIdx], label, mobile: Boolean(mobilePreset) };
    } else {
      list.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        width,
        height,
        mobile: Boolean(mobilePreset)
      });
    }
    state.settings.customPresets = list;
    state.activeGroup = 'custom';
    closeSavePresetRow();
    renderPresetTabs();
    renderPresetGrid();
    renderSizeSummary();
    await send({ type: 'SAVE_SETTINGS', patch: { customPresets: list } });
    showStatus(tr('statusPresetSaved', { label }), 'ok');
  });

  el.popoverResizeBtn.addEventListener('click', () => void performResize(true));
  el.popoverCaptureBtn.addEventListener('click', () => void performCapture(true));

  el.scaleForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const inputs = readInputs(['scale']);
    if (!inputs) return;
    state.settings.scale = inputs.scale;
    el.scaleInput.value = inputs.scale;
    renderScaleSegment();
    updateOutputPreview();
    clearStatus();
    closePopover(true);
    await send({ type: 'SAVE_SETTINGS', patch: { scale: inputs.scale } });
  });

  el.lockStatesInput.addEventListener('change', async () => {
    const lockStates = el.lockStatesInput.checked;
    state.settings.lockStates = lockStates;
    await send({ type: 'SAVE_SETTINGS', patch: { lockStates } });
  });

  el.enforceViewportInput.addEventListener('change', async () => {
    const enforceViewport = el.enforceViewportInput.checked;
    state.settings.enforceViewport = enforceViewport;
    updateOutputPreview();
    await send({ type: 'SAVE_SETTINGS', patch: { enforceViewport } });
  });

  el.keepAttachedInput.addEventListener('change', async () => {
    el.keepAttachedInput.disabled = true;
    const res = await send({ type: 'TOGGLE_ATTACH', enabled: el.keepAttachedInput.checked });
    el.keepAttachedInput.disabled = false;
    if (res.ok) {
      state.attached = Boolean(res.attached);
      state.frozen = Boolean(res.frozen);
      state.settings.keepAttached = res.keepAttached;
      renderConnectionAndFreeze();
      void refreshMetrics();
      showStatus(
        res.keepAttached ? tr('statusReadyOn') : res.frozen ? tr('statusReadyPendingOff') : tr('statusReadyOff'),
        'ok'
      );
    } else {
      renderConnectionAndFreeze();
      showStatus(res.error || tr('errToggleFailed'), 'error');
    }
  });

  async function performCapture(fromPopover = false, extraOptions = {}) {
    if (fromPopover && !(await ensurePopoverDimsCommitted())) return;
    const { width, height, scale, lockStates, enforceViewport, mobilePreset } = state.settings;
    state.capturing = true;
    el.captureBtn.disabled = true;
    el.captureMenuTrigger.disabled = true;
    el.popoverCaptureBtn.disabled = true;
    el.captureLabel.textContent = tr('capturing');
    el.popoverCaptureLabel.textContent = tr('capturing');

    const res = await send({
      type: 'CAPTURE',
      options: {
        width,
        height,
        scale,
        lockStates: Boolean(lockStates),
        enforceViewport: Boolean(enforceViewport),
        mobilePreset: Boolean(mobilePreset),
        ...extraOptions
      }
    });
    state.capturing = false;
    el.captureBtn.disabled = false;
    el.captureMenuTrigger.disabled = false;
    el.popoverCaptureBtn.disabled = false;
    el.captureLabel.textContent = tr('capture');
    el.popoverCaptureLabel.textContent = tr('capture');

    if (state.settings.keepAttached && !state.attached) {
      void refreshMetrics();
    }

    if (res.ok) {
      if (fromPopover) closePopover(true);
      showStatus(tr('statusSavedShot', { w: res.outputWidth, h: res.outputHeight }), 'ok');
    } else {
      showStatus(res.error || tr('errCaptureFailed'), 'error');
    }
  }

  el.resizeBtn.addEventListener('click', () => void performResize(false));
  el.captureBtn.addEventListener('click', () => {
    if (state.activePopover === 'capture') closePopover(false);
    void performCapture(false);
  });

  el.freezeBtn.addEventListener('click', async () => {
    el.freezeBtn.disabled = true;
    const res = await send({ type: 'TOGGLE_FREEZE' });
    el.freezeBtn.disabled = false;

    if (res.ok) {
      state.frozen = Boolean(res.frozen);
      state.attached = Boolean(res.attached);
      renderConnectionAndFreeze();
      void refreshMetrics();
      showStatus(tr(state.frozen ? 'statusFrozen' : 'statusUnfrozen'), 'ok');
    } else {
      showStatus(res.error || tr('errActionFailed'), 'error');
    }
  });

  el.shortcutsLink.addEventListener('click', () => {
    send({ type: 'OPEN_SHORTCUTS' });
  });
}

async function init() {
  bindEvents();
  const res = await send({ type: 'GET_STATE' });
  if (res.ok) {
    state.settings = res.settings;
    state.frozen = Boolean(res.frozen);
    state.attached = Boolean(res.attached);
    state.restricted = Boolean(res.restricted);
    state.currentMetrics = res.currentMetrics;
  }
  if (chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.captureHistory && state.activePopover === 'history') {
        const next = Array.isArray(changes.captureHistory.newValue) ? changes.captureHistory.newValue : [];
        renderHistoryList(next);
      }
    });
  }

  syncFormFromState();
}

init();
