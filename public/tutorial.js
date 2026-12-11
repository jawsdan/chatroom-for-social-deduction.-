// The tutorial. It runs on this screen only: a recorded, scripted game is played back into the real
// game screen, one piece at a time, while a spotlight shows what to press. Nothing is sent to the
// server while it runs, so the real lobby and the other players are left alone.
window.Tut = (() => {
  const YOU = 'Qxzyou'; // the player's name in the recording
  let active = false;
  let segs = null; // name -> JSON text of [[event, args], ...]
  let steps = [];
  let at = -1;
  let swaps = [];
  let fired = -1; // the step that has already been answered, so a double press does not skip one
  const once = (ms) => { if (fired === at) return; fired = at; setTimeout(next, ms); }; // [recorded text, what the player typed]
  let hole, bubble, arrow, quit, raf = 0, poll = 0, target = null, realStarted = false;
  const realEmit = socket.emit.bind(socket);
  const realEvent = socket.emitEvent.bind(socket);

  // While the tutorial runs, nothing from the real server reaches the game screen...
  socket.emitEvent = (args) => {
    if (!active) return realEvent(args);
    if (args[0] === 'game:started') realStarted = true;
    if (args[0] === 'kicked') { active = false; cleanup(); return realEvent(args); }
  };
  // ...and nothing the player does is sent to it. What they do moves the tutorial forward instead.
  socket.emit = (ev, ...args) => {
    if (!active) return realEmit(ev, ...args);
    const w = steps[at]?.wait;
    if (w && w.emit === ev && (w.arg === undefined || w.arg === args[0])) {
      if (w.swap && typeof args[0] === 'string' && args[0].trim()) swaps.push([w.swap, args[0].trim()]);
      once(w.delay ?? 250);
    }
    return socket;
  };

  const feed = (ev, args) => {
    for (const fn of socket.listeners(ev).slice()) {
      try { fn(...args); } catch (e) { console.error('tutorial', ev, e); }
    }
  };
  const esc = (t) => JSON.stringify(String(t)).slice(1, -1);
  // every clock in a recorded state is moved to now, so timers count from the moment it is shown
  const shiftTimes = (o, d) => {
    if (!o || typeof o !== 'object') return;
    for (const k in o) {
      if (typeof o[k] === 'number' && o[k] > 1.5e12) o[k] += d;
      else if (typeof o[k] === 'object') shiftTimes(o[k], d);
    }
  };
  const play = (name) => {
    let text = segs[name];
    if (!text) return;
    text = text.split(YOU).join(esc(me)).split(YOU.toLowerCase()).join(esc(me.toLowerCase()));
    for (const [from, to] of swaps) text = text.split(esc(from)).join(esc(to));
    for (const [ev, args] of JSON.parse(text)) {
      if (ev === 'state') shiftTimes(args[0], Date.now() - args[0].serverNow);
      feed(ev, args);
    }
  };

  // ---- the spotlight ----
  const find = (t) => {
    const e = typeof t === 'function' ? t() : typeof t === 'string' ? [...document.querySelectorAll(t)].find((x) => x.offsetParent !== null || x.getClientRects().length) : null;
    return e && e.isConnected ? e : null;
  };
  const inside = (e, box) => box && (box === e || box.contains(e));
  const guard = (e) => {
    if (!active || !e.isTrusted) return; // what the tutorial presses itself is let through
    if (inside(e.target, bubble) || inside(e.target, quit)) return;
    const s = steps[at];
    const ok = target && inside(e.target, target) && s?.wait !== 'next';
    if (!ok) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (e.type === 'click' && s.wait === 'click') once(s.delay ?? 200);
  };
  const place = () => {
    raf = requestAnimationFrame(place);
    const s = steps[at];
    if (!s) return;
    if (target && !target.isConnected) target = null;
    const r = target?.getBoundingClientRect();
    const show = !!r && r.width > 0;
    hole.classList.toggle('none', !show);
    arrow.classList.toggle('hidden', !show);
    const vw = innerWidth, vh = innerHeight;
    const bw = Math.min(360, vw - 24);
    bubble.style.width = bw + 'px';
    const bh = bubble.offsetHeight;
    if (!show) {
      bubble.style.left = (vw - bw) / 2 + 'px';
      bubble.style.top = Math.max(12, s.at === 'top' ? 70 : s.at === 'bottom' ? vh - bh - 90 : (vh - bh) / 2) + 'px';
      return;
    }
    const pad = s.pad ?? 6;
    hole.style.left = r.left - pad + 'px';
    hole.style.top = r.top - pad + 'px';
    hole.style.width = r.width + pad * 2 + 'px';
    hole.style.height = r.height + pad * 2 + 'px';
    // the bubble goes where there is most room: under the thing, over it, or beside it
    const below = vh - r.bottom, above = r.top;
    let top, left = Math.min(vw - bw - 12, Math.max(12, r.left + r.width / 2 - bw / 2)), dir;
    if (below >= bh + 60 || (below >= above && below >= bh + 30)) { top = r.bottom + pad + 44; dir = 'up'; }
    else if (above >= bh + 60) { top = r.top - pad - 44 - bh; dir = 'down'; }
    else {
      // no room over or under (a tall thing): sit beside it
      top = Math.min(vh - bh - 12, Math.max(12, r.top + r.height / 2 - bh / 2));
      const right = vw - r.right;
      if (Math.max(right, r.left) < bw + 50) { top = Math.max(8, r.top + 8); dir = 'none'; } // a phone: no room beside it either, so lie over its top
      else if (right >= r.left) { left = Math.min(vw - bw - 12, r.right + pad + 44); dir = 'left'; }
      else { left = Math.max(12, r.left - pad - 44 - bw); dir = 'right'; }
    }
    bubble.style.left = left + 'px';
    bubble.style.top = Math.min(vh - bh - 8, Math.max(8, top)) + 'px';
    arrow.dataset.dir = dir;
    const ax = dir === 'left' ? r.right + pad + 4 : dir === 'right' ? r.left - pad - 40 : r.left + r.width / 2 - 18;
    const ay = dir === 'up' ? r.bottom + pad + 4 : dir === 'down' ? r.top - pad - 40 : r.top + r.height / 2 - 18;
    arrow.style.left = Math.min(vw - 40, Math.max(4, ax)) + 'px';
    arrow.style.top = Math.min(vh - 40, Math.max(4, ay)) + 'px';
  };
  const build = () => {
    hole = el('div', 'tut-hole none');
    arrow = el('div', 'tut-arrow hidden', '➜');
    bubble = el('div', 'tut-bubble');
    quit = btn('tut-quit', '✕ Leave tutorial', () => stop());
    document.body.append(hole, arrow, bubble, quit);
    for (const t of ['click', 'pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'dblclick', 'contextmenu']) document.addEventListener(t, guard, true);
    place();
  };
  const cleanup = () => {
    cancelAnimationFrame(raf);
    clearInterval(poll);
    for (const t of ['click', 'pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'dblclick', 'contextmenu']) document.removeEventListener(t, guard, true);
    for (const e of [hole, arrow, bubble, quit]) e?.remove();
    document.body.classList.remove('in-tutorial', 'tut-noclues');
  };

  const show = (i) => {
    at = i;
    const s = steps[i];
    if (!s) return stop(true);
    clearInterval(poll);
    target = null;
    s.before?.();
    for (const name of [].concat(s.play || [])) play(name);
    bubble.textContent = '';
    if (s.title) bubble.append(el('b', 'tut-title', s.title));
    bubble.append(el('p', '', typeof s.text === 'function' ? s.text() : s.text));
    const row = el('div', 'tut-row');
    row.append(el('span', 'tut-count', `${i + 1} / ${steps.length}`));
    if (s.wait === 'next') row.append(btn('btn-primary', s.last ? 'Finish' : 'Next', next));
    else if (realStarted) row.append(el('span', 'tut-note', 'The real game has started. Leave the tutorial to join it.'));
    bubble.append(row);
    // the thing to press may still be on its way in
    const look = () => {
      if (at !== i) return;
      if (s.wait?.until) {
        let ok = false;
        try { ok = s.wait.until(); } catch {}
        if (ok) return next();
      }
      // a step that points at the page itself: pop-ups that turn up late are put away
      if (s.clear && !document.getElementById('modal').classList.contains('hidden')) try { closeModal(); } catch {}
      if (!s.target) return;
      const t = find(s.target);
      if (t && t !== target) {
        target = t;
        if (s.scroll !== false) try { t.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {}
      }
      if (!t) { target = null; if (fired !== i) s.lost?.(); }
    };
    poll = setInterval(look, 150);
    look();
  };
  const next = () => active && show(at + 1);

  const stop = (done) => {
    if (!active) return;
    active = false;
    cleanup();
    for (let i = 0; i < 12; i++) try { closeModal(); } catch {}
    feed('trial:cleared', []);
    // ask the server for everything as it really is now
    realEmit('resync');
    toast(done ? '🎓 Tutorial finished. Have fun!' : 'You left the tutorial.');
    setTimeout(() => { try { openMainMenu(); } catch {} }, 400);
  };

  const start = async (mode) => {
    if (active) return;
    if (!state || state.gameState !== 'waiting') return toast('The tutorial can only be played while no game is running.');
    if (state.me?.testing) return toast('Leave the test player first.');
    let data;
    try {
      data = await (await fetch(`tutorial-${mode}.json?v=1`)).json();
    } catch {
      return toast('Could not load the tutorial. Try again.');
    }
    segs = {};
    for (const n of data.order) segs[n] = JSON.stringify(data.segs[n]);
    steps = Tut.scripts[mode]();
    swaps = [];
    fired = -1;
    realStarted = false;
    try { closeMainMenu(); } catch {}
    for (let i = 0; i < 12; i++) try { closeModal(); } catch {}
    active = true;
    document.body.classList.add('in-tutorial');
    feed('lobby:history', [[]]);
    build();
    show(0);
  };

  return { start, stop, scripts: {}, get active() { return active; }, _play: (n) => play(n), _at: () => at, _step: () => steps[at], _next: () => next() };
})();
