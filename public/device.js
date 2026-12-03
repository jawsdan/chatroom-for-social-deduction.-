// Makes the site feel like an app on iPad, iPhone and other touch devices.
(function () {
  const root = document.documentElement;
  const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  root.classList.toggle('touch', isTouch);
  root.classList.toggle('standalone', standalone);

  // Register the background helper so the site can be installed.
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  // On phones the page keeps its full size when the keyboard opens; only the message bar
  // slides up to sit on top of the keyboard. On bigger screens the layout fits the visible area.
  const vv = window.visualViewport;
  const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
  let fullH = window.innerHeight;
  // The keyboard is kb pixels tall: slide the message box up until it sits 8px above it.
  // The distance is measured from where the box really is, so it is right in every game mode
  // (with a tab bar under it, a role decoration, a home bar...). Nothing else on the page moves.
  function applyKb(kb) {
    const open = kb > 60;
    let shift = 0;
    const comp = document.getElementById('composer');
    const box = comp && comp.querySelector('.composer-box');
    if (open && box) {
      let dy = 0;
      try {
        dy = new DOMMatrixReadOnly(getComputedStyle(comp).transform).m42 || 0;
      } catch {}
      const restBottom = box.getBoundingClientRect().bottom - dy;
      shift = Math.max(0, restBottom - (fullH - kb - 8));
    }
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--kb-shift', shift + 'px');
    root.classList.toggle('kb-open', open);
  }
  window.__applyKb = applyKb;
  function fit() {
    const visible = vv ? vv.height : window.innerHeight;
    const typing = document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (isPhone()) {
      // Remember the full height while the keyboard is closed.
      if (!typing || window.innerHeight > fullH) fullH = Math.max(window.innerHeight, visible);
      const kb = typing ? Math.max(0, fullH - visible - (vv ? vv.offsetTop : 0)) : 0;
      root.style.setProperty('--app-h', fullH + 'px');
      const was = root.classList.contains('kb-open');
      applyKb(kb);
      // When the keyboard opens, keep the newest message in view.
      if (kb > 60 && !was) {
        const box = document.getElementById('messages');
        if (box) requestAnimationFrame(() => (box.scrollTop = box.scrollHeight));
      }
    } else {
      // iPad Home Screen app: the heights the browser reports there can be a status bar off in either
      // direction, which either left a strip at the bottom or pushed the message box off the screen.
      // So don't measure at all: the page is pinned to all four edges and the app simply fills it.
      // Only while typing does the app shrink to the part the keyboard leaves visible.
      root.classList.remove('short-view');
      root.style.setProperty('--app-h', standalone && !typing ? '100%' : visible + 'px');
      root.style.setProperty('--kb', '0px');
      root.classList.remove('kb-open');
    }
    // Undo stray page scrolling, but never while typing on an iPad: in the Home Screen app iPadOS
    // scrolls the page to keep the text box above the keyboard, and scrolling it back closed the
    // keyboard (you couldn't type your name). Phones handle the keyboard themselves above.
    if (window.scrollY && (isPhone() || !typing)) window.scrollTo(0, 0);
  }
  fit();
  addEventListener('load', () => setTimeout(fit, 100));
  addEventListener('pageshow', () => setTimeout(fit, 100));
  (vv || window).addEventListener('resize', fit);
  if (vv) vv.addEventListener('scroll', fit);
  document.addEventListener('focusin', () => setTimeout(fit, 50));
  document.addEventListener('focusout', () => setTimeout(fit, 50));
  addEventListener('orientationchange', () => setTimeout(() => { fullH = window.innerHeight; fit(); }, 300));

  // The page itself never moves under your finger: only lists and chats that really scroll do.
  const canScroll = (t) => {
    for (let n = t; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
      if (n.matches('input[type="range"]')) return true;
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) && n.scrollHeight > n.clientHeight + 1) return true;
      if (/(auto|scroll)/.test(cs.overflowX) && n.scrollWidth > n.clientWidth + 1) return true;
    }
    return false;
  };
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1 && e.cancelable && !canScroll(e.target)) e.preventDefault();
  }, { passive: false });
  addEventListener('scroll', () => {
    const typing = document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (window.scrollY && !typing) window.scrollTo(0, 0);
  }, { passive: true });

  // No pinch-zoom or double-tap zoom: it should feel like an app, not a web page.
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }
  // Double-tap zoom is turned off with touch-action in style.css, so quick taps still work.

  // Swipe to open and close the side panels when they are drawers (smaller screens).
  let sx = 0, sy = 0, tracking = false;
  document.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return (tracking = false);
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      tracking = true;
    },
    { passive: true }
  );
  document.addEventListener(
    'touchend',
    (e) => {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      const left = document.getElementById('sideLeft');
      const right = document.getElementById('sideRight');
      const scrim = document.getElementById('scrim');
      if (!left || document.getElementById('app').classList.contains('hidden')) return;
      const isDrawer = (el) => getComputedStyle(el).position === 'fixed';
      const openOne = (el) => {
        el.classList.add('open');
        scrim.classList.add('on');
      };
      const closeAll = () => {
        left.classList.remove('open');
        right.classList.remove('open');
        scrim.classList.remove('on');
      };
      if (left.classList.contains('open') || right.classList.contains('open')) {
        if ((left.classList.contains('open') && dx < 0) || (right.classList.contains('open') && dx > 0)) closeAll();
        return;
      }
      if (document.getElementById('modal').classList.contains('hidden') === false) return;
      if (innerWidth <= 760) return; // phones use the menu instead
      if (dx > 0 && sx < 40 && isDrawer(left)) openOne(left); // swipe in from the left edge
      if (dx < 0 && sx > innerWidth - 40 && isDrawer(right)) openOne(right); // from the right edge
    },
    { passive: true }
  );

  // On iPad/iPhone in Safari, show a small tip on the join screen about adding it to the Home Screen.
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let hidden = false;
  try {
    hidden = localStorage.getItem('installTipHidden') === '1';
  } catch {}
  const tip = document.getElementById('installTip');
  if (tip && isIOS && !standalone && !hidden) tip.classList.remove('hidden');
  document.getElementById('installTipClose')?.addEventListener('click', () => {
    tip.classList.add('hidden');
    try {
      localStorage.setItem('installTipHidden', '1');
    } catch {}
  });
})();
