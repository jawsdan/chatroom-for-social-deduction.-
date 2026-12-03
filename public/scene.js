// Where the message box sits when the keyboard is closed. While you type, the box slides up over the
// keyboard, but the village must not move with it: so its slide is taken out of the measurement.
window.composerRestTop = function (composer) {
  const r = composer.getBoundingClientRect();
  let dy = 0;
  try {
    dy = new DOMMatrixReadOnly(getComputedStyle(composer).transform).m42 || 0;
  } catch {}
  return r.top - dy;
};
// Background videos behind the chat: a campfire by day, a haunted house by night.
// Both load once; switching phase cross-fades them, and the hidden one is paused.
// Big 16:9 screens (2560x1440 and up) get sharper 1280x720 videos; everyone else the 864x576 ones.
window.SCENE_HD = (function () {
  const dpr = window.devicePixelRatio || 1;
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
  return !touch && screen.width * dpr >= 2560 && screen.height * dpr >= 1440;
})();
(function () {
  // Bump this when a video file changes so browsers fetch the new one.
  const VERSION = 4;
  const SUFFIX = window.SCENE_HD ? '-hd' : '';
  // Each game mode has its own day and night videos. The Dark Knight: Gotham rooftops by day, Amusement Mile by night.
  const FILES = { classic: { day: `day${SUFFIX}`, night: `night${SUFFIX}` }, darkknight: { day: 'dk-day', night: 'dk-night' } };
  const videos = {}; // "mode-phase" -> video, made the first time they're needed
  let current = null;
  function make(root, mode, phase) {
    const v = document.createElement('video');
    v.className = `scene-video ${phase} ${mode === 'darkknight' ? 'dk' : ''}`;
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    const file = FILES[mode][phase];
    v.poster = `video/${file}-poster.jpg?v=${VERSION}`;
    for (const [ext, type] of [['webm', 'video/webm'], ['mp4', 'video/mp4']]) {
      const src = document.createElement('source');
      src.src = `video/${file}.${ext}?v=${VERSION}`;
      src.type = type;
      v.append(src);
    }
    root.append(v);
    return v;
  }
  window.setScene = function (phase) {
    const root = document.getElementById('scene');
    if (!root) return;
    const mode = window.SCENE_MODE === 'darkknight' ? 'darkknight' : 'classic';
    phase = phase === 'night' ? 'night' : 'day';
    root.classList.toggle('dk', mode === 'darkknight');
    // The live pixel-art scene (default). The videos are only loaded when it's switched off.
    if (window.PixelScene?.enabled()) {
      for (const v of Object.values(videos)) {
        v.classList.remove('on');
        v.pause();
      }
      current = null;
      window.PixelScene.show(root, mode, phase);
      return;
    }
    window.PixelScene?.hide();
    // Load both phases of this mode so switching is instant.
    for (const ph of ['day', 'night']) videos[`${mode}-${ph}`] ||= make(root, mode, ph);
    current = `${mode}-${phase}`;
    for (const [name, v] of Object.entries(videos)) {
      const on = name === current;
      v.classList.toggle('on', on);
      if (on) v.play().catch(() => {});
      else setTimeout(() => !v.classList.contains('on') && v.pause(), 1000); // pause after the fade
    }
    root.classList.toggle('dk', mode === 'darkknight');
  };
  // Browsers pause background videos in hidden tabs; resume when the tab comes back.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && current && videos[current]) videos[current].play().catch(() => {});
  });
})();

// ---------- Characters standing by the fire ----------
// Players who picked a character on the character select screen stand around the fire.
// Spots are in the videos' own pixels (864x576, or 1280x720 for the big-screen videos), mapped onto
// the screen the same way the video is drawn: stretched to fill on computers and iPads,
// cropped (object-fit: cover, anchored at the bottom) on phones.
(function () {
  const HD = window.SCENE_HD;

  const POS_X = { day: 0.5, night: 0.55 }; // matches the videos' object-position on phones
  const els = new Map(); // character id -> element
  let phase = 'day';
  let root = null;

  function place(el, c) {
    const cw = root.clientWidth;
    const ch = root.clientHeight;
    const DK = window.SCENE_MODE === 'darkknight';
    const PIX = !!window.PixelScene?.active;
    // The pixel scene always uses the standard video coordinates (no separate big-screen spots).
    const hd = HD && !PIX;
    const spots = (DK && c.spotDk) || (hd && c.spotHd) || c.spot;
    const spot = spots[phase] || spots.day;
    const baseH = (DK && c.heightDk) || (hd && c.heightHd) || c.height || 138;
    const VIDEO_W = DK || hd ? 1280 : 864;
    const VIDEO_H = DK || hd ? 720 : 576;
    const video = root.querySelector('.scene-video.on') || root.querySelector('.scene-video');
    const stretched = video && getComputedStyle(video).objectFit === 'fill';
    let sx, sy, offX, offY;
    if (stretched) {
      sx = cw / VIDEO_W;
      sy = ch / VIDEO_H;
      offX = 0;
      offY = 0;
    } else if (PIX) {
      // Pixel scene on a phone: the ground is cropped like a video, but the spots are squeezed
      // across the visible width, so everyone keeps their own place.
      sy = Math.max(cw / VIDEO_W, ch / VIDEO_H);
      sx = cw / VIDEO_W;
      offX = 0;
      offY = ch - VIDEO_H * sy;
    } else {
      sx = sy = Math.max(cw / VIDEO_W, ch / VIDEO_H);
      offX = (cw - VIDEO_W * sx) * POS_X[phase];
      offY = ch - VIDEO_H * sy;
    }
    let h = Math.max(80, Math.min(260, baseH * Math.sqrt(sx * sy)));
    // Phones: smaller characters, so a whole group fits side by side.
    if (cw < 600) h = Math.min(h, 92);
    // On narrow screens the video's sides are cropped off, so there is no room beside the fire.
    // Then they stand in front of it instead: lower down, a bit smaller, kept off the message box.
    const wantX = offX + spot.x * sx;
    let y = offY + spot.y * sy;
    // Keep them inside the chat area (the side panels float over the scene on bigger screens).
    const chat = document.querySelector('.chat');
    const sr = root.getBoundingClientRect();
    const cr = chat ? chat.getBoundingClientRect() : sr;
    const minX = cr.left - sr.left;
    const maxX = cr.right - sr.left;
    const half = h * 0.3 + 12;
    let x = Math.min(Math.max(wantX, minX + half), maxX - half);
    const narrowPix = PIX && !stretched;
    if (!narrowPix && Math.abs(x - wantX) > h * 0.15) {
      h = Math.min(h, Math.max(80, (maxX - minX) * 0.26));
      const halfSmall = h * 0.3 + 8;
      x = spots.day.x < VIDEO_W / 2 ? minX + halfSmall : maxX - halfSmall;
      const composer = document.getElementById('composer');
      const cb = composer ? window.composerRestTop(composer) - sr.top : ch - 70;
      y = cb - 6;
    }
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    el.style.setProperty('--fk-h', h + 'px');
  }
  function placeAll() {
    for (const [id, el] of els) {
      const c = (window.CHARACTERS || []).find((x) => x.id === id);
      if (c) place(el, c);
    }
  }

  // ---------- The village square: everyone stands in a ring around the fire ----------
  // Players walk home at night, step onto the stand when they are on trial, show their vote
  // above their head, and what they say in the lobby pops up as a speech bubble.
  const ringEls = new Map(); // player name -> element
  let ringList = [];
  let ringInfo = {};
  function ringLayout() {
    root = document.getElementById('scene');
    if (!root || !window.PixelScene?.active) return;
    const PS = window.PixelScene;
    const sr = root.getBoundingClientRect();
    const chat = document.querySelector('.chat');
    const cr = chat ? chat.getBoundingClientRect() : sr;
    const composer = document.getElementById('composer');
    const bottom = (composer ? window.composerRestTop(composer) : cr.bottom) - sr.top;
    const head = document.querySelector('.chat-header');
    const top = (head ? head.getBoundingClientRect().bottom : cr.top) - sr.top;
    const left = cr.left - sr.left;
    const width = cr.width;
    const phone = width < 600;
    // The plaza: as wide as the chat allows, flattened like a view from above at an angle.
    const rx = Math.min(width * 0.4, (bottom - top) * 0.78);
    const ry = Math.min(rx * 0.56, (bottom - top) * 0.32);
    const cx = left + width / 2;
    const cy = top + (bottom - top) * (phone ? 0.62 : 0.6);
    const n = ringList.length;
    // Size so neighbours don't overlap: the ring's length shared by everyone.
    const ringLen = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))) * 0.92;
    const h = Math.max(40, Math.min(phone ? 66 : 104, (ringLen / Math.max(n, 6)) * 1.15));
    // The stand for the accused: just behind the fire.
    const stand = { x: cx, y: cy - ry * 0.42, h };
    PS.setPlaza(cx, cy, rx, ry, stand);
    // Even spacing along the edge of the oval (not by angle, which bunches people up on the sides).
    const steps = 720;
    const cum = [0];
    for (let k = 1; k <= steps; k++) {
      const a0 = Math.PI / 2 + ((k - 1) / steps) * Math.PI * 2;
      const a1 = Math.PI / 2 + (k / steps) * Math.PI * 2;
      cum.push(cum[k - 1] + Math.hypot((Math.cos(a1) - Math.cos(a0)) * rx, (Math.sin(a1) - Math.sin(a0)) * ry));
    }
    const angleAt = (frac) => {
      const want = frac * cum[steps];
      let k = 0;
      while (k < steps && cum[k + 1] < want) k++;
      return Math.PI / 2 + (k / steps) * Math.PI * 2;
    };
    const doors = PS.doors;
    const trial = ringInfo.trial;
    const exec = PS.exec;
    const execT = exec ? performance.now() - exec.t : 0;
    const nightHome = ringInfo.phase === 'night' && ringInfo.running && !trial?.open && !exec;
    ringList.forEach((p, i) => {
      const el = ringEls.get(p.name);
      if (!el) return;
      const a = angleAt(i / Math.max(n, 1));
      let x = cx + Math.cos(a) * rx * 0.92;
      let y = cy + Math.sin(a) * ry * 0.92;
      let size = h * (0.82 + 0.18 * ((Math.sin(a) + 1) / 2)); // further back = a little smaller
      let home = false;
      const onStand = (exec && exec.name === p.name) || (!exec && trial?.open && trial.accused === p.name);
      if (onStand) {
        x = stand.x;
        y = stand.y;
        size = h;
      } else if (nightHome && !p.dead && doors.length) {
        // Walk to the nearest house and go inside for the night. Ghosts stay out.
        const want = Math.atan2(Math.sin(a) , Math.cos(a));
        let best = doors[0];
        let bd = 9;
        for (const d of doors) {
          const diff = Math.abs(((d.a - want + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
          if (diff < bd) [bd, best] = [diff, d];
        }
        x = best.x;
        y = best.y;
        size = h * 0.8;
        home = true;
      }
      // What happens to the accused once the verdict is in.
      const guilty = exec && exec.name === p.name && exec.kind === 'guilty';
      el.classList.toggle('hanged', !!guilty && execT > 500 && !document.body.classList.contains('mode-dk'));
      // Characters with their own hanging picture show it on the gallows.
      const hangImg = (window.CHARACTERS || []).find((c) => c.id === p.character)?.hang;
      const wantImg = hangImg && el.classList.contains('hanged') ? hangImg : el.dataset.img;
      el.classList.toggle('own-hang', wantImg !== el.dataset.img);
      const img = el.querySelector('.fk-img');
      if (img.getAttribute('src') !== wantImg) img.src = wantImg;
      el.classList.toggle('caged', !!guilty && execT > 500 && document.body.classList.contains('mode-dk'));
      el.classList.toggle('home', home);
      // Walk (bob) while moving to a new place.
      const moved = el._x != null && Math.hypot(el._x - x, el._y - y) > 14;
      if (el._x == null) el.classList.add('noanim');
      el._x = x;
      el._y = y;
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.zIndex = String(10 + Math.round(y));
      el.style.setProperty('--fk-h', size + 'px');
      if (moved) {
        el.classList.add('walk');
        clearTimeout(el._walk);
        el._walk = setTimeout(() => el.classList.remove('walk'), 950);
      }
      requestAnimationFrame(() => el.classList.remove('noanim'));
      // A badge over the head: "voted" while voting is open, the vote itself when the verdict is in.
      const badge = el.querySelector('.fk-badge');
      let text = '';
      let cls = '';
      const shown = exec?.votes?.find((v) => v.name === p.name);
      if (shown) [text, cls] = shown.vote === 'guilty' ? ['Guilty', 'bad'] : ['Innocent', 'good'];
      else if (trial?.open && trial.votes?.some((v) => v.name === p.name)) [text, cls] = ['✓ voted', ''];
      badge.textContent = text;
      badge.className = 'fk-badge ' + cls + (text ? ' on' : '');
    });
  }
  window.sceneRelayout = ringLayout;
  // What someone says in the lobby shows as a speech bubble over their head for a few seconds.
  window.sceneSay = function (name, text) {
    const el = ringEls.get(name);
    if (!el || !text) return;
    const b = el.querySelector('.fk-say');
    const t = text.length > 100 ? text.slice(0, 99) + '…' : text;
    b.textContent = t;
    // Longer messages get a wider bubble (and a little smaller text once they get long).
    const phone = innerWidth < 600;
    b.style.maxWidth = Math.round(Math.min(phone ? 240 : 340, 120 + t.length * (phone ? 1.8 : 2.6))) + 'px';
    b.classList.toggle('long', t.length > 60);
    b.classList.add('on');
    // Keep the bubble on screen: slide it sideways if it would stick out.
    b.style.marginLeft = '0px';
    requestAnimationFrame(() => {
      const r = b.getBoundingClientRect();
      const pad = 8;
      let dx = 0;
      if (r.left < pad) dx = pad - r.left;
      else if (r.right > innerWidth - pad) dx = innerWidth - pad - r.right;
      b.style.marginLeft = dx + 'px';
    });
    // How long it stays: enough time to read it, a bit more when several people are talking at once.
    const others = [...ringEls.values()].filter((o) => o !== el && o.querySelector('.fk-say.on')).length;
    const ms = Math.min(14000, 2800 + t.length * 70 + others * 1500);
    clearTimeout(el._say);
    el._say = setTimeout(() => b.classList.remove('on'), ms);
  };
  function setRing(list, newPhase, info) {
    root = document.getElementById('scene');
    if (!root.dataset.ringInit) {
      root.dataset.ringInit = '1';
      window.addEventListener('resize', ringLayout);
      new ResizeObserver(ringLayout).observe(root);
      // Phones: the keyboard opening and closing moves the message box without resizing the window.
      const chatEl = document.querySelector('.chat');
      if (chatEl) new ResizeObserver(ringLayout).observe(chatEl);
      const comp = document.getElementById('composer');
      let lastTop = -1;
      const check = () => {
        const t = comp ? Math.round(window.composerRestTop(comp)) : 0;
        if (t !== lastTop) {
          lastTop = t;
          ringLayout();
        }
      };
      window.visualViewport?.addEventListener('resize', () => setTimeout(check, 60));
      setInterval(check, 1000);
    }
    // Hide the side-view characters while the ring is up.
    for (const el of els.values()) el.remove();
    els.clear();
    // The moderator only stands in the ring if they picked a character (like by the fire in video mode).
    ringList = list.filter((p) => !p.mod || p.character);
    ringInfo = { phase: newPhase, ...(info || {}) };
    const names = new Set(ringList.map((p) => p.name));
    for (const [name, el] of ringEls) {
      if (!names.has(name)) {
        el.remove();
        ringEls.delete(name);
      }
    }
    // Players on Random get a villager nobody picked (the same one each time, from their name).
    const VILL = window.VILLAGERS || [];
    const usedVill = new Set(ringList.map((p) => p.character).filter((id) => VILL.some((v) => v.id === id)));
    const randomVill = (name) => {
      if (!VILL.length) return null;
      let h = 0;
      for (const ch of String(name).toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      let i = h % VILL.length;
      for (let n = 0; n < VILL.length && usedVill.has(VILL[i].id); n++) i = (i + 1) % VILL.length;
      usedVill.add(VILL[i].id);
      return VILL[i];
    };
    ringList.forEach((p, i) => {
      const picked = p.character && (window.CHARACTERS || []).find((x) => x.id === p.character);
      const c = picked || randomVill(p.name);
      const img = c ? c.img : window.PixelScene.personSprite(p.name);
      let el = ringEls.get(p.name);
      const fresh = !el || el.dataset.img !== img;
      if (!el) {
        el = document.createElement('div');
        el.className = 'firekeeper ring';
        el.innerHTML = '<div class="fk-poof"></div><img class="fk-img" alt="" draggable="false"><div class="fk-name"></div><div class="fk-badge"></div><div class="fk-say"></div>';
        el.style.setProperty('--idle', -(i * 0.37) + 's');
        root.append(el);
        ringEls.set(p.name, el);
      }
      el.dataset.img = img;
      if (fresh) el.querySelector('.fk-img').src = img;
      if (c?.hang && !el._hangLoaded) {
        el._hangLoaded = true;
        new Image().src = c.hang; // ready before the verdict
      }
      el.classList.toggle('flip', !!c?.flip);
      el.classList.toggle('plain', !c || !!c.villager);
      el.querySelector('.fk-name').textContent = p.name;
      el.classList.toggle('dead', !!p.dead);
      if (fresh) {
        el.classList.remove('spawn');
        void el.offsetWidth;
        el.classList.add('spawn');
        setTimeout(() => el.classList.remove('spawn'), 1100);
      }
    });
    ringLayout();
  }
  function clearRing() {
    for (const el of ringEls.values()) el.remove();
    ringEls.clear();
    ringList = [];
  }

  // list: [{ name, character, dead, mod }]
  window.setFireCharacters = function (list, newPhase, info) {
    if (window.PixelScene?.active) return setRing(list, newPhase, info);
    clearRing();
    root = document.getElementById('scene');
    if (!root) return;
    if (!root.dataset.fkInit) {
      root.dataset.fkInit = '1';
      window.addEventListener('resize', placeAll);
      new ResizeObserver(placeAll).observe(root);
      const chatEl = document.querySelector('.chat');
      if (chatEl) new ResizeObserver(placeAll).observe(chatEl);
    }
    phase = newPhase === 'night' ? 'night' : 'day';
    // Villagers only live in the pixel village: no spots by the fire in the videos.
    const wanted = new Map(list.filter((p) => p.character && !p.character.startsWith('v-')).map((p) => [p.character, p]));
    for (const [id, el] of els) {
      if (!wanted.has(id)) {
        el.remove();
        els.delete(id);
      }
    }
    for (const [id, p] of wanted) {
      const c = (window.CHARACTERS || []).find((x) => x.id === id);
      if (!c) continue;
      let el = els.get(id);
      const fresh = !el || el.dataset.owner !== p.name;
      if (!el) {
        el = document.createElement('div');
        el.className = 'firekeeper' + (c.flip ? ' flip' : '');
        el.innerHTML = `<div class="fk-poof"></div><img class="fk-img" alt="" draggable="false" src="${c.img}"><div class="fk-name"></div>`;
        root.append(el);
        els.set(id, el);
      }
      el.dataset.owner = p.name;
      el.querySelector('.fk-name').textContent = p.name;
      el.classList.toggle('dead', !!p.dead);
      if (fresh) {
        // Spawn: a puff of smoke, then they pop in.
        el.classList.remove('spawn');
        void el.offsetWidth;
        el.classList.add('spawn');
      }
      place(el, c);
    }
  };
})();

// ---------- The Trials: a candlelit card table ----------
// A dark clearing with a pentagram in the middle. Every player is a numbered card in a ring around it.
// Cards are face down unless you may know the role (your own, your pack, your family; the moderator sees all).
// The accused's card is laid on the pentagram; votes show as a badge; what players say shows as a bubble.
(function () {
  const cards = new Map(); // player name -> element
  let list = [];
  let info = {};
  let table = null;
  // A skull, drawn here (used on the card backs and scattered around the clearing).
  const SKULL = (fill, dark) =>
    `<path d="M30 6C16 6 7 16 7 29c0 8 3 13 8 17v7c0 2 2 4 4 4h3v-6h3v6h10v-6h3v6h3c2 0 4-2 4-4v-7c5-4 8-9 8-17C53 16 44 6 30 6z" fill="${fill}"/>` +
    `<ellipse class="eye" cx="20" cy="30" rx="7" ry="8" fill="${dark}"/><ellipse class="eye" cx="40" cy="30" rx="7" ry="8" fill="${dark}"/><path d="M30 37l-4 8h8z" fill="${dark}"/>`;
  const BACK =
    '<svg viewBox="0 0 60 84" aria-hidden="true"><rect x="4.5" y="4.5" width="51" height="75" rx="5" fill="none" stroke="#e8b27a" stroke-width="1.4" opacity=".75"/>' +
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `<path d="M30 42L30 12" stroke="#e8b27a" stroke-width="1" opacity=".28" transform="rotate(${i * 30} 30 42)"/>`).join('') +
    '<g transform="translate(13 22) scale(0.57)">' + SKULL('#f1dcc0', '#5a1408') + '</g></svg>';
  const TUFT = '<svg viewBox="0 0 40 30" aria-hidden="true"><path d="M4 30C6 18 9 10 8 2c4 8 5 16 6 28zM14 30c1-14 5-22 7-29 1 9 1 19 1 29zM24 30c2-10 6-18 11-24-2 9-3 16-4 24z" fill="currentColor"/></svg>';
  // The same clearing every time: a seeded shuffle places the grass, skulls and bones.
  function decor() {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) % 10000) / 10000;
    let html = '';
    for (let i = 0; i < 46; i++) {
      // keep the middle clear for the cards
      let x, y;
      do {
        x = r() * 100;
        y = r() * 100;
      } while (Math.hypot((x - 50) / 30, (y - 50) / 36) < 1);
      const sc = 0.7 + r() * 1.3;
      html += `<i class="tt-tuft" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;transform:translate(-50%,-100%) scale(${(r() < 0.5 ? -sc : sc).toFixed(2)},${sc.toFixed(2)});opacity:${(0.35 + r() * 0.5).toFixed(2)}">${TUFT}</i>`;
    }
    for (let i = 0; i < 9; i++) {
      let x, y;
      do {
        x = 4 + r() * 92;
        y = 8 + r() * 86;
      } while (Math.hypot((x - 50) / 34, (y - 50) / 40) < 1);
      const sz = 20 + r() * 16;
      html += `<i class="tt-skull" style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;width:${sz.toFixed(0)}px;transform:translate(-50%,-50%) rotate(${(r() * 50 - 25).toFixed(0)}deg)"><svg viewBox="0 0 60 60" aria-hidden="true">${SKULL('#9fb5a8', '#0a1a18')}</svg></i>`;
    }
    return html;
  }
  function ensureTable(root) {
    if (table && table.isConnected) return table;
    table = document.createElement('div');
    table.className = 'trials-table';
    const star = [0, 1, 2, 3, 4].map((i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      return [100 + Math.cos(a) * 80, 100 + Math.sin(a) * 80];
    });
    const path = [0, 2, 4, 1, 3].map((i, n) => (n ? 'L' : 'M') + star[i][0].toFixed(1) + ' ' + star[i][1].toFixed(1)).join(' ') + 'Z';
    table.innerHTML =
      '<div class="tt-decor">' + decor() + '</div>' +
      // the painted clearing: grass, skulls, the pentagram with its rune stones and the fire
      '<div class="tt-ground"><i class="tt-fire"></i></div>' +
      '<div class="tt-fog"></div><div class="tt-fog two"></div>' +
      // the big skull watching from the side: its eyes glow and flicker
      '<div class="tt-watcher"><svg viewBox="0 0 60 60" aria-hidden="true">' + SKULL('#b9cbbf', '#020807') + '<circle class="glow" cx="20" cy="31" r="3"/><circle class="glow" cx="40" cy="31" r="3"/></svg></div>' +
      '<div class="tt-vignette"></div>' +
      '<div class="tt-hud"><div class="tt-box goal"></div><div class="tt-box dead"></div><div class="tt-box day"></div></div>' +
      '<div class="tt-penta"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="86" /><circle cx="100" cy="100" r="80" class="thin" /><path d="' + path + '" /></svg>' +
      star.map(([x, y]) => `<i class="tt-candle" style="left:${x / 2}%;top:${y / 2}%"><b></b></i>`).join('') +
      '<i class="tt-candle big" style="left:50%;top:50%"><b></b></i></div>' +
      '<div class="tt-banner"></div>';
    root.append(table);
    return table;
  }
  function layout() {
    const root = document.getElementById('scene');
    if (!root || !window.TRIALS || !table) return;
    const sr = root.getBoundingClientRect();
    const chat = document.querySelector('.chat');
    const cr = chat ? chat.getBoundingClientRect() : sr;
    const composer = document.getElementById('composer');
    const head = document.querySelector('.chat-header');
    // Below the header (and the trial bar when it is showing), above the message box.
    const tb = document.getElementById('trialBanner');
    const tbr = tb && !tb.classList.contains('hidden') ? tb.getBoundingClientRect() : null;
    const hb = head ? head.getBoundingClientRect().bottom : cr.top;
    // Above the message box, or above the hand of cards when it is showing.
    const hb2 = document.getElementById('tcBar');
    const cTop = hb2 && !hb2.classList.contains('hidden') ? hb2.getBoundingClientRect().top : composer ? window.composerRestTop(composer) : cr.bottom;
    const top = (tbr && tbr.bottom < cTop - 200 ? Math.max(hb, tbr.bottom) : hb) - sr.top + 8;
    const bottom = (tbr && tbr.bottom >= cTop - 200 ? tbr.top : cTop) - sr.top - 8;
    const left = cr.left - sr.left;
    const width = cr.width;
    const height = Math.max(160, bottom - top);
    const n = Math.max(list.length, 1);
    const phone = width < 600;
    // Card size: as big as fits. Shrink until neighbours (with their name and number) no longer touch.
    const cx = left + width / 2;
    const cy = top + height / 2 + 4;
    const angle = (i) => -Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2;
    let ch = Math.min(phone ? 104 : 150, height * 0.26);
    let cw, rx, ry;
    for (let tries = 0; tries < 40; tries++) {
      cw = ch * 0.72;
      rx = Math.max(50, Math.min(width / 2 - cw / 2 - (phone ? 8 : 40), height * 1.1));
      ry = Math.max(40, height / 2 - ch / 2 - ch * 0.2 - 16);
      let ok = true;
      for (let i = 0; i < n && ok && n > 1; i++) {
        const a0 = angle(i);
        const a1 = angle(i + 1);
        const dx = Math.abs(Math.cos(a0) - Math.cos(a1)) * rx;
        const dy = Math.abs(Math.sin(a0) - Math.sin(a1)) * ry;
        if (dx < cw * 1.12 && dy < ch * 1.42 + 14) ok = false;
      }
      if (ok || ch < 46) break;
      ch *= 0.94;
    }
    const pr = Math.max(34, Math.min(rx - cw * 0.85, ry - ch * 0.7, height * 0.3));
    const penta = table.querySelector('.tt-penta');
    penta.style.cssText = `left:${cx}px;top:${cy}px;width:${pr * 2}px;height:${pr * 2}px`;
    // The painting is 1672x941 with the pentagram's middle at (836, 440) and a radius of 370:
    // scale and place it so the circle sits just inside the ring of cards.
    const R = Math.max(70, Math.min(rx - cw * 0.55, ry - ch * 0.5));
    const sc = Math.max(R / 370, (phone ? 0.5 : 0.62) * Math.max(sr.width / 1672, sr.height / 941));
    const ground = table.querySelector('.tt-ground');
    ground.style.cssText = `left:${cx - 836 * sc}px;top:${cy - 440 * sc}px;width:${1672 * sc}px;height:${941 * sc}px`;
    const hud = table.querySelector('.tt-hud');
    hud.style.left = left + 10 + 'px';
    hud.style.top = top + 4 + 'px';
    hud.classList.toggle('hidden', phone || !info.running);
    table.style.setProperty('--tcx', cx + 'px');
    table.style.setProperty('--tcy', cy + 'px');
    const trial = info.trial;
    list.forEach((p, i) => {
      const el = cards.get(p.name);
      if (!el) return;
      const a = angle(i);
      let x = cx + Math.cos(a) * rx;
      let y = cy + Math.sin(a) * ry;
      const accused = trial && trial.accused === p.name && (trial.open || trial.result === 'guilty');
      if (accused) [x, y] = [cx, cy];
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.setProperty('--ch', ch + 'px');
      el.style.zIndex = accused ? 50 : 10 + Math.round(y / 10);
      el.classList.toggle('accused', !!accused);
      el.classList.toggle('side-l', Math.cos(a) < -0.3);
      el.classList.toggle('side-r', Math.cos(a) > 0.3);
      const badge = el.querySelector('.tc-badge');
      const v = trial?.votes?.find((vv) => vv.name === p.name);
      let [text, cls] = ['', ''];
      if (v && !trial.open && v.vote !== 'hidden') [text, cls] = v.vote === 'guilty' ? ['Guilty', 'bad'] : ['Innocent', 'good'];
      else if (v && trial.open) text = '✓ voted';
      badge.textContent = text;
      badge.className = 'tc-badge ' + cls + (text ? ' on' : '');
    });
  }
  function setTable(players, phase, inf) {
    const root = document.getElementById('scene');
    if (!root) return;
    ensureTable(root);
    if (!root.dataset.ttInit) {
      root.dataset.ttInit = '1';
      window.addEventListener('resize', layout);
      new ResizeObserver(layout).observe(root);
      const chatEl = document.querySelector('.chat');
      if (chatEl) new ResizeObserver(layout).observe(chatEl);
    }
    list = players.filter((p) => !p.mod);
    info = inf || {};
    table.classList.toggle('night', phase === 'night');
    const deadN = list.filter((p) => p.dead).length;
    table.querySelector('.tt-box.goal').innerHTML = 'Find and condemn <b>the evil ones</b>';
    table.querySelector('.tt-box.dead').innerHTML = `Cards turned: <b>${deadN}</b> / ${list.length}`;
    table.querySelector('.tt-box.day').textContent = (info.night ? 'Night ' : 'Day ') + (info.day || 1);
    const names = new Set(list.map((p) => p.name));
    for (const [name, el] of cards) {
      if (!names.has(name)) {
        el.remove();
        cards.delete(name);
      }
    }
    list.forEach((p, i) => {
      let el = cards.get(p.name);
      if (!el) {
        el = document.createElement('div');
        el.className = 'seat-card deal';
        el.innerHTML = '<div class="tc-num"></div><div class="tc-pips"></div><div class="tc-flip"><div class="tc-face tc-back">' + BACK + '</div><div class="tc-face tc-front"><img alt="" draggable="false"><span></span></div></div><div class="tc-name"></div><div class="tc-badge"></div><div class="tc-say"></div>';
        el.style.animationDelay = i * 0.05 + 's';
        table.append(el);
        cards.set(p.name, el);
        setTimeout(() => el.classList.remove('deal'), 700 + i * 50);
      }
      const card = info.cards?.[p.name.toLowerCase()];
      el.classList.toggle('up', !!card);
      el.classList.toggle('full', !!card?.full);
      el.dataset.art = card?.art || '';
      if (card) {
        const img = el.querySelector('img');
        if (img.getAttribute('src') !== card.img) img.src = card.img;
        el.querySelector('.tc-front span').textContent = card.label;
      }
      el.classList.toggle('dead', !!p.dead);
      el.classList.toggle('mine', !!info.me && info.me.toLowerCase() === p.name.toLowerCase());
      el.querySelector('.tc-num').textContent = '#' + (i + 1);
      // The card game: whose turn it is, secret cards (hidden or turned over), blue cards and accusations.
      const seat = info.game?.seats?.find((x) => x.name === p.name);
      el.classList.toggle('turn', !!info.game && info.game.turn === p.name);
      const pips = el.querySelector('.tc-pips');
      if (seat) {
        const ICON = { ward: '🛡️', shackles: '⛓️', lantern: '🏮' };
        pips.innerHTML =
          seat.secrets.map((t) => `<i class="pip ${t || 'down'}">${t === 'witch' ? 'W' : t === 'innocent' ? 'I' : ''}</i>`).join('') +
          (seat.blue.length ? `<span class="blue">${seat.blue.map((b) => ICON[b] || '').join('')}</span>` : '') +
          (seat.points ? `<span class="pts">⚖️${seat.points}/${info.game.accuseAt}</span>` : '');
      } else pips.innerHTML = '';
      el.querySelector('.tc-name').textContent = (p.dead ? '💀 ' : '') + p.name;
    });
    layout();
  }
  function clearTable() {
    for (const el of cards.values()) el.remove();
    cards.clear();
    table?.remove();
    table = null;
  }
  let bannerT = 0;
  function banner(text, cls = '') {
    if (!table) return;
    const b = table.querySelector('.tt-banner');
    b.textContent = text;
    b.className = 'tt-banner on ' + cls;
    clearTimeout(bannerT);
    bannerT = setTimeout(() => (b.className = 'tt-banner'), 2400);
  }
  function say(name, text) {
    const el = cards.get(name);
    if (!el || !text) return;
    const b = el.querySelector('.tc-say');
    const t = text.length > 100 ? text.slice(0, 99) + '…' : text;
    b.textContent = t;
    b.classList.add('on');
    clearTimeout(el._say);
    el._say = setTimeout(() => b.classList.remove('on'), Math.min(14000, 2800 + t.length * 70));
  }

  // Hook into the scene: in The Trials the table replaces the village and the videos.
  const baseScene = window.setScene;
  window.setScene = function (phase) {
    const root = document.getElementById('scene');
    if (!window.TRIALS) {
      root?.classList.remove('trials');
      clearTable();
      return baseScene(phase);
    }
    if (!root) return;
    window.PixelScene?.hide();
    for (const v of root.querySelectorAll('video.scene-video')) {
      v.classList.remove('on');
      v.pause();
    }
    root.classList.add('trials');
    ensureTable(root).classList.toggle('night', phase === 'night');
  };
  const baseChars = window.setFireCharacters;
  window.setFireCharacters = function (players, phase, inf) {
    if (!window.TRIALS) return baseChars(players, phase, inf);
    baseChars([], phase, inf); // no characters at the table
    setTable(players, phase, inf);
  };
  const baseSay = window.sceneSay;
  window.sceneSay = (name, text) => (window.TRIALS ? say(name, text) : baseSay(name, text));
  const baseRelayout = window.sceneRelayout;
  window.sceneRelayout = () => (window.TRIALS ? layout() : baseRelayout());
  // The village's announcements (trial, verdict, deaths, a new day) show as a line over the table.
  if (window.PixelScene) {
    const baseEvent = window.PixelScene.event;
    window.PixelScene.event = function (kind, data = {}) {
      if (!window.TRIALS) return baseEvent.call(this, kind, data);
      if (kind === 'trial') banner(`⚖️ ${data.accused} is on trial`);
      else if (kind === 'hex') banner(`🕯️ ${data.name} is hexed and goes first`);
      else if (kind === 'guilty') banner('⚖️ Guilty', 'bad');
      else if (kind === 'innocent') banner('⚖️ Innocent', 'good');
      else if (kind === 'death') banner('☠️ A card is turned', 'bad');
      else if (kind === 'mayor') banner(`🎩 ${data.name} is the new mayor`);
      else if (kind === 'prophet') banner(`✝️ ${data.name} has risen`, 'good');
      else if (kind === 'start') banner('🕯️ The trials begin');
    };
  }
})();
