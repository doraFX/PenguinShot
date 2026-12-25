(() => {
  if (window.__penguinShotContent && window.__penguinShotContent.version === 5) {
    return;
  }

  const PSEUDO_STATES = ['hover', 'active', 'focus', 'focus-visible', 'focus-within'];
  const BLOCKED_EVENTS = [
    'click', 'dblclick', 'auxclick', 'contextmenu', 'mousedown', 'mouseup',
    'mousemove', 'mouseenter', 'mouseleave', 'mouseover', 'mouseout',
    'pointerdown', 'pointerup', 'pointermove', 'pointerrawupdate', 'pointerenter',
    'pointerleave', 'pointerover', 'pointerout', 'pointercancel',
    'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'scroll', 'scrollend',
    'keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'submit',
    'reset', 'paste', 'cut', 'copy', 'dragstart', 'drag', 'dragenter', 'dragover',
    'dragleave', 'dragend', 'drop', 'selectstart', 'focus', 'focusin', 'focusout', 'blur'
  ];
  const NATIVE_SCROLL = new Set(['wheel', 'touchstart', 'touchmove', 'touchend', 'touchcancel']);
  const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'PageUp', 'PageDown', 'Home', 'End', ' ']);

  const STYLE_ID = '__ps-freeze-style__';
  const BADGE_ID = '__ps-freeze-badge__';
  const TOAST_ID = '__ps-toast__';
  const PICKER_ID = '__ps-picker__';
  const UI_FONT = '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Noto Sans SC", sans-serif';

  let frozen = false;
  let pausedAnimations = [];
  let pausedMedia = [];
  let pausedSvg = [];
  let toastTimer = null;
  let pickerCleanup = null;

  // Registered at document_start so even capture listeners on window run after us.
  // The picker normally uses window listeners. Route them directly while frozen
  // so the page never needs to receive the original pointer or keyboard event.
  let pickerHandlers = null;
  let cropperRoot = null;

  function blockEvent(e) {
    if (!frozen) return;
    // Only the picker needs a non-passive wheel listener. Keep normal browsing
    // off the blocking wheel path, including when the extension is idle.
    if (e.type === 'wheel' && pickerHandlers?.has('wheel')) return;
    if (cropperRoot && e.composedPath().includes(cropperRoot)) return;
    const handler = pickerHandlers?.get(e.type);
    e.stopImmediatePropagation();
    if (handler) handler(e);
    if (!e.cancelable || NATIVE_SCROLL.has(e.type)) return;
    // Preserve browser and extension shortcuts after isolating page listeners.
    if (e.type.startsWith('key') && (e.ctrlKey || e.metaKey || e.altKey)) return;
    if (e.type === 'keydown' && SCROLL_KEYS.has(e.key) && !e.defaultPrevented &&
        (e.target === document.body || e.target === document.documentElement)) return;
    e.preventDefault();
  }

  for (const type of BLOCKED_EVENTS) {
    window.addEventListener(type, blockEvent, {
      capture: true, passive: type === 'wheel' || type.startsWith('touch')
    });
  }

  function ensureBadge() {
    let el = document.getElementById(BADGE_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = BADGE_ID;
      el.setAttribute('data-ps-overlay', '1');
      Object.assign(el.style, {
        position: 'fixed',
        top: '14px',
        right: '14px',
        zIndex: '2147483647',
        padding: '7px 12px',
        borderRadius: '999px',
        background: 'rgba(255, 255, 255, 0.9)',
        color: '#1d1d1f',
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Noto Sans SC", sans-serif',
        fontSize: '12px',
        fontWeight: '500',
        lineHeight: '1',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.05)',
        border: '1px solid rgba(0, 113, 227, 0.25)',
        backdropFilter: 'blur(14px)',
        pointerEvents: 'none',
        userSelect: 'none',
        display: 'none',
        alignItems: 'center',
        gap: '6px'
      });
      const dot = document.createElement('span');
      Object.assign(dot.style, {
        width: '6px',
        height: '6px',
        borderRadius: '50%',
        background: '#0071e3',
        flexShrink: '0'
      });
      const text = document.createElement('span');
      text.setAttribute('data-ps-badge-text', '1');
      text.textContent = '已冻结 · 按 Alt+Shift+F 恢复';
      el.appendChild(dot);
      el.appendChild(text);
      document.documentElement.appendChild(el);
    }
    return el;
  }

  function ensureToast() {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      el.setAttribute('data-ps-overlay', '1');
      Object.assign(el.style, {
        position: 'fixed',
        bottom: '16px',
        right: '16px',
        zIndex: '2147483647',
        padding: '9px 14px',
        borderRadius: '11px',
        background: 'rgba(255, 255, 255, 0.92)',
        color: '#1d1d1f',
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Noto Sans SC", sans-serif',
        fontSize: '12px',
        fontWeight: '500',
        lineHeight: '1.3',
        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.13), 0 1px 3px rgba(0, 0, 0, 0.06)',
        border: '1px solid rgba(0, 0, 0, 0.08)',
        backdropFilter: 'blur(14px)',
        pointerEvents: 'none',
        userSelect: 'none',
        opacity: '0',
        transform: 'translateY(6px)',
        transition: 'opacity 160ms ease, transform 160ms ease',
        display: 'none'
      });
      document.documentElement.appendChild(el);
    }
    return el;
  }

  function clearPseudoTags() {
    const tagged = document.querySelectorAll('[data-ps-pseudo]');
    for (const el of tagged) {
      el.removeAttribute('data-ps-pseudo');
      el.removeAttribute('data-ps-id');
    }
  }

  function collectPseudoStates() {
    clearPseudoTags();
    const map = new Map();

    for (const state of PSEUDO_STATES) {
      let nodes;
      try {
        nodes = document.querySelectorAll(`:${state}`);
      } catch {
        continue;
      }
      for (const el of nodes) {
        if (!el || el.nodeType !== 1) continue;
        if (el.hasAttribute('data-ps-overlay')) continue;
        if (!map.has(el)) {
          map.set(el, new Set());
        }
        map.get(el).add(state);
      }
    }

    const targets = [];
    let idx = 0;
    for (const [el, stateSet] of map.entries()) {
      const states = Array.from(stateSet);
      const id = String(++idx);
      el.setAttribute('data-ps-id', id);
      el.setAttribute('data-ps-pseudo', states.join(','));
      targets.push({ id, states });
    }
    return targets;
  }

  function freeze(badgeText) {
    if (frozen) {
      if (badgeText) {
        const badge = ensureBadge();
        const label = badge.querySelector('[data-ps-badge-text]');
        if (label) label.textContent = badgeText;
      }
      return {
        frozen: true,
        alreadyFrozen: true,
        targets: Array.from(document.querySelectorAll('[data-ps-pseudo]')).map((el) => ({
          id: el.getAttribute('data-ps-id'),
          states: (el.getAttribute('data-ps-pseudo') || '').split(',').filter(Boolean)
        })),
        metrics: getMetrics()
      };
    }

    // 1. Snapshot exact pseudo-states BEFORE any debugger infobar shifts the cursor
    const targets = collectPseudoStates();

    // 2. Activate the early capture listeners before touching the DOM.
    frozen = true;

    // 3. Pause running CSS/Web animations at their exact current frame
    pausedAnimations = [];
    try {
      for (const anim of document.getAnimations({ subtree: true })) {
        if (anim.playState === 'running') {
          try { anim.pause(); } catch { continue; }
          pausedAnimations.push(anim);
        }
      }
    } catch {
      // Ignore if getAnimations is unavailable
    }

    // 4. Pause CSS animation play state via stylesheet (covers newly created ones)
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = `
        *, *::before, *::after {
          animation-play-state: paused !important;
          caret-color: transparent !important;
        }
        html:not(:has(> #__ps-picker__)) :is(iframe, embed, object) {
          pointer-events: none !important;
        }
      `;
      document.documentElement.appendChild(style);
    }

    // SVG SMIL timelines are independent of document.getAnimations().
    for (const svg of document.querySelectorAll('svg')) {
      if (!svg.ownerSVGElement && svg.animationsPaused && !svg.animationsPaused()) {
        svg.pauseAnimations();
        pausedSvg.push(svg);
      }
    }

    // 5. Resume only media that was playing before the freeze
    pausedMedia = [];
    for (const video of document.querySelectorAll('video, audio')) {
      if (!video.paused && !video.ended) {
        try {
          video.pause();
          pausedMedia.push(video);
        } catch {
          // Ignore
        }
      }
    }

    const badge = ensureBadge();
    if (badgeText) {
      const label = badge.querySelector('[data-ps-badge-text]');
      if (label) label.textContent = badgeText;
    }
    badge.style.display = 'inline-flex';

    return {
      frozen: true,
      alreadyFrozen: false,
      targets,
      metrics: getMetrics()
    };
  }

  function unfreeze() {
    if (!frozen) {
      clearPseudoTags();
      const badge = document.getElementById(BADGE_ID);
      if (badge) badge.style.display = 'none';
      return { frozen: false };
    }

    frozen = false;

    const style = document.getElementById(STYLE_ID);
    if (style) style.remove();

    for (const anim of pausedAnimations) {
      try {
        if (anim.playState === 'paused') {
          anim.play();
        }
      } catch {
        // Ignore removed animations
      }
    }
    pausedAnimations = [];

    for (const svg of pausedSvg) {
      try { svg.unpauseAnimations(); } catch { /* removed during capture */ }
    }
    pausedSvg = [];

    for (const video of pausedMedia) {
      try {
        video.play().catch(() => {});
      } catch {
        // Ignore
      }
    }
    pausedMedia = [];

    clearPseudoTags();

    const badge = document.getElementById(BADGE_ID);
    if (badge) badge.style.display = 'none';

    return { frozen: false };
  }

  function hideOverlays() {
    stopPicker();
    const badge = document.getElementById(BADGE_ID);
    const toast = document.getElementById(TOAST_ID);
    const prevBadge = badge ? badge.style.display : 'none';
    const prevToast = toast ? toast.style.display : 'none';
    if (badge) badge.style.display = 'none';
    if (toast) toast.style.display = 'none';
    return { prevBadge, prevToast };
  }

  function restoreOverlays(prev) {
    if (!prev) return;
    const badge = document.getElementById(BADGE_ID);
    const toast = document.getElementById(TOAST_ID);
    if (badge && frozen) badge.style.display = prev.prevBadge || 'inline-flex';
    if (toast && prev.prevToast && prev.prevToast !== 'none') toast.style.display = prev.prevToast;
  }

  function showToast(message, durationMs = 2200, isError = false) {
    const toast = ensureToast();
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.textContent = message;
    toast.style.color = isError ? '#c33b35' : '#1d1d1f';
    toast.style.background = isError
      ? 'rgba(255, 241, 240, 0.95)'
      : 'rgba(255, 255, 255, 0.92)';
    toast.style.borderColor = isError
      ? 'rgba(195, 59, 53, 0.25)'
      : 'rgba(0, 0, 0, 0.08)';
    toast.style.display = 'block';
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    toastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      setTimeout(() => {
        if (toast.style.opacity === '0') {
          toast.style.display = 'none';
        }
      }, 180);
    }, durationMs);
  }

  function getMetrics() {
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      outerWidth: window.outerWidth,
      outerHeight: window.outerHeight,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      devicePixelRatio: window.devicePixelRatio
    };
  }

  function describeElement(el) {
    if (!el || !el.tagName) return '';
    let text = el.tagName.toLowerCase();
    if (el.id) {
      text += `#${el.id}`;
    } else if (typeof el.className === 'string' && el.className.trim()) {
      const first = el.className
        .trim()
        .split(/\s+/)
        .filter((c) => !c.startsWith('__ps'))
        .slice(0, 2);
      if (first.length) text += `.${first.join('.')}`;
    }
    return text.length > 34 ? `${text.slice(0, 33)}…` : text;
  }

  // Share one virtual page coordinate system between the picker and the stitcher.
  // An inner pane contributes its scroll range, plus the fixed space above/below it.
  function scrollSurface(readOnly = false) {
    const doc = document.scrollingElement || document.documentElement;
    let target = doc;
    let best = 0;
    if (doc.scrollHeight <= doc.clientHeight + 4 || getComputedStyle(doc).overflowY === 'hidden') {
      for (const el of document.querySelectorAll('body, body *')) {
        if (el === doc || el.scrollHeight <= el.clientHeight + 1 ||
            el.clientWidth < innerWidth * 0.4 || el.clientHeight < innerHeight * 0.35) continue;
        const css = getComputedStyle(el);
        if (!['auto', 'scroll', 'overlay'].includes(css.overflowY) || css.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        const area = (Math.min(innerWidth, r.right) - Math.max(0, r.left)) *
          (Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
        if (area > best && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight) {
          best = area;
          target = el;
        }
      }
    }
    if (readOnly) return { target };
    const isDoc = target === doc;
    const before = { top: target.scrollTop, left: target.scrollLeft };
    const undo = [];
    function change(el, prop, value) {
      const old = el.style.getPropertyValue(prop);
      const priority = el.style.getPropertyPriority(prop);
      undo.push(() => old ? el.style.setProperty(prop, old, priority) : el.style.removeProperty(prop));
      el.style.setProperty(prop, value, 'important');
    }
    change(target, 'scroll-snap-type', 'none');
    change(target, 'scroll-behavior', 'auto');
    change(target, 'overflow-anchor', 'none');
    function info() {
      if (!target.isConnected) throw Error('Scroll container removed');
      const top = isDoc ? 0 : Math.round(target.getBoundingClientRect().top + target.clientTop);
      const bottom = isDoc ? innerHeight : top + target.clientHeight;
      const max = Math.max(0, target.scrollHeight - target.clientHeight);
      return {
        isDoc, top, bottom, max, y: target.scrollTop, x: target.scrollLeft,
        width: isDoc ? Math.max(innerWidth, target.scrollWidth) : innerWidth,
        viewWidth: isDoc && target.scrollWidth > innerWidth ? target.clientWidth : innerWidth,
        height: innerHeight + max, viewport: innerHeight
      };
    }
    function move(top, left = before.left) {
      target.scrollTo({ top, left, behavior: 'instant' });
    }
    function restore() {
      move(before.top, before.left);
      for (const fn of undo.reverse()) fn();
    }
    return { target, change, info, move, restore };
  }

  // Emulation itself can clamp scrollTop before the very first tile.
  // Keep the original DOM reference in this document, never in a new navigation.
  let restorePosition = null;
  function rememberPosition(includePane) {
    const target = includePane ? scrollSurface(true).target : document.scrollingElement;
    const left = window.scrollX;
    const top = window.scrollY;
    const paneTop = target?.scrollTop;
    const paneLeft = target?.scrollLeft;
    restorePosition = () => {
      if (target?.isConnected && target !== document.scrollingElement) {
        target.scrollTo({ top: paneTop, left: paneLeft, behavior: 'instant' });
      }
      if (window.scrollX !== left || window.scrollY !== top) {
        window.scrollTo({ top, left, behavior: 'instant' });
      }
      restorePosition = null;
    };
  }

  let session = null;
  function endScroll() {
    session?.restore();
    session = null;
  }

  function beginScroll() {
    endScroll();
    session = scrollSurface();
    const { target, change } = session;
    const pinned = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.contains(target) || el.closest('[data-ps-overlay]')) continue;
      const pos = getComputedStyle(el).position;
      // Preserve a sticky element's normal position and in-flow footprint.
      if (pos === 'sticky') {
        for (const side of ['top', 'bottom', 'left', 'right']) change(el, side, 'auto');
      } else if (pos === 'fixed') {
        const r = el.getBoundingClientRect();
        if (r.width && r.height && r.height < innerHeight * 0.85) pinned.push(el);
      }
    }
    session.hidePinned = () => {
      for (const el of pinned) change(el, 'visibility', 'hidden');
      session.hidePinned = () => {};
    };
    return session.info();
  }

  function scrollSlice(y, x, hide) {
    if (hide) session.hidePinned();
    session.move(y, x);
  }

  function stopPicker() {
    if (pickerCleanup) {
      const fn = pickerCleanup;
      pickerCleanup = null;
      pickerHandlers = null;
      cropperRoot = null;
      fn();
    }
    const existing = document.getElementById(PICKER_ID);
    if (existing) existing.remove();
  }

  function startPicker(mode, hintText) {
    stopPicker();

    const root = document.createElement('div');
    root.id = PICKER_ID;
    root.setAttribute('data-ps-overlay', '1');
    Object.assign(root.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483646',
      pointerEvents: 'auto',
      cursor: 'crosshair',
      userSelect: 'none',
      touchAction: 'none',
      background: mode === 'region' ? 'rgba(0, 0, 0, 0.28)' : 'transparent'
    });

    const box = document.createElement('div');
    box.setAttribute('data-ps-overlay', '1');
    Object.assign(box.style, {
      position: 'fixed',
      display: 'none',
      pointerEvents: 'none',
      boxSizing: 'border-box',
      borderRadius: mode === 'element' ? '4px' : '2px',
      border: mode === 'element' ? '2px solid #0071e3' : '1.5px solid #0071e3',
      background: mode === 'element' ? 'rgba(0, 113, 227, 0.12)' : 'transparent',
      boxShadow: mode === 'region' ? '0 0 0 99999px rgba(0, 0, 0, 0.34)' : '0 0 0 1px rgba(255, 255, 255, 0.7)'
    });

    const tag = document.createElement('div');
    tag.setAttribute('data-ps-overlay', '1');
    Object.assign(tag.style, {
      position: 'fixed',
      display: 'none',
      pointerEvents: 'none',
      padding: '4px 8px',
      borderRadius: '7px',
      background: 'rgba(29, 29, 31, 0.9)',
      color: '#ffffff',
      fontFamily: UI_FONT,
      fontSize: '11px',
      fontWeight: '500',
      lineHeight: '1.2',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.22)',
      backdropFilter: 'blur(8px)'
    });

    const hint = document.createElement('div');
    hint.setAttribute('data-ps-overlay', '1');
    Object.assign(hint.style, {
      position: 'fixed',
      top: '14px',
      left: '50%',
      transform: 'translateX(-50%)',
      pointerEvents: 'none',
      padding: '7px 14px',
      borderRadius: '999px',
      background: 'rgba(255, 255, 255, 0.92)',
      color: '#1d1d1f',
      fontFamily: UI_FONT,
      fontSize: '12px',
      fontWeight: '500',
      lineHeight: '1',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.14), 0 1px 2px rgba(0, 0, 0, 0.06)',
      border: '1px solid rgba(0, 0, 0, 0.08)',
      backdropFilter: 'blur(14px)',
      whiteSpace: 'nowrap'
    });
    hint.textContent = hintText || '';

    root.appendChild(box);
    root.appendChild(tag);
    if (hintText) root.appendChild(hint);
    document.documentElement.appendChild(root);

    const prevCursor = document.documentElement.style.cursor;
    if (mode === 'element') {
      document.documentElement.style.cursor = 'crosshair';
    }

    function positionTag(left, top, height) {
      tag.style.display = 'block';
      const th = tag.offsetHeight || 22;
      const tw = tag.offsetWidth || 80;
      let y = top - th - 6;
      if (y < 8) y = top + height + 6;
      if (y + th > window.innerHeight - 8) y = Math.max(8, top + 6);
      const x = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - tw - 8));
      tag.style.left = `${x}px`;
      tag.style.top = `${y}px`;
    }

    function finish(clip) {
      stopPicker();
      if (!clip) return;
      setTimeout(() => {
        try {
          chrome.runtime.sendMessage({ type: 'PICKER_RESULT', mode, clip }, () => {
            if (chrome.runtime.lastError) {
              showToast(chrome.runtime.lastError.message || 'Capture failed', 3000, true);
            }
          });
        } catch (err) {
          showToast(err?.message || 'Capture failed', 3000, true);
        }
      }, 50);
    }

    const listeners = [];
    pickerHandlers = new Map();
    const on = (target, type, fn, opts = true) => {
      if (opts === true) opts = { capture: true };
      if (target === window) pickerHandlers.set(type, fn);
      target.addEventListener(type, fn, opts);
      listeners.push(() => target.removeEventListener(type, fn, opts));
    };

    const suppressFrozen = (e) => {
      if (frozen) {
        e.stopImmediatePropagation();
      }
    };

    if (frozen) {
      for (const type of ['mouseleave', 'mouseout', 'pointerleave', 'pointerout', 'pointercancel', 'blur', 'focusout']) {
        on(window, type, suppressFrozen, true);
      }
    }

    on(window, 'keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopPicker();
      } else if (mode === 'element' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        stepElement(e.key === 'ArrowUp' ? 1 : -1);
      }
    }, true);

    on(window, 'contextmenu', (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      stopPicker();
    }, true);

    let currentEl = null;
    let childStack = [];

    function highlightElement(el) {
      currentEl = el;
      if (!el || el === document.documentElement || el.hasAttribute?.('data-ps-overlay')) {
        box.style.display = 'none';
        tag.style.display = 'none';
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) {
        box.style.display = 'none';
        tag.style.display = 'none';
        return;
      }
      box.style.display = 'block';
      box.style.left = `${r.left}px`;
      box.style.top = `${r.top}px`;
      box.style.width = `${r.width}px`;
      box.style.height = `${r.height}px`;
      tag.textContent = `${describeElement(el)} · ${Math.round(r.width)}×${Math.round(r.height)}`;
      positionTag(r.left, r.top, r.height);
    }

    function stepElement(dir) {
      if (!currentEl) return;
      if (dir > 0) {
        const parent = currentEl.parentElement;
        if (parent && parent !== document.documentElement) {
          childStack.push(currentEl);
          highlightElement(parent);
        }
      } else if (childStack.length > 0) {
        highlightElement(childStack.pop());
      }
    }

    if (mode === 'region') {
      const surface = scrollSurface();
      let anchor = null;
      let pointer = null;
      let id = null;
      let raf = 0;
      let last = 0;
      let rect = null;
      const point = (p, s) => ({
        x: Math.round(Math.max(0, Math.min(innerWidth, p.x)) + (s.isDoc ? s.x : 0)),
        y: Math.round(p.y < s.top ? p.y : p.y >= s.bottom ? p.y + s.max : p.y + s.y)
      });
      function draw() {
        if (!anchor) return;
        const s = surface.info();
        const end = point(pointer, s);
        const left = Math.min(anchor.x, end.x);
        const top = Math.min(anchor.y, end.y);
        const width = Math.abs(end.x - anchor.x);
        const height = Math.abs(end.y - anchor.y);
        rect = { x: left, y: top, width, height };
        const screenY = y => y < s.top ? y : y >= s.bottom + s.max ? y - s.max : y - s.y;
        const x = left - (s.isDoc ? s.x : 0);
        const y = screenY(top);
        const bottom = screenY(top + height);
        Object.assign(box.style, { display: 'block', left: x + 'px', top: y + 'px',
          width: width + 'px', height: Math.max(0, bottom - y) + 'px' });
        tag.textContent = 'Y ' + top + ' → ' + (top + height) + ' · ' + width + ' × ' + height;
        positionTag(Math.max(0, x), Math.max(0, y), Math.max(0, bottom - Math.max(y, 0)));
      }
      function tick(time) {
        if (!anchor) return;
        const s = surface.info();
        const edge = Math.min(44, (s.bottom - s.top) / 5);
        const dy = pointer.y - anchor.clientY;
        let speed = 0;
        if (pointer.y > s.bottom - edge && (dy > 2 || s.y > anchor.scroll)) {
          speed = Math.min(1, (pointer.y - s.bottom + edge) / edge);
        } else if (pointer.y < s.top + edge && (dy < -2 || s.y < anchor.scroll)) {
          speed = -Math.min(1, (s.top + edge - pointer.y) / edge);
        }
        if (speed) {
          surface.move(s.y + Math.sign(speed) * Math.max(1, Math.round(Math.min(40, time - last) * speed ** 2)));
          draw();
        }
        last = time;
        raf = requestAnimationFrame(tick);
      }
      function update(e) {
        pointer = { x: e.clientX, y: Math.max(0, Math.min(innerHeight, e.clientY)) };
      }
      on(window, 'pointerdown', e => {
        if (e.button !== 0 || anchor) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        id = e.pointerId;
        update(e);
        const s = surface.info();
        anchor = { ...point(pointer, s), clientY: pointer.y, scroll: s.y };
        root.style.background = 'transparent';
        try { root.setPointerCapture(id); } catch {}
        draw();
        last = performance.now();
        raf = requestAnimationFrame(tick);
      });
      on(window, 'pointermove', e => {
        if (e.pointerId !== id) return;
        e.stopImmediatePropagation();
        update(e);
        draw();
      });
      on(window, 'wheel', e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        const s = surface.info();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? s.bottom - s.top : 1;
        surface.move(s.y + e.deltaY * unit);
        draw();
      }, { capture: true, passive: false });
      on(window, 'scroll', draw, true);
      on(window, 'pointerup', e => {
        if (e.pointerId !== id || e.button !== 0) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        update(e);
        draw();
        finish(rect.width >= 4 && rect.height >= 4 ? rect : null);
      });
      on(window, 'pointercancel', stopPicker);
      on(window, 'blur', e => { if (e.target === window && anchor) stopPicker(); });
      listeners.push(() => {
        cancelAnimationFrame(raf);
        anchor = null;
        surface.restore();
      });
    } else {
      function pickAt(clientX, clientY) {
        const prevPe = root.style.pointerEvents;
        root.style.pointerEvents = 'none';
        let list = [];
        try {
          list = document.elementsFromPoint(clientX, clientY);
        } finally {
          root.style.pointerEvents = prevPe;
        }
        for (const el of list) {
          if (el.nodeType !== 1) continue;
          if (el.hasAttribute('data-ps-overlay') || el.closest?.('[data-ps-overlay]')) continue;
          if (el === document.documentElement) continue;
          return el;
        }
        return null;
      }

      const onHover = (e) => {
        if (frozen) e.stopImmediatePropagation();
        const el = pickAt(e.clientX, e.clientY);
        if (el !== currentEl) {
          childStack = [];
          highlightElement(el);
        }
      };

      on(window, 'pointermove', onHover, true);
      on(window, 'mousemove', onHover, true);

      on(window, 'wheel', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!currentEl) return;
        stepElement(e.deltaY < 0 ? 1 : -1);
      }, { capture: true, passive: false });

      const swallowAfterPick = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.removeEventListener(e.type, swallowAfterPick, true);
      };

      on(window, 'pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const target = currentEl || pickAt(e.clientX, e.clientY);
        if (!target) {
          stopPicker();
          return;
        }
        const r = target.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) {
          stopPicker();
          return;
        }
        for (const t of ['pointerup', 'mousedown', 'mouseup', 'click']) {
          window.addEventListener(t, swallowAfterPick, true);
        }
        setTimeout(() => {
          for (const t of ['pointerup', 'mousedown', 'mouseup', 'click']) {
            window.removeEventListener(t, swallowAfterPick, true);
          }
        }, 400);
        finish({
          x: Math.max(0, Math.round(r.left + window.scrollX)),
          y: Math.max(0, Math.round(r.top + window.scrollY)),
          vx: Math.round(r.left),
          vy: Math.round(r.top),
          width: Math.max(1, Math.round(r.width)),
          height: Math.max(1, Math.round(r.height))
        });
      }, true);

      for (const type of ['mousedown', 'mouseup', 'pointerup', 'click']) {
        on(window, type, (e) => {
          e.preventDefault();
          e.stopImmediatePropagation();
        }, true);
      }
    }

    pickerCleanup = () => {
      document.documentElement.style.cursor = prevCursor;
      for (const off of listeners) off();
    };
  }

  function openFullPageCropper({ base64, mime = 'image/jpeg', fullW, fullH, labels = {} }) {
    stopPicker();

    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';

    const root = document.createElement('div');
    cropperRoot = root;
    root.id = PICKER_ID;
    root.setAttribute('data-ps-overlay', '1');
    Object.assign(root.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(15, 16, 20, 0.86)',
      backdropFilter: 'blur(18px)',
      fontFamily: UI_FONT,
      userSelect: 'none',
      color: '#1d1d1f'
    });

    // Top bar (hint + zoom)
    const topBar = document.createElement('div');
    Object.assign(topBar.style, {
      position: 'fixed',
      top: '14px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '3',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      maxWidth: 'calc(100vw - 32px)'
    });

    const hintPill = document.createElement('div');
    Object.assign(hintPill.style, {
      padding: '7px 14px',
      borderRadius: '999px',
      background: 'rgba(255, 255, 255, 0.94)',
      color: '#1d1d1f',
      fontSize: '12px',
      fontWeight: '500',
      lineHeight: '1',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.22)',
      border: '1px solid rgba(0, 0, 0, 0.08)',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis'
    });
    hintPill.textContent = labels.hint || '在整页预览上拖拽框选 · Enter 确认 · Esc 取消';

    const zoomPill = document.createElement('div');
    Object.assign(zoomPill.style, {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '2px',
      padding: '3px',
      borderRadius: '999px',
      background: 'rgba(255, 255, 255, 0.94)',
      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.22)',
      border: '1px solid rgba(0, 0, 0, 0.08)',
      flexShrink: '0'
    });

    function makeSmallBtn(text, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      Object.assign(b.style, {
        height: '24px',
        minWidth: '26px',
        padding: '0 8px',
        border: '0',
        borderRadius: '999px',
        background: 'transparent',
        color: '#1d1d1f',
        fontFamily: UI_FONT,
        fontSize: '12px',
        fontWeight: '500',
        lineHeight: '1',
        cursor: 'pointer'
      });
      b.addEventListener('mouseenter', () => { b.style.background = '#eaeaef'; });
      b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; });
      b.addEventListener('click', onClick);
      return b;
    }

    const zoomOutBtn = makeSmallBtn('−', () => setZoom(currentScale / 1.25));
    const zoomFitBtn = makeSmallBtn(labels.fit || '适应', () => setZoom(getFitScale()));
    const zoomInBtn = makeSmallBtn('+', () => setZoom(currentScale * 1.25));
    zoomPill.append(zoomOutBtn, zoomFitBtn, zoomInBtn);
    topBar.append(hintPill, zoomPill);

    // Scrollable stage
    const stage = document.createElement('div');
    Object.assign(stage.style, {
      position: 'fixed',
      inset: '0',
      overflow: 'auto',
      display: 'flex',
      alignItems: 'safe center',
      justifyContent: 'safe center',
      padding: '58px 32px 84px',
      boxSizing: 'border-box'
    });

    const frame = document.createElement('div');
    Object.assign(frame.style, {
      position: 'relative',
      flexShrink: '0',
      borderRadius: '4px',
      overflow: 'hidden',
      boxShadow: '0 22px 64px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.14)',
      cursor: 'crosshair',
      background: '#ffffff'
    });

    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, {
      display: 'block',
      width: '100%',
      height: '100%',
      pointerEvents: 'none'
    });

    const dimMask = document.createElement('div');
    Object.assign(dimMask.style, {
      position: 'absolute',
      inset: '0',
      background: 'rgba(0, 0, 0, 0.34)',
      pointerEvents: 'none'
    });

    const cropBox = document.createElement('div');
    Object.assign(cropBox.style, {
      position: 'absolute',
      display: 'none',
      boxSizing: 'border-box',
      border: '1.5px solid #0071e3',
      boxShadow: '0 0 0 99999px rgba(0, 0, 0, 0.48)',
      cursor: 'move',
      pointerEvents: 'auto'
    });

    const readTag = document.createElement('div');
    Object.assign(readTag.style, {
      position: 'absolute',
      top: '6px',
      left: '6px',
      padding: '3px 7px',
      borderRadius: '6px',
      background: 'rgba(0, 113, 227, 0.92)',
      color: '#ffffff',
      fontSize: '11px',
      fontWeight: '600',
      lineHeight: '1.2',
      fontVariantNumeric: 'tabular-nums',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.25)'
    });
    cropBox.appendChild(readTag);

    const handles = [
      ['nw', { top: '-5px', left: '-5px', cursor: 'nwse-resize' }],
      ['n', { top: '-5px', left: '50%', transform: 'translateX(-50%)', cursor: 'ns-resize' }],
      ['ne', { top: '-5px', right: '-5px', cursor: 'nesw-resize' }],
      ['e', { top: '50%', right: '-5px', transform: 'translateY(-50%)', cursor: 'ew-resize' }],
      ['se', { bottom: '-5px', right: '-5px', cursor: 'nwse-resize' }],
      ['s', { bottom: '-5px', left: '50%', transform: 'translateX(-50%)', cursor: 'ns-resize' }],
      ['sw', { bottom: '-5px', left: '-5px', cursor: 'nesw-resize' }],
      ['w', { top: '50%', left: '-5px', transform: 'translateY(-50%)', cursor: 'ew-resize' }]
    ];
    for (const [dir, pos] of handles) {
      const h = document.createElement('div');
      h.dataset.dir = dir;
      Object.assign(h.style, {
        position: 'absolute',
        width: '10px',
        height: '10px',
        borderRadius: '50%',
        background: '#ffffff',
        border: '2px solid #0071e3',
        boxSizing: 'border-box',
        boxShadow: '0 1px 4px rgba(0, 0, 0, 0.35)',
        ...pos
      });
      cropBox.appendChild(h);
    }

    frame.append(canvas, dimMask, cropBox);
    stage.appendChild(frame);

    // Bottom floating toolbar
    const bar = document.createElement('div');
    Object.assign(bar.style, {
      position: 'fixed',
      bottom: '18px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '3',
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      padding: '6px 8px',
      borderRadius: '14px',
      background: 'rgba(255, 255, 255, 0.96)',
      backdropFilter: 'blur(18px)',
      border: '1px solid rgba(0, 0, 0, 0.1)',
      boxShadow: '0 14px 40px rgba(0, 0, 0, 0.32)',
      maxWidth: 'calc(100vw - 24px)'
    });

    const numInputs = {};
    for (const [key, label] of [['x', 'X'], ['y', 'Y'], ['width', 'W'], ['height', 'H']]) {
      const wrap = document.createElement('label');
      Object.assign(wrap.style, {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '3px',
        height: '30px',
        padding: '0 6px',
        borderRadius: '7px',
        border: '1px solid #dcdce2',
        background: '#ffffff'
      });
      const lbl = document.createElement('span');
      lbl.textContent = label;
      Object.assign(lbl.style, {
        fontSize: '10px',
        fontWeight: '600',
        color: '#8e8e93',
        lineHeight: '1'
      });
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = key === 'width' || key === 'height' ? '1' : '0';
      inp.max = String(key === 'x' || key === 'width' ? fullW : fullH);
      inp.step = '1';
      inp.value = key === 'width' ? String(fullW) : key === 'height' ? String(Math.min(fullH, window.innerHeight)) : '0';
      Object.assign(inp.style, {
        width: '46px',
        border: '0',
        outline: 'none',
        background: 'transparent',
        color: '#1d1d1f',
        fontFamily: UI_FONT,
        fontSize: '12px',
        fontWeight: '500',
        fontVariantNumeric: 'tabular-nums',
        lineHeight: '1',
        userSelect: 'text'
      });
      wrap.append(lbl, inp);
      bar.appendChild(wrap);
      numInputs[key] = inp;
    }

    const sep = document.createElement('div');
    Object.assign(sep.style, { width: '1px', height: '20px', background: '#e5e5ea', margin: '0 2px' });
    bar.appendChild(sep);

    function makeBarBtn(text, variant) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      const isPrimary = variant === 'primary';
      const isQuiet = variant === 'quiet';
      Object.assign(b.style, {
        height: '30px',
        padding: isPrimary ? '0 14px' : '0 10px',
        borderRadius: '8px',
        border: isPrimary ? '1px solid #0071e3' : isQuiet ? '0' : '1px solid #dcdce2',
        background: isPrimary ? '#0071e3' : isQuiet ? 'transparent' : '#ffffff',
        color: isPrimary ? '#ffffff' : isQuiet ? '#6e6e73' : '#1d1d1f',
        fontFamily: UI_FONT,
        fontSize: '12px',
        fontWeight: '500',
        lineHeight: '1',
        whiteSpace: 'nowrap',
        cursor: 'pointer'
      });
      return b;
    }

    const selectAllBtn = makeBarBtn(labels.selectAll || '全选', 'quiet');
    const cancelBtn = makeBarBtn(labels.cancel || '取消', 'secondary');
    const confirmBtn = makeBarBtn(labels.confirm || '确认截图', 'primary');
    bar.append(selectAllBtn, cancelBtn, confirmBtn);

    root.append(stage, topBar, bar);
    document.documentElement.appendChild(root);

    // State
    let currentScale = 1;
    let sel = { x: 0, y: 0, width: fullW, height: Math.min(fullH, window.innerHeight) };
    let hasSel = true;

    function getFitScale() {
      const availW = Math.max(200, window.innerWidth - 64);
      const availH = Math.max(160, window.innerHeight - 148);
      return Math.min(1, availW / fullW, availH / fullH);
    }

    function clampSel(r) {
      const w = Math.max(1, Math.min(fullW, Math.round(r.width)));
      const h = Math.max(1, Math.min(fullH, Math.round(r.height)));
      const x = Math.max(0, Math.min(fullW - w, Math.round(r.x)));
      const y = Math.max(0, Math.min(fullH - h, Math.round(r.y)));
      return { x, y, width: w, height: h };
    }

    function renderSel() {
      if (!hasSel || !sel) {
        dimMask.style.display = 'block';
        cropBox.style.display = 'none';
        confirmBtn.disabled = true;
        confirmBtn.style.opacity = '0.45';
        return;
      }
      dimMask.style.display = 'none';
      cropBox.style.display = 'block';
      cropBox.style.left = `${sel.x * currentScale}px`;
      cropBox.style.top = `${sel.y * currentScale}px`;
      cropBox.style.width = `${sel.width * currentScale}px`;
      cropBox.style.height = `${sel.height * currentScale}px`;
      readTag.textContent = `Y ${sel.y}→${sel.y + sel.height} · ${sel.width}×${sel.height}`;
      numInputs.x.value = String(sel.x);
      numInputs.y.value = String(sel.y);
      numInputs.width.value = String(sel.width);
      numInputs.height.value = String(sel.height);
      confirmBtn.disabled = false;
      confirmBtn.style.opacity = '1';
    }

    function setZoom(nextScale) {
      currentScale = Math.max(0.08, Math.min(2, nextScale));
      frame.style.width = `${Math.max(1, Math.round(fullW * currentScale))}px`;
      frame.style.height = `${Math.max(1, Math.round(fullH * currentScale))}px`;
      zoomFitBtn.textContent = `${Math.round(currentScale * 100)}%`;
      renderSel();
    }

    setZoom(getFitScale());

    // Decode preview JPEG via createImageBitmap (CSP-safe: never uses img src="data:")
    (async () => {
      try {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: mime });
        const bmp = await createImageBitmap(blob);
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.drawImage(bmp, 0, 0);
        bmp.close();
      } catch (err) {
        showToast(err?.message || 'Preview failed', 3000, true);
      }
    })();

    // Drag / move / resize
    let dragMode = null; // 'new' | 'move' | 'nw'|'n'|'ne'|'e'|'se'|'s'|'sw'|'w'
    let dragStart = null;

    function clientToDoc(clientX, clientY) {
      const r = frame.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(fullW, (clientX - r.left) / currentScale)),
        y: Math.max(0, Math.min(fullH, (clientY - r.top) / currentScale))
      };
    }

    function applyInputsToSel() {
      const next = {
        x: Number(numInputs.x.value) || 0,
        y: Number(numInputs.y.value) || 0,
        width: Number(numInputs.width.value) || 1,
        height: Number(numInputs.height.value) || 1
      };
      hasSel = true;
      sel = clampSel(next);
      renderSel();
    }

    function submitCrop() {
      if (Object.values(numInputs).includes(document.activeElement)) {
        applyInputsToSel();
      }
      if (!hasSel || !sel) return;
      const fitsSingleViewport = fullH <= window.innerHeight + 2 && window.scrollY === 0 && window.scrollX === 0;
      const clip = {
        x: sel.x,
        y: sel.y,
        vx: fitsSingleViewport ? sel.x : null,
        vy: fitsSingleViewport ? sel.y : null,
        width: sel.width,
        height: sel.height
      };
      stopPicker();
      setTimeout(() => {
        try {
          chrome.runtime.sendMessage({ type: 'PICKER_RESULT', mode: 'region', clip }, () => {
            if (chrome.runtime.lastError) {
              showToast(chrome.runtime.lastError.message || 'Capture failed', 3000, true);
            }
          });
        } catch (err) {
          showToast(err?.message || 'Capture failed', 3000, true);
        }
      }, 50);
    }

    const listeners = [];
    pickerHandlers = new Map();
    const on = (target, type, fn, opts) => {
      if (opts === true) opts = { capture: true };
      if (target === window) pickerHandlers.set(type, fn);
      target.addEventListener(type, fn, opts);
      listeners.push(() => target.removeEventListener(type, fn, opts));
    };

    on(frame, 'pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const pt = clientToDoc(e.clientX, e.clientY);
      const handleDir = e.target?.dataset?.dir;
      if (handleDir && hasSel) {
        dragMode = handleDir;
        dragStart = { pt, sel: { ...sel } };
      } else if (e.target === cropBox && hasSel) {
        dragMode = 'move';
        dragStart = { pt, sel: { ...sel } };
      } else {
        dragMode = 'new';
        dragStart = { pt };
        hasSel = true;
        sel = clampSel({ x: pt.x, y: pt.y, width: 1, height: 1 });
        renderSel();
      }
      try {
        frame.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore
      }
    });

    on(window, 'pointermove', (e) => {
      if (!dragMode || !dragStart) return;
      e.preventDefault();
      const pt = clientToDoc(e.clientX, e.clientY);
      if (dragMode === 'new') {
        const x1 = Math.min(dragStart.pt.x, pt.x);
        const y1 = Math.min(dragStart.pt.y, pt.y);
        sel = clampSel({
          x: x1,
          y: y1,
          width: Math.max(1, Math.abs(pt.x - dragStart.pt.x)),
          height: Math.max(1, Math.abs(pt.y - dragStart.pt.y))
        });
      } else if (dragMode === 'move') {
        const dx = pt.x - dragStart.pt.x;
        const dy = pt.y - dragStart.pt.y;
        sel = {
          x: Math.max(0, Math.min(fullW - dragStart.sel.width, Math.round(dragStart.sel.x + dx))),
          y: Math.max(0, Math.min(fullH - dragStart.sel.height, Math.round(dragStart.sel.y + dy))),
          width: dragStart.sel.width,
          height: dragStart.sel.height
        };
      } else {
        let { x, y, width, height } = dragStart.sel;
        let x2 = x + width;
        let y2 = y + height;
        if (dragMode.includes('w')) x = Math.min(x2 - 1, Math.max(0, Math.round(pt.x)));
        if (dragMode.includes('e')) x2 = Math.max(x + 1, Math.min(fullW, Math.round(pt.x)));
        if (dragMode.includes('n')) y = Math.min(y2 - 1, Math.max(0, Math.round(pt.y)));
        if (dragMode.includes('s')) y2 = Math.max(y + 1, Math.min(fullH, Math.round(pt.y)));
        sel = clampSel({ x, y, width: x2 - x, height: y2 - y });
      }
      renderSel();
    });

    on(window, 'pointerup', () => {
      dragMode = null;
      dragStart = null;
    });

    on(stage, 'wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom(currentScale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
      }
    }, { passive: false });

    for (const key of ['x', 'y', 'width', 'height']) {
      on(numInputs[key], 'change', () => {
        const next = {
          x: Number(numInputs.x.value) || 0,
          y: Number(numInputs.y.value) || 0,
          width: Number(numInputs.width.value) || 1,
          height: Number(numInputs.height.value) || 1
        };
        hasSel = true;
        sel = clampSel(next);
        renderSel();
      });
    }

    on(selectAllBtn, 'click', () => {
      hasSel = true;
      sel = { x: 0, y: 0, width: fullW, height: fullH };
      renderSel();
    });
    on(cancelBtn, 'click', () => stopPicker());
    on(confirmBtn, 'click', () => submitCrop());

    on(window, 'keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopPicker();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        submitCrop();
      }
    }, true);

    on(window, 'resize', () => {
      setZoom(getFitScale());
    });

    if (frozen) {
      const suppress = (e) => e.stopImmediatePropagation();
      for (const type of ['mouseleave', 'mouseout', 'pointerleave', 'pointerout', 'pointercancel', 'blur', 'focusout']) {
        on(window, type, suppress, true);
      }
    }

    pickerCleanup = () => {
      document.documentElement.style.overflow = prevOverflow;
      for (const off of listeners) off();
    };
  }

  window.__penguinShotContent = {
    version: 5,
    rememberPosition, restorePosition: () => restorePosition?.(),
    beginScroll, endScroll, scrollSlice, scrollInfo: () => session.info(),
    freeze,
    unfreeze,
    hideOverlays,
    restoreOverlays,
    showToast,
    getMetrics,
    startPicker,
    openFullPageCropper,
    stopPicker,
    isFrozen: () => frozen
  };
})();
