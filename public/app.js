/* global io, ART */
const socket = io();
const $ = (id) => document.getElementById(id);
const key = (n) => String(n).toLowerCase();

let me = null; // my name
let state = null; // latest public state from server
let channel = 'lobby'; // 'lobby' | 'mod' | 'wolf'
let lobbyMsgs = [];
let wolfMsgs = null; // wolf den messages, or null when I have no access
let myThread = []; // my private chat with the moderator
let aiMsgs = []; // my private chat with the AI helper
let aiMode = false; // Talk to moderator: when on, messages go to the AI helper instead
// Players see the AI helper inside their Talk to moderator chat.
const inAiChat = () => channel === 'mod' && state && !amMod();
let modThreads = {}; // moderator only: key -> []
let aiThreads = {}; // moderator only: key -> each player's AI helper chat
let selectedThread = null; // moderator only: key of member being viewed
const unreadThreads = new Set();
let modUnread = 0;
let lobbyUnread = 0;
let wolfUnread = 0;
// A Mafia member's team chat uses the wolf den's tab, with its own name and messages.
const mafiaDen = () => state?.me?.den === 'mafia';
let currentPhase = 'day';
let trialPopupShownFor = null;
let lastRendered = null; // { from, ts } of the last message drawn, for grouping

const ROLE = {
  sicko: { label: 'Sicko', icon: '🌀', color: '#7f1d1d', desc: 'You are the only villain, alone against the whole village. Stay hidden. You know who the Investigator is, and you cannot kill him. A Detective sees you as evil.' },
  psychopath: { label: 'Psychopath', icon: '🔪', color: '#7f1d1d', desc: 'You work alone, against everyone. Each night, choose a victim with Kill. You can leave a calling card with your victims, and send blackmail: an unsigned note that only one player gets. You win when everyone else is gone. A Detective sees you as evil.' },
  investigator: { label: 'Investigator', icon: '🕵️', color: '#b45309', desc: 'You are on the trail of the Sicko. He knows who you are, but he cannot kill you.' },
  mafioso: { label: 'Mafioso', icon: '🔫', color: '#7f1d1d', desc: 'You kill for the Mafia team, which is against both the village and the wolves. Each night, choose a victim with Kill. Without a Godfather, every Mafioso has to pick the same player.' },
  godfather: { label: 'Godfather', icon: '🎩', color: '#7f1d1d', desc: 'You lead the Mafia. Each night you choose the victim with Kill, and your choice is final. A Detective who investigates you sees an innocent.' },
  mossad: { label: 'Mossad', icon: '🕶️', color: '#1e3a8a', desc: 'You work for the Mafia. Each night, Investigate one player and learn exactly what role they are. On Easy difficulty you can also cover up three Mafia kills, so nobody is told what the victim was.' },
  bagman: { label: 'Banker', icon: '💰', color: '#7f1d1d', desc: 'You collect for the Mafia. Each night, pick up to three players: you take 10 coins from each, or 100 from anyone holding more than 1000.' },
  dajjal: { label: 'Dajjal', icon: '👁️', color: '#7f1d1d', desc: 'The false prophet, on the Mafia\'s side. If you die, you rise again on the third day, like the Prophet. A Detective still sees you as evil.' },
  civilian: { label: 'Civilian', icon: '🧑‍🌾', color: 'var(--success)', desc: 'You have no special power, but your voice and your vote matter. Watch closely, find the killers and vote them out before it is too late.' },
  werewolf: { label: 'Werewolf', icon: '🐺', color: 'var(--danger)', desc: 'You hunt with your pack. Each night, plan in the wolf den and pick your victim with Kill. The whole pack must choose the same player. By day, blend in with the village.' },
  serialkiller: { label: 'Serial Killer', icon: '🔪', color: 'var(--danger)', desc: 'You work alone. Each night, choose your next victim with Kill, or let them live one more night. Leave your calling card behind, and never get caught.' },
  doctor: { label: 'Doctor', icon: '🩺', color: '#0ea5e9', desc: 'Each night, choose one player to Protect. If the killers come for them, they survive. You can protect yourself, but not two nights in a row.' },
  watcher: { label: 'Watcher', icon: '👁️', color: '#5b3a6b', desc: "There are two of you, and you work for the wolves. Each night, follow someone and learn who they went to, or if they stayed home." },
  watcher2: { label: 'Watcher', icon: '👁️', color: '#5b3a6b', desc: "There are two of you, and you work for the wolves. Each night, follow someone and learn who they went to, or if they stayed home." },
  alien: { label: 'Alien', icon: '👽', color: '#1e293b', desc: "Hunt with the killers each night, and turn up to three players into Aliens, one per night at most. Those you turn hunt with you, but only you can turn others." },
  alienspawn: { label: 'Alien', icon: '👽', color: '#1e293b', desc: "The original Alien got to you. You now hunt with the killers each night. You cannot turn others." },
  stalker: { label: 'Stalker', icon: '🥷', color: '#5b3a6b', desc: "You work for the wolves. Each night, follow someone and learn who they went to, or if they stayed home. Two Stalkers become the Watchers." },
  crookedcop: { label: 'Crooked Cop', icon: '🕴️', color: '#4c1d95', desc: "You wear the badge, but you are on the wolves' payroll. Once per game, pick a player and forge their manifesto: when they die, the village reads your lies instead of their last words. Choose your moment, and rewrite it whenever you like." },
  cupid: { label: 'Cupid', icon: '💘', color: '#db2777', desc: 'At the start of the game, connect two players. If one of them dies, the other dies too.' },
  demon: { label: 'Demon', icon: '😈', color: '#b91c1c', desc: "You are on the wolves' side, but you don't kill. Each night, possess one player. As long as you are attached to them, they look evil to anyone who investigates them." },
  prophet: { label: 'Prophet', icon: '✝️', color: '#b45309', desc: 'You have a second life. Die, and you come back three days later.' },
  prostitute: { label: 'Prostitute', icon: '🌹', color: '#be185d', desc: "Each night, choose whose house you spend the night at, or stay at your own. Away from home, the wolves can't find you if they come for you. But if they come for the person you're with, you both die." },
  officer: { label: 'Officer', icon: '🚔', color: '#1d4ed8', desc: 'Each day you may arrest one player. They cannot vote that day and cannot use their ability the night after.' },
  detective: { label: 'Detective', icon: '👮', color: '#3b82f6', desc: 'Each night, choose one player to Investigate. In the morning you learn whether they are good or one of the killers.' },
  mother: { label: 'Mother', icon: '👩', color: '#b83b7a', desc: 'You are part of the family, on the village side. If your Son dies, grief turns you into the Joker and you join the wolves.' },
  father: { label: 'Father', icon: '👨', color: '#2f5ea8', desc: 'You are part of the family, on the village side. If your Son dies, you become the Vigilante.' },
  son: { label: 'Son', icon: '👦', color: '#4d7c0f', desc: 'You are part of the family, on the village side. If both your parents die, you become Batman.' },
  joker: { label: 'Joker', icon: '🃏', color: '#7e22ce', desc: 'Your Son is gone, and grief has turned you into the Joker. You now hunt with the wolves: join the wolf den and pick a victim with the pack at night.' },
  vigilante: { label: 'Vigilante', icon: '🎯', color: '#c2410c', desc: "Your Son is gone. You can't bring him back, but you can make someone pay. Each night, choose one player to take out, or hold your fire. You are on the village side, but you answer to no one." },
  batman: { label: 'Batman', icon: '🦇', color: '#eab308', desc: 'Your parents are gone. Every morning you get a clue: someone who used an ability, or someone an ability was used on.' },
  // Game mode "The Dark Knight": the villains.
  dkjoker: { label: 'The Joker', icon: '🃏', color: '#7e22ce', desc: "Why so serious? Gotham is your playground, and every night you decide who gets the punchline. Pick a victim with Kill (or let them sweat one more night). Scheme with your crew at Amusement Mile, and never let Gotham see who is behind the smile." },
  harley: { label: 'Harley Quinn', icon: '🔨', color: '#e11d48', desc: "You are head over heels for Mistah J and would do anything for him. You have no ability, but you are his best trick: charm, lie and fool the citizens of Gotham so your Puddin' gets away with his plans. If The Joker wins, you win." },
  ivy: { label: 'Poison Ivy', icon: '🌿', color: '#15803d', desc: 'Gotham poisoned the green world, and now you return the favor. Each night, pick one player to Poison. Your toxins cloud their mind: Thomas Wayne cannot protect anyone that night, and The Batman walks away with false intel.' },
  clayface: { label: 'Clayface', icon: '🎭', color: '#a16207', desc: 'Once an actor, now living clay: you can wear any face in Gotham. Choose your Disguise (any role except The Batman). When The Batman investigates you, your greatest performance fools him and he sees that role instead.' },
};
// The Dark Knight renames the village roles and gives them new pictures.
const DK_SKIN = {
  civilian: { label: 'Citizen', img: 'citizen', desc: 'You are an ordinary citizen of Gotham, and your city is rotting from the inside. Keep your eyes open, trust no smile, and vote the villains into Arkham before The Joker comes knocking on your door.' },
  doctor: { label: 'Thomas Wayne', img: 'thomaswayne', desc: "You are Gotham's finest surgeon, and you refuse to let this city die. Each night, choose one player to Protect from The Joker (yourself too, but not two nights in a row). Beware Poison Ivy: her toxin leaves you too dizzy to save anyone that night." },
  detective: { label: 'The Batman', img: 'dkbatman', desc: "You are vengeance. You are the night. Each night, Investigate one player and learn who they really are. But trust nothing blindly: Clayface wears other faces, and Poison Ivy's toxin fills your head with false intel." },
  officer: { label: 'Commissioner Gordon', img: 'gordon', desc: "You are Gotham's last honest cop. Work with The Batman to expose The Joker and his crew. Each day you may Arrest one player: they cannot vote that day and cannot use their ability the night after." },
};
const DK_VILLAINS = ['dkjoker', 'harley', 'ivy', 'clayface'];
const ROLE_BASE = Object.fromEntries(Object.keys(DK_SKIN).map((k) => [k, { role: { ...ROLE[k] }, img: ROLE_IMG[k], art: ART[k] }]));
let skinMode = 'classic';
const dkMode = () => skinMode === 'darkknight';
// Switch labels, pictures and the look when the moderator changes the game mode.
// Batman filter off (Original mode): the Mother's Joker becomes the Maniac, the Son's Batman the Private Investigator.
const FAM_SKIN = {
  joker: { label: 'Maniac', img: 'maniac', icon: '🪓', desc: 'Your Son is gone, and grief has broken your mind. You now hunt with the wolves: join the wolf den and pick a victim with the pack at night.' },
  batman: { label: 'Private Investigator', img: 'punisher', icon: '🕵️', desc: 'You are a private investigator. Your parents are gone, and you want justice. Every morning you get a clue: someone who used an ability, or someone an ability was used on.' },
  // The Father keeps his name, but gets the picture that matches the Maniac and the Private Investigator.
  vigilante: { img: 'vigilante2' },
  mother: { desc: 'You are part of the family, on the village side. If your Son dies, grief turns you into the Maniac and you join the wolves.' },
  son: { desc: 'You are part of the family, on the village side. If both your parents die, you become the Private Investigator.' },
};
let famSkinOff = false;
const FAM_BASE = {};
function applyBatmanFilter(on) {
  const off = !on;
  if (off === famSkinOff) return;
  famSkinOff = off;
  for (const [k, skin] of Object.entries(FAM_SKIN)) {
    FAM_BASE[k] ||= { role: { ...ROLE[k] }, img: ROLE_IMG[k], art: ART[k] };
    const base = FAM_BASE[k];
    ROLE[k] = off ? { ...base.role, ...(skin.label ? { label: skin.label, icon: skin.icon } : {}), ...(skin.desc ? { desc: skin.desc } : {}) } : { ...base.role };
    ROLE_IMG[k] = off && skin.img ? ROLE_IMG[skin.img] : base.img;
    ART[k] = off && skin.img ? ART[skin.img] : base.art;
  }
  document.querySelectorAll('[data-sig]').forEach((e) => (e.dataset.sig = ''));
  fxRole = undefined;
}
// The Trials: the Original roles, played at a card table. No characters: your role card is your picture.
const trialsMode = () => !!window.TRIALS;
const relicsMode = () => !!window.RELICS;
// The new mode borrows the Relics screens, without exploring, coins, items or the merchant.
const sickoMode = () => !!window.SICKO;
// The Original game wears the Relics screens too, also without exploring, coins, items or the merchant.
const plainLook = () => sickoMode() || !!window.CLASSICLOOK;
const relicsLook = () => relicsMode() || plainLook();
const modeName = () => (sickoMode() ? 'Sicko' : relicsMode() ? 'Relics' : trialsMode() ? 'The Trials' : dkMode() ? 'The Dark Knight' : 'Original');
// The Trials has its own four roles. They play like roles we already have, under their own names:
// Villager (Civilian), Priest (Doctor), Witch (Werewolf) and the Demon.
const TRIALS_SKIN = {
  civilian: { label: 'Villager', icon: '🕯️', desc: 'You have no power but your voice and your vote. Watch the table, find the Witches and the Demon, and condemn them before they take the village.' },
  doctor: { label: 'Priest', icon: '✝️', desc: 'Each night, choose one player to protect from the Witches (yourself too, but not two nights in a row). You never learn who they were after unless your prayer saves a life.' },
  werewolf: { label: 'Witch', icon: '🧙', desc: 'You are a Witch. Each night, you and your coven choose one player to kill. Everyone in the coven must pick the same player. Hide among the villagers by day.' },
  serialkiller: { label: 'Witch', icon: '🧙', desc: 'You are the only Witch. Each night, choose one player to kill, or nobody. Hide among the villagers by day.' },
  demon: { desc: "You serve the Witches, but you don't kill. Each night, possess one player. As long as you are attached to them, they look evil to anyone who looks into them." },
};
const TRIALS_BASE = Object.fromEntries(Object.keys(TRIALS_SKIN).map((k) => [k, { ...ROLE[k] }]));
function trialsSkin(on) {
  for (const [k, skin] of Object.entries(TRIALS_SKIN)) ROLE[k] = on ? { ...TRIALS_BASE[k], ...skin } : { ...TRIALS_BASE[k] };
}
const SICKO_OWN = 'You are the only villain, alone against the whole village. Stay hidden. You know who the Investigator is, and you cannot kill him.';
const SICKO_SOLO = 'You are on your own team, against everyone. You do not kill with your own hands: each night, pick a player and give them a task. They get it in the morning. If you decide they failed it, they die the next night. You win when all your rivals are gone: the village, the wolves and the Mafia. A Detective sees you as evil.';
function applyGameMode(mode) {
  // Relics plays like the Original game, with places to explore at night.
  const classicLook = mode !== 'relics' && mode !== 'sicko' && mode !== 'trials' && mode !== 'darkknight';
  if ((mode === 'relics') !== !!window.RELICS || (mode === 'sicko') !== !!window.SICKO || classicLook !== !!window.CLASSICLOOK) {
    window.RELICS = mode === 'relics';
    window.SICKO = mode === 'sicko';
    window.CLASSICLOOK = classicLook;
    document.body.classList.toggle('mode-relics', window.RELICS || window.SICKO || classicLook);
    document.body.classList.toggle('mode-sicko', window.SICKO);
    document.querySelectorAll('[data-sig]').forEach((e) => (e.dataset.sig = ''));
  }
  const wasTrials = !!window.TRIALS;
  if (wasTrials && mode !== 'trials') trialsSkin(false); // back to the plain roles before another mode dresses them
  applyGameModeBase(mode);
  // The Sicko is a different role in his own mode.
  ROLE.sicko.desc = mode === 'sicko' ? SICKO_OWN : SICKO_SOLO;
  if (mode === 'trials') trialsSkin(true);
  if (wasTrials !== (mode === 'trials')) document.querySelectorAll('[data-sig]').forEach((e) => (e.dataset.sig = ''));
}
function applyGameModeBase(mode) {
  const trials = mode === 'trials';
  mode = mode === 'darkknight' ? 'darkknight' : 'classic';
  if (trials !== !!window.TRIALS) {
    window.TRIALS = trials;
    document.body.classList.toggle('mode-trials', trials);
    if (trials) $('charSelect').classList.add('hidden');
    document.querySelectorAll('[data-sig]').forEach((e) => (e.dataset.sig = ''));
    fxRole = undefined;
    if (mode === skinMode) window.setScene?.(currentPhase);
  }
  if (mode === skinMode) return;
  skinMode = mode;
  // The background videos follow the game mode too.
  window.SCENE_MODE = mode;
  window.setScene?.(currentPhase);
  for (const [k, skin] of Object.entries(DK_SKIN)) {
    const base = ROLE_BASE[k];
    ROLE[k] = dkMode() ? { ...base.role, label: skin.label, desc: skin.desc } : { ...base.role };
    ROLE_IMG[k] = dkMode() ? ROLE_IMG[skin.img] : base.img;
    ART[k] = dkMode() ? ART[skin.img] : base.art;
  }
  document.body.classList.toggle('mode-dk', dkMode());
  // Redraw everything that remembers what it last showed.
  document.querySelectorAll('[data-sig]').forEach((e) => (e.dataset.sig = ''));
  fxRole = undefined;
}

$('joinLogo') && ($('joinLogo').innerHTML = ART.night);
// On phones and tablets, don't pop the keyboard up by itself.
const IS_TOUCH = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
function focusComposer() {
  if (!IS_TOUCH && !$('msgInput').disabled) $('msgInput').focus();
}
if (!IS_TOUCH) $('nameInput').focus();
$('brandLogo').innerHTML = ART.night;

// ---------- Helpers ----------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(cls, text, onClick) {
  const b = el('button', 'btn ' + cls, text);
  b.type = 'button';
  if (onClick) b.onclick = onClick;
  return b;
}
const COLORS = ['#5b5bf0', '#e5484d', '#16a37b', '#f08c3a', '#8b5cf6', '#0ea5e9', '#d946ef', '#14b8a6', '#c2410c', '#4f46e5'];
// The role I'm allowed to know for a player: everyone's if I'm the moderator, my own, and my fellow wolves'.
function knownRole(name) {
  if (!state || !name) return null;
  const k = key(name);
  if (state.modView) return state.modView.roles[k] || null;
  if (k === key(me)) return state.me.role || null;
  if (state.me.wolfmates?.some((n) => key(n) === k)) return state.me.packRoles?.[k] || 'werewolf';
  const fam = state.me.family?.find((f) => key(f.name) === k);
  if (fam) return fam.role;
  if (state.deadRoles?.[k]) return state.deadRoles[k]; // easy difficulty: the dead show their role
  return null;
}
// Small round role picture to use next to text.
function roleIcon(role) {
  const img = el('img', 'ri');
  img.src = (ROLE_IMG[role] || `img/roles/${role}.webp?v=${window.ROLE_IMG_VERSION}`).replace('/roles/', '/roles/sm/');
  img.alt = '';
  return img;
}
// A label with the role picture in front, e.g. [pic] Doctor.
function roleLabel(cls, role, text) {
  const s = el('span', cls);
  s.append(roleIcon(role), document.createTextNode(' ' + text));
  return s;
}
function avatar(name, extra = '') {
  const role = knownRole(name);
  if (role && ROLE_IMG[role]) {
    const a = el('div', 'avatar has-role ' + extra);
    const img = el('img');
    img.src = ROLE_IMG[role].replace('/roles/', '/roles/sm/');
    img.alt = '';
    img.draggable = false;
    a.title = `${name}: ${ROLE[role].label}`;
    a.append(img);
    return a;
  }
  let h = 0;
  for (const ch of key(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const a = el('div', 'avatar ' + extra);
  a.style.background = COLORS[h % COLORS.length];
  const parts = String(name).trim().split(/\s+/);
  a.textContent = ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
  return a;
}
function toast(text) {
  const t = el('div', 'toast', text);
  $('toasts').append(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, 3200);
}
const amMod = () => !!state?.me?.moderator;
const amMuted = () => !!state?.me?.muted;
function displayName(k) {
  const u = state?.users.find((x) => key(x.name) === k);
  return u ? u.name : k;
}
function timeOf(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
// A locked pop-up can't be closed by clicking outside it or pressing Escape (used for the trial vote).
let modalLocked = false;
function openModal(build, locked = false) {
  liveModal = null;
  modalLocked = locked;
  const card = $('modalCard');
  card.className = 'modal-card';
  for (const im of card.querySelectorAll('img[data-keep]')) picPark().append(im); // kept pictures go back to their shelf
  card.innerHTML = '';
  build(card);
  $('modal').classList.remove('hidden');
  // Restart the pop-in animation each time.
  card.style.animation = 'none';
  void card.offsetWidth;
  card.style.animation = '';
}
function closeModal() {
  modalLocked = false;
  $('modal').classList.add('hidden');
  setTimeout(() => state?.cards && state.me?.cards && !state.me.cards.mod && tcPrompts(state.cards, state.me.cards), 300);
  // Show the next revealed clue, if any are waiting.
  setTimeout(showNextClue, 250);
}
$('modal').addEventListener('click', (e) => e.target === $('modal') && !modalLocked && closeModal());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!modalLocked) closeModal();
    closeDrawers();
  }
});

// ---------- Drawers (small screens) ----------
function closeDrawers() {
  $('sideLeft').classList.remove('open');
  $('sideRight').classList.remove('open');
  $('scrim').classList.remove('on');
}
$('leftBtn').onclick = () => {
  $('sideLeft').classList.add('open');
  $('scrim').classList.add('on');
};
$('rightBtn').onclick = () => {
  $('sideRight').classList.add('open');
  $('scrim').classList.add('on');
};
$('scrim').onclick = closeDrawers;

// ---------- Join ----------
$('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('nameInput').value.trim();
  if (!name) return ($('joinError').textContent = 'Please enter a name.');
  // Say so when the server can't be reached, instead of the button doing nothing.
  if (!socket.connected) {
    $('joinError').textContent = 'Connecting to the game… try again in a moment. If it keeps saying this, refresh the page.';
    socket.connect();
    return;
  }
  $('joinError').textContent = '';
  socket.timeout(8000).emit('join', name, (err, res) => {
    if (err) return ($('joinError').textContent = 'The game did not answer. Check your connection and refresh the page.');
    if (!res.ok) return ($('joinError').textContent = res.error);
    me = res.name;
    $('join').classList.add('hidden');
    $('app').classList.remove('hidden');
    // Before a game the main menu has the character picker; mid-game, pick one right away.
    charAfterJoin = true;
  });
});

socket.on('disconnect', () => me && toast('Connection lost. Reconnecting…'));
socket.on('connect', () => {
  // After a reconnect the server forgot us; rejoin with the same name.
  if (me) socket.emit('join', me, (res) => !res.ok && toast('Could not rejoin: ' + res.error + ' Refresh the page.'));
});

// ---------- Server events ----------
let appliedMode, lazyModeFor = null, lazyModeTimer = 0;
socket.on('state', (s) => {
  state = s;
  // The moderator's test seat: while looking through it, "me" is that player.
  if (me && s.me?.name && s.me.name !== me) me = s.me.name;
  renderTestPill();
  checkEnding(s);
  // The server's clock decides when the phase started, so everyone's timer matches.
  clockOffset = s.serverNow - Date.now();
  tickPhaseTimer();
  // Changing mode redraws the whole game behind the menu (roles, background, every panel). While the
  // moderator is flipping through modes in the menu, that heavy part waits until the clicking stops,
  // so the menu itself answers at once.
  if (appliedMode !== undefined && s.mode !== appliedMode && s.gameState === 'waiting' && document.body.classList.contains('menu-open')) {
    if (lazyModeFor !== s.mode) {
      lazyModeFor = s.mode;
      clearTimeout(lazyModeTimer);
      lazyModeTimer = setTimeout(() => {
        lazyModeFor = null;
        appliedMode = state.mode;
        applyGameMode(state.mode);
        renderAll();
      }, 450);
    }
  } else {
    clearTimeout(lazyModeTimer);
    lazyModeFor = null;
    appliedMode = s.mode;
    applyGameMode(s.mode);
  }
  applyBatmanFilter(s.display?.batman !== false);
  // The moderator picks the background for everyone.
  const wantPix = s.display?.background !== 'video';
  if (window.PixelScene && window.PixelScene.enabled() !== wantPix) {
    window.PixelScene.setEnabled(wantPix);
    window.setScene?.(currentPhase);
  }
  window.PixelScene?.update(s);
  // Your own night pick shows only on your own screen.
  const act = s.me?.action;
  const pick = act && s.phase === 'night' ? act.target || (act.skip ? '-' : null) : null;
  if (pick && pick !== '-' && pick !== lastScenePick) window.PixelScene?.event('my-' + act.kind);
  lastScenePick = pick;
  if (charAfterJoin) {
    charAfterJoin = false;
    if (s.gameState !== 'waiting') openCharSelect();
  }
  if (channel === 'wolf' && !s.me.wolfAccess) channel = 'lobby';
  // Live pixel village: the main chat shows as speech bubbles over the characters. With the videos it's a normal chat.
  document.body.classList.toggle('lobby-quiet', s.display?.background !== 'video' || s.mode === 'trials');
  document.body.dataset.channel = channel;
  renderAll(false);
  relicPlanCheck();
  // Players who picked a character stand by the fire.
  window.setFireCharacters?.(
    s.users.map((u) => ({ name: u.name, character: u.character, mod: u.moderator, dead: u.muted || s.dead?.includes(key(u.name)) })),
    s.phase,
    sceneInfo(s)
  );
  if (!$('charSelect').classList.contains('hidden')) renderCharGrid();
  maybeShowTrialPopup();
});

socket.on('notice', toast);
// Kicked by the moderator: go back to the join screen with a message.
socket.on('kicked', (info) => {
  try {
    sessionStorage.setItem('kicked', info?.reset ? 'reset' : '1');
  } catch {}
  me = null;
  location.reload();
});
try {
  const why = sessionStorage.getItem('kicked');
  if (why) {
    sessionStorage.removeItem('kicked');
    $('joinError').textContent = why === 'reset' ? '🔄 The moderator reset the game. Join again and pick your character!' : 'You were removed from the game by the moderator.';
  }
} catch {}

socket.on('lobby:history', (list) => {
  lobbyMsgs = list;
  if (channel === 'lobby') renderMessages();
});
socket.on('lobby:message', (m) => {
  lobbyMsgs.push(m);
  if (m.system && /^🚔/.test(m.text || '')) window.PixelScene?.event('arrest');
  if (!m.system && !m.clue && m.from) window.sceneSay?.(m.from, m.text);
  if (channel === 'lobby') appendMessage(m);
  else if (!m.system) {
    lobbyUnread++;
    renderNav();
  }
});

socket.on('wolf:history', (list) => {
  wolfMsgs = list;
  if (channel === 'wolf') {
    if (!list) switchChannel('lobby');
    else renderMessages();
  }
});
socket.on('wolf:message', (m) => {
  (wolfMsgs ||= []).push(m);
  if (channel === 'wolf') appendMessage(m);
  else if (m.from !== me) {
    wolfUnread++;
    renderNav();
  }
});

// ---------- AI helper chat ----------
socket.on('ai:history', (list) => {
  aiMsgs = list || [];
  if (inAiChat()) renderMessages();
});
socket.on('ai:message', (m) => {
  if (aiMsgs.some((x) => x.id === m.id)) return;
  aiMsgs.push(m);
  if (inAiChat()) appendMessage(aiView(m));
  else if (m.role === 'assistant' && !m.pending) {
    modUnread++;
    renderNav();
  }
});
// An answer changed: started thinking, finished, or failed.
socket.on('ai:update', (m) => {
  const i = aiMsgs.findIndex((x) => x.id === m.id);
  if (i >= 0) aiMsgs[i] = m;
  else aiMsgs.push(m);
  if (inAiChat()) {
    const node = $('messages').querySelector(`[data-mid="ai${m.id}"]`);
    if (node) node.replaceWith(aiNode(m));
    else appendMessage(aiView(m));
    scrollIfNear();
  } else if (!m.pending) {
    modUnread++;
    renderNav();
  }
  if (!m.pending && state) renderComposer();
});
// Words of an answer as they come in.
socket.on('ai:delta', ({ id, piece }) => {
  const m = aiMsgs.find((x) => x.id === id);
  if (!m) return;
  m.text += piece;
  m.pending = 'writing';
  if (!inAiChat()) return;
  const node = $('messages').querySelector(`[data-mid="ai${id}"]`);
  if (!node) return;
  const b = node.querySelector('.bubble');
  b.classList.remove('ai-wait');
  b.textContent = m.text;
  scrollIfNear();
});
// asker: whose AI chat this is (the moderator reads players' chats).
function aiView(m, asker = me) {
  return { id: 'ai' + m.id, from: m.role === 'user' ? asker : 'Village Helper', text: m.text, ts: m.ts, ai: m };
}
function aiNode(m, asker = me) {
  const box = $('messages');
  const before = lastRendered;
  lastRendered = null;
  appendMessage(aiView(m, asker), false);
  lastRendered = before;
  return box.lastElementChild; // appendMessage added it at the end; the caller moves it into place
}
function scrollIfNear() {
  const box = $('messages');
  if (box.scrollHeight - box.scrollTop - box.clientHeight < 200) box.scrollTop = box.scrollHeight;
}

socket.on('mod:thread', (list) => {
  myThread = list;
  if (channel === 'mod' && !amMod()) renderMessages();
});
// Moderator: every player's AI helper chat, shown in their inbox tab.
socket.on('ai:threads', (threads) => {
  aiThreads = threads || {};
  if (channel === 'mod' && amMod()) renderMessages();
});
socket.on('ai:mod', ({ thread, message }) => {
  const list = (aiThreads[thread] ||= []);
  const i = list.findIndex((x) => x.id === message.id);
  if (i >= 0) list[i] = message;
  else list.push(message);
  if (channel === 'mod' && amMod() && selectedThread === thread) {
    const node = $('messages').querySelector(`[data-mid="ai${message.id}"]`);
    if (node) node.replaceWith(aiNode(message, displayName(thread)));
    else appendMessage(aiView(message, displayName(thread)));
  }
});
socket.on('mod:threads', (threads) => {
  modThreads = threads;
  if (channel === 'mod' && amMod()) renderAll();
});
socket.on('mod:message', ({ thread, message }) => {
  if (amMod()) {
    (modThreads[thread] ||= []).push(message);
    if (channel === 'mod' && selectedThread === thread) appendMessage(message);
    else if (message.from !== me) unreadThreads.add(thread);
  } else {
    myThread.push(message);
    if (channel === 'mod') appendMessage(message);
  }
  if (amMod() && message.action?.target) toast(`🌙 ${message.from} chose to ${ACTION_TEXT[message.action.kind].verb} ${message.action.target}.`);
  if (channel !== 'mod' && message.from !== me) modUnread++;
  renderNav();
  if (channel === 'mod' && amMod()) renderThreadTabs();
});

// A private message was edited (a changed or locked-in night pick): swap it in place.
socket.on('mod:update', ({ thread, message }) => {
  const list = amMod() ? modThreads[thread] : myThread;
  if (!list) return;
  const i = list.findIndex((m) => m.id === message.id);
  if (i < 0) return;
  list[i] = message;
  const viewing = channel === 'mod' && (amMod() ? selectedThread === thread : true);
  if (viewing) {
    const box = $('messages');
    const top = box.scrollTop;
    renderMessages();
    box.scrollTop = Math.min(top, box.scrollHeight);
    const node = box.querySelector(`[data-mid="${message.id}"] .bubble`);
    if (node && !message.action?.locked) {
      node.classList.remove('flash');
      void node.offsetWidth;
      node.classList.add('flash');
    }
  }
  if (amMod() && message.action?.target && !message.action.locked) toast(`🌙 ${message.from} changed to ${ACTION_TEXT[message.action.kind].verb} ${message.action.target}.`);
});

socket.on('phase:changed', ({ phase, silent }) => {
  setPhase(phase, !silent);
  if (!silent && phase === 'night' && state?.me?.wolfAccess && !amMod()) setTimeout(() => toast(mafiaDen() ? '🎩 The Mafia is meeting. Plan your night!' : dkMode() ? '🎡 Amusement Mile is open. Time to scheme!' : '🐺 The wolf den is open. Plan your target!'), 1800);
  if (state) renderAll(false);
});

// The secret role pop-up. preview = shown from the main menu's role overview.
// The Trials: each role has its own card pictures; every player is dealt one at random.
const TRIAL_ART = { civilian: 'villager', doctor: 'priest', werewolf: 'witch', serialkiller: 'witch', demon: 'demon' };
const trialImg = (role, n) => (TRIAL_ART[role] && n != null ? `img/trials/${TRIAL_ART[role]}-${n}.webp?v=1` : null);
let myLook = null;
// Big role pictures are made once, decoded straight away and then kept in the page (parked out of
// sight while unused). A picture built fresh for every pop-up showed up almost a second late on iPad.
const ROLE_PICS = new Map();
function picPark() {
  let h = $('picPark');
  if (!h) {
    h = el('div', 'pic-park');
    h.id = 'picPark';
    h.setAttribute('aria-hidden', 'true');
    document.body.append(h);
  }
  return h;
}
function rolePic(role) {
  const src = ROLE_IMG[role];
  let im = ROLE_PICS.get(role);
  if (!im || im.dataset.src !== src) {
    im?.remove();
    im = new Image();
    im.className = 'role-img';
    im.alt = '';
    im.draggable = false;
    im.decoding = 'sync';
    im.dataset.src = src;
    im.dataset.keep = '1';
    im.src = src;
    im.decode?.().catch(() => {});
    ROLE_PICS.set(role, im);
    picPark().append(im);
  }
  return im;
}
// The wide game mode paintings work the same way.
const MODE_WIDE = { classic: 'img/mode-classic.webp?v=1', darkknight: 'img/mode-dk-wide.webp?v=1', relics: 'img/mode-relics-wide.webp?v=1', sicko: 'img/mode-sicko-wide.webp?v=1', trials: 'img/mode-trials-wide.webp?v=1' };
const MODE_PICS = new Map();
function modePic(mode) {
  let im = MODE_PICS.get(mode);
  if (!im) {
    im = new Image();
    im.alt = '';
    im.draggable = false;
    im.decoding = 'sync';
    im.dataset.keep = '1';
    im.src = MODE_WIDE[mode];
    im.decode?.().catch(() => {});
    MODE_PICS.set(mode, im);
    picPark().append(im);
  }
  return im;
}
setTimeout(() => Object.keys(MODE_WIDE).forEach((m, i) => setTimeout(() => modePic(m), i * 150)), 600);
// Warm them up a few at a time once the page has settled.
setTimeout(() => {
  const all = Object.keys(ROLE_IMG);
  const step = () => {
    for (const r of all.splice(0, 4)) rolePic(r);
    if (all.length) setTimeout(step, 250);
  };
  step();
}, 2500);
function roleCard(card, role, preview = false) {
  const r = ROLE[role];
  const art = el('div', 'art role');
  if (ROLE_IMG[role]) {
    // The small picture (already on screen in lists) sits underneath, so there is never an empty gap.
    art.style.background = `url("${ROLE_IMG[role].replace('/roles/', '/roles/sm/')}") center / contain no-repeat`;
    art.append(rolePic(role));
  } else art.innerHTML = ART[role];
  const own = !preview && trialsMode() && trialImg(role, myLook);
  if (own) {
    art.className = 'art role full-card';
    art.style.background = '';
    art.innerHTML = `<img decoding="sync" src="${own}" alt="" draggable="false">`;
  }
  card.append(art);
  card.append(el('div', 'role-kicker', preview ? 'Role preview' : 'Your secret role'));
  const article = /^(the |batman)/i.test(r.label) ? '' : { joker: 'the ', vigilante: 'the ', dajjal: 'the ', mossad: 'the ', sicko: 'the ', investigator: 'the ' }[role] ?? (/^[aeiou]/i.test(r.label) ? 'an ' : 'a ');
  // Names like "The Batman" or "Harley Quinn" need no "a" in front.
  const named = DK_VILLAINS.includes(role) || (dkMode() && DK_SKIN[role] && role !== 'civilian');
  card.append(el('h2', '', `You are ${named ? '' : article}${r.label}`));
  card.append(el('p', '', r.desc));
  card.append(el('p', 'hint', preview ? 'This is what a player sees when they get this role.' : 'Only you and the moderator can see this.'));
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', preview ? 'Close' : 'Got it', closeModal));
  card.append(actions);
}
// Every role in the current game mode, by team, for the role overview.
// The logos of the good team, the bad team and the Sicko team.
const TEAM_LOGO = { good: 'team-good', bad: 'team-bad', solo: 'team-sicko', mob: 'team-mafia' };
function teamLogo(side) {
  if (!TEAM_LOGO[side]) return null;
  const im = el('img', 'team-logo');
  im.src = `img/${TEAM_LOGO[side]}.webp?v=2`;
  im.alt = '';
  im.decoding = 'sync';
  im.draggable = false;
  return im;
}
function roleTeams() {
  if (dkMode()) return [['good', '🦇 Good team · Gotham', ['civilian', 'doctor', 'detective', 'officer']], ['bad', '🃏 Bad team · Villains', DK_VILLAINS]];
  // Sicko mode has no bad team: the heroes against the Sicko.
  if (sickoMode()) return [['good', '🏡 Heroes', ['civilian', 'investigator']], ['solo', '🌀 The Sicko', ['sicko']]];
  if (trialsMode()) return [['good', '🕯️ Good team · Village', ['civilian', 'doctor']], ['bad', '🧙 Bad team · Evil', ['werewolf', 'demon']]];
  // The Mafia shows up as a third team while the moderator has it switched on (the Crooked Cop is theirs then).
  const mob = relicsMode() && !!state?.mafia;
  return [
    ['good', '🧑‍🌾 Good team · Village', ['civilian', 'doctor', 'detective', 'officer', 'prostitute', 'prophet', 'cupid', 'mother', 'father', 'son', 'vigilante', 'batman']],
    ['bad', '🐺 Bad team · Killers', ['werewolf', 'serialkiller', 'joker', 'demon', ...(mob ? [] : ['crookedcop']), 'stalker', 'alien']],
    ...(mob ? [['mob', '🎩 Mafia team', ['mafioso', 'godfather', 'mossad', 'bagman', 'dajjal', 'crookedcop']]] : []),
    ['solo', '🌀 Sicko team · each on his own', ['sicko', 'psychopath']],
  ];
}
socket.on('role:assigned', ({ role, look }) => {
  myLook = look ?? null;
  if (!role) return toast('The moderator removed your role.');
  // Wait for any open pop-up (like the morning news) before showing a new role.
  const show = () => openModal((card) => roleCard(card, role));
  if ($('modal').classList.contains('hidden')) show();
  else clueQueue.push({ __result: show });
});
// ---------- The ending ----------
// When a side has won, everyone gets the same full screen: who won, and who was what. In the Original game a win
// for the wolves starts with a film. Everybody can skip it for themselves.
const WOLVES_FILM = 'video/wolves-win.mp4?v=1';
let endingShown = null; // the id of the ending this screen has already shown
let endingFilm = null;
function loadEndingFilm() {
  if (endingFilm) return endingFilm;
  const v = (endingFilm = document.createElement('video'));
  v.src = WOLVES_FILM;
  v.preload = 'auto';
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  return v;
}
function closeEnding() {
  const o = $('ending');
  if (!o) return;
  o.querySelector('video')?.pause();
  o.remove();
  endingFilm = null;
}
function checkEnding(s) {
  // fetch the film while the first night is going on, so it is there when it is needed
  if ((s.mode || 'classic') === 'classic' && s.gameState === 'running' && s.nightNumber >= 1 && !s.over) loadEndingFilm();
  if (!s.over) {
    if (endingShown && s.gameState !== 'running') closeEnding(); // back in the lobby
    endingShown = null;
    return;
  }
  if (endingShown === s.over.id) return;
  endingShown = s.over.id;
  // whoever comes in later, or loads the page again, goes straight to the result
  showEnding(s.over, s.serverNow - s.over.at < 15000);
}
socket.on('ending:preview', (o) => showEnding(o, true, true));
function showEnding(over, fresh, preview) {
  closeEnding();
  closeModal();
  const box = el('div', 'ending');
  box.id = 'ending';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'The game is over');
  document.body.append(box);
  const film = fresh && over.winner === 'wolves' && (state.mode || 'classic') === 'classic';
  if (!film) return endingResult(box, over, preview);
  const v = loadEndingFilm();
  let done = false;
  const next = () => {
    if (done) return;
    done = true;
    clearTimeout(stuck);
    v.pause();
    v.remove();
    endingFilm = null;
    if (box.isConnected) endingResult(box, over, preview);
  };
  // a line too slow for the film must not leave anyone looking at a black screen
  let stuck = setTimeout(next, 12000);
  v.onplaying = () => clearTimeout(stuck);
  v.onwaiting = () => { clearTimeout(stuck); stuck = setTimeout(next, 12000); };
  v.onended = v.onerror = next;
  const skip = btn('ending-skip', 'Skip ›', next);
  box.classList.add('film');
  box.append(v, skip);
  v.muted = false;
  try { v.currentTime = 0; } catch {}
  v.play().catch(() => {
    if (done) return;
    // no sound without a tap on this device: start silent, and offer the sound
    v.muted = true;
    const loud = btn('ending-sound', '🔊 Tap for sound', () => { v.muted = false; loud.remove(); });
    box.append(loud);
    v.play().catch(next);
  });
}
function endingResult(box, over, preview) {
  const dk = dkMode();
  const TITLE = {
    village: dk ? ['Gotham wins', 'Every killer is gone. The city can sleep again.'] : ['The village wins', 'Every killer is gone. The village can sleep again.'],
    wolves: dk ? ['The villains win', 'There is nobody left to stop them. Gotham is theirs.'] : ['The wolves win', 'There is nobody left to stop them. The village is theirs.'],
    mafia: ['The Mafia wins', 'There is nobody left to stop them. The village belongs to the Family.'],
    solo: ['One alone is left', 'Everyone else is dead.'],
  };
  const SIDE = { village: dk ? '🦇 Gotham' : '🏡 The village', wolves: dk ? '🃏 The villains' : '🐺 The wolves', mafia: '🎩 The Mafia', solo: '🔪 On their own' };
  const [title, line] = TITLE[over.winner];
  box.className = 'ending result by-' + over.winner;
  box.innerHTML = '';
  const card = el('div', 'ending-card');
  card.append(el('div', 'ending-kicker', preview ? 'Preview · the game goes on' : 'The game is over'), el('h1', '', title), el('p', 'ending-line', line));
  const list = el('div', 'ending-list');
  const order = [over.winner, ...Object.keys(SIDE).filter((x) => x !== over.winner)];
  for (const side of order) {
    const who = over.players.filter((p) => p.side === side);
    if (!who.length) continue;
    const g = el('div', 'ending-side' + (side === over.winner ? ' won' : ''));
    g.append(el('div', 'ending-side-name', SIDE[side] + (side === over.winner ? ' · winners' : '')));
    for (const p of who) {
      const row = el('div', 'ending-row' + (p.dead ? ' dead' : ''));
      const img = el('img');
      img.src = (ROLE_IMG[p.role] || `img/roles/${p.role}.webp`).replace('/roles/', '/roles/sm/');
      img.alt = '';
      row.append(img, el('b', '', p.name), el('span', '', ROLE[p.role]?.label || p.role), el('i', '', p.dead ? '💀 Dead' : 'Alive'));
      g.append(row);
    }
    list.append(g);
  }
  const actions = el('div', 'actions');
  if (preview) actions.append(btn('btn-primary', 'Close', closeEnding));
  else {
    const testing = !!state.me?.testing;
    if (amMod() || testing) actions.append(btn('btn-primary', 'Back to the lobby', () => (testing ? socket.emit('mod:playAs', { end: true }) : socket.emit('game:end'))));
    actions.append(btn('btn-ghost', 'Talk in the chat', closeEnding));
  }
  card.append(list, actions);
  if (!preview && !amMod() && !state.me?.testing) card.append(el('p', 'hint', 'The moderator takes everyone back to the lobby.'));
  box.append(card);
}
socket.on('role:cleared', () => toast('New game: all roles were cleared.'));

socket.on('trial:started', ({ accused } = {}) => {
  window.PixelScene?.event('trial', { accused });
  trialPopupShownFor = null;
});
socket.on('trial:cleared', closeModal);
socket.on('trial:result', (r) => {
  window.PixelScene?.event(r.result === 'guilty' ? 'guilty' : 'innocent', { accused: r.accused, votes: r.votes, demon: r.demon });
  // Let the village square play the verdict first, then show the result.
  const showResult = () => openModal((card) => {
    const art = el('div', 'art');
    art.innerHTML = ART.scales;
    card.append(art);
    card.append(el('h2', '', `${dkMode() ? 'Gotham' : 'The village'} has decided. ${r.accused} is`));
    card.append(el('div', 'verdict ' + r.result, r.result.toUpperCase()));
    if (r.result === 'guilty') card.append(killVideo(r.wolf ? 'wolfdeath' : 'vote'));
    const tally = el('div', 'tally');
    tally.append(el('span', 'g', `${r.guilty} guilty`), el('span', 'i', `${r.innocent} innocent`));
    card.append(tally);
    const ul = el('ul', 'vote-list');
    if (r.votes.length === 0) ul.append(el('li', '', 'Nobody voted.'));
    r.votes.forEach((v, i) => {
      const li = el('li');
      li.style.animationDelay = 0.25 + i * 0.08 + 's';
      li.append(avatar(v.name, 'sm'), el('span', 'n', v.name + (v.mayor ? ' 🎩' : '')), el('span', 'tag ' + (v.vote === 'guilty' ? 'muted' : 'mod'), v.vote + (v.mayor ? ' ×2' : '')));
      if (v.vote === 'innocent') li.lastChild.style.cssText = 'background:var(--success-soft);color:var(--success)';
      ul.append(li);
    });
    card.append(ul);
    if (r.result === 'guilty') {
      card.append(el('p', '', `${r.accused} is muted and can only talk to the moderator until the chat is wiped.`));
    }
    const actions = el('div', 'actions');
    actions.append(btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
  // The Demon's escape from the gallows takes a little longer.
  if (window.PixelScene?.active) setTimeout(showResult, r.result === 'guilty' ? (r.demon ? 5400 : 3600) : 1600);
  else showResult();
});

// ---------- Phase ----------
function setPhase(phase, animate) {
  currentPhase = phase;
  window.setScene?.(phase);
  document.body.classList.toggle('night', phase === 'night');
  const corner = $('phaseCorner');
  renderPhaseDisplay();
  if (!animate) {
    corner.innerHTML = ART[phase];
    return;
  }
  const ov = $('phaseOverlay');
  const flash = $('phaseFlash');
  clearTimeout(setPhase._t1);
  clearTimeout(setPhase._t2);
  ov.className = 'phase-overlay';
  ov.removeAttribute('style');
  ov.innerHTML = ART[phase] + `<div class="caption">${phase === 'night' ? 'Night falls' : 'Day breaks'}</div>`;
  corner.style.visibility = 'hidden';
  flash.classList.add('on');
  // Pop in at the center (0.45s), hold briefly, then glide into the corner (0.55s). About 1.75s in all.
  requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));
  setPhase._t1 = setTimeout(() => {
    flash.classList.remove('on');
    const r = corner.getBoundingClientRect();
    ov.style.setProperty('--dx', r.left + r.width / 2 - window.innerWidth / 2 + 'px');
    ov.style.setProperty('--dy', r.top + r.height / 2 - window.innerHeight / 2 + 'px');
    ov.style.setProperty('--s', r.width / ov.offsetWidth);
    ov.classList.add('fly');
    setPhase._t2 = setTimeout(() => {
      corner.innerHTML = ART[phase];
      corner.style.visibility = '';
      corner.classList.remove('land');
      void corner.offsetWidth;
      corner.classList.add('land');
      ov.className = 'phase-overlay hidden';
    }, 560);
  }, 1200);
}

function renderPhaseDisplay() {
  const d = $('phaseDisplay');
  d.innerHTML = '';
  const art = el('div', 'art');
  art.innerHTML = ART[currentPhase];
  const txt = el('div');
  if (state && state.gameState !== 'running') {
    art.innerHTML = ART.night;
    txt.append(el('div', 'p-name', 'Not started'), el('div', 'p-sub', state.gameState === 'assigning' ? 'Roles are being handed out.' : 'Waiting for players to join.'));
    return d.append(art, txt);
  }
  txt.append(el('div', 'p-name', currentPhase === 'night' ? 'Night' : 'Day'));
  txt.append(el('div', 'p-sub', currentPhase === 'night' ? (sickoMode() ? 'The Sicko is awake…' : dkMode() ? 'The villains are out in Gotham…' : trialsMode() ? 'The witches are awake…' : 'The werewolves are awake…') : sickoMode() ? 'Discuss and find the Sicko.' : dkMode() ? 'Discuss and find the villains.' : trialsMode() ? 'Discuss and find the witches.' : 'Discuss and find the wolves.'));
  d.append(art, txt);
}

// ---------- Trial ----------
function canVote() {
  const t = state?.trial;
  if (!t || !t.open) return false;
  return !amMod() && !amMuted() && key(t.accused) !== key(me) && !state.me.arrestedToday;
}
const myVote = () => state?.trial?.votes.find((v) => key(v.name) === key(me));
function eligibleCount() {
  const t = state.trial;
  return state.users.filter((u) => !u.moderator && !u.muted && key(u.name) !== key(t.accused)).length;
}

function maybeShowTrialPopup() {
  const t = state?.trial;
  if (!t || !t.open || trialPopupShownFor === t.accused) return;
  trialPopupShownFor = t.accused;
  // Live pixel village: no big popup. The village shows the title for a moment and the accused
  // walks onto the stand; voting is in the small trial bar at the top.
  if (document.body.classList.contains('lobby-quiet')) return;
  const voting = canVote();
  openModal((card) => {
    const art = el('div', 'art');
    art.innerHTML = ART.scales;
    card.append(art);
    card.append(el('h2', '', `${t.accused} is on trial!`));
    const town = dkMode() ? 'Gotham' : 'The village';
    let text = `${town} is voting.`;
    if (key(t.accused) === key(me)) text = `${town} is deciding your fate. Plead your case in the main chat!`;
    else if (state.me.arrestedToday) text = 'You are arrested, so you cannot vote today.';
    else if (canVote()) text = 'Is this person guilty? Everyone will see who voted what when the trial ends.';
    card.append(el('p', '', text));
    const actions = el('div', 'actions');
    if (voting) {
      actions.append(
        btn('btn-danger', 'Guilty', () => {
          socket.emit('trial:vote', 'guilty');
          closeModal();
        }),
        btn('btn-success', 'Innocent', () => {
          socket.emit('trial:vote', 'innocent');
          closeModal();
        })
      );
    }
    // Voters must choose Guilty or Innocent; everyone else can close it.
    else actions.append(btn('btn-ghost', 'Close', closeModal));
    card.append(actions);
  }, voting);
}

function openTrialPicker() {
  const candidates = state.users.filter((u) => !u.moderator);
  if (candidates.length === 0) return toast('There is nobody to put on trial yet.');
  openModal((card) => {
    const art = el('div', 'art');
    art.innerHTML = ART.scales;
    card.append(art);
    card.append(el('h2', '', 'Who goes on trial?'));
    card.append(el('p', '', 'Everyone will be asked to vote guilty or innocent.'));
    const list = el('div', 'pick-list');
    for (const u of candidates) {
      const b = el('button');
      b.type = 'button';
      b.append(avatar(u.name, 'sm'), el('span', '', u.name));
      if (u.muted) b.append(el('span', 'tag muted', 'muted'));
      b.onclick = () => {
        socket.emit('trial:start', u.name);
        closeModal();
      };
      list.append(b);
    }
    card.append(list);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal));
    card.append(actions);
  });
}

$('dayBtn').onclick = () => currentPhase !== 'day' && socket.emit('phase:set', 'day');
$('nightBtn').onclick = () => currentPhase !== 'night' && socket.emit('phase:set', 'night');
$('trialBtn').onclick = openTrialPicker;
$('addBotsBtn').onclick = () => socket.emit('bots:add', Number($('botCount').value));
$('removeBotsBtn').onclick = () => socket.emit('bots:remove');

// ---------- Roles ----------
// The role picker: a small box with the roles in two columns, village side and wolf side.
const pickVillage = () => (sickoMode() ? ['civilian', 'investigator'] : trialsMode() ? ['civilian', 'doctor'] : dkMode() ? ['civilian', 'doctor', 'detective', 'officer'] : ['civilian', 'doctor', 'detective', 'officer', 'prostitute', 'prophet', 'cupid', 'mother', 'father', 'son']);
const pickWolf = () => (sickoMode() ? ['sicko'] : dkMode() ? DK_VILLAINS : trialsMode() ? ['werewolf', 'demon'] : ['werewolf', 'demon', 'crookedcop', 'stalker', 'alien', 'sicko', 'psychopath']);
const badName = () => (sickoMode() ? '🌀 The Sicko' : dkMode() ? '🃏 Villains' : trialsMode() ? '🧙 Evil' : '🐺 Wolves');
const PICK_LATER = ['vigilante', 'batman', 'joker'];
$('rolePickBtn').onclick = () => selectedThread && openRolePicker(displayName(selectedThread));
function openRolePicker(name) {
  const cur = state.modView?.roles[key(name)] || null;
  const give = (r) => {
    socket.emit('mod:role', { to: name, role: r });
    closeModal();
  };
  const opt = (r) => {
    const on = cur === r || (r === 'werewolf' && cur === 'serialkiller');
    const b = el('button', 'rp-role' + (on ? ' on' : ''));
    b.type = 'button';
    b.append(roleIcon(r), el('span', '', ROLE[r].label));
    if (on) b.append(el('span', 'rp-tick', '✓'));
    b.onclick = () => give(r);
    if (!on && roleTakenByOther(r, name)) {
      b.disabled = true;
      b.classList.add('taken');
      const holder = Object.entries(state.modView.roles).find(([, x]) => x === r)[0];
      b.append(el('span', 'rp-taken', displayName(holder)));
    }
    return b;
  };
  openModal((card) => {
    card.classList.add('role-picker');
    if (isPhone()) card.classList.add('rp-tiles'); // phones: role tiles, three per row
    card.append(el('h2', '', `Role for ${name}`));
    const grid = el('div', 'rp-grid');
    const col = (title, cls, list) => {
      const c = el('div', 'rp-col ' + cls);
      c.append(el('div', 'rp-col-title', title));
      for (const r of list) c.append(opt(r));
      return c;
    };
    grid.append(col(dkMode() ? '🦇 Gotham' : '🧑‍🌾 Village', 'rp-village', pickVillage()), col(badName(), 'rp-wolf', pickWolf()));
    card.append(grid);
    const later = el('details', 'rp-later' + (dkMode() || trialsMode() || sickoMode() ? ' hidden' : ''));
    later.append(el('summary', '', 'Family transformations'));
    const row = el('div', 'rp-later-row');
    for (const r of PICK_LATER) row.append(opt(r));
    later.append(row);
    card.append(later);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Clear role', () => give(null)), btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
}

// ---------- "Seen by" ----------
let seenLobby = {}; // name -> newest lobby message id they have seen
let seenMod = {}; // thread -> { name -> id }
const seenSent = {};
socket.on('seen:all', (all) => {
  seenLobby = all.lobby || {};
  seenMod = all.mod || {};
  renderSeen();
});
socket.on('seen', ({ channel: ch, thread, name, id }) => {
  if (ch === 'lobby') seenLobby[name] = id;
  else (seenMod[thread] ||= {})[name] = id;
  renderSeen();
});
// The newest real message in the chat I'm looking at (not AI answers).
function lastRealMessage() {
  const list = channel === 'lobby' ? lobbyMsgs : channel === 'mod' ? (amMod() ? modThreads[selectedThread] || [] : myThread) : [];
  for (let i = list.length - 1; i >= 0; i--) if (Number.isInteger(list[i].id)) return list[i];
  return null;
}
// Tell the server I've seen the newest message, when I'm really looking at the chat.
function markSeen() {
  if (!state || document.hidden || $('app').classList.contains('hidden') || document.body.classList.contains('menu-open')) return;
  if (channel !== 'lobby' && channel !== 'mod') return;
  const last = lastRealMessage();
  if (!last) return;
  const thread = channel === 'mod' ? (amMod() ? selectedThread : key(me)) : '';
  if (channel === 'mod' && !thread) return;
  const k = channel + '|' + thread;
  if ((seenSent[k] || 0) >= last.id) return;
  seenSent[k] = last.id;
  socket.emit('seen', { channel, thread, id: last.id });
}
document.addEventListener('visibilitychange', () => { markSeen(); });
// "Seen by Ann, Bo" under the newest message.
function renderSeen() {
  const box = $('messages');
  box.querySelector('.seen-line')?.remove();
  if (!state || (channel !== 'lobby' && channel !== 'mod')) return;
  const last = lastRealMessage();
  if (!last) return;
  const map = channel === 'lobby' ? seenLobby : seenMod[amMod() ? selectedThread : key(me)] || {};
  const online = new Set(state.users.map((u) => u.name));
  const names = Object.entries(map).filter(([n, id]) => id >= last.id && key(n) !== key(me) && key(n) !== key(last.from || '') && online.has(n)).map(([n]) => n);
  if (!names.length) return;
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const shown = names.slice(0, 6).join(', ') + (names.length > 6 ? ` +${names.length - 6}` : '');
  box.append(el('div', 'seen-line', `✓ Seen by ${shown}`));
  if (nearBottom) box.scrollTop = box.scrollHeight;
}

// ---------- Channels ----------
function switchChannel(c) {
  channel = c;
  document.body.dataset.channel = c;
  if (c === 'mod') modUnread = 0;
  if (c === 'lobby') lobbyUnread = 0;
  if (c === 'wolf') wolfUnread = 0;
  closeDrawers();
  renderAll();
  focusComposer();
}
document.querySelectorAll('.nav-item[data-channel]').forEach((b) => (b.onclick = () => switchChannel(b.dataset.channel)));

// ---------- Sending ----------
$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('msgInput').value.trim();
  if (!text) return;
  if (channel === 'lobby') socket.emit('lobby:send', text);
  else if (channel === 'mod') {
    if (amMod()) {
      if (!selectedThread) return toast('Pick a player to message.');
      socket.emit('mod:send', { to: displayName(selectedThread), text });
    } else if (aiMode) {
      if (state.me.ai?.busy) return toast('Wait for your last answer first.');
      socket.emit('ai:ask', text);
    } else socket.emit('mod:send', { text });
  } else if (channel === 'wolf') socket.emit('wolf:send', text);
  $('msgInput').value = '';
});

// ---------- Rendering ----------
function renderAll(redrawMessages = true) {
  if (!state) return;
  renderNav();
  renderHeader();
  renderTrialBanner();
  document.body.classList.toggle('is-mod', amMod());
  renderPhoneDock();
  renderPhonePlayers();
  renderResultsPop();
  renderActionPop();
  renderCluesBar();
  // the merchant stands in the village, so he is only drawn over the Main Lobby, never over a private chat
  $('merchantLane').style.visibility = channel === 'lobby' ? '' : 'hidden';
  renderStartScreen();
  renderMainMenu();
  renderModOverview();
  renderThreadTabs();
  renderCardGame();
  renderRelicUI();
  renderComposer();
  renderPanel();
  markSeen();
  renderModTiles();
  refreshLiveModal();
  updateAbilityBox();
  document.body.classList.toggle('has-mod', !!state.moderator);
  renderRoleFx();
  if (redrawMessages || !renderAll._ch || renderAll._ch !== channelKey()) renderMessages();
  renderAll._ch = channelKey();
}
const channelKey = () => channel + '|' + (channel === 'mod' ? (amMod() ? 'm:' + selectedThread : 'p') : '');

function renderNav() {
  if (!state) return;
  const mc = $('meCard');
  mc.innerHTML = '';
  mc.title = 'Open the main menu';
  mc.onclick = openMainMenu;
  const a = avatar(me);
  a.append(el('span', 'dot'));
  const who = el('div', 'who');
  who.append(el('div', 'name', me));
  const myRole = state.me.role && ROLE[state.me.role];
  const status = el('div', 'status');
  if (amMod()) status.textContent = '🛡️ Moderator';
  else if (myRole) status.append(roleIcon(state.me.role), document.createTextNode(' ' + myRole.label));
  else status.textContent = 'Player · no role yet';
  if (amMuted()) status.append(document.createTextNode(' · 🔇 muted'));
  who.append(status);
  mc.append(a, who, el('span', 'me-menu', '☰'));

  document.querySelectorAll('.nav-item[data-channel]').forEach((b) => b.classList.toggle('selected', b.dataset.channel === channel));
  $('modChannelLabel').textContent = amMod() ? 'Moderator inbox' : 'Talk to moderator';
  const setPill = (id, n) => {
    $(id).textContent = n > 9 ? '9+' : n;
    $(id).classList.toggle('hidden', n === 0);
  };
  setPill('modUnread', modUnread);
  setPill('lobbyUnread', lobbyUnread);
  setPill('wolfUnread', wolfUnread);
  $('wolfNav').classList.toggle('hidden', !state.me.wolfAccess);
  $('wolfMeta').textContent = state.phase === 'night' ? '' : '🔒';
  $('wolfNav').title = state.phase === 'night' ? 'Open now' : 'Opens at night';
  $('disguiseNav').classList.toggle('hidden', !state.me.disguise);
  if (state.me.disguise) $('disguiseMeta').textContent = '';
  document.querySelector('#wolfNav .nav-label').textContent = mafiaDen() ? 'Mafia chat' : dkMode() ? 'Amusement Mile' : trialsMode() ? 'The coven' : 'Wolf den';
  document.querySelector('#wolfNav .ri').src = (ROLE_IMG[mafiaDen() ? 'godfather' : dkMode() ? 'dkjoker' : 'werewolf'] || '').replace('/roles/', '/roles/sm/');
  $('cardNav').classList.toggle('hidden', !state.me.canCard);
  $('taskNav').classList.toggle('hidden', !state.me.sickoTask);
  $('taskMeta').textContent = state.me.sickoTask?.open && !state.me.sickoTask.open.verdict ? '!' : state.me.sickoTask?.pick ? '✓' : '';
  $('blackmailNav').classList.toggle('hidden', !state.me.blackmail);
  $('blackmailMeta').textContent = state.me.blackmail?.used ? '✓' : '';
  const rl = state.me.relic;
  const rm = amMod() && state.modView?.relic;
  $('relicNav').classList.toggle('hidden', !(rm || (rl && rl.night && !rl.dead)));
  $('relicLabel').textContent = rm ? 'Explorers' : 'Explore';
  $('relicMeta').textContent = rm ? '' : rl?.exhausted ? '😮‍💨' : rl?.explore ? '✓' : '';
  $('coinNav').classList.add('hidden'); // coins and items have their own place (top bar and Items)
  if (rl) $('coinLabel').textContent = `${rl.coins} coin${rl.coins === 1 ? '' : 's'}` + (rl.keys ? ` · 🗝️ ${rl.keys}` : '');
  $('merchantNav').classList.toggle('hidden', !state.merchant || !(rl || rm));
  refreshMerchantBox();
  checkBookAsks();
  renderMerchantWalk();
  const bg = state.me.bag;
  $('bagNav').classList.toggle('hidden', !bg || !bg.night);
  if (bg) $('bagMeta').textContent = `${bg.targets.length} / 3`;
  const cv = state.me.cover;
  $('coverNav').classList.toggle('hidden', !cv || !cv.night || (!cv.left && !cv.armed));
  if (cv) $('coverMeta').textContent = cv.armed ? '✓' : `${cv.left} left`;
  const inf = state.me.infect;
  $('alienNav').classList.toggle('hidden', !inf || inf.dead || !inf.night || inf.left <= 0);
  if (inf) $('alienMeta').textContent = inf.target ? '✓' : `${inf.left} left`;
  const fg = state.me.forge;
  $('forgeNav').classList.toggle('hidden', !fg || fg.dead || fg.used);
  $('forgePill').classList.toggle('hidden', !fg || !!fg.target);
  $('cupidNav').classList.toggle('hidden', !state.me.cupid?.can);
  $('cupidPill').classList.toggle('hidden', !state.me.cupid?.can);
  $('mayorNav').classList.toggle('hidden', !state.me.mayorVote);
  $('mayorPill').classList.toggle('hidden', !state.me.mayorVote || !!state.me.mayorVote.my);
  refreshMayorBox();
  $('cardMeta').textContent = state.me.callingCard ? '✓' : '';
  $('manifestoNav').classList.toggle('hidden', amMod());
  renderSideBox();
  $('manifestoMeta').textContent = state.me.dead ? '🔒' : state.me.manifesto ? '✓' : '';

}

function renderHeader() {
  const title = $('chatTitle');
  const sub = $('chatSub');
  const actions = $('headerActions');
  actions.innerHTML = '';
  if (channel === 'lobby') {
    title.textContent = '# Main lobby';
    sub.textContent = 'Everyone can see this chat';
  } else if (channel === 'mod') {
    title.textContent = amMod() ? '🛡️ Moderator inbox' : '🛡️ Talk to the moderator';
    const a = state.me.ai || {};
    sub.textContent = amMod()
      ? 'Private chats. Each player only sees their own.'
      : aiMode
        ? a.enabled
          ? `🤖 Asking the AI · the moderator can read it too · ${a.left} of ${a.max} questions left`
          : '🤖 The AI is offline. The My role button still works.'
        : state.moderator
          ? `Private. Only you and ${state.moderator} can see this.`
          : 'Private. No moderator yet, but your messages will be waiting.';
    if (!amMod()) {
      const rb = btn('btn-soft ai-role-btn', '🎭 My role', () => socket.emit('ai:myrole'));
      rb.title = 'An instant explanation of your role';
      actions.append(rb);
    }
  } else if (channel === 'wolf') {
    const wolves = (amMod() ? Object.entries(state.modView?.roles || {}).filter(([, r]) => r === 'werewolf' || r === 'joker' || DK_VILLAINS.includes(r)).map(([k]) => displayName(k)) : state.me.wolfmates);
    title.textContent = mafiaDen() ? '🎩 Mafia chat' : dkMode() ? '🎡 Amusement Mile' : amMod() && state.mafia ? '🐺 Wolf den · 🎩 Mafia' : '🐺 Wolf den';
    sub.textContent = mafiaDen()
      ? (state.phase === 'night' ? 'Open now' : 'Closed until night') + ` · secret chat for the Mafia team${wolves.length ? ': ' + wolves.join(', ') : ''}`
      : amMod() && state.mafia
      ? 'You read both teams here. Mafia messages are marked 🎩. What you write goes to the wolves only.'
      : dkMode()
      ? (state.phase === 'night' ? 'Open' : 'Closed until night') + " · where Gotham's villains meet to scheme"
      : (state.phase === 'night' ? 'Open now' : 'Closed until night') + ` · secret chat for the werewolves${wolves.length ? ': ' + wolves.join(', ') : ''}`;
  }
}

function renderTrialBanner() {
  const t = state.trial;
  const banner = $('trialBanner');
  const show = !!t && t.open && channel === 'lobby';
  const wasHidden = banner.classList.contains('hidden');
  banner.classList.toggle('hidden', !show);
  if (!show) return;
  if (!wasHidden && banner.dataset.sig === sigOf(t)) return; // avoid re-animating
  banner.dataset.sig = sigOf(t);
  banner.innerHTML = '';
  const sc = el('div', 'scales');
  sc.innerHTML = ART.scalesSmall;
  const txt = el('div', 't-text');
  txt.append(el('div', 't-title', `${t.accused} is on trial`));
  const mine = myVote();
  txt.append(el('div', 't-sub', `${t.votes.length} of ${eligibleCount()} votes in` + (mine ? ' · your vote is in (you can change it)' : '')));
  banner.append(sc, txt);
  if (canVote()) {
    const acts = el('div', 't-actions');
    acts.append(
      btn('btn-danger', 'Guilty', () => socket.emit('trial:vote', 'guilty')),
      btn('btn-success', 'Innocent', () => socket.emit('trial:vote', 'innocent'))
    );
    banner.append(acts);
  }
}
const sigOf = (t) => [t.accused, t.votes.map((v) => v.name).join(','), !!myVote(), canVote(), state.users.length].join('|');

function threadKeys() {
  const keys = new Set(state.users.filter((u) => !u.moderator).map((u) => key(u.name)));
  for (const k of Object.keys(modThreads)) if (k !== key(me)) keys.add(k);
  return keys;
}

function renderThreadTabs() {
  const tabs = $('threadTabs');
  const show = amMod() && channel === 'mod';
  // The row of tabs and the role bar are replaced by the players-and-roles box (computers, iPads)
  // and the players box on the left (phones).
  tabs.classList.add('hidden');
  if (show) {
    const keys = threadKeys();
    if (selectedThread && !keys.has(selectedThread)) selectedThread = null;
    if (!selectedThread && keys.size) selectedThread = [...keys][0];
    unreadThreads.delete(selectedThread);
    tabs.innerHTML = '';
    if (keys.size === 0) tabs.append(el('span', 'chat-sub', 'Players who join will show up here.'));
    for (const k of keys) {
      const online = state.users.some((u) => key(u.name) === k);
      const b = el('button', 'thread-tab' + (k === selectedThread ? ' on' : '') + (online ? '' : ' offline'));
      b.type = 'button';
      const tr = state.modView?.roles[k];
      b.append(avatar(displayName(k), 'sm'), el('span', '', displayName(k) + (online ? '' : ' (left)')));
      if (unreadThreads.has(k)) b.append(el('span', 'new'));
      b.onclick = () => {
        selectedThread = k;
        renderAll();
      };
      tabs.append(b);
    }
  }
  $('roleBar').classList.add('hidden');
  renderModDesk(show && !isPhone());
  renderPhoneThreads(show && isPhone());
  renderCheckBar(show);
  $('roleTarget').textContent = selectedThread ? displayName(selectedThread) : '';
  const cur = selectedThread && state.modView?.roles[selectedThread];
  const pb = $('rolePickBtn');
  pb.innerHTML = '';
  if (cur) pb.append(roleIcon(cur), document.createTextNode(` ${ROLE[cur].label} · change ▾`));
  else pb.append(document.createTextNode('🎭 Choose a role ▾'));
}

// Moderator inbox on computers and iPads: one box with every player on the left (dead ones greyed out)
// and the chosen player's role on the right, ready to change with one click.
function renderModDesk(show) {
  const box = $('modDesk');
  box.classList.toggle('hidden', !show);
  if (!show) {
    box.dataset.sig = '';
    return;
  }
  const keys = [...threadKeys()];
  const roles = state.modView?.roles || {};
  const online = new Set(state.users.map((u) => key(u.name)));
  const dead = keys.filter((k) => isDeadName(displayName(k)));
  const sig = JSON.stringify([keys, selectedThread, roles, dead, [...unreadThreads], [...online], state.mode, state.display?.batman, state.gameState]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  const scrolled = box.querySelector('.md-players')?.scrollTop || 0;
  box.innerHTML = '';
  const list = el('div', 'md-players');
  if (!keys.length) list.append(el('p', 'md-empty', 'Players who join will show up here.'));
  for (const k of keys) {
    const isDead = dead.includes(k);
    const b = el('button', 'md-player' + (k === selectedThread ? ' on' : '') + (isDead ? ' dead' : '') + (online.has(k) ? '' : ' offline'));
    b.type = 'button';
    const r = roles[k];
    const txt = el('span', 'md-ptext');
    txt.append(el('b', '', displayName(k) + (online.has(k) ? '' : ' (left)')));
    const sub = el('span', 'md-prole');
    if (r) sub.append(roleIcon(r), document.createTextNode(' ' + (ROLE[r]?.label || r)));
    else sub.textContent = 'No role yet';
    txt.append(sub);
    b.append(avatar(displayName(k), 'sm'), txt);
    if (isDead) b.append(el('span', 'md-dead', '💀'));
    if (unreadThreads.has(k)) b.append(el('span', 'new'));
    b.onclick = () => {
      selectedThread = k;
      renderAll();
    };
    list.append(b);
  }
  const side = el('div', 'md-roles');
  if (selectedThread) {
    const name = displayName(selectedThread);
    const cur = roles[selectedThread] || null;
    const head = el('div', 'md-head');
    const title = el('span', 'md-title');
    title.append(document.createTextNode('Role for '), el('b', '', name));
    const clear = btn('btn-ghost md-clear', 'Clear role', () => socket.emit('mod:role', { to: name, role: null }));
    clear.disabled = !cur;
    head.append(title, clear);
    side.append(head);
    const chip = (r) => {
      const on = cur === r || (r === 'werewolf' && cur === 'serialkiller');
      const b = el('button', 'md-role' + (on ? ' on' : ''));
      b.type = 'button';
      b.append(roleIcon(r), el('span', '', ROLE[r].label));
      b.onclick = () => !on && socket.emit('mod:role', { to: name, role: r });
      if (!on && roleTakenByOther(r, name)) {
        b.disabled = true;
        b.classList.add('taken');
        b.title = 'Already given to ' + displayName(Object.entries(roles).find(([, x]) => x === r)[0]);
      }
      return b;
    };
    const group = (title, cls, rs) => {
      const g = el('div', 'md-group ' + cls);
      g.append(el('div', 'md-gtitle', title));
      const row = el('div', 'md-row');
      for (const r of rs) row.append(chip(r));
      g.append(row);
      return g;
    };
    side.append(group(dkMode() ? '🦇 Gotham' : '🧑‍🌾 Village', 'md-good', pickVillage()), group(badName(), 'md-bad', pickWolf()));
    if (!dkMode() && !trialsMode() && !sickoMode()) side.append(group('Family transformations', 'md-later', PICK_LATER));
  } else side.append(el('p', 'md-empty', 'Pick a player on the left.'));
  box.append(list, side);
  list.scrollTop = scrolled;
  list.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

// Phone, moderator inbox: a box on the left with every player. Scroll, tap one to open their chat,
// and change the chosen player's role with the button at the top.
function renderPhoneThreads(show) {
  const box = $('phoneThreads');
  box.classList.toggle('hidden', !show);
  if (!show) return;
  const dock = $('phoneDock');
  const top = phoneTop() + dock.offsetHeight + 8;
  box.style.top = top + 'px';
  box.style.maxHeight = Math.max(160, $('composer').offsetTop - top - 10) + 'px';
  const keys = [...threadKeys()];
  const roles = state.modView?.roles || {};
  const sig = JSON.stringify([keys, selectedThread, roles, [...unreadThreads], state.dead, state.users.map((u) => u.name), modCleared[selectedThread] || 0]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  const oldList = box.querySelector('.pt-list');
  const scroll = oldList ? oldList.scrollTop : 0;
  box.innerHTML = '';
  const head = el('div', 'pt-head');
  head.append(el('span', 'pt-title', `👥 Players ${keys.length}`));
  if (selectedThread) {
    const cleared = !!modCleared[selectedThread];
    const cb = el('button', 'pt-clear', cleared ? '↺ Show all' : '🧹 Clear');
    cb.type = 'button';
    cb.title = cleared ? 'Show the whole chat again' : `Hide the chat with ${displayName(selectedThread)} on your screen`;
    cb.onclick = toggleModClear;
    head.append(cb);
  }
  box.append(head);
  if (selectedThread) {
    const cur = roles[selectedThread];
    const rb = el('button', 'pt-role' + (cur ? ' has' : ''));
    rb.type = 'button';
    rb.title = `Change ${displayName(selectedThread)}'s role`;
    if (cur) rb.append(roleIcon(cur), el('span', 'pt-role-label', ROLE[cur].label));
    else rb.append(el('span', 'pt-role-label', '🎭 Pick role'));
    rb.append(el('span', 'pt-caret', '▾'));
    rb.onclick = () => openRolePicker(displayName(selectedThread));
    box.append(rb);
  }
  const list = el('div', 'pt-list');
  if (!keys.length) list.append(el('div', 'pt-empty', 'Players who join show up here.'));
  for (const k of keys) {
    const online = state.users.some((u) => key(u.name) === k);
    const dead = state.dead?.includes(k);
    const row = el('button', 'pt-row' + (k === selectedThread ? ' on' : '') + (online ? '' : ' offline') + (dead ? ' dead' : ''));
    row.type = 'button';
    const txt = el('div', 'pt-text');
    txt.append(el('div', 'pt-name', displayName(k) + (online ? '' : ' (left)')));
    if (roles[k]) {
      const sub = el('div', 'pt-sub');
      sub.append(roleIcon(roles[k]), document.createTextNode(' ' + ROLE[roles[k]].label + (dead ? ' · dead' : '')));
      txt.append(sub);
    }
    row.append(avatar(displayName(k), 'sm'), txt);
    if (unreadThreads.has(k)) row.append(el('span', 'pt-new'));
    row.onclick = () => {
      selectedThread = k;
      renderAll();
    };
    list.append(row);
  }
  box.append(list);
  list.scrollTop = scroll;
  // Keep the chosen player in view.
  if (!scroll) list.querySelector('.pt-row.on')?.scrollIntoView({ block: 'nearest' });
}

// The moderator answers an Detective's question: is this player a wolf or a civilian?
function renderCheckBar(show) {
  const bar = $('checkBar');
  const askerRole = selectedThread && state.modView?.roles[selectedThread];
  const visible = show && askerRole === 'detective' && !dkMode();
  bar.classList.toggle('hidden', !visible);
  if (!visible) return;
  $('checkAsker').textContent = displayName(selectedThread);
  const sel = $('checkTarget');
  const prev = sel.value;
  const options = state.users.filter((u) => !u.moderator && key(u.name) !== selectedThread).map((u) => u.name);
  const sig = selectedThread + '|' + options.join(',');
  if (sel.dataset.sig !== sig) {
    sel.dataset.sig = sig;
    sel.innerHTML = '';
    sel.append(new Option('Who did they ask about?', ''));
    for (const n of options) sel.append(new Option(n, n));
    if (options.includes(prev)) sel.value = prev;
  }
  // Pre-fill with the player the Detective picked tonight (once per new pick).
  const picked = (state.modView?.nightActions || []).find((a) => a.kind === 'investigate' && key(a.actor) === selectedThread)?.target;
  const mark = selectedThread + '|' + picked;
  if (picked && options.includes(picked) && sel.dataset.prefilled !== mark) {
    sel.value = picked;
    sel.dataset.prefilled = mark;
  }
  updateCheckHint();
}
function updateCheckHint() {
  const target = $('checkTarget').value;
  const real = target && state.modView?.roles[key(target)];
  const hint = $('checkHint');
  // The Demon and anyone he possesses also count as evil.
  const isWolf = real === 'werewolf' || real === 'serialkiller' || real === 'joker' || real === 'demon' || real === 'crookedcop' || real === 'alien' || real === 'alienspawn' || (['stalker', 'watcher', 'watcher2'].includes(real) && state.modView?.roleConfig?.difficulty !== 'hard') || !!state.modView?.possessed?.includes(target);
  hint.textContent = '';
  if (real) hint.append(document.createTextNode('(really '), roleIcon(real), document.createTextNode(` ${ROLE[real].label}${state.modView?.possessed?.includes(target) ? ', possessed by the Demon' : ''})`));
  else if (target) hint.textContent = '(no role yet)';
  document.querySelectorAll('#checkBar [data-check]').forEach((b) => {
    b.disabled = !target;
    b.classList.toggle('current', !!real && (b.dataset.check === 'wolf') === isWolf);
  });
}
$('checkTarget').onchange = updateCheckHint;
document.querySelectorAll('#checkBar [data-check]').forEach((b) => {
  b.onclick = () => {
    const target = $('checkTarget').value;
    if (!selectedThread || !target) return toast('Pick who they asked about first.');
    socket.emit('mod:check', { to: displayName(selectedThread), target, result: b.dataset.check });
    $('checkTarget').value = '';
    updateCheckHint();
  };
});

// The 🤖 AI switch in Talk to moderator.
$('aiToggle').onclick = () => {
  aiMode = !aiMode;
  renderHeader();
  renderComposer();
  focusComposer();
};
function renderComposer() {
  // Speech-bubble mode (main chat hidden): 100 characters at most.
  $('msgInput').maxLength = channel === 'lobby' && state?.display?.background !== 'video' ? 100 : 500;
  const showToggle = channel === 'mod' && !amMod();
  $('aiToggle').classList.toggle('hidden', !showToggle);
  $('aiToggle').classList.toggle('on', aiMode);
  $('aiToggle').setAttribute('aria-pressed', String(aiMode));
  $('composer').classList.toggle('ai-mode', showToggle && aiMode);
  const input = $('msgInput');
  const send = $('composer').querySelector('button');
  let disabled = false;
  let ph = 'Type a message…';
  if (channel === 'lobby') {
    if (amMuted()) {
      disabled = true;
      ph = state.me.dead && state.dead?.includes(key(me)) ? '💀 You are dead. You can only talk to the moderator.' : '🔇 You are muted. You can only talk to the moderator.';
    } else ph = 'Message everyone…';
  } else if (channel === 'mod') {
    if (amMod()) {
      disabled = !selectedThread;
      ph = selectedThread ? `Private message to ${displayName(selectedThread)}…` : 'No player selected';
    } else if (aiMode) {
      const a = state.me.ai || {};
      if (a.busy) {
        disabled = true;
        ph = '🤖 Thinking about your last question…';
      } else ph = a.enabled ? '🤖 Ask the AI about the rules, your role or what happened…' : '🤖 Ask about your role or the rules (the AI is offline)…';
    } else ph = 'Message the moderator privately…';
  } else if (channel === 'wolf') {
    if (amMod()) ph = dkMode() ? 'Message the villains (as moderator)…' : 'Message the wolves (as moderator)…';
    else if (state.phase !== 'night') {
      disabled = true;
      ph = mafiaDen() ? '🌙 The Mafia meets at night.' : dkMode() ? '🌙 Amusement Mile opens at night.' : '🌙 The wolf den opens at night.';
    } else if (amMuted()) {
      disabled = true;
      ph = state.me.dead && state.dead?.includes(key(me)) ? '💀 You are dead. You can only talk to the moderator.' : '🔇 You are muted. You can only talk to the moderator.';
    } else ph = mafiaDen() ? 'Plan the night with the Mafia…' : dkMode() ? 'Scheme with the villains…' : 'Plan your target with the pack…';
  }
  input.disabled = disabled;
  send.disabled = disabled;
  input.placeholder = ph;
  $('composer').classList.toggle('locked', disabled);
}

// How many special roles The Dark Knight deals.
function dkSpecial(cfg) {
  return 1 + ['harley', 'ivy', 'clayface'].filter((r) => cfg[r]).length + cfg.doctor + cfg.detective + cfg.officer;
}
// How many players get a special role (the rest are Civilians / Villagers).
const MAFIA_ROLES = ['mafioso', 'godfather', 'mossad', 'bagman', 'dajjal'];
const mafiaCount = (cfg) => (relicsMode() && cfg.mafia ? MAFIA_ROLES.reduce((n, r) => n + (r === 'godfather' ? Math.min(1, cfg[r] || 0) : cfg[r] || 0), 0) : 0);
function specialCount(cfg, fam) {
  if (trialsMode()) return cfg.werewolf + cfg.doctor + (cfg.demon || 0);
  if (sickoMode()) return 2;
  return cfg.werewolf + cfg.doctor + cfg.detective + cfg.officer + (cfg.prostitute || 0) + (cfg.prophet || 0) + (cfg.demon || 0) + (cfg.cupid || 0) + (cfg.crookedcop || 0) + (cfg.stalker || 0) + Math.min(1, cfg.alien || 0) + (fam ? 3 : 0) + mafiaCount(cfg) + Math.min(1, cfg.sicko || 0) + Math.min(1, cfg.psychopath || 0);
}
function familyOn(cfg, players) {
  if (trialsMode() || sickoMode()) return false;
  return cfg.family === 'on' || (cfg.family === 'auto' && players >= 20);
}
function renderRolesCard() {
  const card = $('rolesCard');
  card.classList.toggle('hidden', !amMod());
  if (!amMod() || !state.modView) return;
  const cfg = state.modView.roleConfig;
  const players = state.users.filter((u) => !u.moderator).length;
  const fam = familyOn(cfg, players);
  const special = specialCount(cfg, fam);
  const civilians = Math.max(players - special, 0);
  const box = $('roleSetup');
  box.innerHTML = '';
  const row = (r, label) => {
    const d = el('div', 'stepper-row');
    const lab = roleLabel('stepper-label', r === 'werewolf' && cfg.werewolf === 1 ? 'serialkiller' : r, label);
    const step = el('div', 'stepper');
    const set = (n) => socket.emit('roles:config', { ...cfg, [r]: Math.max(0, Math.min(20, n)) });
    const minus = el('button', '', '−');
    minus.type = 'button';
    minus.disabled = cfg[r] === 0;
    minus.onclick = () => set(cfg[r] - 1);
    const plus = el('button', '', '+');
    plus.type = 'button';
    plus.onclick = () => set(cfg[r] + 1);
    step.append(minus, el('b', '', String(cfg[r])), plus);
    d.append(lab, step);
    if (cfg[r] === 0) d.classList.add('off');
    box.append(d);
  };
  if (dkMode()) {
    // The Dark Knight: one Joker, optional villains, and Gotham's defenders.
    const jr = el('div', 'stepper-row');
    jr.append(roleLabel('stepper-label', 'dkjoker', 'The Joker'), el('b', 'civ-count', '1'));
    box.append(jr);
    for (const r of ['harley', 'ivy', 'clayface']) {
      const d = el('div', 'stepper-row' + (cfg[r] ? '' : ' off'));
      d.append(roleLabel('stepper-label', r, ROLE[r].label));
      const sg = el('div', 'mini-seg');
      for (const [v, t] of [[true, 'On'], [false, 'Off']]) {
        const b = el('button', cfg[r] === v ? 'on' : '', t);
        b.type = 'button';
        b.onclick = () => socket.emit('roles:config', { ...cfg, [r]: v });
        sg.append(b);
      }
      d.append(sg);
      box.append(d);
    }
    row('doctor', 'Thomas Wayne');
    row('detective', 'The Batman');
    row('officer', 'Commissioner Gordon');
    const dr = el('div', 'stepper-row');
    dr.append(el('span', 'stepper-label', '🎚️ Difficulty'));
    const dsg = el('div', 'mini-seg');
    for (const [v, t] of [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]) {
      const b = el('button', cfg.difficulty === v ? 'on' : '', t);
      b.type = 'button';
      b.title = v === 'hard' ? 'Hard: nobody is told when a villain is sent to Arkham' : 'Normal: everyone is told when a villain is sent to Arkham';
      b.onclick = () => socket.emit('roles:config', { ...cfg, difficulty: v });
      dsg.append(b);
    }
    dr.append(dsg);
    box.append(dr);
    const sp = dkSpecial(cfg);
    const cz = el('div', 'stepper-row');
    cz.append(roleLabel('stepper-label', 'civilian', 'Citizens'), el('b', 'civ-count', String(Math.max(players - sp, 0))));
    box.append(cz);
    const sm = $('roleSummary');
    sm.className = 'role-summary' + (sp > players ? ' warn' : '');
    sm.textContent = sp > players ? `You picked ${sp} special roles but only ${players} player${players === 1 ? ' is' : 's are'} here.` : 'The Joker kills each night. Villains voted out are sent to Arkham.';
    $('randomizeBtn').disabled = players === 0 || sp > players;
    return;
  }
  if (sickoMode()) {
    const sm = el('div', 'role-summary' + (special > players ? ' warn' : ''));
    sm.textContent = special > players ? `You picked ${special} special roles but only ${players} player${players === 1 ? ' is' : 's are'} here.` : `One Sicko, one Investigator and ${civilians} Civilian${civilians === 1 ? '' : 's'}.`;
    box.append(sm);
    $('randomizeBtn').disabled = players === 0 || special > players;
    return;
  }
  if (trialsMode()) {
    row('werewolf', 'Witches');
    row('demon', 'Demons');
    row('doctor', 'Priests');
    const sm = el('div', 'role-summary' + (special > players ? ' warn' : ''));
    sm.textContent = special > players ? `You picked ${special} special roles but only ${players} player${players === 1 ? ' is' : 's are'} here.` : `${civilians} Villager${civilians === 1 ? '' : 's'}. The Witches kill each night; the Priest protects.`;
    box.append(sm);
    $('randomizeBtn').disabled = players === 0 || special > players;
    return;
  }
  row('werewolf', cfg.werewolf === 1 ? 'Serial Killer' : 'Werewolves');
  row('doctor', 'Doctors');
  row('detective', 'Detectives');
  row('officer', 'Officers');
  row('prostitute', 'Prostitutes');
  row('prophet', 'Prophets');
  row('cupid', 'Cupids');
  row('demon', 'Demons');
  row('crookedcop', 'Crooked Cops');
  row('stalker', 'Stalkers');
  row('alien', 'Alien (max 1)');
  row('sicko', 'Sicko (max 1)');
  row('psychopath', 'Psychopath (max 1)');
  // The family trio: dealt automatically with 20+ players, or switched on/off.
  const famRow = el('div', 'stepper-row family-row' + (fam ? '' : ' off'));
  const famLab = el('span', 'stepper-label');
  for (const r of ['mother', 'father', 'son']) famLab.append(roleIcon(r));
  famLab.append(document.createTextNode(' Family'));
  const seg = el('div', 'mini-seg');
  for (const [m, t] of [['auto', 'Auto 20+'], ['on', 'On'], ['off', 'Off']]) {
    const b = el('button', cfg.family === m ? 'on' : '', t);
    b.type = 'button';
    b.title = m === 'auto' ? 'Mother, Father and Son are dealt when 20 or more players have joined' : m === 'on' ? 'Always deal the family' : 'Never deal the family';
    b.onclick = () => socket.emit('roles:config', { ...cfg, family: m });
    seg.append(b);
  }
  famRow.append(famLab, seg);
  box.append(famRow);
  // Difficulty and Batman's Interrogate.
  const toggleRow = (label, field, opts, title) => {
    const r = el('div', 'stepper-row');
    r.append(el('span', 'stepper-label', label));
    const sg = el('div', 'mini-seg');
    for (const [v, t] of opts) {
      const b = el('button', cfg[field] === v ? 'on' : '', t);
      b.type = 'button';
      b.title = title(v);
      b.onclick = () => socket.emit('roles:config', { ...cfg, [field]: v });
      sg.append(b);
    }
    r.append(sg);
    box.append(r);
  };
  toggleRow('🎚️ Difficulty', 'difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], (v) =>
    v === 'hard' ? 'Hard: nothing about roles is shown on death (no family announcements, no werewolf death animation)' : 'Normal: family changes are announced and werewolf deaths show their own animation'
  );
  toggleRow('🦇 Interrogate', 'interrogate', [[true, 'On'], [false, 'Off']], (v) =>
    v ? "Batman can interrogate (only in games that start with 4+ wolves)" : 'Batman cannot interrogate'
  );
  box.lastChild.title = 'Batman gets Interrogate only in games that start with 4 or more wolves.';
  const civ = el('div', 'stepper-row');
  civ.append(roleLabel('stepper-label', 'civilian', 'Civilians'), el('b', 'civ-count', String(civilians)));
  box.append(civ);

  const sum = $('roleSummary');
  if (special > players) {
    sum.className = 'role-summary warn';
    sum.textContent = `You picked ${special} special roles but only ${players} player${players === 1 ? ' is' : 's are'} here.`;
  } else {
    sum.className = 'role-summary';
    sum.textContent =
      cfg.werewolf === 1
        ? 'With only one werewolf, they play as the Serial Killer.'
        : cfg.werewolf >= 2
          ? `${cfg.werewolf} werewolves share the wolf den at night.`
          : 'No killers in this setup.';
  }
  $('randomizeBtn').disabled = players === 0 || special > players;
  // Detective results: automatic at sunrise, or answered by the moderator.
  let om = $('detectiveMode');
  if (!om) {
    om = el('div', 'detective-mode');
    om.id = 'detectiveMode';
    $('rolesCard').append(om);
  }
  const mode = state.modView.detectiveMode;
  const sig = mode;
  if (om.dataset.sig !== sig) {
    om.dataset.sig = sig;
    om.innerHTML = '';
    om.append(roleLabel('start-label', 'detective', 'Detective results'));
    const seg = el('div', 'segmented');
    for (const [m, t] of [['auto', '⚙️ Automatic'], ['manual', '✋ Manual']]) {
      const b = el('button', mode === m ? 'on' : '', t);
      b.type = 'button';
      b.onclick = () => socket.emit('detective:mode', m);
      seg.append(b);
    }
    om.append(seg, el('p', 'hint', mode === 'auto' ? 'The Detective sees if their pick is good or bad at sunrise, by themselves.' : 'You answer the Detective with the Wolf / Civilian buttons in their chat.'));
  }
}

// Your abilities (Kill, Manifesto, Calling card). On a computer they sit in the profile box under your name;
// on iPad and other touch screens they get their own box under the chats.
function placeAbilityBox() {
  const box = $('abilityBox');
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;
  if (touch) {
    if (box.previousElementSibling !== document.querySelector('.side-left .nav')) document.querySelector('.side-left .nav').after(box);
  } else if (box.parentElement !== $('profileBox')) $('profileBox').append(box);
  $('profileBox').classList.toggle('with-abilities', !touch);
}
placeAbilityBox();
function updateAbilityBox() {
  const box = $('abilityBox');
  const any = [...box.querySelectorAll('.nav-item')].some((b) => !b.classList.contains('hidden'));
  box.classList.toggle('hidden', !any);
  $('profileBox').classList.toggle('has-abilities', any && box.parentElement === $('profileBox'));
}

// Computer & iPad: the night action is a tile in the chats box that opens a small pick list.
function renderActionNav() {
  const a = state.me.action;
  const show = !!a && !amMod() && !amMuted() && state.gameState === 'running';
  $('actionNav').classList.toggle('hidden', !show);
  if (!show) return;
  const [icon, label] = phoneAct(a.kind);
  $('actionNavIcon').textContent = icon;
  $('actionNavLabel').textContent = label;
  $('actionNav').classList.toggle('selected', actionOpen);
  // A red dot while there's still a choice to make tonight.
  const waiting = state.phase === 'night' && a.kind !== 'arrest' && !a.target && !a.skip && !state.me.arrestedTonight && a.targets?.length;
  // A check mark once you've made tonight's choice (or today's arrest).
  const chosen = a.kind === 'arrest' ? state.phase === 'day' && !!a.target : state.phase === 'night' && (!!a.target || !!a.skip);
  $('actionNavPill').textContent = waiting ? '!' : '✓';
  $('actionNavPill').classList.toggle('done', !waiting && chosen);
  $('actionNavPill').classList.toggle('hidden', !waiting && !chosen);
}
$('actionNav').onclick = () => {
  if (!isPhone() && getComputedStyle($('sideLeft')).position === 'fixed') closeDrawers();
  toggleActionPop();
};


// ---------- Moderator desk: the left side on computers and iPads ----------
// The right side only has the players. Everything else (game controls, trial, tonight's picks, the moderator
// seat, wipe) sits on the left. Phones keep it all in the slide-in Game panel.
const DESK_ITEMS = ['modTiles', 'gameCard', 'actionCard', 'nightCard', 'trialCard', 'modCard', 'wipeBox'];
function placeDesk() {
  const phone = matchMedia('(max-width: 760px)').matches;
  for (const id of DESK_ITEMS) {
    const node = $(id);
    if (phone) $('sideRight').insertBefore(node, $('playersCard'));
    else $('sideLeft').insertBefore(node, $('sideBox'));
  }
}
placeDesk();
window.addEventListener('resize', placeDesk);

// A box that stays up to date while it's open (roles, wipe votes, bots).
let liveModal = null;
function openLive(build) {
  openModal(build);
  liveModal = build;
}
function refreshLiveModal() {
  if (!liveModal || $('modal').classList.contains('hidden')) return;
  const card = $('modalCard');
  const top = card.scrollTop;
  card.innerHTML = '';
  liveModal(card);
  card.scrollTop = top;
}

// The moderator's small tiles: Roles, Wipe, Bots, Reset (and End game during a game).
function modTile(icon, label, onClick, badge = '') {
  const b = el('button', 'mt-tile');
  b.type = 'button';
  b.append(el('span', 'mt-icon', icon), el('span', 'mt-label', label));
  if (badge) b.append(el('span', 'mt-badge', badge));
  b.onclick = onClick;
  return b;
}
function renderModTiles() {
  const box = $('modTiles');
  box.classList.toggle('hidden', !amMod());
  if (!amMod()) return;
  const bots = state.users.filter((u) => u.bot).length;
  const sig = JSON.stringify([state.wipe, bots, state.gameState]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  box.append(el('div', 'nav-title', 'Moderator'));
  box.append(
    modTile('🎭', 'Roles', openRolesBox),
    modTile('🧹', 'Wipe', openWipeBox, state.wipe.needed ? `${state.wipe.votes}/${state.wipe.needed}` : ''),
    modTile('🤖', 'Bots', openBotsBox, bots ? String(bots) : ''),
    modTile('🔄', 'Reset', confirmKickAll)
  );
  if (state.gameState === 'running') box.append(modTile('⏹', 'End game', confirmEndGame));
}
function confirmKickAll() {
  openModal((card) => {
    card.append(el('div', 'note-icon', '🔄'));
    card.append(el('h2', '', 'Kick everyone and reset?'));
    card.append(el('p', '', 'Every player and bot is sent back to the join screen. All chats, roles, clues and character picks are cleared. Everyone joins again and picks a character.'));
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal), btn('btn-danger', 'Kick all & reset', () => { socket.emit('mod:kickAll'); closeModal(); }));
    card.append(actions);
  });
}
function confirmEndGame() {
  openModal((card) => {
    card.append(el('div', 'note-icon', '⏹'));
    card.append(el('h2', '', 'End the game?'));
    card.append(el('p', '', 'All chats, roles and clues are wiped and everyone goes back to the main menu.'));
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal), btn('btn-danger', 'End game', () => { socket.emit('game:end'); closeModal(); }));
    card.append(actions);
  });
}
// Who has voted to wipe.
function openWipeBox() {
  openLive((card) => {
    card.classList.add('desk-box');
    card.append(el('h2', '', '🧹 Vote to wipe'));
    const w = state.wipe;
    card.append(el('p', 'hint', 'When every player has voted, all chats, roles and mutes are cleared for a new game. Bots and you don’t vote.'));
    if (!w.eligible.length) {
      card.append(el('p', '', 'There are no players to vote, so you can wipe straight away.'));
    } else {
      card.append(el('div', 'db-count', `${w.votes} of ${w.needed} have voted`));
      const list = el('div', 'db-list');
      for (const name of w.eligible) {
        const on = w.voters.includes(name);
        const row = el('div', 'db-row' + (on ? ' on' : ''));
        row.append(avatar(name, 'sm'), el('span', 'db-name', name), el('span', 'db-state', on ? '✓ Voted' : 'Not yet'));
        list.append(row);
      }
      card.append(list);
    }
    const actions = el('div', 'actions');
    if (!w.eligible.length) actions.append(btn('btn-danger', '🧹 Wipe now', () => { socket.emit('wipe:vote'); closeModal(); }));
    actions.append(btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
}
// Add or remove test bots.
let deskBots = 4;
function openBotsBox() {
  openLive((card) => {
    card.classList.add('desk-box');
    card.append(el('h2', '', '🤖 Bots'));
    card.append(el('p', 'hint', 'Bots are fake players for testing. They get roles, pick at night and vote in trials.'));
    const row = el('div', 'mm-row');
    const sel = el('select');
    sel.setAttribute('aria-label', 'Number of bots');
    for (let i = 1; i <= 10; i++) sel.append(Object.assign(el('option', '', String(i)), { value: String(i), selected: i === deskBots }));
    sel.onchange = () => (deskBots = Number(sel.value));
    row.append(sel, btn('btn-soft', '🤖 Add bots', () => socket.emit('bots:add', deskBots)));
    card.append(row);
    const bots = state.users.filter((u) => u.bot);
    if (bots.length) {
      const list = el('div', 'mm-players');
      for (const u of bots) {
        const chip = el('span', 'mm-player');
        chip.append(avatar(u.name, 'sm'), document.createTextNode(u.name));
        list.append(chip);
      }
      card.append(list);
    }
    const actions = el('div', 'actions');
    if (bots.length) actions.append(btn('btn-ghost', 'Remove all bots', () => socket.emit('bots:remove')));
    actions.append(btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
}
// The roles in this game: good team and bad team, one row each, with − and + to choose how many.
function openRolesBox() {
  openLive((card) => {
    card.classList.add('desk-box', 'roles-box');
    card.append(el('h2', '', '🎭 Roles in this game'));
    const box = el('div');
    buildRoleSetup(box);
    card.append(box);
    const actions = el('div', 'actions');
    if (state.gameState !== 'waiting') actions.append(btn('btn-soft', '🎲 Hand out random roles', () => $('randomizeBtn').onclick()));
    actions.append(btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
}
function buildRoleSetup(box) {
  const cfg = state.modView?.roleConfig;
  if (!cfg) return;
  const players = state.users.filter((u) => !u.moderator).length;
  const set = (patch) => socket.emit('roles:config', { ...cfg, ...patch });
  const section = (cls, title) => {
    const s = el('div', 'rs-sec ' + cls);
    s.append(el('div', 'rs-title', title));
    box.append(s);
    return s;
  };
  const row = (parent, icons, label, value, minus, plus, note = '') => {
    const r = el('div', 'rs-row' + (value ? '' : ' off'));
    const ic = el('span', 'rs-icons');
    for (const i of [].concat(icons)) ic.append(roleIcon(i));
    const name = el('span', 'rs-name', label);
    if (note) name.append(el('small', '', note));
    r.append(ic, name);
    if (typeof value === 'object') r.append(value);
    else {
      const st = el('div', 'rs-step');
      const m = el('button', 'rs-btn', '−');
      m.type = 'button';
      m.disabled = !minus;
      if (minus) m.onclick = minus;
      const p = el('button', 'rs-btn', '+');
      p.type = 'button';
      p.disabled = !plus;
      if (plus) p.onclick = plus;
      st.append(m, el('b', 'rs-n', String(value)), p);
      if (!minus && !plus) st.classList.add('fixed');
      r.append(st);
    }
    parent.append(r);
  };
  const stepper = (parent, icon, label, field, max = 20) =>
    row(parent, icon, label, cfg[field], cfg[field] > 0 ? () => set({ [field]: cfg[field] - 1 }) : null, cfg[field] < max ? () => set({ [field]: cfg[field] + 1 }) : null);
  const seg = (field, opts, title) => {
    const sg = el('div', 'mini-seg');
    for (const [v, t] of opts) {
      const b = el('button', cfg[field] === v ? 'on' : '', t);
      b.type = 'button';
      if (title) b.title = title(v);
      b.onclick = () => set({ [field]: v });
      sg.append(b);
    }
    return sg;
  };
  let special;
  if (dkMode()) {
    const good = section('good', '🦇 Good team · Gotham');
    stepper(good, 'doctor', 'Thomas Wayne', 'doctor');
    stepper(good, 'detective', 'The Batman', 'detective');
    stepper(good, 'officer', 'Commissioner Gordon', 'officer');
    special = dkSpecial(cfg);
    row(good, 'civilian', 'Citizens', Math.max(players - special, 0), null, null, 'everyone else');
    const bad = section('bad', '🃏 Bad team · Villains');
    row(bad, 'dkjoker', 'The Joker', 1, null, null, 'always one');
    for (const r of ['harley', 'ivy', 'clayface']) {
      const on = cfg[r] ? 1 : 0;
      row(bad, r, ROLE[r].label, on, on ? () => set({ [r]: false }) : null, on ? null : () => set({ [r]: true }));
    }
  } else if (sickoMode()) {
    special = specialCount(cfg, false);
    const good = section('good', '🏡 Heroes');
    row(good, 'investigator', 'The Investigator', 1, null, null, 'always one');
    row(good, 'civilian', 'Civilians', Math.max(players - special, 0), null, null, 'everyone else');
    const bad = section('bad', '🌀 The Sicko');
    row(bad, 'sicko', 'The Sicko', 1, null, null, 'always one');
  } else if (trialsMode()) {
    special = specialCount(cfg, false);
    const good = section('good', '🕯️ Good team · Village');
    stepper(good, 'doctor', 'Priests', 'doctor');
    row(good, 'civilian', 'Villagers', Math.max(players - special, 0), null, null, 'everyone else');
    const bad = section('bad', '🧙 Bad team · Evil');
    stepper(bad, 'werewolf', 'Witches', 'werewolf');
    stepper(bad, 'demon', 'Demons', 'demon');
  } else {
    const fam = familyOn(cfg, players);
    special = specialCount(cfg, fam);
    const good = section('good', '🧑‍🌾 Good team · Village');
    stepper(good, 'doctor', 'Doctors', 'doctor');
    stepper(good, 'detective', 'Detectives', 'detective');
    stepper(good, 'officer', 'Officers', 'officer');
    stepper(good, 'prostitute', 'Prostitutes', 'prostitute');
    stepper(good, 'prophet', 'Prophets', 'prophet');
    stepper(good, 'cupid', 'Cupids', 'cupid');
    row(good, ['mother', 'father', 'son'], 'Family', seg('family', [['auto', 'Auto 20+'], ['on', 'On'], ['off', 'Off']]), null, null, fam ? 'in this game' : 'not in this game');
    row(good, 'civilian', 'Civilians', Math.max(players - special, 0), null, null, 'everyone else');
    const bad = section('bad', '🐺 Bad team · Killers');
    stepper(bad, cfg.werewolf === 1 ? 'serialkiller' : 'werewolf', cfg.werewolf === 1 ? 'Serial Killer' : 'Werewolves', 'werewolf');
    if (cfg.werewolf === 1) bad.append(el('p', 'rs-hint', 'With only one werewolf, they play as the Serial Killer.'));
    stepper(bad, 'demon', 'Demons', 'demon');
    stepper(bad, 'crookedcop', 'Crooked Cops', 'crookedcop');
    stepper(bad, 'stalker', 'Stalkers', 'stalker');
    stepper(bad, 'alien', 'Alien', 'alien');
  }
  const setSec = section('settings', '⚙️ Settings');
  row(setSec, [], '🎚️ Difficulty', seg('difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], (v) => (v === 'hard' ? 'Hard: nothing about roles is shown on death' : v === 'easy' ? 'Easy: every role is revealed on death' : 'Normal: deaths and role changes are announced')));
  if (!dkMode() && !trialsMode() && !sickoMode()) {
    row(setSec, [], '🦇 Batman can interrogate', seg('interrogate', [[true, 'On'], [false, 'Off']]), null, null, 'only with 4+ wolves');
    const mode = state.modView.detectiveMode;
    const dm = el('div', 'mini-seg');
    for (const [m, t] of [['auto', 'Automatic'], ['manual', 'Manual']]) {
      const b = el('button', mode === m ? 'on' : '', t);
      b.type = 'button';
      b.onclick = () => socket.emit('detective:mode', m);
      dm.append(b);
    }
    row(setSec, [], '🔍 Detective results', dm, null, null, mode === 'auto' ? 'shown at sunrise' : 'you answer by hand');
  }
  const sum = el('p', 'rs-sum' + (special > players ? ' warn' : ''), special > players ? `${special} special roles, but only ${players} player${players === 1 ? '' : 's'}. Remove some roles or add bots.` : `${special} special role${special === 1 ? '' : 's'} for ${players} player${players === 1 ? '' : 's'}.`);
  box.append(sum);
}

// ---------- The moderator's test seat: play any role on this screen ----------
function testRoles() {
  if (dkMode()) return ['civilian', 'doctor', 'detective', 'officer', 'dkjoker', 'harley', 'ivy', 'clayface'];
  if (trialsMode()) return ['civilian', 'doctor', 'werewolf', 'demon'];
  if (sickoMode()) return ['civilian', 'investigator', 'sicko'];
  return ['civilian', 'doctor', 'detective', 'officer', 'prostitute', 'prophet', 'cupid', 'mother', 'father', 'son', 'vigilante', 'batman', 'werewolf', 'demon', 'crookedcop', 'stalker', 'alien', 'alienspawn', 'joker', 'sicko', 'psychopath', ...(relicsMode() && state.modView?.roleConfig?.mafia ? MAFIA_ROLES : [])];
}
function openTestBox() {
  const testing = !!state.me.testing;
  const seat = state.modView?.testSeat;
  const cur = testing ? state.me.role : seat?.role;
  closeMainMenu();
  openModal((card) => {
    card.classList.add('tp-box');
    card.append(el('div', 'note-icon', '🧪'), el('h2', '', 'Test as a player'));
    card.append(el('p', 'hint', testing ? `You are looking through ${state.me.name}. Pick another role, or go back to being the moderator.` : 'Pick a role. A test player called Tester joins with it, and your screen becomes theirs. You can switch back at any time.'));
    if (!testing && state.gameState === 'waiting') card.append(el('p', 'hint', 'The game has not started: the test player gets this role when you start it.'));
    const grid = el('div', 'tp-grid');
    for (const r of testRoles()) {
      if (!ROLE[r]) continue;
      const on = cur === r || (r === 'werewolf' && cur === 'serialkiller');
      const b = el('button', 'tp-role' + (on ? ' on' : ''));
      b.type = 'button';
      b.append(roleIcon(r), el('span', '', ROLE[r].label));
      b.onclick = () => {
        socket.emit('mod:playAs', { role: r });
        closeModal();
      };
      grid.append(b);
    }
    card.append(grid);
    if (testing && state.gameState === 'running') {
      const ph = el('div', 'actions');
      ph.append(btn('btn-ghost', '☀️ Make it day', () => (socket.emit('mod:playAs', { phase: 'day' }), closeModal())), btn('btn-ghost', '🌙 Make it night', () => (socket.emit('mod:playAs', { phase: 'night' }), closeModal())));
      ph.append(btn('btn-ghost', '⏹ End test game', () => (socket.emit('mod:playAs', { end: true }), closeModal())));
      card.append(ph);
      if (['classic', 'relics', 'darkknight'].includes(state.mode || 'classic')) {
        // A solo test game never ends by itself, so the endings can be looked at from here.
        card.append(el('p', 'hint', 'See how a game ends (only you see it):'));
        const en = el('div', 'actions');
        const see = (w) => () => (socket.emit('mod:playAs', { ending: w }), closeModal());
        en.append(btn('btn-ghost', dkMode() ? '🃏 Villains win' : '🐺 Wolves win', see('wolves')), btn('btn-ghost', dkMode() ? '🦇 Gotham wins' : '🏡 Village wins', see('village')));
        card.append(en);
      }
    }
    if (testing && state.gameState !== 'running') {
      // No game yet: start one alone, without bots or other players.
      card.append(el('p', 'hint', 'Start a game with just the test player to try day and night on your own:'));
      const so = el('div', 'actions');
      so.append(btn('btn-primary', '▶ Start solo test game', () => (socket.emit('mod:playAs', { solo: true }), closeModal())));
      card.append(so);
    }
    if (testing && state.me.relic?.catalog) {
      // The real players in the game (a solo test run included: whoever has joined is in it): hand them things, or free them of every limit on exploring.
      if (state.me.relic.others?.length) {
        card.append(el('p', 'hint', 'The other players: give them items, or god mode (explore anywhere without a key or rest, as often as they like):'));
        const list = el('div', 'db-list');
        for (const o of state.me.relic.others) {
          const orow = el('div', 'db-row');
          orow.append(avatar(o.name, 'sm'), el('span', 'db-name', o.name), el('span', 'db-state', `🪙 ${o.coins}`));
          orow.append(btn('btn-ghost give-btn', '＋ Give', () => openModGiveBox(o.name)));
          orow.append(btn('btn-ghost give-btn god-btn' + (o.god ? ' on' : ''), o.god ? '⚡ God: on' : '⚡ God: off', () => (socket.emit('mod:god', { to: o.name, on: !o.god }), setTimeout(openTestBox, 300))));
          list.append(orow);
        }
        card.append(list);
      }
      // Relics: hand yourself anything, to try it out.
      card.append(el('p', 'hint', 'Give yourself an item:'));
      const gifts = el('div', 'test-gifts');
      for (const it of [{ id: 'coins', icon: '🪙', name: '500 coins' }, ...state.me.relic.catalog]) {
        const g = btn('btn-ghost', '', () => socket.emit('test:give', it.id));
        const ic = el('span', 'give-ico');
        const picName = it.id === 'coins' ? 'coins-few' : it.id === 'key' ? 'key' : RELIC_PICS.includes(it.id) ? it.id : null;
        if (picName) ic.innerHTML = `<img decoding="sync" src="img/relics/${picName}.webp" alt="">`;
        else ic.textContent = it.icon;
        g.append(ic, document.createTextNode(' ' + it.name));
        gifts.append(g);
      }
      card.append(gifts);
    }
    const row = el('div', 'actions');
    if (testing) row.append(btn('btn-primary', '🛡️ Back to moderator', () => (socket.emit('mod:playAs', { back: true }), closeModal())));
    else if (seat) row.append(btn('btn-primary', `▶ Play as ${seat.name}`, () => (socket.emit('mod:playAs', {}), closeModal())));
    if (testing || seat) row.append(btn('btn-ghost', 'Remove test player', () => (socket.emit('mod:playAs', { remove: true }), closeModal())));
    row.append(btn('btn-ghost', 'Close', closeModal));
    card.append(row);
  });
}
// While testing: a button that is always there, to change role or go back.
function renderTestPill() {
  let pill = $('testPill');
  if (!state?.me?.testing) return void pill?.remove();
  if (!pill) {
    pill = el('button', 'test-pill');
    pill.id = 'testPill';
    pill.type = 'button';
    pill.onclick = openTestBox;
    document.body.append(pill);
  }
  const role = state.me.role;
  pill.textContent = `🧪 Testing${role ? ': ' + (ROLE[role]?.label || role) : ''} · change / back`;
}

// ---------- Game setup (menu → Game settings → Game setup): roles, rules, advanced ----------
let setupTab = 'roles';
function buildGameSetup(page) {
  const cfg = state.modView?.roleConfig;
  if (!cfg) return;
  page.classList.add('gs');
  const players = state.users.filter((u) => !u.moderator).length;
  const set = (patch) => socket.emit('roles:config', { ...cfg, ...patch });
  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

  // --- top bar ---
  const head = el('div', 'gs-head');
  const backB = el('button', 'gs-back');
  backB.type = 'button';
  backB.setAttribute('aria-label', 'Back');
  backB.innerHTML = svg('<path d="M15 5l-7 7 7 7"/>');
  backB.onclick = () => menuGo('settings');
  const title = el('div', 'gs-title');
  title.append(el('h2', '', 'Game Setup'), el('p', '', 'Customize roles, rules and the flow of the game.'));
  const pl = el('button', 'gs-pill');
  pl.type = 'button';
  pl.innerHTML = svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.700 6 6"/><circle cx="17.500" cy="9" r="2.400"/><path d="M17 14.200c2.400.3 4 2.400 4 5"/>');
  pl.append(el('span', '', `${players} Player${players === 1 ? '' : 's'}`));
  pl.onclick = () => menuGo('players');
  const reset = el('button', 'gs-pill gs-reset');
  reset.type = 'button';
  reset.innerHTML = svg('<path d="M4 12a8 8 0 1 0 2.600-5.900"/><path d="M4 4v5h5"/>');
  reset.append(el('span', '', 'Reset'));
  reset.onclick = () => {
    socket.emit('roles:config', { werewolf: 2, doctor: 1, detective: 1, officer: 0, prostitute: 0, prophet: 0, demon: 0, cupid: 0, crookedcop: 0, stalker: 0, alien: 0, mafia: false, mafioso: 1, godfather: 0, mossad: 0, bagman: 0, dajjal: 0, family: 'auto', difficulty: 'normal', interrogate: true, harley: true, ivy: true, clayface: true });
    socket.emit('detective:mode', 'auto');
    randomizeOnStart = true;
    toast('Game setup is back to the standard settings.');
  };
  head.append(backB, el('span', 'gs-ico'), title, pl, reset);

  // --- left: jump to a part of the page ---
  const nav = el('div', 'gs-nav');
  const main = el('div', 'gs-main');
  const parts = {};
  for (const [id, name, sub] of [['roles', 'Roles', 'Choose which roles are in the game'], ['rules', 'Rules', 'Difficulty and how results are given'], ['advanced', 'Advanced', 'How the roles are handed out']]) {
    const b = el('button', 'gs-nav-item gn-' + id + (setupTab === id ? ' on' : ''));
    b.type = 'button';
    const t = el('span', 'gs-nav-text');
    t.append(el('b', '', name), el('small', '', sub));
    b.append(el('span', 'gs-nav-ico'), t, el('span', 'gs-nav-arrow', '›'));
    b.onclick = () => {
      setupTab = id;
      for (const x of nav.children) x.classList.toggle('on', x === b);
      parts[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    nav.append(b);
  }

  // --- roles ---
  const tile = (parent, icons, label, value, minus, plus, note) => {
    const t = el('div', 'gs-role' + (value ? '' : ' off'));
    const ic = el('span', 'gs-role-ico');
    for (const i of [].concat(icons)) ic.append(roleIcon(i));
    t.append(ic, el('b', 'gs-role-name', label));
    if (typeof value === 'object') {
      t.classList.add('gs-wide');
      t.classList.remove('off');
      t.append(value);
    } else {
      const st = el('div', 'gs-step' + (!minus && !plus ? ' fixed' : ''));
      const m = el('button', 'gs-btn', '−');
      m.type = 'button';
      m.disabled = !minus;
      m.setAttribute('aria-label', `Fewer ${label}`);
      if (minus) m.onclick = minus;
      const p = el('button', 'gs-btn', '+');
      p.type = 'button';
      p.disabled = !plus;
      p.setAttribute('aria-label', `More ${label}`);
      if (plus) p.onclick = plus;
      st.append(m, el('b', 'gs-n', String(value)), p);
      t.append(st);
    }
    if (note) t.append(el('small', 'gs-role-note', note));
    parent.grid.append(t);
    if (value && typeof value !== 'object') parent.count++;
  };
  const stepper = (parent, icon, label, field, max = 20, note) => tile(parent, icon, label, cfg[field], cfg[field] > 0 ? () => set({ [field]: cfg[field] - 1 }) : null, cfg[field] < max ? () => set({ [field]: cfg[field] + 1 }) : null, note);
  const teams = el('div', 'gs-teams');
  const team = (cls, icon, name, sub) => {
    const box = el('div', 'gs-team ' + cls);
    const h = el('div', 'gs-team-head');
    const t = el('div', 'gs-team-text');
    t.append(el('b', '', name), el('small', '', sub));
    const n = el('span', 'gs-team-n');
    const ico = el('span', 'gs-team-ico', icon);
    const logo = teamLogo(cls.split(' ')[0]);
    if (logo) ico.replaceChildren(logo), ico.classList.add('has-logo');
    h.append(ico, t, n);
    const grid = el('div', 'gs-grid');
    box.append(h, grid);
    teams.append(box);
    const o = { grid, count: 0, done: () => (n.textContent = `${o.count} role${o.count === 1 ? '' : 's'}`) };
    return o;
  };
  let special, good, bad;
  if (dkMode()) {
    good = team('good', '🛡️', 'Good Team', 'Gotham and its protectors');
    stepper(good, 'doctor', 'Thomas Wayne', 'doctor');
    stepper(good, 'detective', 'The Batman', 'detective');
    stepper(good, 'officer', 'Commissioner Gordon', 'officer');
    special = dkSpecial(cfg);
    tile(good, 'civilian', 'Citizens', Math.max(players - special, 0), null, null, 'everyone else');
    bad = team('bad', '🃏', 'Bad Team – Villains', 'Bring Gotham down');
    tile(bad, 'dkjoker', 'The Joker', 1, null, null, 'always one');
    for (const r of ['harley', 'ivy', 'clayface']) {
      const on = cfg[r] ? 1 : 0;
      tile(bad, r, ROLE[r].label, on, on ? () => set({ [r]: false }) : null, on ? null : () => set({ [r]: true }));
    }
  } else if (sickoMode()) {
    special = specialCount(cfg, false);
    good = team('good', '🛡️', 'Heroes', 'Everyone but the Sicko');
    tile(good, 'investigator', 'The Investigator', 1, null, null, 'always one');
    tile(good, 'civilian', 'Civilians', Math.max(players - special, 0), null, null, 'everyone else');
    bad = team('solo', '🌀', 'The Sicko', 'All alone against the heroes');
    tile(bad, 'sicko', 'The Sicko', 1, null, null, 'always one');
  } else if (trialsMode()) {
    special = specialCount(cfg, false);
    good = team('good', '🛡️', 'Good Team', 'The village');
    stepper(good, 'doctor', 'Priests', 'doctor');
    tile(good, 'civilian', 'Villagers', Math.max(players - special, 0), null, null, 'everyone else');
    bad = team('bad', '🧙', 'Bad Team – Evil', 'Bring the village down');
    stepper(bad, 'werewolf', 'Witches', 'werewolf');
    stepper(bad, 'demon', 'Demons', 'demon');
  } else {
    const fam = familyOn(cfg, players);
    special = specialCount(cfg, fam);
    good = team('good', '🛡️', 'Good Team', 'Village and other allies');
    stepper(good, 'doctor', 'Doctors', 'doctor');
    stepper(good, 'detective', 'Detectives', 'detective');
    stepper(good, 'officer', 'Officers', 'officer');
    stepper(good, 'prostitute', 'Prostitutes', 'prostitute');
    stepper(good, 'prophet', 'Prophets', 'prophet');
    stepper(good, 'cupid', 'Cupids', 'cupid');
    const sel = el('select', 'gs-select');
    sel.setAttribute('aria-label', 'Family');
    for (const [v, t] of [['auto', 'Auto 20+'], ['on', 'On'], ['off', 'Off']]) {
      const o = el('option', '', t);
      o.value = v;
      o.selected = cfg.family === v;
      sel.append(o);
    }
    sel.onchange = () => set({ family: sel.value });
    tile(good, ['mother', 'father', 'son'], 'Family', sel, null, null, fam ? 'in this game' : 'not in this game');
    tile(good, 'civilian', 'Civilians', Math.max(players - special, 0), null, null, 'everyone else');
    bad = team('bad', '🐺', 'Bad Team – Killers', 'Eliminate the village');
    stepper(bad, cfg.werewolf === 1 ? 'serialkiller' : 'werewolf', cfg.werewolf === 1 ? 'Serial Killer' : 'Werewolves', 'werewolf', 20, cfg.werewolf === 1 ? 'a lone wolf plays as this' : '');
    stepper(bad, 'demon', 'Demons', 'demon');
    stepper(bad, 'crookedcop', 'Crooked Cops', 'crookedcop');
    stepper(bad, 'stalker', 'Stalkers', 'stalker');
    stepper(bad, 'alien', 'Alien', 'alien');
    // The Sicko: a lone killer on his own team.
    const solo = team('solo', '🌀', 'Sicko Team', 'Each works alone · wins by eliminating everyone else');
    stepper(solo, 'sicko', 'Sicko', 'sicko', 1);
    stepper(solo, 'psychopath', 'Psychopath', 'psychopath', 1);
    solo.done();
    // Relics only: the Mafia, a third team the moderator can switch on.
    if (relicsMode()) {
      const mob = team('mob' + (cfg.mafia ? '' : ' mob-off'), '🎩', 'Mafia Team', cfg.mafia ? 'Against the village and the wolves' : 'Switched off');
      const sw = el('button', 'gs-switch' + (cfg.mafia ? ' on' : ''));
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(!!cfg.mafia));
      sw.setAttribute('aria-label', 'Mafia in the game');
      sw.onclick = () => set({ mafia: !cfg.mafia });
      mob.grid.parentElement.querySelector('.gs-team-head').append(sw);
      if (cfg.mafia) {
        stepper(mob, 'mafioso', 'Mafioso', 'mafioso');
        stepper(mob, 'godfather', 'Godfather', 'godfather', 1);
        stepper(mob, 'mossad', 'Mossad', 'mossad');
        stepper(mob, 'bagman', 'Banker', 'bagman');
        stepper(mob, 'dajjal', 'Dajjal', 'dajjal');
        if (cfg.crookedcop) tile(mob, 'crookedcop', 'Crooked Cops', cfg.crookedcop, null, null, 'works for the Mafia now');
      }
      mob.done();
    }
  }
  good.done();
  bad.done();
  parts.roles = teams;
  const warn = special > players;
  const sum = el('div', 'gs-sum' + (warn ? ' warn' : ''));
  sum.append(el('span', 'gs-sum-i', warn ? '!' : '✓'), el('b', '', warn ? `${special} special roles, but only ${players} player${players === 1 ? '' : 's'}.` : `${special} special role${special === 1 ? '' : 's'} for ${players} player${players === 1 ? '' : 's'}.`), el('span', '', warn ? 'Remove some roles or add more players to avoid issues.' : 'Everyone else is a civilian.'));

  // --- rules and advanced ---
  const panel = (id, cls, name, sub) => {
    const box = el('div', 'gs-panel ' + cls);
    const h = el('div', 'gs-panel-head');
    const t = el('div', 'gs-team-text');
    t.append(el('b', '', name), el('small', '', sub));
    h.append(el('span', 'gs-panel-ico'), t);
    const grid = el('div', 'gs-rules');
    box.append(h, grid);
    parts[id] = box;
    return { box, grid };
  };
  const rule = (parent, icon, name, note, control) => {
    const r = el('div', 'gs-rule');
    const t = el('div', 'gs-rule-text');
    t.append(el('b', '', name));
    if (note) t.append(el('small', '', note));
    r.append(el('span', 'gs-rule-ico', icon), t, control);
    parent.grid.append(r);
  };
  const segOf = (opts, cur, pick) => {
    const sg = el('div', 'gs-seg');
    for (const [v, t] of opts) {
      const b = el('button', cur === v ? 'on' : '', t);
      b.type = 'button';
      b.onclick = () => pick(v);
      sg.append(b);
    }
    return sg;
  };
  const rules = panel('rules', 'gp-rules', 'Game Rules', 'Core settings that control how the game works.');
  rule(rules, '📊', 'Difficulty', cfg.difficulty === 'hard' ? 'Nothing about roles is shown on death' : cfg.difficulty === 'easy' ? 'Every role is revealed on death' : 'Only a killer\'s death gives itself away', segOf([['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], cfg.difficulty, (v) => set({ difficulty: v })));
  if (!dkMode() && !trialsMode() && !sickoMode()) {
    const sw = el('button', 'gs-switch' + (cfg.interrogate ? ' on' : ''));
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(!!cfg.interrogate));
    sw.setAttribute('aria-label', 'Batman can interrogate');
    sw.onclick = () => set({ interrogate: !cfg.interrogate });
    rule(rules, '🦇', 'Batman can interrogate', 'Only with 4+ wolves', sw);
    const mode = state.modView.detectiveMode;
    rule(rules, '🔍', 'Detective results', mode === 'auto' ? 'Shown at sunrise' : 'You answer by hand', segOf([['auto', 'Automatic'], ['manual', 'Manual']], mode, (m) => socket.emit('detective:mode', m)));
  }
  const adv = panel('advanced', 'gp-adv', 'Advanced', 'Special options for how the game starts.');
  rule(adv, '🎲', 'Handing out roles', randomizeOnStart ? 'Random roles when the game starts' : 'You give each player a role yourself', segOf([[true, 'Random'], [false, 'By hand']], randomizeOnStart, (v) => {
    randomizeOnStart = v;
    renderMainMenu();
  }));

  main.append(teams, sum, rules.box, adv.box);
  const body = el('div', 'gs-body');
  body.append(nav, main);
  page.append(head, body);
}

function renderPanel() {
  renderPhaseDisplay();
  renderActionCard();
  renderActionNav();
  renderNightCard();

  // Moderator tools
  $('modTools').classList.toggle('hidden', !amMod());
  $('inGameTools').classList.toggle('hidden', state.gameState !== 'running');
  renderEndGame();
  const open = !!state.trial?.open;
  $('dayBtn').classList.toggle('on', state.phase === 'day');
  $('nightBtn').classList.toggle('on', state.phase === 'night');
  $('trialBtn').disabled = open;
  $('removeBotsBtn').classList.toggle('hidden', !state.users.some((u) => u.bot));

  // Trial card
  const tc = $('trialCard');
  const t = state.trial;
  tc.classList.toggle('hidden', !(t && t.open));
  if (t && t.open) {
    tc.className = 'card trial-card';
    tc.innerHTML = '';
    tc.append(el('div', 'card-title', '⚖️ Trial in progress'));
    const who = el('div', 'who');
    who.append(avatar(t.accused), el('b', '', t.accused));
    tc.append(who);
    const total = Math.max(eligibleCount(), 1);
    const lab = el('div', 'progress-label');
    lab.append(el('span', '', 'Votes in'), el('b', '', `${t.votes.length} / ${eligibleCount()}`));
    const bar = el('div', 'progress');
    const fill = el('i');
    fill.style.width = (100 * t.votes.length) / total + '%';
    bar.append(fill);
    tc.append(lab, bar);
    if (t.votes.length) {
      const v = el('div', 'voters');
      t.votes.forEach((x) => v.append(el('span', 'chip', '✓ ' + x.name)));
      tc.append(v);
    }
    if (canVote()) {
      const mine = myVote();
      const row = el('div', 'vote-row');
      row.append(
        btn('btn-danger', mine ? 'Guilty' : 'Vote guilty', () => socket.emit('trial:vote', 'guilty')),
        btn('btn-success', mine ? 'Innocent' : 'Vote innocent', () => socket.emit('trial:vote', 'innocent'))
      );
      tc.append(row);
      if (mine) tc.append(el('p', 'hint', 'Your vote is in. You can still change it.'));
    }
    if (amMod()) {
      const row = el('div', 'btn-row');
      row.append(btn('btn-primary', 'End voting', () => socket.emit('trial:end')), btn('btn-ghost', 'Cancel trial', () => socket.emit('trial:cancel')));
      tc.append(row);
    }
  }

  // Moderator seat
  const mb = $('modBox');
  mb.innerHTML = '';
  if (!state.moderator) {
    mb.append(el('p', 'hint', 'Nobody is the moderator yet. The moderator runs the game and reads private messages.'));
    mb.append(btn('btn-primary btn-block', '🛡️ Become moderator', () => socket.emit('mod:claim')));
  } else {
    const cur = el('div', 'current');
    const info = el('div');
    info.append(el('div', 'label', state.moderator + (amMod() ? ' (you)' : '')), el('div', 'sub', 'Runs the game'));
    cur.append(avatar(state.moderator), info);
    mb.append(cur);
    if (amMod()) {
      const others = state.users.filter((u) => !u.moderator && !u.bot);
      if (others.length) {
        const row = el('div', 'transfer');
        const sel = el('select');
        for (const u of others) {
          const o = el('option', '', u.name);
          o.value = u.name;
          sel.append(o);
        }
        row.append(sel, btn('btn-soft', 'Hand over', () => socket.emit('mod:transfer', sel.value)));
        mb.append(row);
      }
      mb.append(btn('btn-ghost btn-block', 'Step down', () => socket.emit('mod:stepDown')));
    }
  }

  // Roles setup (moderator only)
  renderRolesCard();

  // Players
  $('playerCount').textContent = state.users.length;
  const pl = $('playerList');
  pl.innerHTML = '';
  const mv = state.modView;
  const sorted = [...state.users].sort((a, b) => b.moderator - a.moderator);
  for (const u of sorted) {
    const isMe = key(u.name) === key(me);
    const li = el('li', isMe ? 'me' : '');
    const a = avatar(u.name, 'sm');
    a.append(el('span', 'dot'));
    const nameBox = el('div', 'pname');
    nameBox.append(el('span', '', u.name));
    let role = null;
    if (mv) role = mv.roles[key(u.name)];
    else if (isMe) role = state.me.role;
    else if (state.me.wolfmates?.some((n) => key(n) === key(u.name))) role = state.me.packRoles?.[key(u.name)] || 'werewolf';
    else if (state.me.family?.some((f) => key(f.name) === key(u.name))) role = state.me.family.find((f) => key(f.name) === key(u.name)).role;
    if (role && ROLE[role]) {
      const rt = roleLabel('role-tag', role, ROLE[role].label);
      rt.style.setProperty('--rc', ROLE[role].color);
      nameBox.append(rt);
    } else if (mv && !u.moderator) nameBox.append(el('span', 'role-tag none', 'no role'));
    li.append(a, nameBox);
    if (isMe) li.append(el('span', 'tag you', 'you'));
    if (u.bot) li.append(el('span', 'tag bot', '🤖 bot'));
    if (u.moderator) li.append(el('span', 'tag mod', 'mod'));
    if (state.mayor && key(state.mayor) === key(u.name)) li.append(el('span', 'tag mayor', '🎩 mayor'));
    const isDead = state.dead?.includes(key(u.name));
    if (isDead) li.append(el('span', 'tag dead', '💀 dead'));
    else if (u.muted) li.append(el('span', 'tag muted', 'muted'));
    if (mv && !u.moderator) {
      const isProt = mv.protected.includes(key(u.name));
      if (isProt) li.append(el('span', 'tag prot', '🛡️ protected'));
      const pb = el('button', 'protect-btn' + (isProt ? ' on' : ''), '🛡️');
      pb.type = 'button';
      pb.title = isProt ? `Remove protection from ${u.name}` : `Mark ${u.name} as protected`;
      pb.onclick = () => socket.emit('protect:toggle', u.name);
      const kb = el('button', 'kick-btn', '✕');
      kb.type = 'button';
      kb.title = `Kick ${u.name}`;
      kb.setAttribute('aria-label', `Kick ${u.name}`);
      kb.onclick = () => confirmKick(u.name);
      const db = el('button', 'kill-btn' + (isDead ? ' on' : ''), isDead ? '✨' : '💀');
      db.type = 'button';
      db.title = isDead ? `Bring ${u.name} back to life` : `Mark ${u.name} as dead`;
      db.onclick = () => confirmDeath(u.name, isDead);
      li.append(pb, db, kb);
    }
    pl.append(li);
  }

  // Vote to wipe: one button with a counter. The button fills up as votes come in.
  const wb = $('wipeBox');
  const n = state.wipe.votes;
  const need = state.wipe.needed;
  const voted = !amMod() && state.me.wiped;
  const sig = JSON.stringify([n, need, voted, amMod()]);
  if (wb.dataset.sig !== sig) {
    wb.dataset.sig = sig;
    wb.innerHTML = '';
    const modNow = amMod() && need === 0;
    const b = el('button', 'wipe-btn' + (voted ? ' voted' : '') + (amMod() && !modNow ? ' passive' : ''));
    b.type = 'button';
    b.style.setProperty('--fill', (100 * n) / Math.max(need, 1) + '%');
    b.title = amMod()
      ? modNow ? 'No players are here, so you can wipe straight away.' : "Wipes all chats, roles and mutes. Players vote; you don't need to."
      : 'Wipes all chats, roles and mutes for a new game. It happens when every player has voted. Tap again to take your vote back.';
    b.append(el('span', 'wipe-label', modNow ? '🧹 Wipe now' : voted ? '✓ Voted to wipe' : '🧹 Vote to wipe'));
    if (!modNow) b.append(el('span', 'wipe-count', `${n}/${need}`));
    if (!amMod() || modNow) b.onclick = () => socket.emit('wipe:vote');
    else b.disabled = true;
    wb.append(b);
  }
}

// ---------- Messages ----------
// The moderator can clear a player's chat from their own screen (phones): older messages are hidden
// on this device only, new ones still show. "Show all" brings them back.
let modCleared = (() => {
  try {
    return JSON.parse(localStorage.getItem('modCleared') || '{}');
  } catch {
    return {};
  }
})();
function saveModCleared() {
  try {
    localStorage.setItem('modCleared', JSON.stringify(modCleared));
  } catch {}
}
function toggleModClear() {
  const k = selectedThread;
  if (!k) return;
  if (modCleared[k]) delete modCleared[k];
  else {
    const all = currentMessages(true);
    if (!all.length) return;
    modCleared[k] = Math.max(...all.map((m) => m.ts || 0));
  }
  saveModCleared();
  $('phoneThreads').dataset.sig = '';
  renderAll();
}
function currentMessages(all = false) {
  if (channel === 'lobby') return lobbyMsgs;
  // Players: the moderator chat and the AI helper's answers, in time order.
  if (channel === 'mod') {
    const [chat, ai, asker] = amMod() ? [modThreads[selectedThread] || [], aiThreads[selectedThread] || [], displayName(selectedThread || '')] : [myThread, aiMsgs, me];
    const list = [...chat, ...ai.map((m) => aiView(m, asker))].sort((a, b) => a.ts - b.ts);
    const cut = amMod() && !all && modCleared[selectedThread];
    return cut ? list.filter((m) => (m.ts || 0) > cut) : list;
  }
  if (channel === 'wolf') return wolfMsgs || [];
  return [];
}

function emptyState(icon, title, text) {
  const d = el('div', 'empty-state');
  d.append(el('div', 'big', icon), el('b', '', title), el('div', '', text));
  return d;
}

function renderMessages() {
  const box = $('messages');
  box.style.scrollBehavior = 'auto';
  box.innerHTML = '';
  lastRendered = null;
  const list = currentMessages();
  if (list.length === 0) {
    if (channel === 'mod') {
      if (amMod()) {
        box.append(
          selectedThread
            ? modCleared[selectedThread]
              ? emptyState('🧹', 'Chat cleared', `Only new messages with ${displayName(selectedThread)} show here. Tap Show all to see the old ones.`)
              : emptyState('💬', `No messages with ${displayName(selectedThread)} yet`, 'Send a private message or give them a role above.')
            : emptyState('🛡️', 'Your inbox is empty', 'Players who join will show up here.')
        );
      } else box.append(emptyState('🤫', 'Just you and the moderator', 'Nobody else can see what you write here. Switch on 🤖 AI to ask the AI helper about the rules or your role.'));
    } else if (channel === 'lobby') box.append(emptyState('👋', 'The lobby is quiet', dkMode() ? 'Say hello to Gotham!' : 'Say hello to the village!'));
    else if (dkMode()) box.append(emptyState('🎡', 'Amusement Mile is quiet', "The rides are rusting and the lights are dead, but at night Gotham's villains gather here to plan their next move."));
    else box.append(emptyState('🐺', 'The den is quiet', 'At night, the werewolves can plan their target here before telling the moderator.'));
    return;
  }
  for (const m of list) appendMessage(m, false);
  renderSeen();
  markSeen();
  box.scrollTop = box.scrollHeight;
  requestAnimationFrame(() => (box.style.scrollBehavior = ''));
}

function appendMessage(m, live = true) {
  const box = $('messages');
  const empty = box.querySelector('.empty-state');
  if (empty) empty.remove();
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
  let node;
  if (m.clue) {
    // The note itself is pinned top right; the chat just says it was found.
    const c = m.clue;
    node = el('div', 'msg-system clue-note', c.kind === 'interrogate' ? `🔦 Batman exposed ${c.about} as a villain — pinned top right` : c.kind === 'card' ? `🃏 A calling card was found with ${c.about} — pinned top right` : `📜 ${c.about}'s manifesto was revealed — pinned top right`);
    node.onclick = () => showClue(c, false);
    lastRendered = null;
  } else if (m.system) {
    node = el('div', 'msg-system', m.text);
    lastRendered = null;
  } else {
    const mine = key(m.from) === key(me);
    const cont = lastRendered && key(lastRendered.from) === key(m.from) && m.ts - lastRendered.ts < 3 * 60 * 1000 && !m.role;
    node = el('div', 'msg-row' + (mine ? ' me' : '') + (cont ? ' cont' : ''));
    node.append(avatar(m.from, 'sm'));
    const body = el('div', 'msg-body');
    if (!cont) {
      const meta = el('div', 'msg-meta');
      meta.append(el('span', 'author' + (m.moderator ? ' mod' : ''), mine ? 'You' : m.from + (m.moderator ? ' · moderator' : '')));
      meta.append(el('span', '', timeOf(m.ts)));
      body.append(meta);
    }
    const bubble = el('div', 'bubble' + (m.moderator && !mine ? ' modb' : ''));
    if (m.role) {
      const r = el('div', 'role-msg');
      const art = el('div', 'art');
      art.innerHTML = ART[m.role];
      const info = ROLE[m.role] || { icon: '', label: m.role };
      r.append(art, el('div', '', `Secret role: ${info.label}`));
      bubble.append(r);
    } else if (m.action) {
      const r = el('div', 'role-msg action-msg');
      const art = el('div', 'art');
      const role = m.action.kind === 'kill' ? (knownRole(m.from) || 'werewolf') : { poison: 'ivy', heal: 'doctor', stalk: knownRole(m.from) || 'stalker', possess: 'demon', visit: 'prostitute', vigil: 'vigilante', interrogate: 'batman' }[m.action.kind] || 'detective';
      art.innerHTML = ART[role] || '';
      const txt = el('div');
      const status = m.action.locked ? ' · 🔒 locked in' : m.action.changes ? ` · changed ${m.action.changes}×` : '';
      txt.append(el('div', 'check-kicker', `🌙 Night action · ${ACTION_TEXT[m.action.kind].noun}${status}`));
      if (m.action.locked) bubble.classList.add('locked');
      const line = el('div', 'check-line');
      if (m.action.target) line.append(el('b', '', m.from), document.createTextNode(` chose to ${ACTION_TEXT[m.action.kind].verb} `), el('b', 'action-target ' + m.action.kind, m.action.target));
      else if (m.action.skip) line.append(el('b', '', m.from), document.createTextNode(' chose to kill '), el('b', 'action-target kill', 'nobody'), document.createTextNode(' tonight'));
      else line.append(el('b', '', m.from), document.createTextNode(m.action.locked ? ' chose nobody' : ' has not chosen yet'));
      txt.append(line);
      r.append(art, txt);
      bubble.append(r);
      bubble.classList.add('check-bubble');
    } else if (m.check) {
      const wolf = m.check.result === 'wolf';
      const r = el('div', 'role-msg check-msg');
      const art = el('div', 'art');
      art.innerHTML = ART[wolf ? 'werewolf' : 'civilian'];
      const txt = el('div');
      txt.append(el('div', 'check-kicker', '🪪 Investigation result'));
      const line = el('div', 'check-line');
      const lbl = m.check.label || (wolf ? 'Wolf' : 'Civilian');
      line.append(el('b', '', m.check.target), document.createTextNode(' is '), el('b', 'check-verdict ' + (wolf ? 'wolf' : 'civ'), lbl === 'Killer' ? 'the Killer' : lbl === 'Mafia' ? 'in the Mafia' : /^the /i.test(lbl) ? lbl : (/^[aeiou]/i.test(lbl) ? 'an ' : 'a ') + lbl));
      txt.append(line);
      r.append(art, txt);
      bubble.append(r);
      bubble.classList.add('check-bubble');
    } else if (m.ai) {
      bubble.classList.add('ai-bubble');
      if (m.ai.role === 'user') bubble.classList.add('ai-question');
      if (m.ai.error) bubble.classList.add('ai-error');
      if (m.ai.fixed) bubble.classList.add('ai-fixed');
      if (m.ai.pending && !m.text) {
        bubble.classList.add('ai-wait');
        bubble.append(el('span', 'ai-dots', ''), el('span', '', m.ai.pending === 'waiting' ? 'Waiting in line…' : 'Thinking…'));
      } else bubble.textContent = m.text;
    } else bubble.textContent = m.text;
    bubble.title = timeOf(m.ts);
    body.append(bubble);
    node.append(body);
    lastRendered = { from: m.from, ts: m.ts };
  }
  if (m.id != null) node.dataset.mid = m.id;
  if (!live) node.style.animation = 'none';
  box.append(node);
  if (live) {
    renderSeen();
    markSeen();
  }
  if (live && (nearBottom || key(m.from || '') === key(me))) box.scrollTop = box.scrollHeight;
}

$('randomizeBtn').onclick = () => {
  const assigned = Object.keys(state.modView?.roles || {}).length;
  if (!assigned) return socket.emit('roles:randomize');
  openModal((card) => {
    const art = el('div', 'art');
    art.innerHTML = '<div style="font-size:4rem;line-height:140px">🎲</div>';
    card.append(art);
    card.append(el('h2', '', 'Hand out new roles?'));
    card.append(el('p', '', 'Every player gets a new random role, and protections are cleared.'));
    const actions = el('div', 'actions');
    actions.append(
      btn('btn-ghost', 'Cancel', closeModal),
      btn('btn-primary', '🎲 Shuffle roles', () => {
        socket.emit('roles:randomize');
        closeModal();
      })
    );
    card.append(actions);
  });
};

// ---------- Role-themed screen effects ----------
// Each player sees a background that matches their own secret role. The moderator sees the plain look.
let fxRole = undefined;
function rnd(a, b) {
  return a + Math.random() * (b - a);
}
// The new family roles borrow the closest existing screen theme.
const THEME_FOR = { officer: 'detective', mother: 'civilian', father: 'civilian', son: 'civilian' };
// Role filters (the themed look of your screen): you can switch them off for yourself,
// and the moderator can switch them off for everyone.
let myFilters = true;
try {
  myFilters = localStorage.getItem('roleFilters') !== 'off';
} catch {}
const filtersOn = () => myFilters && state?.display?.filters !== false;
function renderRoleFx() {
  // The Trials has its own dark look: no role colours or decorations on top of it.
  let raw = !state || amMod() || trialsMode() || relicsLook() ? null : state.me.role || null;
  // Killers (wolves, Serial Killer, the Joker and the Dark Knight villains) get red outlines, filters or not.
  document.body.classList.toggle('team-bad', !!raw && ['werewolf', 'serialkiller', 'joker', 'demon', 'crookedcop', 'stalker', 'watcher', 'watcher2', 'alien', 'alienspawn', ...DK_VILLAINS].includes(raw));
  document.body.classList.toggle('team-sk', raw === 'serialkiller');
  document.body.classList.toggle('role-pink', raw === 'prostitute');
  document.body.classList.toggle('filters-off', !filtersOn());
  // The Dark Knight: all of Gotham gets the Batman look; the villains get The Joker's.
  if (state && dkMode()) raw = DK_VILLAINS.includes(raw) ? 'joker' : 'batman';
  else if (famSkinOff && raw === 'joker') raw = 'serialkiller';
  else if (famSkinOff && raw === 'batman') raw = 'vigilante';
  if (!filtersOn()) raw = null;
  const role = THEME_FOR[raw] || raw;
  if (role === fxRole) return;
  fxRole = role;
  const fx = $('roleFx');
  const back = $('roleFxBack');
  back.innerHTML = '';
  $('chatFx').innerHTML = '';
  $('chatFx').className = 'chat-fx';
  document.body.className = document.body.className.replace(/\bfx-role-\S+/g, '').trim();
  fx.innerHTML = '';
  if (!role) return;
  document.body.classList.add('fx-role-' + role);
  // Edge decorations go in front; everything else goes behind the chat so it never covers text.
  const add = (cls, style = '', html = '', layer = fx) => {
    const d = el('div', cls);
    if (style) d.style.cssText = style;
    if (html) d.innerHTML = html;
    layer.append(d);
    return d;
  };
  const addBack = (cls, style, html) => add(cls, style, html, back);
  // Over the chat's background video, below the messages.
  const chatFx = $('chatFx');
  chatFx.innerHTML = '';
  chatFx.className = 'chat-fx ' + role;
  const addChat = (cls, style, html) => add(cls, style, html, chatFx);
  if (role === 'werewolf') {
    add('fx-vignette');
    add('fx-edge fx-top fangs');
    add('fx-edge fx-bottom fangs');
    for (let i = 0; i < 10; i++) {
      const left = rnd(1, 99).toFixed(1);
      const s = `left:${left}%;--w:${rnd(6, 14).toFixed(0)}px;--h:${rnd(24, 90).toFixed(0)}px;--d:${rnd(0, 6).toFixed(2)}s;--t:${rnd(5, 9).toFixed(1)}s`;
      add('drip', s);
      add('drop', s);
    }
  } else if (role === 'serialkiller') {
    add('fx-vignette');
    add('fx-edge fx-top blood-bar');
    add('fx-edge fx-bottom blood-bar');
    const spots = [
      'top:8%;left:calc(var(--left-w) - 70px);transform:rotate(10deg)',
      'top:38%;right:calc(var(--right-w) - 40px);transform:rotate(120deg) scale(0.8)',
      'bottom:10%;left:calc(var(--left-w) + 80px);transform:rotate(200deg) scale(0.7)',
      'bottom:14%;right:calc(var(--right-w) + 40px);transform:rotate(280deg) scale(1.1)',
    ];
    for (const c of spots) addBack('splat', c, ART_FX.splat);
    addBack('slashes', 'top:14%;right:calc(var(--right-w) + 30px)', ART_FX.slashes);
    addBack('slashes', 'bottom:30%;left:calc(var(--left-w) + 20px);transform:rotate(180deg) scale(0.8)', ART_FX.slashes);
    for (let i = 0; i < 6; i++) {
      const s = `left:${rnd(2, 98).toFixed(1)}%;--w:${rnd(5, 10).toFixed(0)}px;--h:${rnd(20, 70).toFixed(0)}px;--d:${rnd(0, 8).toFixed(2)}s;--t:${rnd(7, 11).toFixed(1)}s`;
      add('drip', s);
      add('drop', s);
    }
  } else if (role === 'doctor') {
    add('fx-glow');
    add('fx-edge fx-top crosses');
    add('fx-edge fx-bottom ecg', '', '<div class="ecg-line"></div>');
    for (let i = 0; i < 10; i++) {
      addBack('plus', `left:${rnd(2, 98).toFixed(1)}%;font-size:${rnd(14, 40).toFixed(0)}px;--d:${rnd(0, 14).toFixed(2)}s;--t:${rnd(10, 18).toFixed(1)}s`, '+');
    }
  } else if (role === 'detective') {
    add('fx-sirenglow');
    add('fx-edge fx-top sirens', '', '<div class="siren red"></div><div class="siren blue"></div>');
    add('fx-edge fx-bottom tape', '', `<div class="tape-text">${'POLICE LINE · DO NOT CROSS · '.repeat(16)}</div>`);
  } else if (role === 'batman') {
    // Dark Gotham: a bat signal in the sky, bats flying past, a gothic skyline.
    // A film filter over the scene: cold, dark colors, rain, searchlights and distant lightning.
    addChat('fx-grade');
    addChat('fx-lightning');
    addChat('fx-searchlight', 'left:18%;--a:-24deg;--b:14deg;--t:13s');
    addChat('fx-searchlight', 'left:74%;--a:20deg;--b:-18deg;--t:17s');
    addChat('fx-rain');
    addChat('fx-rain far');
    addChat('fx-vignette');
    add('fx-edge fx-top gotham-top');
    add('fx-edge fx-bottom gotham');
    addChat('bat-signal', '', ART_FX.batSignal);
    for (let i = 0; i < 9; i++) {
      addChat('fx-bat', `top:${rnd(6, 70).toFixed(1)}%;--s:${rnd(0.5, 1.3).toFixed(2)};--d:-${rnd(0, 20).toFixed(1)}s;--t:${rnd(9, 18).toFixed(1)}s;--dir:${Math.random() < 0.5 ? 1 : -1}`, ART_FX.bat);
    }
  } else if (role === 'vigilante') {
    // Dark and violent: a drifting scope, bullet holes, slashes of red.
    add('fx-vignette');
    add('fx-edge fx-top vig-bar');
    add('fx-edge fx-bottom vig-bar');
    addChat('scope', '', ART_FX.scope);
    for (let i = 0; i < 7; i++) {
      addChat('bullet-hole', `top:${rnd(8, 88).toFixed(1)}%;left:${rnd(3, 95).toFixed(1)}%;--s:${rnd(0.6, 1.3).toFixed(2)};--r:${rnd(0, 360).toFixed(0)}deg`, ART_FX.bulletHole);
    }
    addChat('slashes', 'top:18%;right:4%', ART_FX.slashes);
    addChat('slashes', 'bottom:20%;left:3%;transform:rotate(180deg) scale(0.8)', ART_FX.slashes);
  } else if (role === 'joker') {
    // A film filter over the scene: purple-and-green colors, neon laughter, falling cards, a flickering glow.
    addChat('fx-grade');
    addChat('fx-tint');
    addChat('fx-halftone');
    addChat('fx-spot', 'left:10%;--t:11s');
    addChat('fx-spot green', 'right:8%;--t:15s');
    addChat('fx-vignette');
    add('fx-edge fx-top joker-stripes');
    add('fx-edge fx-bottom joker-stripes');
    const colors = ['#a3e635', '#e879f9', '#4ade80', '#c084fc'];
    const n = isPhone() ? 6 : 9;
    for (let i = 0; i < n; i++) {
      const word = ['HA HA', 'HA', 'HAHAHA', 'HA!', 'HEE HEE'][i % 5];
      addChat('haha', `top:${rnd(6, 86).toFixed(1)}%;left:${rnd(2, 84).toFixed(1)}%;--c:${colors[i % colors.length]};font-size:${(isPhone() ? rnd(14, 24) : rnd(20, 46)).toFixed(0)}px;--r:${rnd(-22, 22).toFixed(0)}deg;--d:-${rnd(0, 6).toFixed(1)}s;--t:${rnd(3.5, 6.5).toFixed(1)}s`, word);
    }
    // Playing cards tumbling down.
    for (let i = 0; i < (isPhone() ? 5 : 9); i++) {
      const suit = '♠♥♦♣'[i % 4];
      addChat('fx-card' + (i % 2 ? ' red' : ''), `left:${rnd(2, 96).toFixed(1)}%;--s:${rnd(0.6, 1.15).toFixed(2)};--r:${rnd(-40, 40).toFixed(0)}deg;--d:-${rnd(0, 16).toFixed(1)}s;--t:${rnd(11, 19).toFixed(1)}s`, `<span>${i % 3 === 0 ? 'J' : i % 3 === 1 ? 'A' : 'K'}</span><b>${suit}</b>`);
    }
  } else if (role === 'civilian') {
    add('fx-edge fx-bottom village');
    for (let i = 0; i < 5; i++) {
      addBack('cloud', `top:${rnd(2, 22).toFixed(1)}%;--s:${rnd(0.6, 1.4).toFixed(2)};--d:-${rnd(0, 60).toFixed(1)}s;--t:${rnd(50, 90).toFixed(0)}s`);
    }
    for (let i = 0; i < 12; i++) {
      addBack('firefly', `left:${rnd(2, 98).toFixed(1)}%;top:${rnd(40, 92).toFixed(1)}%;--d:-${rnd(0, 6).toFixed(1)}s;--t:${rnd(4, 8).toFixed(1)}s`);
    }
  }
}

const ART_FX = {
  bat: `<svg viewBox="0 0 40 16" xmlns="http://www.w3.org/2000/svg"><path d="M20 6 C16 0 10 2 0 4 C6 6 8 10 10 14 C13 10 17 10 20 12 C23 10 27 10 30 14 C32 10 34 6 40 4 C30 2 24 0 20 6Z" fill="#05060c"/></svg>`,
  batSignal: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="bsg" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fde68a" stop-opacity="0.95"/><stop offset="70%" stop-color="#facc15" stop-opacity="0.55"/><stop offset="100%" stop-color="#facc15" stop-opacity="0"/></radialGradient></defs><ellipse cx="100" cy="100" rx="92" ry="70" fill="url(#bsg)"/><path transform="translate(40 72) scale(3)" d="M20 6 C16 0 10 2 0 4 C6 6 8 10 10 14 C13 10 17 10 20 12 C23 10 27 10 30 14 C32 10 34 6 40 4 C30 2 24 0 20 6Z" fill="#0b0d1a"/></svg>`,
  scope: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><g fill="none" stroke="#ef4444" stroke-width="3"><circle cx="100" cy="100" r="80"/><circle cx="100" cy="100" r="40" stroke-width="2"/><path d="M100 4 V70 M100 130 V196 M4 100 H70 M130 100 H196"/></g><circle cx="100" cy="100" r="4" fill="#ef4444"/></svg>`,
  bulletHole: `<svg viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg"><g stroke="#d4d4d8" stroke-width="1.5" opacity="0.8"><path d="M30 30 L8 14 M30 30 L52 10 M30 30 L56 38 M30 30 L36 58 M30 30 L6 44 M30 30 L22 4"/></g><circle cx="30" cy="30" r="9" fill="#0a0a0a" stroke="#52525b" stroke-width="2"/><circle cx="30" cy="30" r="4" fill="#000"/></svg>`,
  splat: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><g fill="#8a0b12">
<path d="M100 40 C120 42 125 70 145 65 C165 60 170 85 150 98 C135 108 160 125 140 140 C122 152 110 132 96 150 C82 168 62 150 70 132 C76 118 48 120 50 100 C52 80 72 86 76 70 C80 52 84 38 100 40Z"/>
<circle cx="170" cy="40" r="9"/><circle cx="35" cy="60" r="7"/><circle cx="160" cy="165" r="11"/><circle cx="40" cy="170" r="6"/><circle cx="185" cy="110" r="5"/><circle cx="20" cy="115" r="4"/><circle cx="120" cy="185" r="5"/>
<path d="M145 65 L190 20 L150 75Z"/><path d="M70 132 L18 185 L80 140Z"/></g></svg>`,
  slashes: `<svg viewBox="0 0 160 200" xmlns="http://www.w3.org/2000/svg"><g fill="#9b111e">
<path d="M20 10 L34 8 L120 190 L112 194Z"/><path d="M55 4 L68 4 L148 180 L140 186Z"/><path d="M0 50 L10 46 L80 196 L74 198Z"/></g></svg>`,
};

// ---------- Phase timer (counts up from the start of the current day or night) ----------
let clockOffset = 0;
function formatElapsed(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  const two = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
}
function tickPhaseTimer() {
  if (!state) return;
  // Before a game starts, the timer waits.
  // Day counter: the night belongs to the day before it (Day 1, Night 1, Day 2, …).
  const running = state.gameState === 'running';
  const day = running ? (state.nightNumber || 0) + (state.phase === 'night' ? 0 : 1) : 0;
  $('dayCount').classList.toggle('hidden', !running);
  if (running && $('dayCount').textContent !== `Day ${day}`) $('dayCount').textContent = `Day ${day}`;
  if (state.gameState !== 'running') {
    $('phaseTimerLabel').textContent = '⏳';
    if ($('phaseTimerTime').textContent !== 'Waiting') $('phaseTimerTime').textContent = 'Waiting';
    $('phaseTimer').classList.remove('night');
    return;
  }
  const night = state.phase === 'night';
  $('phaseTimerLabel').textContent = night ? '🌙 Night' : '☀️ Day';
  const text = formatElapsed(Date.now() + clockOffset - state.phaseStartedAt);
  if ($('phaseTimerTime').textContent !== text) $('phaseTimerTime').textContent = text;
  $('phaseTimer').classList.toggle('night', night);
}
setInterval(tickPhaseTimer, 250);

// ---------- Kick (moderator) ----------
function confirmKick(name) {
  openModal((card) => {
    const art = el('div', 'art');
    art.innerHTML = '<div style="font-size:4rem;line-height:140px">👢</div>';
    card.append(art);
    card.append(el('h2', '', `Kick ${name}?`));
    card.append(el('p', '', 'They are removed from the game and their role is cleared. They can join again with a name.'));
    const actions = el('div', 'actions');
    actions.append(
      btn('btn-ghost', 'Cancel', closeModal),
      btn('btn-danger', `Kick ${name}`, () => {
        socket.emit('mod:kick', name);
        closeModal();
      })
    );
    card.append(actions);
  });
}

// ---------- Night actions ----------
// Show a pick at once, before the server answers (the next update from the server redraws it properly).
function instantPick(list, b, wasOn, kind) {
  for (const x of list.querySelectorAll('.on')) x.classList.remove('on', kind);
  if (!wasOn) b.classList.add('on', kind);
}
const ACTION_TEXT = {
  hit: { verb: 'kill', noun: 'Kill', title: 'Choose the Mafia\'s victim', btn: 'btn-danger' },
  kill: { verb: 'kill', noun: 'Kill', title: 'Choose your victim', btn: 'btn-danger' },
  possess: { verb: 'possess', noun: 'Possess', title: 'Choose who to possess', btn: 'btn-danger' },
  stalk: { verb: 'follow', noun: 'Follow', title: 'Choose who to follow', btn: 'btn-primary' },
  visit: { verb: 'spend the night with', noun: 'Night visit', title: 'Where do you spend the night?', btn: 'btn-primary' },
  poison: { verb: 'poison', noun: 'Poison', title: 'Choose who to poison', btn: 'btn-success' },
  heal: { verb: 'heal', noun: 'Heal', title: 'Choose who to protect', btn: 'btn-success' },
  investigate: { verb: 'investigate', noun: 'Investigate', title: 'Choose who to investigate', btn: 'btn-primary' },
  vigil: { verb: 'kill', noun: 'Vigilante', title: 'Choose who to kill', btn: 'btn-danger' },
  interrogate: { verb: 'interrogate', noun: 'Interrogate', title: 'Interrogate someone (optional)', btn: 'btn-primary' },
};

// The player's own panel: pick a target at night.
function renderActionCard() {
  const card = $('actionCard');
  const a = !amMod() && state.me.action;
  card.classList.toggle('hidden', !a);
  if (!a) return;
  if (a.kind === 'arrest') return renderArrestCard(card, a);
  if (state.me.arrestedTonight && state.phase === 'night') {
    card.className = 'card action-card';
    card.dataset.sig = 'arrested';
    card.innerHTML = '';
    card.append(el('div', 'card-title', '🚔 Arrested'), el('p', 'hint', 'You were arrested today, so you cannot use your ability tonight.'));
    return;
  }
  const t = ACTION_TEXT[a.kind];
  const night = state.phase === 'night';
  const sig = JSON.stringify([a, night, amMuted()]);
  if (card.dataset.sig === sig) return; // nothing changed; keep it still
  card.dataset.sig = sig;
  card.className = 'card action-card ' + a.kind;
  card.innerHTML = '';
  const title = el('div', 'card-title');
  title.append(roleIcon(state.me.role), document.createTextNode(' Your night action'));
  card.append(title);
  if (amMuted()) {
    card.append(el('p', 'hint', 'You are muted and cannot act.'));
    return;
  }
  if (!night) {
    card.append(el('p', 'hint', a.target ? `Last night you chose to ${t.verb} ${a.target}.` : `At night you choose someone to ${t.verb}. The moderator is told who.`));
    return;
  }
  card.append(el('div', 'action-title', t.title));
  card.append(el('p', 'hint', a.skip ? 'You chose to kill nobody tonight. You can change it until morning.' : a.target ? `You chose ${a.target}. You can change it until morning.` : 'Only the moderator sees your choice.'));
  const list = el('div', 'target-list');
  for (const name of a.targets) {
    const b = el('button', 'target-btn' + (a.target === name ? ' on ' + a.kind : ''));
    b.type = 'button';
    b.append(avatar(name, 'sm'), el('span', 'tname', name + (key(name) === key(me) ? ' (you)' : '')));
    if (a.target === name) b.append(el('span', 'tag picked', '✓ ' + t.verb));
    b.onclick = () => {
      instantPick(list, b, a.target === name, a.kind);
      socket.emit('night:choose', a.target === name ? null : name);
    };
    list.append(b);
  }
  // Detective: players already investigated are shown but can't be picked again.
  for (const x of a.investigated || []) {
    const b = el('button', 'target-btn done');
    b.type = 'button';
    b.disabled = true;
    b.title = `You already investigated ${x.name}`;
    b.append(avatar(x.name, 'sm'), el('span', 'tname', x.name));
    const tone = x.label === 'Civilian' ? 'good' : x.label ? 'bad' : '';
    b.append(el('span', 'tag done-tag ' + tone, x.label ? `Already investigated: ${x.label}` : 'Already investigated (waiting)'));
    list.append(b);
  }
  if (!a.targets.length) list.append(el('p', 'hint', a.investigated?.length ? 'You have investigated everyone you can.' : 'There is nobody to choose.'));
  // The killer can also decide not to kill anyone tonight.
  if (a.kind === 'kill' || a.kind === 'vigil' || a.kind === 'hit') {
    const nb = el('button', 'target-btn nobody' + (a.skip ? ' on kill' : ''));
    nb.type = 'button';
    nb.append(el('span', 'nobody-icon', '🚫'), el('span', 'tname', 'Kill nobody tonight'));
    if (a.skip) nb.append(el('span', 'tag picked', '✓ chosen'));
    nb.onclick = () => {
      instantPick(list, nb, a.skip, 'kill');
      socket.emit('night:choose', a.skip ? null : '__nobody__');
    };
    list.append(nb);
  }
  card.append(list);
  if (a.pack?.length) {
    const pack = el('div', 'pack');
    pack.append(el('div', 'pack-title', a.kind === 'hit' ? (a.boss ? 'The Mafia — your choice is final' : a.pack.some((p) => p.boss) ? 'The Mafia — the Godfather has the final word' : 'The Mafia — everyone must pick the same player') : 'Your pack — everyone must pick the same player'));
    pack.append(el('div', 'pack-status ' + (a.agreed || a.agreedNobody ? 'ok' : 'no'), a.agreed ? `✓ The pack agrees on ${a.agreed}` : a.agreedNobody ? '✓ The pack agrees to kill nobody tonight' : '✗ Not agreed yet: nobody dies unless you all pick the same player'));
    for (const p of a.pack) pack.append(el('div', 'pack-row', `${p.name} → ${p.skip ? 'nobody' : p.target || 'not chosen yet'}`));
    card.append(pack);
  }
}

// The moderator's summary of tonight's choices.
function renderNightCard() {
  const card = $('nightCard');
  let list = amMod() && state.gameState === 'running' ? state.modView?.nightActions || [] : [];
  // By day, only show it if something actually happened last night.
  if (state.phase !== 'night' && !list.some((a) => a.target || a.skip)) list = [];
  card.classList.toggle('hidden', !list.length);
  if (!list.length) return;
  card.innerHTML = '';
  const night = state.phase === 'night';
  card.append(el('div', 'card-title', night ? '🌙 Tonight\'s choices' : '🌙 Last night\'s choices'));
  if (night && state.modView?.outcome) card.append(el('div', 'outcome', `At sunrise: ${state.modView.outcome}`));
  const order = { kill: 0, stalk: 1, possess: 1, visit: 1, poison: 1, heal: 1, investigate: 2, vigil: 3, interrogate: 4 };
  for (const a of [...list].sort((x, y) => order[x.kind] - order[y.kind])) {
    const row = el('div', 'night-row' + (a.target || a.skip ? '' : ' waiting'));
    row.append(avatar(a.actor, 'sm'));
    const txt = el('div', 'night-text');
    txt.append(el('b', '', a.actor));
    txt.append(document.createTextNode(a.muted ? ' · muted' : a.skip ? ' → kills nobody tonight' : a.target ? ` → ${ACTION_TEXT[a.kind].verb} ` : ` · ${night ? 'choosing…' : 'chose nobody'}`));
    if (a.target && !a.muted) txt.append(el('b', 'action-target ' + a.kind, a.target));
    row.append(txt);
    card.append(row);
  }
}

// ---------- Calling cards, manifestos and clues ----------
$('cardNav').onclick = () => openNoteEditor('card');
$('manifestoNav').onclick = () => openNoteEditor('manifesto');
$('disguiseNav').onclick = () => openDisguisePicker();
$('mayorNav').onclick = () => openMayorBox();
$('cupidNav').onclick = () => openCupidBox();
$('forgeNav').onclick = () => openForgeBox();
$('alienNav').onclick = () => openAlienBox();
$('bagNav').onclick = () => openBagBox();
$('coverNav').onclick = () => openCoverBox();
// The Banker (internal name: bagman): tick up to three players to collect from tonight.
function openBagBox() {
  if (!state.me.bag) return;
  closeDrawers();
  openLive(buildBagBox);
}
function buildBagBox(card) {
  const b = state.me.bag;
  if (!b) return closeModal();
  card.innerHTML = '';
  card.classList.add('desk-box', 'alien-box');
  card.append(el('h2', '', '💰 Collect'));
  card.append(el('p', 'hint', 'Pick up to three players. You take 10 coins from each, or 100 from anyone holding more than 1000. They are not told.'));
  const list = el('div', 'db-list');
  for (const n of b.options) {
    const on = b.targets.includes(n);
    const row = el('button', 'db-row' + (on ? ' on' : ''));
    row.type = 'button';
    row.append(avatar(n, 'sm'), el('span', 'db-name', n), el('span', 'db-state', on ? '💰 tonight' : ''));
    row.onclick = () => {
      if (!on && b.targets.length >= 3) return toast('Three players at most. Untick one first.');
      socket.emit('bagman:pick', on ? b.targets.filter((x) => x !== n) : [...b.targets, n]);
    };
    list.append(row);
  }
  if (!b.options.length) list.append(el('p', 'hint', 'There is nobody to collect from.'));
  card.append(list);
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', 'Done', closeModal));
  card.append(actions);
}
// Mossad (Easy): cover up tonight's Mafia kill.
// The Sicko's tasks: judge the one handed out this morning, and (at night) write the next one.
function openTaskBox() {
  const st = state.me.sickoTask;
  if (!st) return;
  closeDrawers();
  openModal((card) => {
    card.classList.add('desk-box', 'blackmail-box', 'task-box');
    card.append(el('h2', '', '🌀 Tasks'));
    card.append(el('p', 'hint', 'Each night, give one player a task. They get it in the morning and have the day to do it. If you decide they failed, they die at the end of the next night.'));
    if (st.open) {
      const o = st.open;
      const box = el('div', 'task-open');
      box.append(el('div', 'task-kicker', `${o.to}'s task`), el('div', 'task-text', `"${o.text}"`));
      const row = el('div', 'task-verdict');
      const pick = (v, label, cls) => {
        const b = btn(cls + (o.verdict === v ? ' on' : ''), label, () => {
          socket.emit('task:judge', o.verdict === v ? null : v);
          closeModal();
        });
        row.append(b);
      };
      pick('pass', 'They did it', 'btn-ghost');
      pick('fail', 'They failed · dies', 'btn-danger');
      box.append(row, el('p', 'hint', o.verdict === 'fail' ? `${o.to} dies at the end of the night. Tap again to take it back.` : o.verdict === 'pass' ? `${o.to} lives. Tap again to take it back.` : 'No verdict means they live.'));
      card.append(box);
    }
    if (!st.night) {
      card.append(el('p', '', state.phase === 'night' ? 'You were arrested today, so you cannot give a task tonight.' : 'You can give the next task tonight.'));
      const a = el('div', 'actions');
      a.append(btn('btn-primary', 'Close', closeModal));
      return card.append(a);
    }
    const sel = el('select', 'bm-to');
    sel.setAttribute('aria-label', 'Who gets the task');
    for (const n of st.targets) {
      const o = el('option', '', n);
      o.value = n;
      sel.append(o);
    }
    const ta = el('textarea', 'bm-text');
    ta.maxLength = st.max;
    ta.rows = 4;
    ta.placeholder = 'For example: vote for Anna today. Or: make the village believe you are the Doctor.';
    if (st.pick) {
      sel.value = st.pick.to;
      ta.value = st.pick.text;
    }
    const count = el('div', 'bm-count', `${ta.value.length} / ${st.max}`);
    ta.oninput = () => (count.textContent = `${ta.value.length} / ${st.max}`);
    card.append(el('label', 'bm-label', "Tonight's task goes to"), sel, el('label', 'bm-label', 'The task'), ta, count);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal), btn('btn-danger', st.pick ? 'Change task' : 'Give task', () => {
      if (!ta.value.trim()) return toast('Write the task first.');
      socket.emit('task:give', { to: sel.value, text: ta.value });
      closeModal();
    }));
    card.append(actions);
  });
}
$('taskNav').onclick = () => openTaskBox();
// The Psychopath's blackmail: an unsigned note for one player.
function openBlackmailBox() {
  const bm = state.me.blackmail;
  if (!bm) return;
  closeDrawers();
  openModal((card) => {
    card.classList.add('desk-box', 'blackmail-box');
    card.append(el('h2', '', '✉️ Blackmail'));
    card.append(el('p', 'hint', 'An unsigned note that only one player gets. It goes straight to their private clues, where they can keep it as evidence. Nobody is told who sent it. One per day and one per night.'));
    if (bm.used) {
      card.append(el('p', '', `You already sent one this ${state.phase}.`));
      const a = el('div', 'actions');
      a.append(btn('btn-primary', 'Close', closeModal));
      return card.append(a);
    }
    const sel = el('select', 'bm-to');
    sel.setAttribute('aria-label', 'Who gets it');
    for (const n of bm.targets) {
      const o = el('option', '', n);
      o.value = n;
      sel.append(o);
    }
    const ta = el('textarea', 'bm-text');
    ta.maxLength = bm.max;
    ta.rows = 4;
    ta.placeholder = 'Write your message…';
    const count = el('div', 'bm-count', `0 / ${bm.max}`);
    ta.oninput = () => (count.textContent = `${ta.value.length} / ${bm.max}`);
    card.append(el('label', 'bm-label', 'To'), sel, el('label', 'bm-label', 'Message'), ta, count);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal), btn('btn-danger', 'Send blackmail', () => {
      if (!ta.value.trim()) return toast('Write something first.');
      socket.emit('blackmail:send', { to: sel.value, text: ta.value });
      closeModal();
    }));
    card.append(actions);
    setTimeout(() => ta.focus(), 50);
  });
}
$('blackmailNav').onclick = () => openBlackmailBox();
function openCoverBox() {
  if (!state.me.cover) return;
  closeDrawers();
  openModal(buildCoverBox);
}
function buildCoverBox(card) {
  const c = state.me.cover;
  if (!c) return closeModal();
  card.innerHTML = '';
  card.classList.add('desk-box', 'alien-box');
  card.append(el('h2', '', '🕶️ Cover up'));
  card.append(el('p', 'hint', `If the Mafia kills someone tonight, nobody is told what the victim was. It is only used up if the kill happens. ${c.left} of 3 left.`));
  const actions = el('div', 'actions');
  actions.append(btn('btn-ghost', 'Close', closeModal), btn(c.armed ? 'btn-danger' : 'btn-primary', c.armed ? 'Do not cover up tonight' : "Cover up tonight's kill", () => {
    socket.emit('mossad:cover', !c.armed);
    closeModal();
  }));
  card.append(actions);
}
$('relicNav').onclick = () => openRelicBox();
// Your items: everything you carry, and a button to give one away.
const RELIC_PICS = ['cross', 'paw', 'book', 'grimoire', 'coffee', 'eye', 'holy1', 'holy2', 'holy3'];
const useRelicItem = (id) => (id === 'coffee' ? openCoffeeBox() : id === 'stone' ? openStoneBox() : id === 'flute' ? openFluteBox() : id === 'forbidden' ? openForbiddenBox() : id === 'book' ? openBookBox() : id === 'grimoire' ? openGrimBox() : openPawBox());
// The paw's picture shows its wishes: one finger curls down for every wish made.
// Coffee: a small "are you sure" box, since drinking it uses it up.
function openCoffeeBox() {
  openModal((card) => {
    card.className = 'modal-card desk-box coffee-box';
    card.innerHTML = '';
    const pic = el('img', 'cf-pic');
    pic.src = 'img/relics/coffee.webp';
    pic.alt = '';
    const row = el('div', 'cf-actions');
    row.append(btn('btn-ghost', 'Not now', closeModal), btn('btn-primary', 'Drink it', () => {
      socket.emit('coffee:use');
      closeModal();
    }));
    card.append(pic, el('h2', '', 'Coffee'), el('p', 'cf-text', 'Drink it to stay awake for one night. In the morning you learn who came to your house, but not why. It does not protect you, and the cup is used up.'), row);
  });
}
// The tarnished stone: the same kind of "are you sure" box. It silences every role ability for one night.
function openStoneBox() {
  openModal((card) => {
    card.className = 'modal-card desk-box coffee-box';
    card.innerHTML = '';
    const night = state.phase === 'night' ? 'tonight' : 'in the coming night';
    const row = el('div', 'cf-actions');
    row.append(btn('btn-ghost', 'Not now', closeModal), btn('btn-primary', 'Lay it down', () => {
      socket.emit('stone:use');
      closeModal();
    }));
    card.append(el('div', 'note-icon', '🪨'), el('h2', '', 'Tarnished stone'), el('p', 'cf-text', `Lay it down and no role ability works ${night}, for anyone, you included: nobody kills, heals, investigates or anything else. Exploring and items still work. Everyone is told a stone was laid, but not by whom. It crumbles when used.`), row);
  });
}
// The forbidden grimoire: one night with a dead player's ability. Reading it uses it up, whatever comes of it.
function openForbiddenBox() {
  openModal((card) => {
    card.className = 'modal-card desk-box coffee-box';
    card.innerHTML = '';
    const night = state.phase === 'night' ? 'tonight' : 'in the coming night';
    const row = el('div', 'cf-actions');
    row.append(btn('btn-ghost', 'Not now', closeModal), btn('btn-primary', 'Read it', () => {
      socket.emit('forbidden:use');
      closeModal();
    }));
    card.append(el('div', 'note-icon', '📖'), el('h2', '', 'Forbidden grimoire'), el('p', 'cf-text', `Read it and ${night} you have the ability of one of the dead (a Doctor, Detective, Prostitute or Vigilante), instead of your own. You do not choose whose. If none of the dead had such an ability, you get nothing. It burns up either way.`), row);
  });
}
// The Pied Piper's Flute: who voted against you in the secret mayor election. One use.
function openFluteBox() {
  openModal((card) => {
    card.className = 'modal-card desk-box coffee-box';
    card.innerHTML = '';
    const row = el('div', 'cf-actions');
    row.append(btn('btn-ghost', 'Not now', closeModal), btn('btn-primary', 'Play it', () => {
      socket.emit('flute:use');
      closeModal();
    }));
    card.append(el('div', 'note-icon', '🎶'), el('h2', '', "Pied Piper's Flute"), el('p', 'cf-text', 'Play it to learn who voted against you in a secret vote: everyone who gave their vote to somebody else in the mayor election. Only you are told. If nobody has voted yet, the flute waits. It can be played once.'), row);
  });
}
const pawPic = (left) => (left == null || left >= 4 ? 'paw' : 'paw-' + Math.max(0, left));
const relicPicOf = (it) => (it.id === 'paw' ? pawPic(it.left?.[0]) : RELIC_PICS.includes(it.id) ? it.id : null);
const myPawPic = () => pawPic(state?.me?.relic?.items?.find((i) => i.id === 'paw')?.left?.[0]);
const usesText = (it) => (it.left?.length ? ` · ${it.left.map((n) => `${n} ${it.id === 'paw' ? 'wish' + (n === 1 ? '' : 'es') : 'use' + (n === 1 ? '' : 's')} left`).join(', ')}` : '');
function buildItemsBox(card) {
  const r = state.me.relic;
  if (!r) return closeModal();
  card.className = 'modal-card desk-box relic-box items-box';
  card.innerHTML = '';
  card.append(Object.assign(el('div', 'note-icon'), { innerHTML: '<img decoding="sync" class="paw-ico pic-ico" src="img/relics/items.webp" alt="">' }), el('h2', '', 'Your items'), el('p', 'hint', 'Only you and the moderator can see this. You can give an item to another player.'));
  const list = el('div', 'db-list');
  const line = (id, icon, name, n, desc, usable) => {
    const row = el('div', 'db-row relic-row');
    const t = el('span', 'db-name');
    t.append(el('b', '', `${icon} ${name} ×${n}`));
    if (desc) t.append(el('small', '', desc));
    row.append(t);
    if (usable && !r.dead) row.append(btn('btn-primary give-btn', 'Use', () => useRelicItem(id)));
    if (!r.dead && !(id === 'voodoo' && r.doll) && !r.items.find((i) => i.id === id)?.stuck) row.append(btn('btn-ghost give-btn', '🎁 Give', () => openGiveBox(id, name))); // a doll you were given will not leave you
    list.append(row);
  };
  if (r.keys) line('key', '🗝️', 'Manor key', r.keys, 'Opens the Haunted manor once.');
  for (const it of r.items) line(it.id, it.icon, it.name, it.n, it.desc + usesText(it), it.usable);
  if (!list.children.length) list.append(el('p', 'hint', 'Nothing yet. Explore at night, or visit the shop when the merchant is in the village.'));
  card.append(list);
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', 'Close', closeModal));
  card.append(actions);
}
function openGiveBox(id, name) {
  openModal((card) => {
    card.classList.add('desk-box', 'relic-box');
    card.append(el('div', 'note-icon', '🎁'), el('h2', '', `Give away: ${name}`), el('p', 'hint', 'Pick who gets it. They get it exactly as it is: used-up uses do not come back. This cannot be undone.'));
    const list = el('div', 'db-list');
    const people = state.users.filter((u) => !u.moderator && u.name !== me && !u.muted && !state.dead?.includes(key(u.name)));
    for (const u of people) {
      const b = el('button', 'db-row give-row');
      b.type = 'button';
      b.append(avatar(u.name, 'sm'), el('b', '', u.name));
      b.onclick = () => {
        socket.emit('relic:give', { item: id, to: u.name });
        closeModal();
      };
      list.append(b);
    }
    if (!people.length) list.append(el('p', 'hint', 'There is nobody to give it to.'));
    card.append(list);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal));
    card.append(actions);
  });
}
$('coinNav').onclick = () => {
  if (!state.me.relic) return;
  closeDrawers();
  openModal(buildItemsBox);
};
$('merchantNav').onclick = () => {
  closeDrawers();
  openModal(buildMerchantBox);
};
// ---- The merchant in the village: he walks in, stands there, and walks off when he leaves ----
// Drawn in the same blocky style and size as the villagers. kind: 'stand' | 'a' | 'b' (the two steps).
function drawMerchant(kind, scale = 6) {
  const c = document.createElement('canvas');
  c.width = 44 * scale;
  c.height = 26 * scale;
  const x = c.getContext('2d');
  const R = (px, py, w, h, col) => {
    x.fillStyle = col;
    x.fillRect(px * scale, py * scale, w * scale, h * scale);
  };
  const O = '#1b1b22', P = '#8a2fb0', PD = '#5f1f7c', G = '#f0a81e', Y = '#ffd84d', W = '#7a4a26', WD = '#5a3418', WL = '#a06a38', K = '#0c0812', B = '#8a4a28';
  const cx = 17, by = 14, stand = kind === 'stand';
  // handle
  R(11, by + 2, cx - 10, 3, O); R(12, by + 3, cx - 12, 1, WL);
  // cart box
  R(cx, by, 20, 8, O); R(cx + 1, by + 1, 18, 6, W); R(cx + 1, by + 1, 18, 1, WL); R(cx + 1, by + 4, 18, 1, WD);
  R(cx + 5, by + 1, 1, 6, WD); R(cx + 12, by + 1, 1, 6, WD);
  // banner
  R(cx + 6, by, 6, 7, O); R(cx + 7, by + 1, 4, 4, P); R(cx + 8, by + 5, 2, 1, P); R(cx + 8, by + 2, 2, 2, G);
  // goods: sack, potions, chest, crystal
  R(cx + 1, by - 6, 6, 6, O); R(cx + 2, by - 5, 4, 5, '#c9a36a'); R(cx + 3, by - 6, 2, 1, O); R(cx + 3, by - 5, 2, 1, '#8a6a3a');
  R(cx + 7, by - 4, 3, 4, O); R(cx + 8, by - 2, 1, 2, '#d8433a'); R(cx + 8, by - 3, 1, 1, '#e8e8f0');
  R(cx + 10, by - 4, 3, 4, O); R(cx + 11, by - 2, 1, 2, '#3f8fe0'); R(cx + 11, by - 3, 1, 1, '#e8e8f0');
  R(cx + 12, by - 6, 6, 6, O); R(cx + 13, by - 5, 4, 5, PD); R(cx + 13, by - 3, 4, 1, G); R(cx + 14, by - 2, 2, 1, G);
  R(cx + 17, by - 5, 3, 5, O); R(cx + 18, by - 4, 1, 4, '#b06cf0'); R(cx + 18, by - 4, 1, 1, '#e2c4ff');
  // lantern on a pole
  R(cx + 19, by - 11, 1, 11, O); R(cx + 19, by - 12, 4, 1, O); R(cx + 21, by - 11, 3, 5, O); R(cx + 22, by - 10, 1, 3, Y);
  // wheel
  const wx = cx + 10, wy = by + 4;
  R(wx + 1, wy, 6, 1, O); R(wx, wy + 1, 8, 6, O); R(wx + 1, wy + 7, 6, 1, O); R(wx + 1, wy + 1, 6, 6, WL); R(wx + 2, wy + 2, 4, 4, '#2a2030');
  if (kind !== 'b') { R(wx + 3, wy + 1, 2, 6, W); R(wx + 1, wy + 3, 6, 2, W); }
  else for (let i = 0; i < 6; i++) { R(wx + 1 + i, wy + 1 + i, 1, 1, W); R(wx + 6 - i, wy + 1 + i, 1, 1, W); }
  R(wx + 3, wy + 3, 2, 2, WD);
  if (stand) R(cx + 2, by + 8, 2, 4, O); // the cart rests on a prop leg
  // the merchant himself
  const M = (px, py, w, h, col) => R(px, py + 6, w, h, col);
  M(2, 1, 8, 7, O); M(3, 0, 6, 1, O); M(4, -1, 5, 1, O); M(7, -2, 3, 1, O); M(9, -3, 2, 1, O);
  M(3, 1, 6, 6, P); M(4, 0, 4, 1, P); M(7, -1, 2, 1, P); M(3, 1, 1, 6, PD);
  M(4, 2, 5, 5, G); M(5, 3, 4, 4, K); M(5, 4, 1, 1, Y); M(8, 4, 1, 1, Y); M(6, 6, 2, 1, Y);
  M(1, 8, 10, 10, O); M(2, 9, 8, 8, P); M(2, 9, 1, 8, PD); M(2, 8, 8, 1, G); M(2, 16, 8, 1, G);
  M(2, 12, 8, 1, WD); M(6, 12, 1, 1, G); M(5, 13, 2, 3, PD); M(5, 13, 2, 1, G);
  M(0, 9, 2, 5, O); M(0, 10, 1, 3, P); M(0, 13, 1, 1, G);
  M(10, 9, 2, 3, O); M(10, 10, 1, 2, P); M(11, 11, 2, 2, O); M(12, 12, 1, 1, G);
  if (stand) { M(2, 18, 4, 2, O); M(6, 18, 4, 2, O); M(3, 18, 2, 1, B); M(7, 18, 2, 1, B); }
  else if (kind === 'a') { M(1, 18, 4, 2, O); M(7, 18, 4, 2, O); M(2, 18, 2, 1, B); M(8, 18, 2, 1, B); }
  else { M(3, 18, 6, 2, O); M(4, 18, 4, 1, B); }
  return c.toDataURL();
}
const MERCHANT_PICS = { stand: drawMerchant('stand'), a: drawMerchant('a'), b: drawMerchant('b') };
let merchantAt = 'gone'; // 'gone' | 'in' | 'here' | 'out'
let merchantSeen = false; // false until the first look: someone who joins late sees him already standing
let merchantMove = null;
let merchantStep = 0;
// His spot: the middle of the plaza, behind the fire, the same size as the villagers. Without the pixel village
// (video backgrounds) he stands at the bottom right, above the message box.
function merchantPlace() {
  const lane = $('merchantLane');
  const guy = $('merchantGuy');
  const chat = lane.getBoundingClientRect();
  const ps = window.PixelScene;
  const fig = document.querySelector('#scene .firekeeper.ring.plain .fk-img');
  let h = Math.max(40, Math.min(104, fig?.clientHeight || (isPhone() ? 56 : 84)));
  const px = h / 22;
  const w = 44 * px;
  let left, feet;
  const comp = $('composer').getBoundingClientRect();
  const floor = (comp.height ? comp.top : chat.bottom) - chat.top - 6;
  if (ps?.active && ps.plaza?.rx) {
    const { cx, cy, rx, ry } = ps.plaza;
    // The plaza is measured from the village picture, which can be wider than the chat column.
    const sc = $('scene').getBoundingClientRect();
    // In the middle of the plaza: centred, just behind the fire, clear of the players on the ring.
    left = sc.left - chat.left + cx - w / 2;
    feet = Math.min(floor, sc.top - chat.top + cy - ry * 0.3);
  } else {
    left = chat.width * 0.9 - w;
    feet = floor;
  }
  left = Math.max(4, Math.min(chat.width - w - 4, left));
  guy.style.left = Math.round(left) + 'px';
  guy.style.top = Math.round(feet - 26 * px) + 'px';
  guy.firstChild.style.height = Math.round(26 * px) + 'px';
}
addEventListener('resize', () => merchantAt !== 'gone' && merchantPlace());
function renderMerchantWalk() {
  const lane = $('merchantLane');
  const guy = $('merchantGuy');
  const img = guy.firstChild;
  // During a trial (and the hanging after it) he steps out of the way, and comes back when it is over.
  const hanging = !!window.PixelScene?.exec;
  const trialOn = !!state.trial || hanging;
  clearTimeout(renderMerchantWalk._again);
  if (hanging && state.merchant) renderMerchantWalk._again = setTimeout(renderMerchantWalk, 1500);
  const here = !!state.merchant && relicsMode() && state.gameState === 'running' && !trialOn;
  const first = !merchantSeen;
  merchantSeen = true;
  const stopSteps = () => {
    clearInterval(merchantStep);
    merchantStep = 0;
  };
  const stand = () => {
    merchantMove?.cancel();
    merchantMove = null;
    stopSteps();
    merchantAt = 'here';
    guy.classList.remove('walking');
    img.src = MERCHANT_PICS.stand;
  };
  const walk = (from, to, then) => {
    merchantMove?.cancel();
    stopSteps();
    guy.classList.add('walking');
    let f = 0;
    img.src = MERCHANT_PICS.a;
    merchantStep = setInterval(() => (img.src = MERCHANT_PICS[++f % 2 ? 'b' : 'a']), 210);
    const dist = Math.abs(to - from);
    merchantMove = guy.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: Math.max(1800, (dist / 70) * 1000), easing: 'linear', fill: 'forwards' });
    const mine = merchantMove;
    mine.finished.then(() => mine === merchantMove && then()).catch(() => {});
  };
  if (here && (merchantAt === 'gone' || merchantAt === 'out')) {
    lane.classList.remove('hidden');
    merchantPlace();
    if (first) return stand();
    // In from the right edge to his spot.
    merchantAt = 'in';
    walk(lane.clientWidth - guy.offsetLeft + 10, 0, stand);
  } else if (!here && (merchantAt === 'here' || merchantAt === 'in')) {
    // He keeps walking the way he faces, out of the left side.
    merchantAt = 'out';
    walk(0, -(guy.offsetLeft + guy.offsetWidth + 30), () => {
      merchantAt = 'gone';
      merchantMove?.cancel();
      merchantMove = null;
      stopSteps();
      lane.classList.add('hidden');
    });
  } else if (merchantAt !== 'gone') merchantPlace();
}
$('merchantGuy').onclick = () => state.merchant && merchantAt === 'here' && $('merchantNav').onclick();
function refreshMerchantBox() {
  const card = $('modalCard');
  if ($('modal').classList.contains('hidden') || !card.classList.contains('merchant-box')) return;
  if (!state.merchant) return closeModal();
  if (document.activeElement?.tagName === 'INPUT') return; // don't wipe a bid being typed
  card.innerHTML = '';
  buildMerchantBox(card);
}
// The shop's pictures are made once, decoded straight away and kept in the page (parked out of sight),
// like the role pictures: built fresh each time, the merchant turned up a moment after his own stall.
const SHOP_KEPT = new Map();
function shopKept(src, cls) {
  let im = SHOP_KEPT.get(src);
  if (!im) {
    im = new Image();
    im.alt = '';
    im.draggable = false;
    im.decoding = 'sync';
    im.dataset.keep = '1';
    im.src = src;
    im.decode?.().catch(() => {});
    SHOP_KEPT.set(src, im);
    picPark().append(im);
  }
  im.className = cls || '';
  return im;
}
// Have everything in the shop ready before it is opened: the merchant, the coin, the objects and the two stalls.
let shopWarm = false;
function warmShop() {
  if (shopWarm) return;
  shopWarm = true;
  shopKept('img/relics/shop-merchant.webp?v=1', 'shop-guy');
  for (const n of ['coins-few', 'cross', 'paw', 'key', 'book', 'grimoire']) shopKept(`img/relics/${n}.webp`);
  for (const n of ['shop-stall', 'shop-auction']) new Image().src = `img/relics/${n}.webp?v=1`;
}
function buildMerchantBox(card) {
  const m = state.merchant;
  const r = state.me.relic;
  const mod = amMod();
  if (!m) return closeModal();
  card.classList.add('merchant-box', 'shop-stall');
  const can = !mod && r && !r.dead && state.phase === 'day';
  const coin = () => {
    const c = el('img', 'shop-coin');
    c.decoding = 'sync';
    c.src = 'img/relics/coins-few.webp';
    c.alt = 'coins';
    return c;
  };
  // One object on the counter: picture, name, what it does.
  const itemRow = (it) => {
    const row = el('div', 'shop-row');
    const tile = el('span', 'shop-tile');
    const pic = ['cross', 'paw', 'key', 'book', 'grimoire'].includes(it.id) ? it.id : null;
    if (pic) {
      const im = el('img');
      im.decoding = 'sync';
      im.src = `img/relics/${pic}.webp`;
      im.alt = '';
      tile.append(im);
    } else tile.textContent = it.icon;
    const t = el('span', 'shop-text');
    t.append(el('b', '', it.name), el('small', '', it.desc));
    row.append(tile, t);
    return row;
  };
  const x = el('button', 'shop-x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = closeModal;
  const sign = el('div', 'shop-sign');
  sign.append(el('span', 'shop-sign-cart', '🛒'), el('h2', '', "Merchant's Shop"));
  const guy = shopKept('img/relics/shop-merchant.webp?v=1', 'shop-guy'); // made once and kept ready: he is there the moment the stall is
  const say = el('div', 'shop-say');
  const panel = el('div', 'shop-panel');
  if (m.kind === 'sale') {
    say.append(el('b', '', 'The merchant is selling'), el('span', '', 'Everyone can buy each object once. He leaves at nightfall.' + (r ? ` You have ${r.coins} coins` + (r.space ? ` and carry ${r.space.used}/${r.space.max} items.` : '.') : '')));
    if (!mod && r?.bookOffer) {
      // the special offer, for this player alone
      const row = itemRow({ id: 'book', name: 'Book of the Dead', desc: 'Special offer, only for you. Ask a dead player one question.' });
      row.classList.add('shop-special');
      const b = el('button', 'shop-buy');
      b.type = 'button';
      b.append(coin(), el('span', '', String(r.bookOffer)));
      b.onclick = () => socket.emit('merchant:buy', 'book');
      b.disabled = !can || r.coins < r.bookOffer;
      row.append(b);
      panel.append(row);
    }
    for (const it of m.items) {
      const row = itemRow(it);
      const got = r?.bought.includes(it.id) || (it.note && myNotes().includes(it.note));
      const b = el('button', 'shop-buy' + (got ? ' got' : ''));
      b.type = 'button';
      if (got) b.textContent = '✓ Bought';
      else b.append(coin(), el('span', '', String(it.price)));
      b.onclick = () => socket.emit('merchant:buy', it.id);
      b.disabled = !can || got || r.coins < it.price;
      row.append(b);
      panel.append(row);
    }
  } else {
    // The auction has its own stage: the title on the plate, the object on show, the bid underneath.
    const it = m.item;
    card.classList.add('shop-auction');
    const title = el('h2', 'au-title', "The Merchant's Auction");
    const intro = el('p', 'au-intro', 'One rare object. The highest bid at nightfall wins it, and only the winner pays.');
    const show = el('div', 'au-show');
    const big = el('div', 'au-pic');
    const picId = ['cross', 'paw', 'key', 'book', 'grimoire'].includes(it.id) ? it.id : null;
    if (picId) {
      const im = el('img');
      im.src = `img/relics/${picId}.webp`;
      im.alt = '';
      big.append(im);
    } else big.textContent = it.icon;
    const info = el('div', 'au-info');
    info.append(el('b', '', it.name), el('span', '', it.desc), el('i', 'au-rare', '✦ Rare'));
    show.append(big, info);
    const bar = el('div', 'au-bar');
    const cell = (icon, label, value) => {
      const c = el('div', 'au-cell');
      const ic = el('span', 'au-cell-ic');
      ic.append(icon);
      const t = el('span', 'au-cell-t');
      t.append(el('small', '', label), el('b', '', value));
      c.append(ic, t);
      return c;
    };
    bar.append(cell(coin(), m.top ? 'Top bid' : 'Starting bid', String(m.top || m.min)), cell('⏳', 'Time left', 'Until nightfall 🌙'));
    let noteText;
    if (mod) {
      const bids = Object.entries(state.modView?.relic?.bids || {});
      noteText = bids.length ? 'Bids: ' + bids.map(([n, a]) => `${n} ${a}`).join(', ') : 'No bids yet.';
    } else if (r) noteText = r.leading ? `✓ You are the highest bidder with ${r.myBid} coins.` : r.myBid ? `You bid ${r.myBid} and have been outbid. You have ${r.coins} coins.` : `${m.top ? '' : 'No bids yet. '}You have ${r.coins} coins.`;
    else noteText = m.top ? '' : 'No bids yet.';
    const note = el('p', 'au-note', noteText);
    card.append(x, title, intro, show, bar, note);
    if (!mod && r) {
      const bidRow = el('div', 'au-bid');
      const inp = el('input');
      inp.type = 'number';
      inp.min = m.min;
      inp.max = r.coins;
      inp.value = Math.min(Math.max(m.min, 0), Math.max(r.coins, m.min));
      inp.setAttribute('aria-label', 'Your bid in coins');
      const go = el('button', 'au-go', '🔨 Place a bid');
      go.type = 'button';
      go.onclick = () => socket.emit('merchant:bid', Number(inp.value));
      go.disabled = inp.disabled = !can || r.coins < m.min;
      bidRow.append(inp, go);
      card.append(bidRow);
      if (r.bookOffer) {
        const sp = el('button', 'au-special');
        sp.type = 'button';
        sp.append(el('span', '', '📕 Special offer for you: Book of the Dead ·'), coin(), el('span', '', String(r.bookOffer)));
        sp.onclick = () => socket.emit('merchant:buy', 'book');
        sp.disabled = !can || r.coins < r.bookOffer;
        card.append(sp);
      }
    }
    return;
  }
  const close = el('button', 'shop-close', 'Close');
  close.type = 'button';
  close.onclick = closeModal;
  card.append(sign, x, guy, say, panel, close);
}
socket.on('merchant:here', ({ kind }) => toast(kind === 'sale' ? '🛒 The merchant is in the village, selling.' : '🛒 The merchant is in the village with an auction.'));
// Relics: choose where to spend the night. The Village means staying and using your ability as normal.
function openRelicBox() {
  closeDrawers();
  openModal(amMod() ? buildRelicModBox : buildRelicBox);
}
function buildRelicBox(card) {
  const r = state.me.relic;
  if (!r) return closeModal();
  card.innerHTML = '';
  card.classList.add('desk-box', 'relic-box');
  card.append(el('h2', '', '🧭 Where do you spend the night?'));
  for (const L of state.relics || []) if (RELIC_SPOTS[L.id]) new Image().src = `img/relics/room-${L.id}.webp`; // have the rooms ready before one is opened
  card.append(el('p', 'hint', r.free ? (r.god ? '⚡ God mode: no limits. Go anywhere, as many times as you like.' : '🧪 Test player: no limits. Go anywhere, as many times as you like.') : r.grounded ? '🚫 ' + r.grounded : r.exhausted ? '😮‍💨 You are exhausted from last night. You have to stay in the village tonight.' : r.explore ? 'You have been out tonight. You can go exploring again tomorrow night.' : 'Pick a place to look inside. You can still turn back until you search something there. Exploring replaces your ability tonight, and you can only search one place. If others are there, you will see each other.'));
  // The map: every place is a piece of the picture that lifts a little under the mouse. Click one to go there.
  const SPOTS = { null: [500, 360, 510, 310], forest: [150, 60, 320, 310], graveyard: [600, 60, 440, 230], hut: [1200, 130, 300, 290], warehouse: [10, 520, 410, 320], manor: [1090, 450, 410, 380], ruins: [520, 720, 440, 290] };
  const opts = [{ id: null, name: 'Village', icon: '🏡', desc: 'Stay home. Chat and use your ability as normal.' }, ...(state.relics || [])];
  const map = el('div', 'relic-map');
  const cap = el('p', 'relic-cap');
  const say = (L) => {
    const locked = L.needsKey && !r.keys;
    cap.innerHTML = '';
    cap.append(el('b', '', `${L.icon} ${L.name}. `), document.createTextNode(L.desc + (locked ? ' 🔒 You have no key.' : L.needsKey ? ' 🗝️ Uses one key.' : '')));
  };
  const current = opts.find((L) => (r.explore || null) === L.id);
  const list = el('div', 'relic-list'); // the phone's way in: one big row for each place, under the map
  for (const L of opts) {
    const [x, y, w, h] = SPOTS[L.id];
    const on = current === L;
    const locked = L.needsKey && !r.keys && !r.free;
    const off = !r.free && ((!!L.id && (r.exhausted || !!r.grounded)) || locked || (!!r.explore && !on));
    const b = el('button', 'relic-spot' + (on ? ' on' : '') + (off ? ' off' : ''));
    b.type = 'button';
    b.disabled = off;
    b.setAttribute('aria-label', L.name);
    b.style.cssText = `left:${(x / 1536) * 100}%;top:${(y / 1024) * 100}%;width:${(w / 1536) * 100}%;height:${(h / 1024) * 100}%`;
    const pic = el('span', 'relic-img');
    pic.style.cssText = `background-size:${(1536 / w) * 100}% ${(1024 / h) * 100}%;background-position:${(x / (1536 - w)) * 100}% ${(y / (1024 - h)) * 100}%`;
    b.append(pic);
    const tag = on ? (L.id ? '✓ Explored' : '✓ Tonight') : r.explore ? '' : locked ? '🔒 Key needed' : off ? (r.grounded ? '🚫 Not tonight' : '😮‍💨 Too tired') : '';
    if (tag) b.append(el('span', 'relic-tag', tag));
    b.onmouseenter = () => say(L);
    b.onmouseleave = () => say(current);
    const go = () => {
      closeModal();
      // a real place: look inside first. Nothing counts until you search something there.
      if (L.id && !on) exploreScene({ loc: L.id, name: L.name, pending: true });
      else socket.emit('relic:explore', L.id);
    };
    b.onclick = go;
    map.append(b);
    const row = el('button', 'relic-row' + (on ? ' on' : '') + (off ? ' off' : ''));
    row.type = 'button';
    row.disabled = off;
    const thumb = el('span', 'relic-thumb');
    thumb.style.cssText = pic.style.cssText;
    const txt = el('span', 'relic-row-txt');
    txt.append(el('b', '', L.name), el('small', '', L.desc + (L.needsKey && !locked ? ' 🗝️ Uses one key.' : '')));
    row.append(thumb, txt);
    if (tag) row.append(el('span', 'relic-row-tag', tag));
    else if (!off) row.append(el('span', 'relic-row-go', '›'));
    row.onclick = go;
    list.append(row);
  }
  say(current);
  card.classList.add('relic-map-box');
  card.append(map, cap, list);
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', 'Close', closeModal));
  card.append(actions);
}
// The moderator: everyone's coins, and who is out exploring tonight.
function buildRelicModBox(card) {
  const r = state.modView?.relic;
  if (!r) return closeModal();
  card.classList.add('desk-box', 'relic-box');
  card.append(el('div', 'note-icon', '🪙'), el('h2', '', 'Coins, items and explorers'), el('p', 'hint', 'Use ＋ Give to hand a player any item or coins.'));
  const list = el('div', 'db-list');
  for (const [name, n] of Object.entries(r.coins)) {
    const row = el('div', 'db-row');
    const where = r.explore[name] ? `🧭 ${r.explore[name]}` : r.tired.includes(name) ? '😮‍💨 exhausted' : '';
    row.append(avatar(name, 'sm'), el('span', 'db-name', name), el('span', 'db-state', `${where ? where + ' · ' : ''}${r.items[name] ? r.items[name] + ' · ' : ''}${r.keys[name] ? '🗝️ ' + r.keys[name] + ' · ' : ''}🪙 ${n}`));
    row.append(btn('btn-ghost give-btn', '＋ Give', () => openModGiveBox(name)));
    const god = r.god?.includes(name);
    row.append(btn('btn-ghost give-btn god-btn' + (god ? ' on' : ''), god ? '⚡ God: on' : '⚡ God: off', () => (socket.emit('mod:god', { to: name, on: !god }), setTimeout(openRelicBox, 300))));
    list.append(row);
  }
  card.append(list);
  card.append(el('p', 'hint', '⚡ God mode: that player can explore every place without a key, without resting, as many times a night as they like.'));
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', 'Close', closeModal));
  card.append(actions);
}
// The moderator hands a player an item or coins.
function openModGiveBox(name) {
  openModal((card) => {
    card.classList.add('desk-box', 'relic-box');
    card.append(el('div', 'note-icon', '🎁'), el('h2', '', `Give to ${name}`), el('p', 'hint', 'They get it right away. Tap as many times as you like.'));
    const list = el('div', 'db-list');
    const items = [{ id: 'coins', icon: '🪙', name: '500 coins' }, ...(state.modView?.relic?.catalog || state.me?.relic?.catalog || [])];
    for (const it of items) {
      const b = el('button', 'db-row give-row');
      b.type = 'button';
      const pics = { coins: 'coins-few', key: 'key', cross: 'cross', paw: 'paw', book: 'book', grimoire: 'grimoire', coffee: 'coffee', eye: 'eye', holy1: 'holy1', holy2: 'holy2', holy3: 'holy3' };
      const ic = el('span', 'give-ico');
      if (pics[it.id]) ic.innerHTML = `<img decoding="sync" src="img/relics/${pics[it.id]}.webp" alt="">`;
      else ic.textContent = it.icon;
      b.append(ic, el('b', '', it.name));
      b.onclick = () => socket.emit('mod:giveItem', { to: name, item: it.id });
      list.append(b);
    }
    card.append(list);
    const actions = el('div', 'actions');
    actions.append(btn('btn-primary', 'Done', () => (state.me?.testing ? openTestBox() : openRelicBox())));
    card.append(actions);
  });
}
// The Alien: tonight, pick one player to turn (or change/clear the pick until morning).
function openAlienBox() {
  if (!state.me.infect) return;
  closeDrawers();
  openModal(buildAlienBox);
}
function buildAlienBox(card) {
  const f = state.me.infect;
  card.innerHTML = '';
  card.classList.add('desk-box', 'alien-box');
  const art = el('div', 'art');
  art.innerHTML = ART.alien;
  card.append(art);
  card.append(el('h2', '', 'Turn a player'));
  card.append(el('p', 'hint', `They become an Alien in the morning and hunt with you. One player per night. ${f.left} of 3 left.`));
  const list = el('div', 'db-list');
  for (const n of f.candidates) {
    const on = f.target === n;
    const row = el('button', 'db-row' + (on ? ' on' : ''));
    row.type = 'button';
    row.append(avatar(n, 'sm'), el('span', 'db-name', n), el('span', 'db-state', on ? '👽 tonight' : ''));
    row.onclick = () => {
      socket.emit('alien:infect', on ? null : n);
      closeModal();
    };
    list.append(row);
  }
  card.append(list);
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', 'Close', closeModal));
  card.append(actions);
}
// The Crooked Cop: pick a player once, then write (and rewrite) their fake manifesto.
let forgePick = null;
function openForgeBox() {
  const f = state.me.forge;
  if (!f || f.dead || f.used) return;
  closeDrawers();
  forgePick = f.target;
  openModal(buildForgeBox);
}
function buildForgeBox(card) {
  const f = state.me.forge;
  const keep = card.querySelector('textarea')?.value;
  card.innerHTML = '';
  card.classList.add('desk-box', 'forge-box');
  const art = el('div', 'art');
  art.innerHTML = ART.crookedcop;
  card.append(art);
  if (!f.target) {
    card.append(el('h2', '', '🕴️ Forge a manifesto'));
    card.append(el('p', 'hint', 'Pick whose manifesto you fake. You can only pick once in the whole game, so choose your moment. When they die, the village reads your words instead of theirs.'));
    const list = el('div', 'db-list');
    for (const n of f.candidates) {
      const on = forgePick === n;
      const row = el('button', 'db-row' + (on ? ' on' : ''));
      row.type = 'button';
      row.append(avatar(n, 'sm'), el('span', 'db-name', n), el('span', 'db-state', on ? '🕴️ chosen' : ''));
      row.onclick = () => {
        forgePick = on ? null : n;
        buildForgeBox(card);
      };
      list.append(row);
    }
    card.append(list);
  } else {
    card.append(el('h2', '', `🕴️ Forged manifesto for ${f.target}`));
    card.append(el('p', 'hint', `When ${f.target} dies, this is shown instead of their real manifesto. You can change it until then.`));
  }
  const ta = el('textarea', 'forge-text');
  ta.maxLength = 200;
  ta.rows = 4;
  const who = f.target || forgePick;
  ta.placeholder = who ? `Write as if you were ${who}…` : 'Pick a player first…';
  ta.value = keep ?? f.text ?? '';
  card.append(ta);
  const actions = el('div', 'actions');
  const save = btn('btn-primary', f.target ? 'Save forgery' : forgePick ? `Forge ${forgePick}'s manifesto` : 'Pick a player', () => {
    socket.emit('forge:set', { target: who, text: ta.value });
    closeModal();
  });
  save.disabled = !who;
  actions.append(btn('btn-ghost', 'Cancel', closeModal), save);
  card.append(actions);
}
// Cupid: pick two players to connect as lovers (once, on the first day or night).
let cupidPicks = [];
function openCupidBox() {
  if (!state.me.cupid?.can) return;
  closeDrawers();
  cupidPicks = [];
  openModal(buildCupidBox);
}
function buildCupidBox(card) {
  const c = state.me.cupid;
  card.innerHTML = '';
  card.classList.add('desk-box', 'cupid-box');
  const art = el('div', 'art');
  art.innerHTML = ART.cupid;
  card.append(art);
  card.append(el('h2', '', 'Connect two players'));
  card.append(el('p', 'hint', 'Pick two players (you can pick yourself). They fall in love and learn who the other one is. If one of them dies, the other dies of a broken heart. You can only do this once.'));
  const list = el('div', 'db-list');
  for (const n of c.candidates) {
    const on = cupidPicks.includes(n);
    const row = el('button', 'db-row' + (on ? ' on' : ''));
    row.type = 'button';
    row.append(avatar(n, 'sm'), el('span', 'db-name', n + (key(n) === key(me) ? ' (you)' : '')), el('span', 'db-state', on ? '🏹' : ''));
    row.onclick = () => {
      cupidPicks = on ? cupidPicks.filter((x) => x !== n) : [...cupidPicks, n].slice(-2);
      buildCupidBox(card);
    };
    list.append(row);
  }
  card.append(list);
  const actions = el('div', 'actions');
  const go = btn('btn-primary', cupidPicks.length === 2 ? `🏹 Connect ${cupidPicks[0]} and ${cupidPicks[1]}` : `Pick ${2 - cupidPicks.length} more`, () => {
    socket.emit('cupid:link', { a: cupidPicks[0], b: cupidPicks[1] });
    closeModal();
  });
  go.disabled = cupidPicks.length !== 2;
  actions.append(btn('btn-ghost', 'Cancel', closeModal), go);
  card.append(actions);
}
// Clayface: choose the role The Batman sees when he investigates you.
// The mayor vote: a secret ballot among the living Civilians. Only the counts are shown.
let mayorBoxOpen = false;
function openMayorBox() {
  closeDrawers();
  mayorBoxOpen = true;
  openModal(buildMayorBox);
}
function refreshMayorBox() {
  if (!mayorBoxOpen) return;
  if ($('modal').classList.contains('hidden') || !$('modalCard').classList.contains('mayor-box')) {
    mayorBoxOpen = false;
    return;
  }
  if (!state.me.mayorVote) {
    mayorBoxOpen = false;
    return closeModal();
  }
  const card = $('modalCard');
  card.innerHTML = '';
  buildMayorBox(card);
}
function buildMayorBox(card) {
  const m = state.me.mayorVote;
  card.classList.add('desk-box', 'mayor-box');
  card.append(el('div', 'note-icon', '🗳️'));
  card.append(el('h2', '', 'Vote for a mayor'));
  card.append(el('p', 'hint', `The Civilians choose a mayor together, once per game. The mayor's vote in trials counts double. Your vote is secret. ${m.needed} of ${m.voters} Civilian votes elect a mayor.`));
  const list = el('div', 'db-list');
  for (const n of m.candidates) {
    const mine = m.my && key(m.my) === key(n);
    const row = el('button', 'db-row mayor-row' + (mine ? ' on' : ''));
    row.type = 'button';
    const c = m.counts[n] || 0;
    const bar = el('span', 'mayor-bar');
    bar.style.setProperty('--p', Math.min(100, (c / m.needed) * 100) + '%');
    row.append(avatar(n, 'sm'), el('span', 'db-name', n + (key(n) === key(me) ? ' (you)' : '')), bar, el('span', 'db-state', `${c}/${m.needed}${mine ? ' · your vote' : ''}`));
    row.onclick = () => socket.emit('mayor:vote', mine ? null : n);
    list.append(row);
  }
  card.append(list);
  const actions = el('div', 'actions');
  actions.append(btn('btn-primary', 'Close', closeModal));
  card.append(actions);
}
// The Prophet rises on the third day: a pop-up for everyone, after the morning news.
socket.on('prophet:risen', ({ name }) => {
  window.PixelScene?.event('prophet', { name });
  const mine = key(name) === key(me);
  const show = () =>
    openModal((card) => {
      const art = el('div', 'art');
      art.innerHTML = ART.prophet;
      card.append(art);
      card.append(el('h2', '', mine ? 'You have risen!' : `${name} has risen!`));
      card.append(el('p', '', mine ? 'On the third day after your death you came back from the dead. You can speak, vote and play again. This was your second life: if you die again, it is for good.' : `On the third day after their death, ${name} came back from the dead. ${name} is the Prophet, and walks among the living again.`));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  clueQueue.push({ __result: show });
  if ($('modal').classList.contains('hidden')) showNextClue();
});
socket.on('mayor:elected', ({ name }) => {
  window.PixelScene?.event('mayor', { name });
  toast(`🎩 ${name} is the new mayor!`);
});

function openDisguisePicker() {
  const d = state.me.disguise;
  if (!d) return;
  closeDrawers();
  openModal((card) => {
    card.classList.add('role-picker', 'disguise-picker');
    card.append(el('h2', '', '🥸 Your disguise'));
    card.append(el('p', 'hint', 'When The Batman investigates you, he sees this role instead of Clayface.'));
    const grid = el('div', 'disguise-grid');
    for (const r of d.options) {
      const b = el('button', 'rp-role disguise-tile' + (d.role === r ? ' on' : ''));
      b.type = 'button';
      b.append(roleIcon(r), el('span', '', ROLE[r].label));
      b.onclick = () => {
        socket.emit('clayface:disguise', r);
        closeModal();
      };
      grid.append(b);
    }
    card.append(grid);
    const actions = el('div', 'actions');
    actions.append(btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
}

function openNoteEditor(kind) {
  closeDrawers();
  const isCard = kind === 'card';
  const max = 200;
  const current = (isCard ? state.me.callingCard : state.me.manifesto) || '';
  const locked = !isCard && state.me.dead;
  if (isCard) {
    // The killer's calling card: written on parchment inside the painted frame.
    return openModal((card) => {
      card.className = 'modal-card cc-box';
      const paper = el('div', 'cc-paper');
      const ta = el('textarea', 'cc-input');
      ta.maxLength = max;
      ta.value = current;
      ta.placeholder = 'One by one, the village falls silent.';
      ta.setAttribute('aria-label', 'Your calling card');
      paper.append(ta);
      const count = el('div', 'cc-count');
      const upd = () => (count.textContent = `${ta.value.length} / ${max}`);
      ta.addEventListener('input', upd);
      upd();
      const actions = el('div', 'cc-actions');
      const cancel = el('button', 'cc-btn cc-cancel', 'Cancel');
      cancel.type = 'button';
      cancel.onclick = closeModal;
      const save = el('button', 'cc-btn cc-save', '💀 Leave Calling Card');
      save.type = 'button';
      save.onclick = () => {
        socket.emit('card:set', ta.value);
        closeModal();
      };
      actions.append(cancel, save);
      card.append(el('h2', 'cc-title', 'Calling Card'), el('p', 'cc-sub', 'Left beside each victim, for everyone to see.'), paper, count, actions);
      setTimeout(() => ta.focus(), 60);
    });
  }
  // The manifesto: written in the painted open book. Left page says what it is, right page is yours.
  return openModal((card) => {
    card.className = 'modal-card mf-box';
    const ta = el('textarea', 'mf-input');
    ta.maxLength = max;
    ta.value = current;
    ta.disabled = locked;
    ta.placeholder = 'e.g. "I was innocent. Watch Bob closely."';
    ta.setAttribute('aria-label', 'Your manifesto');
    const count = el('div', 'mf-count');
    const upd = () => (count.textContent = `${ta.value.length} / ${max}`);
    ta.addEventListener('input', upd);
    upd();
    const left = el('div', 'mf-left');
    left.append(el('p', '', locked ? 'You are dead, so your manifesto can no longer change.' : 'Write your final words. Nobody sees them unless you die. Then everyone does.'), el('span', 'mf-rule', '✦'));
    const actions = el('div', 'mf-actions');
    const cancel = el('button', 'mf-btn mf-cancel', locked ? 'Close' : 'Cancel');
    cancel.type = 'button';
    cancel.onclick = closeModal;
    actions.append(cancel);
    if (!locked) {
      const save = el('button', 'mf-btn mf-save', '📜 Leave Manifesto');
      save.type = 'button';
      save.onclick = () => {
        socket.emit('manifesto:set', ta.value);
        closeModal();
      };
      actions.append(save);
    }
    card.append(el('h2', 'mf-title', 'Manifesto'), left, ta, count, actions);
    if (!locked) setTimeout(() => ta.focus(), 60);
  });
  // (old plain editor, no longer reached)
  openModal((card) => {
    card.classList.add('note-modal');
    const art = el('div', 'note-icon', isCard ? '' : '📜');
    if (isCard) art.innerHTML = '<img class="card-emblem" src="img/calling-card.webp" alt="">';
    card.append(art);
    card.append(el('h2', '', isCard ? 'Your calling card' : 'Your manifesto'));
    card.append(
      el(
        'p',
        '',
        isCard
          ? 'Left next to each victim you pick at night. When day comes, everyone sees it in the clues bar.'
          : 'Your last words. Nobody sees them unless you die. Then they are revealed to everyone.'
      )
    );
    const ta = el('textarea', 'note-input');
    ta.maxLength = max;
    ta.rows = isCard ? 3 : 5;
    ta.value = current;
    ta.disabled = locked;
    ta.placeholder = isCard ? 'e.g. "One by one, the village falls silent."' : 'e.g. "I was innocent. Watch Bob closely."';
    const count = el('div', 'note-count');
    const upd = () => (count.textContent = `${ta.value.length} / ${max}`);
    ta.addEventListener('input', upd);
    upd();
    card.append(ta, count);
    if (locked) card.append(el('p', 'hint', 'You are dead, so your manifesto can no longer change.'));
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', locked ? 'Close' : 'Cancel', closeModal));
    if (!locked) {
      actions.append(
        btn('btn-primary', 'Save', () => {
          socket.emit(isCard ? 'card:set' : 'manifesto:set', ta.value);
          closeModal();
        })
      );
    }
    card.append(actions);
    setTimeout(() => ta.focus(), 60);
  });
}

// A clue as a card: used in the chat, the clues bar pop-up and the reveal pop-up.
function clueCard(clue, inChat) {
  if (clue.kind === 'check') {
    const d = el('div', 'clue-card check ' + clue.result);
    d.append(el('div', 'clue-kicker', `🔒 Private investigation · only you can see this`));
    d.append(el('div', 'clue-text', clue.text));
    return d;
  }
  const isCard = clue.kind === 'card';
  const d = el('div', 'clue-card ' + (clue.kind === 'blackmail' || clue.kind === 'task' ? 'card blackmail' : clue.kind) + (inChat ? ' in-chat' : ''));
  d.append(el('div', 'clue-kicker', clue.kind === 'task' ? '🌀 A task from the Sicko · only you can see this' : clue.kind === 'blackmail' ? '✉️ Blackmail · only you can see this' : clue.kind === 'interrogate' ? '🔦 Batman\'s interrogation' : isCard ? `🃏 Calling card · found with ${clue.about}` : `📜 Manifesto of ${clue.about}`));
  d.append(el('div', 'clue-text', clue.text));
  if (inChat) d.onclick = () => showClue(clue, false);
  return d;
}

const clueQueue = [];
socket.on('clue:reveal', (clue) => {
  window.PixelScene?.event('clue');
  clueQueue.push(clue);
  showNextClue();
});
function showNextClue() {
  if (!clueQueue.length || !$('modal').classList.contains('hidden')) return;
  const next = clueQueue.shift();
  if (next.__result) next.__result();
  else showClue(next, true);
}
function showClue(clue, fresh) {
  if (clue.kind === 'check') {
    return openModal((card) => {
      const art = el('div', 'art role');
      // The Dark Knight: The Batman's intel names a role, so show that role's picture.
      const seen = dkMode() && Object.keys(ROLE).find((k) => ROLE[k].label === clue.label && (DK_SKIN[k] || DK_VILLAINS.includes(k)));
      art.innerHTML = ART[seen || (clue.result === 'wolf' ? (clue.label === 'Killer' ? 'serialkiller' : 'werewolf') : 'civilian')];
      card.append(art);
      card.append(el('h2', '', fresh ? 'Investigation result' : 'Your investigation'));
      card.append(clueCard(clue, false));
      card.append(el('p', 'hint', 'Saved in your clues bar. Nobody else can see it.'));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  }
  if (clue.kind === 'task') {
    return openModal((card) => {
      card.classList.add('note-modal');
      card.append(el('div', 'note-icon', '🌀'));
      card.append(el('h2', '', fresh ? 'The Sicko has a task for you' : 'Your task'));
      card.append(el('p', '', 'Do it today. If the Sicko decides you failed, you die tonight.'));
      card.append(clueCard(clue, false));
      card.append(el('p', 'hint', 'Saved in your clues. Nobody else can see it.'));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  }
  if (clue.kind === 'blackmail') {
    return openModal((card) => {
      card.classList.add('note-modal');
      card.append(el('div', 'note-icon', '✉️'));
      card.append(el('h2', '', fresh ? 'You are being blackmailed' : 'Blackmail'));
      card.append(el('p', '', 'An unsigned note was left for you.'));
      card.append(clueCard(clue, false));
      card.append(el('p', 'hint', 'Saved in your clues. Nobody else can see it.'));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  }
  openModal((card) => {
    card.classList.add('note-modal');
    const ni = el('div', 'note-icon', clue.kind === 'interrogate' ? '🔦' : clue.kind === 'card' ? '' : '📜');
    if (clue.kind === 'card') ni.innerHTML = '<img class="card-emblem" src="img/calling-card.webp" alt="">';
    card.append(ni);
    card.append(el('h2', '', clue.kind === 'interrogate' ? `${clue.about} is a villain!` : clue.kind === 'card' ? (fresh ? 'A calling card was found' : 'Calling card') : `${clue.about}'s manifesto`));
    if (clue.kind === 'card') card.append(el('p', '', `It was left next to ${clue.about}.`));
    card.append(clueCard(clue, false));
    const actions = el('div', 'actions');
    actions.append(btn('btn-primary', 'Close', closeModal));
    card.append(actions);
  });
}

// Revealed notes as tiles pinned to the top-right of the chat. Click a tile to read it in full.
let tilesCollapsed = false;
let tilesTab = 'clues'; // 'clues' | 'notes'
try {
  tilesCollapsed = localStorage.getItem('tilesCollapsed') === '1';
} catch {}
// Relics look on phones: where a box must start to sit just under the top bar (name, coins, day, players).
// 0 when that bar is not showing.
function underRelicTop(box) {
  const rTop = isPhone() && $('relicPTop');
  if (!rTop) return 0;
  const parent = box.offsetParent || box.parentElement;
  const y = rTop.getBoundingClientRect().bottom - (getComputedStyle(box).position === 'fixed' ? 0 : parent.getBoundingClientRect().top) + 8;
  return y > 0 ? y : 0;
}
function renderCluesBar() {
  const box = $('clueTiles');
  // Public clues plus this player's private investigation results, newest first.
  // On phones the private investigation results live in the Results window instead.
  const mine = isPhone() ? [] : state.me.privateClues || [];
  const list = [...(state.clues || []), ...mine].sort((a, b) => b.ts - a.ts);
  // Notes found while exploring are private, and have a tab of their own.
  const notes = myNotes();
  const tab = notes.length && (tilesTab === 'notes' || !list.length) ? 'notes' : 'clues';
  const show = (channel === 'lobby' || (channel === 'mod' && !amMod())) && (list.length > 0 || notes.length > 0);
  box.classList.toggle('hidden', !show);
  if (!show) return;
  // Sit just below whatever banners are showing above the messages.
  // On phones they stack under the players panel in the top right.
  const pp = $('phonePlayers');
  // In the Relics look on phones they sit under the top bar (name, coins, day, players).
  const under = underRelicTop(box);
  box.style.top = (under > 0 ? under : isPhone() ? pp.offsetTop + pp.offsetHeight + 8 : $('messages').offsetTop + 10) + 'px';
  const sig = list.map((c) => c.id).join(',') + '|' + tilesCollapsed + '|' + tab + '|' + notes.join(',');
  if (box.dataset.sig === sig) return;
  const known = new Set((box.dataset.sig || '').split('|')[0].split(','));
  box.dataset.sig = sig;
  box.innerHTML = '';
  box.classList.toggle('collapsed', tilesCollapsed);
  // Press the open tab to fold the list away, the other one to switch to it.
  const press = (t) => {
    if (t === tab) tilesCollapsed = !tilesCollapsed;
    else {
      tilesTab = t;
      tilesCollapsed = false;
    }
    try {
      localStorage.setItem('tilesCollapsed', tilesCollapsed ? '1' : '0');
    } catch {}
    renderCluesBar();
  };
  const arrow = tilesCollapsed ? '▸' : '▾';
  const heads = el('div', 'tiles-heads');
  if (notes.length) {
    const nh = el('button', 'tiles-head notes-head' + (tab === 'notes' ? ' on' : ''), `📜 Notes (${notes.length})${tab === 'notes' ? ' ' + arrow : ''}`);
    nh.type = 'button';
    nh.title = 'Notes you have found. Only you can see them.';
    nh.onclick = () => press('notes');
    heads.append(nh);
  }
  if (list.length || !notes.length) {
    const head = el('button', 'tiles-head' + (tab === 'clues' ? ' on' : ''), `🔎 Clues (${list.length})${tab === 'clues' ? ' ' + arrow : ''}`);
    head.type = 'button';
    head.title = tilesCollapsed ? 'Show clues' : 'Hide clues';
    head.onclick = () => press('clues');
    heads.append(head);
  }
  box.append(heads);
  if (tilesCollapsed) return;
  const grid = el('div', 'tiles');
  if (tab === 'notes') {
    // Every story you hold a page of, with all its pages: the ones you miss are shown as missing.
    for (const st of NOTE_STORIES) {
      const got = st.parts.filter((p) => notes.includes(p)).length;
      if (!got) continue;
      grid.append(el('div', 'tile-story', `${st.title} · ${got}/${st.parts.length} found`));
      st.parts.forEach((p, i) => {
        const have = notes.includes(p);
        const t = el('button', 'tile note' + (have ? '' : ' missing'));
        t.type = 'button';
        t.append(el('div', 'tile-kicker', `📜 Page ${i + 1}/${st.parts.length}`), el('div', 'tile-text', have ? 'Click to read' : 'Missing'));
        t.onclick = () => openNote(p);
        grid.append(t);
      });
    }
    box.append(grid);
    return;
  }
  for (const c of list) {
    const t = el('button', 'tile ' + c.kind + (c.kind === 'check' ? ' ' + c.result : '') + (known.has(String(c.id)) ? '' : ' new'));
    t.type = 'button';
    const kicker = c.kind === 'task' ? '🌀 Your task' : c.kind === 'blackmail' ? '✉️ Blackmail · for you' : c.kind === 'interrogate' ? `🔦 Interrogation · ${c.about}` : c.kind === 'card' ? `🃏 Calling card · ${c.about}` : c.kind === 'check' ? `🔒 Your investigation` : `📜 ${c.about}`;
    t.append(el('div', 'tile-kicker', kicker), el('div', 'tile-text', c.text));
    t.title = 'Click to read';
    t.onclick = () => showClue(c, false);
    grid.append(t);
  }
  box.append(grid);
}

function confirmDeath(name, isDead) {
  openModal((card) => {
    card.append(el('div', 'note-icon', isDead ? '✨' : '💀'));
    card.append(el('h2', '', isDead ? `Bring ${name} back?` : `Mark ${name} as dead?`));
    card.append(
      el(
        'p',
        '',
        isDead
          ? 'They can talk in the chat again.'
          : state.phase === 'night'
            ? 'It is night, so the death (and any manifesto or calling card) is revealed when day starts.'
            : 'Everyone is told now, and their manifesto (and a calling card, if the killer picked them) is revealed.'
      )
    );
    const actions = el('div', 'actions');
    actions.append(
      btn('btn-ghost', 'Cancel', closeModal),
      btn(isDead ? 'btn-success' : 'btn-danger', isDead ? 'Bring back' : '💀 Mark dead', () => {
        socket.emit('mod:kill', name);
        closeModal();
      })
    );
    card.append(actions);
  });
}

// ---------- Sunrise result ----------
socket.on('night:result', ({ victims, lines = [], killer = 'night' }) => {
  if (victims.length) setTimeout(() => window.PixelScene?.event('death'), 400);
  const show = () =>
    openModal((card) => {
      card.append(el('div', 'note-icon', victims.length ? '☠️' : '🌅'));
      if (victims.length) {
        card.append(el('h2', '', victims.length === 1 ? `${victims[0]} was killed in the night` : `${victims.join(' and ')} were killed in the night`));
        card.append(killVideo(killer));
        for (const l of lines) card.append(el('p', 'death-line', l));
        card.append(el('p', 'hint', victims.some((v) => key(v) === key(me)) ? 'You are dead. You can only talk to the moderator now.' : (dkMode() ? 'They can no longer speak in Gotham.' : 'They can no longer speak in the village.')));
      } else {
        card.append(el('h2', '', 'No victim'));
        card.append(el('p', '', dkMode() ? 'Gotham wakes up. Nobody died last night.' : 'The village wakes up. Nobody died last night.'));
      }
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  // Let any open pop-up finish first; clue reveals queue up behind this one.
  if ($('modal').classList.contains('hidden')) show();
  else clueQueue.unshift({ __result: show });
});

// ---------- Moderator overview: alive, dead, living roles ----------
function isDeadName(n) {
  return state.dead?.includes(key(n)) || state.users.some((u) => key(u.name) === key(n) && u.muted);
}
function renderModOverview() {
  const box = $('modOverview');
  // The alive / dead overview is no longer shown: dead players are greyed out in the players box,
  // and the ability players are listed in the left corner.
  const show = false;
  box.classList.add('hidden');
  // Killer vs Wolf label on the answer button.
  const single = state.modView?.wolfCount === 1;
  $('checkWolfLabel').textContent = sickoMode() ? 'Sicko' : single ? 'Killer' : 'Wolf';
  $('checkWolfImg').src = `img/roles/sm/${sickoMode() ? 'sicko' : single ? 'serialkiller' : 'werewolf'}.webp`;
  if (!show) return;
  const roles = state.modView?.roles || {};
  const players = state.users.filter((u) => !u.moderator);
  const alive = players.filter((u) => !isDeadName(u.name));
  const dead = players.filter((u) => isDeadName(u.name));
  const sig = JSON.stringify([alive.map((u) => u.name), dead.map((u) => u.name), roles]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  const panel = (title, cls, items) => {
    const p = el('div', 'ov-box ' + cls);
    p.append(el('div', 'ov-title', `${title} (${items.length})`));
    const list = el('div', 'ov-list');
    if (!items.length) list.append(el('span', 'ov-empty', 'Nobody'));
    for (const it of items) list.append(it);
    p.append(list);
    return p;
  };
  const chip = (name) => {
    const c = el('span', 'ov-chip');
    const r = roles[key(name)];
    if (r) c.append(roleIcon(r));
    c.append(document.createTextNode(' ' + name));
    return c;
  };
  const counts = {};
  for (const u of alive) {
    const r = roles[key(u.name)];
    if (r) counts[r] = (counts[r] || 0) + 1;
  }
  const order = ['dkjoker', 'harley', 'ivy', 'clayface', 'werewolf', 'serialkiller', 'joker', 'demon', 'crookedcop', 'stalker', 'watcher', 'watcher2', 'alien', 'alienspawn', 'doctor', 'detective', 'officer', 'prostitute', 'prophet', 'cupid', 'vigilante', 'batman', 'mother', 'father', 'son', 'civilian'];
  const roleItems = order.filter((r) => counts[r]).map((r) => roleLabel('ov-chip role', r, `${counts[r]} × ${ROLE[r].label}`));
  box.append(panel('🟢 Alive', 'alive', alive.map((u) => chip(u.name))), panel('💀 Dead', 'dead', dead.map((u) => chip(u.name))), panel('🎭 Roles still alive', 'roles', roleItems));
}

window.addEventListener('resize', () => state && renderCluesBar());

// ---------- Start menu (before a game) ----------
let startMinimized = false;
let randomizeOnStart = true;
let charAfterJoin = false;
let lastScenePick = null;
// What the village square needs to know (all of it public): is a game running, and who is on trial.
function sceneInfo(s) {
  // The Trials: the role cards this player may see face up (their own, their pack's, their family's).
  const known = {};
  if (s.me?.role) known[key(s.me.name)] = s.me.role;
  for (const [k, r] of Object.entries(s.me?.packRoles || {})) known[k] = r;
  for (const f of s.me?.family || []) known[key(f.name)] = f.role;
  for (const [k, r] of Object.entries(s.modView?.roles || {})) known[k] = r;
  const lookOf = (k) => (k === key(s.me?.name || '') ? s.me?.look : s.modView?.looks?.[k] ?? s.me?.packLooks?.[k]);
  // The Trials: everyone else looks like a Villager (each with their own villager picture).
  if (s.mode === 'trials' && s.covers) {
    for (const [k, n] of Object.entries(s.covers)) if (!known[k]) known[k] = { cover: n };
  }
  const cards = Object.fromEntries(
    Object.entries(known)
      .filter(([, r]) => r?.cover != null)
      .map(([k, r]) => [k, { img: trialImg('civilian', r.cover), label: ROLE.civilian.label, full: true, art: 'villager' }])
      .concat(Object.entries(known)
      .filter(([, r]) => r && ROLE[r])
      .map(([k, r]) => [k, s.mode === 'trials' && trialImg(r, lookOf(k)) ? { img: trialImg(r, lookOf(k)), label: ROLE[r].label, full: true, art: TRIAL_ART[r] } : { img: ROLE_IMG[r], label: ROLE[r].label }]))
  );
  return { running: s.gameState === 'running', day: (s.nightNumber || 0) + (s.phase === 'night' ? 0 : 1), night: s.phase === 'night', me: s.me?.name, cards, game: s.cards, trial: s.trial ? { accused: s.trial.accused, open: s.trial.open, result: s.trial.result, votes: s.trial.votes } : null };
}

// ---------- Menu music ----------
// Plays while the main menu (or the character select) is open, and fades out in the game.
// Each player can turn it off in the menu; that choice is remembered on their device.
let musicOn = (() => {
  try {
    return localStorage.getItem('menuMusic') !== 'off';
  } catch {
    return true;
  }
})();
const MUSIC_VOLUME = 0.35;
const menuMusic = new Audio('audio/menu.mp3?v=1');
menuMusic.loop = true;
menuMusic.preload = 'auto';
let musicGain = null; // Web Audio volume control (iPhones ignore the audio element's own volume)
let musicWant = false;
let musicFade = null;
function musicLevel(v) {
  if (musicGain) musicGain.gain.value = v;
  else menuMusic.volume = v;
}
function musicSetup() {
  if (musicGain !== null) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const g = ctx.createGain();
    g.gain.value = 0;
    ctx.createMediaElementSource(menuMusic).connect(g).connect(ctx.destination);
    musicGain = g;
    musicGain.ctx = ctx;
  } catch {
    musicGain = false;
    menuMusic.volume = 0;
  }
}
// The app is in the background (another app, the home screen, a locked phone, another tab).
const appAway = () => document.hidden || document.visibilityState !== 'visible';
function setMenuMusic(want) {
  want = want && musicOn;
  // Remember that the menu wants music, but never start it while the app is in the background.
  if (appAway()) {
    musicWant = want;
    return;
  }
  if (want === musicWant && (!want || !menuMusic.paused)) return;
  musicWant = want;
  musicSetup();
  if (want) {
    musicGain?.ctx?.resume?.().catch(() => {});
    menuMusic.play().catch(() => {}); // blocked until the first tap: retried below
  }
  clearInterval(musicFade);
  const target = want ? MUSIC_VOLUME : 0;
  let v = musicGain ? musicGain.gain.value : menuMusic.volume;
  musicFade = setInterval(() => {
    v += Math.sign(target - v) * 0.02;
    if (Math.abs(target - v) <= 0.02) {
      v = target;
      clearInterval(musicFade);
      if (!musicWant) menuMusic.pause();
    }
    musicLevel(v);
  }, 40);
}
// Browsers only allow sound after the player has tapped or typed something.
for (const ev of ['pointerdown', 'keydown']) {
  document.addEventListener(ev, () => {
    if (musicWant && menuMusic.paused) {
      musicWant = false;
      setMenuMusic(true);
    }
  });
}
// No music while the app is in the background: stop it, and only start again on coming back.
function musicAway() {
  menuMusic.pause();
  musicGain?.ctx?.suspend?.().catch(() => {});
}
function musicBack() {
  if (appAway() || !musicWant || !musicOn) return;
  musicGain?.ctx?.resume?.().catch(() => {});
  menuMusic.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => (appAway() ? musicAway() : musicBack()));
window.addEventListener('pagehide', musicAway);
window.addEventListener('pageshow', musicBack);
document.addEventListener('freeze', musicAway);

// ---------- Main menu (before a game) ----------
// A simple stack of big buttons. Each one opens its own page with a Back button.
let menuClosed = false; // the player went to the chat; a button in the chat brings the menu back
let menuWasWaiting = false;
let menuBots = 4;
let menuPage = 'home';
let menuInGame = false; // opened during a game by tapping your name
function openMainMenu() {
  closeDrawers();
  if (state.gameState === 'waiting') menuClosed = false;
  else menuInGame = true;
  menuPage = 'home';
  $('mainMenu').dataset.sig = '';
  renderAll(false);
}
function closeMainMenu() {
  menuClosed = true;
  menuInGame = false;
  renderAll(false);
} // 'home' | 'mode' | 'mod' | 'players' | 'roles'
function menuGo(page) {
  menuPage = page;
  $('mainMenu').dataset.sig = '';
  $('mmCard').scrollTop = 0;
  renderMainMenu();
}
// Line icons for the main menu rows.
const MM_ICONS = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9"/><circle cx="12" cy="12" r="6.6"/>',
  book: '<path d="M12 6.5C10 5 7 4.6 3.5 5v13c3.5-.4 6.500 0 8.500 1.500 2-1.500 5-1.900 8.500-1.500V5C17 4.600 14 5 12 6.500zM12 6.500v13"/>',
  people: '<circle cx="12" cy="8" r="3.200"/><path d="M5.500 19c.500-3.600 3-5.500 6.500-5.500s6 1.900 6.500 5.500z"/><circle cx="5" cy="10" r="2.200"/><circle cx="19" cy="10" r="2.200"/><path d="M1.800 17.500c.300-2 1.500-3.300 3.400-3.600M22.200 17.500c-.300-2-1.500-3.300-3.400-3.600"/>',
  mask: '<path d="M4 5c5 1.500 11 1.500 16 0v6c0 5-3.500 8.500-8 9-4.500-.500-8-4-8-9z"/><path d="M7.500 10.500c1-.900 2.200-.900 3.200 0M13.300 10.500c1-.900 2.200-.900 3.200 0M8.500 14.500c2 1.800 5 1.800 7 0"/>',
  sliders: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="8" cy="17" r="2" fill="currentColor"/>',
  chat: '<path d="M4 5.500h16v10.500H10l-4.500 3.500V16H4z"/><path d="M8.500 10.800h.01M12 10.800h.01M15.500 10.800h.01" stroke-width="2.600"/>',
  shield: '<path d="M12 3l7.500 2.800v5.700c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V5.800z"/>',
  wait: '<path d="M7 3.500h10M7 20.500h10M8 3.500c0 5 8 5.500 8 8.500s-8 3.500-8 8.500M16 3.500c0 5-8 5.500-8 8.500s8 3.500 8 8.500"/>',
  home: '<path d="M4 11.5 12 4.5l8 7V20h-5.5v-5h-5v5H4z" fill="currentColor"/>',
  pad: '<path d="M7 8h10a4.500 4.500 0 0 1 4.400 5.400l-.700 3.400a2.300 2.300 0 0 1-4 1L15 16H9l-1.700 1.800a2.300 2.300 0 0 1-4-1l-.700-3.400A4.500 4.500 0 0 1 7 8z"/><path d="M7.500 11v3M6 12.500h3M15.500 11.500h.01M17.500 13.500h.01" stroke-width="2"/>',
};
function mmIcon(name) {
  const s = el('span', 'mm-ico');
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MM_ICONS[name] || ''}</svg>`;
  return s;
}
// The game modes: id, name, what it is, picture.
// The modes that are done. The others can still be picked, but are shown gray and marked "Not finished".
const modeDone = (m) => ['classic', 'relics', 'darkknight'].includes(m);
const MENU_MODES = [
  ['classic', 'Original', 'The classic werewolf game. The wolves must kill everyone without being found out. Everyone else must unmask the killers and bring peace back to the village.', 'werewolf'],
  ['darkknight', 'The Dark Knight', 'The Joker and his villains want to bring chaos to Gotham. Stop him as Batman and his allies, or spread havoc as the Joker.', 'dkjoker'],
  ['relics', 'Relics', 'The Original game, with more to the night. Slip out to explore the forest, the graveyard or the haunted manor for coins and relics instead of using your ability.', 'mode-relics'],
  ['sicko', 'Sicko', 'There is only one villain, and he is watching. Find the Sicko before he is done with the village.', 'sicko'],
  ['trials', 'The Trials', 'The Witches are gathering for a dark ritual. Expose them before it is complete, or hide among the villagers and see it through.', 'mode-trials'],
];
// A big menu button: icon, title and a small line under it.
// Settings → Code: a box to type a code in. "wipe" kicks everyone and makes you the moderator.
function openCodeBox() {
  closeMainMenu();
  openModal((card) => {
    card.append(el('div', 'note-icon', '⌨️'), el('h2', '', 'Code'));
    const form = el('form', 'code-form');
    const inp = el('input');
    inp.type = 'text';
    inp.placeholder = 'Type a code';
    inp.autocomplete = 'off';
    inp.autocapitalize = 'off';
    inp.spellcheck = false;
    inp.maxLength = 40;
    const out = el('p', 'hint', '');
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!inp.value.trim()) return;
      socket.once('code:result', (r) => {
        out.textContent = r.text;
        if (r.ok) setTimeout(closeModal, 1400);
      });
      socket.emit('code:enter', inp.value);
      inp.value = '';
    };
    const row = el('div', 'actions');
    const go = btn('btn-primary', 'Enter', () => {});
    go.type = 'submit';
    row.append(go, btn('btn-ghost', 'Close', closeModal));
    form.append(inp, out, row);
    card.append(form);
    setTimeout(() => inp.focus(), 50);
  });
}
function menuTab(icon, title, sub, onClick, cls = '') {
  const b = el('button', 'mm-tab ' + cls);
  b.type = 'button';
  const ic = el('span', 'mm-tab-icon');
  if (icon instanceof Node) ic.append(icon);
  else ic.textContent = icon;
  const t = el('span', 'mm-tab-text');
  t.append(el('b', '', title));
  if (sub) t.append(el('span', '', sub));
  b.append(ic, t, el('span', 'mm-tab-arrow', '›'));
  b.onclick = onClick;
  return b;
}
// What still stops the moderator from starting, or null.
function menuStartProblem(players, cfg) {
  if (!players.length) return 'Wait for players to join, or add some bots.';
  const fam = !dkMode() && familyOn(cfg, players.length);
  const special = dkMode() ? dkSpecial(cfg) : specialCount(cfg, fam);
  if (randomizeOnStart && special > players.length) return `${special} special roles but only ${players.length} player${players.length === 1 ? '' : 's'}. Change the roles or add bots.`;
  if (!dkMode() && randomizeOnStart && cfg.werewolf < 1) return 'Add at least one Werewolf in Roles.';
  return null;
}
function renderMainMenu() {
  const menu = $('mainMenu');
  const waiting = !!me && state.gameState === 'waiting';
  // Back from a game: the menu opens again, on its first page.
  if (waiting && !menuWasWaiting) {
    menuClosed = false;
    menuPage = 'home';
  }
  // A game started: the menu closes (it can be opened again by tapping your name).
  if (!waiting && menuWasWaiting) menuInGame = false;
  menuWasWaiting = waiting;
  const show = !!me && (waiting ? !menuClosed : menuInGame);
  setMenuMusic(show || !$('charSelect').classList.contains('hidden'));
  // The menu covers the village: stop drawing it until the menu closes.
  window.PixelScene?.setPaused?.(show || !$('charSelect').classList.contains('hidden'));
  // The entrance animation only plays when the menu opens, not on every redraw.
  if (show && menu.classList.contains('hidden')) {
    const mc = $('mmCard');
    mc.classList.add('mm-anim');
    clearTimeout(mc._anim);
    mc._anim = setTimeout(() => mc.classList.remove('mm-anim'), 450);
  }
  menu.classList.toggle('hidden', !show);
  document.body.classList.toggle('menu-open', show);
  if (!show) {
    menu.dataset.sig = '';
    return;
  }
  const players = state.users.filter((u) => !u.moderator);
  const mineChar = myCharacter();
  const cfg = state.modView?.roleConfig;
  // Pages only the moderator has.
  if (!amMod() && ['mod', 'roles', 'settings', 'filters'].includes(menuPage)) menuPage = 'home';
  const sig = JSON.stringify([menuPage, state.users, state.moderator, amMod(), state.mode, cfg, randomizeOnStart, menuBots, mineChar, state.gameState, state.modView?.detectiveMode, waiting, state.display, myFilters, musicOn, sfxOn]);
  if (menu.dataset.sig === sig) return;
  menu.dataset.sig = sig;
  const card = $('mmCard');
  for (const im of card.querySelectorAll('img[data-keep]')) picPark().append(im); // kept pictures go back to their shelf
  card.classList.toggle('mm-home', menuPage === 'home');
  card.classList.toggle('mm-setup', menuPage === 'roles');

  // Title. The logo block is built once and never taken off the page while the menu is redrawn,
  // so it cannot blink away and make everything under it jump.
  const dkHead = dkMode() && menuPage !== 'home';
  let keep = renderMainMenu._head;
  if (!keep) {
    keep = renderMainMenu._head = el('div', 'mm-head mm-head-logo');
    const lg = el('div', 'game-logo mm-logo-pic');
    lg.setAttribute('role', 'img');
    lg.setAttribute('aria-label', 'Calling Card');
    keep.append(lg, el('div', 'mm-tagline'));
  }
  for (const ch of [...card.children]) if (ch !== keep || dkHead) ch.remove();
  if (dkHead) {
    const head = el('div', 'mm-head');
    const logo = el('div', 'mm-logo');
    logo.innerHTML = ART.dkbatman;
    head.append(logo, el('h1', '', 'The Dark Knight'), el('div', 'mm-tagline', 'Gotham needs a hero tonight'));
    card.append(head);
  } else {
    keep.lastChild.textContent = dkMode() ? 'Gotham needs a hero tonight' : trialsMode() ? 'The Trials · trust no one at the table' : 'Trust no one around the fire';
    if (keep.parentNode !== card) card.prepend(keep);
  }

  const page = el('div', 'mm-page');
  card.append(page);
  const back = (title) => {
    const row = el('div', 'mm-pagehead');
    // Pages inside the moderator's Game settings go back there.
    const up = amMod() && ['roles', 'mod', 'filters'].includes(menuPage) ? 'settings' : 'home';
    row.append(btn('btn-ghost mm-back', '← Back', () => menuGo(up)), el('h2', '', title));
    page.append(row);
  };

  if (menuPage === 'home') {
    const c = (window.CHARACTERS || []).find((x) => x.id === mineChar);
    // 1. Start game (or what's needed first). During a game: back to the game.
    if (!waiting) {
      page.append(menuTab(mmIcon('play'), 'Back to the game', state.gameState === 'running' ? `Day ${(state.nightNumber || 0) + (state.phase === 'night' ? 0 : 1)} · ${state.phase === 'night' ? 'night' : 'day'}` : 'Roles are being handed out', closeMainMenu, 'mm-main mt-play'));
    } else if (!state.moderator) {
      page.append(menuTab(mmIcon('shield'), 'Become moderator', 'Someone has to run the game before it can start', () => socket.emit('mod:claim'), 'mm-main mt-claim'));
    } else if (amMod()) {
      const problem = menuStartProblem(players, cfg);
      const start = menuTab(mmIcon('play'), 'Start game', problem || `${players.length} player${players.length === 1 ? '' : 's'} · ${randomizeOnStart ? 'random roles' : 'you hand out the roles'}`, () => !problem && socket.emit('game:start', { randomize: randomizeOnStart }), 'mm-main mt-play');
      start.disabled = !!problem;
      page.append(start);
    } else {
      const w = el('div', 'mm-tab mm-main mm-waiting');
      w.append(Object.assign(el('span', 'mm-tab-icon'), { innerHTML: '' }), Object.assign(el('span', 'mm-tab-text'), { innerHTML: '' }));
      w.firstChild.append(mmIcon('wait'));
      w.lastChild.append(el('b', '', 'Waiting to start'), el('span', '', `${state.moderator} starts the game`));
      page.append(w);
    }
    // 2. Moderator: everything that changes the game sits in Game settings. Players see the game mode.
    const modeIcon = el('img');
    modeIcon.src = sickoMode() ? 'img/roles/sicko.webp' : relicsMode() ? 'img/roles/mode-relics.webp' : trialsMode() ? 'img/roles/mode-trials.webp' : ROLE_IMG[dkMode() ? 'dkjoker' : 'werewolf'];
    modeIcon.alt = '';
    if (amMod()) page.append(menuTab(mmIcon('gear'), 'Game settings', 'Game setup · filters · background · moderator', () => menuGo('settings'), 'mt-settings'));
    page.append(menuTab(modeIcon, 'Game mode', amMod() ? `${modeName()} · tap to change` : modeName(), () => menuGo('mode'), 'mt-mode'));
    if (waiting && window.Tut && !state.me?.testing) page.append(menuTab('🎓', 'Tutorial', 'Learn the game in a short practice round', () => menuGo('tutorial'), 'mt-tutorial'));
    page.append(menuTab(mmIcon('book'), 'Role overview', 'Every role in this game mode and what it does', () => menuGo('overview'), 'mt-overview'));
    page.append(menuTab(mmIcon('people'), amMod() ? 'Players & bots' : 'Players', `${players.length} joined${state.users.some((u) => u.bot) ? ' · with bots' : ''}`, () => menuGo('players'), 'mt-players'));
    // The masks are painted on the icon box by the stylesheet, so a redraw cannot make them blink.
    const charIcon = '';
    const charTab = menuTab(charIcon, 'Choose character', trialsMode() ? 'The Trials has no characters' : c ? c.name : 'Random villager', openCharSelect, 'mt-char');
    charTab.disabled = trialsMode();
    page.append(charTab);
    if (!amMod() && state.moderator) {
      const m = el('p', 'mm-note', `🛡️ ${state.moderator} is the moderator.`);
      page.append(m);
    }
    // Your own settings: music and filters.
    page.append(menuTab(mmIcon('sliders'), 'Settings', `Music ${musicOn ? 'on' : 'off'} · filters ${state.display?.filters === false ? 'off for everyone' : myFilters ? 'on' : 'off'}`, () => menuGo('prefs'), 'mt-prefs'));
    if (waiting) page.append(menuTab(mmIcon('chat'), 'Go to chat', 'Talk while you wait · tap your name to come back', closeMainMenu, 'mm-quiet mt-chat'));
    // The rows sit in one panel, the game mode in a panel beside it (wide screens).
    const rows = el('div', 'mm-panel mm-rows');
    rows.append(...page.childNodes);
    const gm = el('div', 'mm-panel mm-gm');
    const cur = Math.max(0, MENU_MODES.findIndex((x) => x[0] === (state.mode || 'classic')));
    const [, gName, gDesc, gArt] = MENU_MODES[cur];
    const canPick = amMod() && waiting;
    const gHead = el('button', 'mm-gm-head');
    gHead.type = 'button';
    gHead.append(mmIcon('pad'), el('b', '', 'Game mode'), el('span', 'mm-gm-cur', gName), el('span', 'mm-gm-caret', '⌄'));
    gHead.onclick = () => menuGo('mode');
    const gArtBox = el('div', 'mm-gm-art gm-' + MENU_MODES[cur][0]);
    // Every mode has a wide painting. They are made once and kept ready (see modePic), so changing
    // mode shows the picture straight away instead of loading it again.
    const gWide = MODE_WIDE[MENU_MODES[cur][0]];
    let gImg;
    if (gWide) {
      gArtBox.classList.add('gm-wide');
      gImg = modePic(MENU_MODES[cur][0]);
    } else {
      gImg = el('img');
      gImg.src = ROLE_IMG[gArt] || `img/roles/${gArt}.webp`;
      gImg.alt = '';
      gImg.draggable = false;
    }
    gArtBox.append(gImg);
    if (!modeDone(MENU_MODES[cur][0])) {
      gArtBox.classList.add('gm-wip');
      gArtBox.append(el('span', 'mm-wip', 'Not finished'));
    }
    // Only the picture and text fade when the mode changes; nothing else moves.
    if (renderMainMenu._gm !== undefined && renderMainMenu._gm !== cur) gm.classList.add('gm-swap');
    renderMainMenu._gm = cur;
    const gFoot = el('div', 'mm-gm-foot');
    const step = (d, label, sym) => {
      const b = el('button', 'mm-gm-arrow', sym);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.disabled = !canPick;
      b.onclick = () => {
        if (!canPick) return;
        const next = MENU_MODES[(cur + d + MENU_MODES.length) % MENU_MODES.length][0];
        socket.emit('mode:set', next);
        // show the new mode at once; the server's answer follows and agrees
        state.mode = next;
        $('mainMenu').dataset.sig = '';
        renderMainMenu();
      };
      return b;
    };
    const dots = el('div', 'mm-gm-dots');
    MENU_MODES.forEach((x, i) => dots.append(el('i', i === cur ? 'on' : '')));
    gFoot.append(step(-1, 'Previous game mode', '‹'), dots, step(1, 'Next game mode', '›'));
    gm.append(gHead, gArtBox, el('h3', 'mm-gm-name', gName), el('p', 'mm-gm-desc', gDesc));
    if (!canPick) gm.append(el('p', 'mm-gm-hint', waiting ? 'The moderator picks the game mode.' : 'The game mode can be changed between games.'));
    gm.append(gFoot);
    page.classList.add('mm-split');
    page.append(rows, gm);
  } else if (menuPage === 'prefs') {
    back('Settings');
    // Filters: your own switch (the moderator can turn them off for everyone).
    const modOff = state.display?.filters === false;
    const ft = menuTab('✨', 'Filters', modOff ? 'Turned off for everyone by the moderator' : myFilters ? 'On · the look of your role on your screen · tap to turn off' : 'Off · tap to turn the look of your role back on', () => {
      if (modOff) return;
      myFilters = !myFilters;
      try {
        localStorage.setItem('roleFilters', myFilters ? 'on' : 'off');
      } catch {}
      fxRole = undefined;
      renderRoleFx();
      $('mainMenu').dataset.sig = '';
      renderMainMenu();
    }, 'mt-filters');
    ft.disabled = modOff && !amMod();
    page.append(ft);
    page.append(menuTab(musicOn ? '🎵' : '🔇', 'Music', musicOn ? 'On · tap to turn off' : 'Off · tap to turn on', () => {
      musicOn = !musicOn;
      try {
        localStorage.setItem('menuMusic', musicOn ? 'on' : 'off');
      } catch {}
      setMenuMusic(true);
      $('mainMenu').dataset.sig = '';
      renderMainMenu();
    }, 'mt-music'));
    page.append(menuTab(sfxOn ? '🔔' : '🔕', 'Button sounds', sfxOn ? 'On · a tick when you hover and a pop when you click · tap to turn off' : 'Off · tap to turn on', () => {
      sfxOn = !sfxOn;
      try {
        localStorage.setItem('hoverSound', sfxOn ? 'on' : 'off');
      } catch {}
      $('mainMenu').dataset.sig = '';
      renderMainMenu();
    }, 'mt-sfx'));
    page.append(menuTab('⌨️', 'Code', 'Type a code', openCodeBox, 'mt-code'));
  } else if (menuPage === 'settings') {
    back('Game settings');
    page.append(menuTab('🎭', 'Game setup', randomizeOnStart ? 'Roles and difficulty · random roles at start' : 'Roles and difficulty · you hand out the roles', () => menuGo('roles'), 'mt-roles'));
    const modOff = state.display?.filters === false;
    page.append(menuTab('✨', 'Filters', `Role filters ${modOff ? 'off' : 'on'} · Batman filter ${state.display?.batman === false ? 'off' : 'on'}`, () => menuGo('filters'), 'mt-filters-all'));
    const pix = state.display?.background !== 'video';
    page.append(menuTab('🖼️', 'Background for everyone', pix ? 'Live pixel village · tap for the videos' : 'Videos · tap for the live pixel village', () => socket.emit('display:set', { background: pix ? 'video' : 'pixel' }), 'mt-bg'));
    page.append(menuTab('🛡️', 'Moderator', 'You run the game · hand over or step down', () => menuGo('mod'), 'mt-modr'));
    const seat = state.modView?.testSeat;
    page.append(menuTab('🧪', 'Test as a player', seat ? `${seat.name}${seat.role ? ' · ' + (ROLE[seat.role]?.label || seat.role) : ''} · tap to play or change role` : 'Play any role yourself, on this screen', openTestBox, 'mt-test'));
  } else if (menuPage === 'filters') {
    back('Filters');
    const modOff = state.display?.filters === false;
    page.append(menuTab('🎨', 'Role filters', modOff ? 'Off for all players · tap to allow them again' : 'On · each player can still turn theirs off · tap to turn off for all', () => socket.emit('display:set', { filters: modOff }), 'mt-filters'));
    const bat = state.display?.batman !== false;
    const batIcon = el('img');
    batIcon.src = ROLE_IMG[bat ? 'batman' : 'punisher'];
    batIcon.alt = '';
    page.append(menuTab(batIcon, 'Batman filter', bat ? 'On · the family turns into the Joker, the Vigilante and Batman · tap to turn off' : 'Off · the family turns into the Maniac, the Vigilante and the Private Investigator · tap to turn on', () => socket.emit('display:set', { batman: !bat }), 'mt-batfilter'));
    page.append(el('p', 'mm-note', 'The Batman filter is for the Original game mode. The Dark Knight always uses its own roles.'));
  } else if (menuPage === 'mode') {
    back('Game mode');
    for (const [m, title, desc, art] of MENU_MODES) {
      const on = (state.mode || 'classic') === m;
      const img = el('img');
      img.src = ROLE_IMG[art] || `img/roles/${art}.webp`;
      img.alt = '';
      const b = menuTab(img, title + (on ? '  ✓' : ''), desc, () => amMod() && socket.emit('mode:set', m), 'mm-mode' + (on ? ' on' : ''));
      if (!modeDone(m)) {
        b.classList.add('wip');
        b.append(el('span', 'mm-wip', 'Not finished'));
      }
      b.disabled = (!amMod() || !waiting) && !on;
      if (!waiting) b.onclick = null;
      page.append(b);
    }
    if (!waiting) page.append(el('p', 'mm-note', 'The game mode can be changed between games.'));
    else if (!amMod()) page.append(el('p', 'mm-note', 'The moderator picks the game mode.'));
  } else if (menuPage === 'tutorial') {
    back('Tutorial');
    page.append(el('p', 'mm-note', 'A short practice round against scripted villagers. Nobody else sees it, and you can leave at any time.'));
    // Only these have a tutorial so far; the rest are locked.
    const READY = { relics: true, classic: false };
    for (const [m, title, desc, art] of MENU_MODES) {
      const open = m in READY;
      const img = el('img');
      img.src = ROLE_IMG[art] || `img/roles/${art}.webp`;
      img.alt = '';
      const b = menuTab(img, open ? title : '🔒 ' + title, open ? (READY[m] ? desc : 'Coming next. Play the Relics tutorial first: it teaches the Original game too.') : 'Locked', () => {
        if (!open) return;
        if (!READY[m]) return toast('The Original tutorial is coming next. Try the Relics one: it teaches the same basics.');
        Tut.start(m);
      }, 'mm-mode mt-tut' + (open ? '' : ' locked'));
      b.disabled = !open;
      page.append(b);
    }
  } else if (menuPage === 'overview') {
    back('Role overview');
    page.append(el('p', 'mm-note', 'Tap a role to see what it does.'));
    for (const [side, team, roles] of roleTeams()) {
      const sec = el('div', 'ro-team ' + side);
      const title = el('div', 'ro-title', team);
      const logo = teamLogo(side);
      // the team's logo stands in for the emoji at the start of its name
      if (logo) title.replaceChildren(logo, document.createTextNode(team.replace(/^\S+\s/, '')));
      sec.append(title);
      const grid = el('div', 'ro-grid');
      for (const r of roles) {
        const b = el('button', 'ro-role');
        b.type = 'button';
        const img = el('img');
        img.src = ROLE_IMG[r];
        img.alt = '';
        b.append(img, el('span', '', ROLE[r].label));
        b.onclick = () => openModal((card) => roleCard(card, r, true));
        grid.append(b);
      }
      sec.append(grid);
      page.append(sec);
    }
  } else if (menuPage === 'players') {
    back(amMod() ? 'Players & bots' : 'Players');
    const chips = el('div', 'mm-players');
    if (!players.length) chips.append(el('span', 'mm-note', 'Nobody yet. Share the link!'));
    for (const u of players) {
      const chip = el('span', 'mm-player' + (key(u.name) === key(me) ? ' me' : ''));
      chip.append(avatar(u.name, 'sm'), document.createTextNode(u.name + (u.bot ? ' 🤖' : '')));
      chips.append(chip);
    }
    page.append(chips);
    if (amMod()) {
      const row = el('div', 'mm-row');
      const sel = el('select');
      sel.setAttribute('aria-label', 'Number of bots');
      for (let i = 1; i <= 10; i++) sel.append(Object.assign(el('option', '', String(i)), { value: String(i), selected: i === menuBots }));
      sel.onchange = () => (menuBots = Number(sel.value));
      row.append(sel, btn('btn-soft', '🤖 Add bots', () => socket.emit('bots:add', menuBots)));
      if (state.users.some((u) => u.bot)) row.append(btn('btn-ghost', 'Remove bots', () => socket.emit('bots:remove')));
      page.append(row, el('p', 'mm-note', 'Bots are fake players for testing. They get roles and vote.'));
    }
  } else if (menuPage === 'roles') {
    buildGameSetup(page);
  } else if (menuPage === 'mod') {
    back('Moderator');
    page.append(el('p', 'mm-note', '⭐ You run the game. You can also change this during the game from the side panel.'));
    const others = state.users.filter((u) => !u.moderator && !u.bot);
    if (others.length) {
      const row = el('div', 'mm-row');
      const sel = el('select');
      sel.setAttribute('aria-label', 'Hand the moderator role to');
      for (const u of others) sel.append(Object.assign(el('option', '', u.name), { value: u.name }));
      row.append(sel, btn('btn-soft', 'Hand over', () => socket.emit('mod:transfer', sel.value)));
      page.append(row);
    }
    page.append(btn('btn-ghost btn-block', 'Step down', () => socket.emit('mod:stepDown')));
  }
}

socket.on('game:started', () => {
  window.PixelScene?.event('start');
  startMinimized = false;
  toast('🎮 The game has started!');
});
function renderStartScreen() {
  const box = $('startScreen');
  // Before a game the main menu does the job; in the chat there's only a button back to it.
  if (state.gameState === 'waiting') {
    const showBtn = false; // the main menu opens by tapping your name
    box.classList.toggle('hidden', !showBtn);
    document.body.classList.remove('start-open');
    const sig = 'menu|' + showBtn + '|' + state.users.length;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.innerHTML = '';
    box.classList.add('minimized');
    if (showBtn) box.append(btn('btn-primary', `🏠 Main menu (${state.users.filter((u) => !u.moderator).length} joined) ▸`, () => { menuClosed = false; renderAll(false); }));
    return;
  }
  box.classList.remove('minimized');
  const show = state.gameState !== 'running' && channel === 'lobby';
  box.classList.toggle('hidden', !show);
  // On phones the open start menu gets the whole chat area (the floating panels step aside).
  document.body.classList.toggle('start-open', show && !startMinimized);
  if (!show) return;
  const players = state.users.filter((u) => !u.moderator);
  const cfg = state.modView?.roleConfig;
  const assigning = state.gameState === 'assigning';
  const sig = JSON.stringify([startMinimized, randomizeOnStart, state.users, state.moderator, amMod(), cfg, state.gameState, assigning && state.modView?.roles]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  box.classList.toggle('minimized', startMinimized);
  if (startMinimized) {
    const label = assigning ? (amMod() ? 'Hand out roles' : 'Waiting for roles') : amMod() ? 'Start menu' : 'Waiting for the game';
    const b = btn('btn-primary', `🎮 ${label} (${players.length} joined) ▸`, () => {
      startMinimized = false;
      renderStartScreen();
    });
    box.append(b);
    return;
  }
  const card = el('div', 'start-card');
  const min = el('button', 'icon-btn start-min', '—');
  min.type = 'button';
  min.title = 'Minimize so you can chat';
  min.onclick = () => {
    startMinimized = true;
    renderStartScreen();
  };
  const logo = el('div', 'start-logo');
  logo.innerHTML = ART.night;
  if (dkMode()) logo.innerHTML = ART.dkbatman;
  card.append(min, logo, el('h2', '', dkMode() ? 'The Dark Knight' : 'Calling Card'));
  if (assigning) {
    renderAssigning(card, players);
    box.append(card);
    return;
  }
  card.append(el('p', 'start-sub', amMod() ? 'Wait for everyone to join, then start a new game.' : state.moderator ? `Waiting for ${state.moderator} to start the game…` : 'Waiting for someone to become the moderator…'));
  const who = el('div', 'start-players');
  who.append(el('div', 'start-label', `Players joined (${players.length})`));
  const chips = el('div', 'start-chips');
  if (!players.length) chips.append(el('span', 'hint', 'Nobody yet. Share the link!'));
  for (const u of players) {
    const c = el('span', 'start-chip');
    c.append(avatar(u.name, 'sm'), document.createTextNode(u.name + (u.bot ? ' 🤖' : '')));
    chips.append(c);
  }
  who.append(chips);
  card.append(who);
  // Game mode: the moderator picks it before the game starts; everyone sees which one it is.
  const modeRow = el('div', 'start-mode');
  modeRow.append(el('div', 'start-label', 'Game mode'));
  if (amMod()) {
    const seg = el('div', 'segmented');
    for (const [m, t] of [['classic', '🏡 Original'], ['darkknight', '🦇 The Dark Knight'], ['trials', '🕯️ The Trials'], ['relics', '🧭 Relics'], ['sicko', '🌀 Sicko']]) {
      const b = el('button', (state.mode || 'classic') === m ? 'on' : '', t + (modeDone(m) ? '' : ' (not finished)'));
      b.type = 'button';
      b.onclick = () => socket.emit('mode:set', m);
      seg.append(b);
    }
    modeRow.append(seg);
  } else modeRow.append(el('div', 'start-mode-name', dkMode() ? '🦇 The Dark Knight' : '🏡 Original'));
  card.append(modeRow);
  if (amMod() && cfg) {
    const fam = !dkMode() && familyOn(cfg, players.length);
    const special = dkMode() ? dkSpecial(cfg) : specialCount(cfg, fam);
    const setup = el('div', 'start-setup');
    const civ = Math.max(players.length - special, 0);
    const parts = dkMode() ? [
      ['dkjoker', 'The Joker'],
      ...['harley', 'ivy', 'clayface'].filter((r) => cfg[r]).map((r) => [r, ROLE[r].label]),
      ...(cfg.doctor ? [['doctor', `${cfg.doctor > 1 ? cfg.doctor + ' × ' : ''}Thomas Wayne`]] : []),
      ...(cfg.detective ? [['detective', `${cfg.detective > 1 ? cfg.detective + ' × ' : ''}The Batman`]] : []),
      ...(cfg.officer ? [['officer', `${cfg.officer > 1 ? cfg.officer + ' × ' : ''}Commissioner Gordon`]] : []),
      ['civilian', `${civ} Citizen${civ === 1 ? '' : 's'}`],
    ] : [
      ...(fam ? [['mother', 'Mother'], ['father', 'Father'], ['son', 'Son']] : []),
      [cfg.werewolf === 1 ? 'serialkiller' : 'werewolf', cfg.werewolf === 1 ? '1 Serial Killer' : `${cfg.werewolf} Werewolves`],
      ['doctor', `${cfg.doctor} Doctor${cfg.doctor === 1 ? '' : 's'}`],
      ['detective', `${cfg.detective} Detective${cfg.detective === 1 ? '' : 's'}`],
      ...(cfg.officer ? [['officer', `${cfg.officer} Officer${cfg.officer === 1 ? '' : 's'}`]] : []),
      ['civilian', `${civ} Civilian${civ === 1 ? '' : 's'}`],
    ];
    const row = el('div', 'start-roles');
    for (const [r, t] of parts) row.append(roleLabel('start-role', r, t));
    setup.append(el('div', 'start-label', 'Roles (change them in the right panel)'), row);
    const lab = el('label', 'start-check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = randomizeOnStart;
    cb.onchange = () => {
      randomizeOnStart = cb.checked;
      renderStartScreen();
    };
    lab.append(cb, document.createTextNode(' Hand out random roles when the game starts'));
    setup.append(lab);
    card.append(setup);
    const tooMany = randomizeOnStart && special > players.length;
    const noKiller = !dkMode() && randomizeOnStart && cfg.werewolf < 1;
    if (tooMany) card.append(el('p', 'start-warn', `You picked ${special} special roles but only ${players.length} player${players.length === 1 ? ' has' : 's have'} joined.`));
    if (noKiller) card.append(el('p', 'start-warn', 'There needs to be at least one killer. Add a Werewolf in the right panel.'));
    if (!randomizeOnStart) card.append(el('p', 'hint', 'Next you give each player a role yourself. The game starts when you are done.'));
    const go = btn('btn-primary btn-lg btn-block', randomizeOnStart ? '🎮 New game' : '🎮 New game: hand out roles', () => socket.emit('game:start', { randomize: randomizeOnStart }));
    go.disabled = players.length === 0 || tooMany || noKiller;
    card.append(go);
  } else if (!state.moderator) {
    card.append(btn('btn-primary btn-block', '🛡️ Become moderator', () => socket.emit('mod:claim')));
  } else {
    card.append(el('p', 'hint', 'You can chat while you wait. New players can also join after the game has started.'));
  }
  box.append(card);
}

function renderEndGame() {
  let b = $('endGameBtn');
  if (!b) {
    b = btn('btn-ghost btn-block', '⏹ End game', () =>
      openModal((card) => {
        card.append(el('div', 'note-icon', '⏹'));
        card.append(el('h2', '', 'End the game?'));
        card.append(el('p', '', 'All chats, roles and clues are wiped and everyone goes back to the start menu.'));
        const actions = el('div', 'actions');
        actions.append(
          btn('btn-ghost', 'Cancel', closeModal),
          btn('btn-danger', 'End game', () => {
            socket.emit('game:end');
            closeModal();
          })
        );
        card.append(actions);
      })
    );
    b.id = 'endGameBtn';
    $('modTools').append(b);
  }
  b.classList.toggle('hidden', state.gameState !== 'running');
  if (!$('kickAllBtn')) {
    const k = btn('btn-ghost btn-block kick-all', '🔄 Kick all & reset', () =>
      openModal((card) => {
        card.append(el('div', 'note-icon', '🔄'));
        card.append(el('h2', '', 'Kick everyone and reset?'));
        card.append(el('p', '', 'Every player and bot is sent back to the join screen. All chats, roles, clues and character picks are cleared. Everyone joins again and picks a character.'));
        const actions = el('div', 'actions');
        actions.append(
          btn('btn-ghost', 'Cancel', closeModal),
          btn('btn-danger', 'Kick all & reset', () => {
            socket.emit('mod:kickAll');
            closeModal();
          })
        );
        card.append(actions);
      })
    );
    k.id = 'kickAllBtn';
    $('modTools').append(k);
  }
}

// ---------- Death animations ----------
// 'night' = the werewolf attack, 'killer' = the Serial Killer, 'vote' = the village's verdict,
// 'wolfdeath' = a werewolf shot with a silver bullet, 'found' = an detective finds the body. Plays once and stops on the last frame.
const KILL_VIDEO_VERSION = 1;
function killVideo(kind) {
  const wrap = el('div', 'kill-video');
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.autoplay = true;
  v.preload = 'auto';
  v.setAttribute('muted', '');
  v.setAttribute('playsinline', '');
  v.poster = `video/kill-${kind}-poster.jpg?v=${KILL_VIDEO_VERSION}`;
  for (const [ext, type] of [['webm', 'video/webm'], ['mp4', 'video/mp4']]) {
    const src = document.createElement('source');
    src.src = `video/kill-${kind}.${ext}?v=${KILL_VIDEO_VERSION}`;
    src.type = type;
    v.append(src);
  }
  const replay = el('button', 'kill-replay', '↻ Replay');
  replay.type = 'button';
  replay.onclick = () => {
    v.currentTime = 0;
    v.play().catch(() => {});
  };
  v.addEventListener('ended', () => wrap.classList.add('done'));
  v.addEventListener('play', () => wrap.classList.remove('done'));
  wrap.append(v, replay);
  setTimeout(() => v.play().catch(() => {}), 50);
  return wrap;
}
// Preload both so they start right away.
for (const k of ['night', 'killer', 'vote', 'wolfdeath', 'found', 'batman']) {
  const l = document.createElement('link');
  l.rel = 'preload';
  l.as = 'video';
  l.href = `video/kill-${k}.mp4?v=${KILL_VIDEO_VERSION}`;
  document.head.append(l);
}

// A death the moderator marks during the day.
socket.on('death:shown', ({ victim, wolf, heartbreak }) => {
  window.PixelScene?.event('death');
  const show = () =>
    openModal((card) => {
      card.append(el('div', 'note-icon', heartbreak ? '💔' : '☠️'));
      card.append(el('h2', '', heartbreak ? `${victim} died of a broken heart` : `${victim} has died`));
      if (heartbreak) card.append(el('p', '', `${victim} could not live without ${heartbreak}.`));
      if (wolf) card.append(killVideo('wolfdeath'));
      card.append(el('p', 'hint', key(victim) === key(me) ? 'You are dead. You can only talk to the moderator now.' : (dkMode() ? 'They can no longer speak in Gotham.' : 'They can no longer speak in the village.')));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  if ($('modal').classList.contains('hidden')) show();
  else clueQueue.unshift({ __result: show });
});

// ---------- Ability results ----------
const ABILITY_ICON = { flute: '🎶', voodoo: '🪆', stone: '🪨', forbidden: '📖', eye: '👁️', hit: '🗡️', bag: '💰', cover: '🕶️', coffee: '☕', paw: '🐒', book: '📕', grimoire: '📓', cross: '✝️', explore: '🧭', infect: '👽', stalk: '🥷', love: '🏹', possess: '🌫️', rise: '🪨', interrogate: '🔦', arrest: '🚔', arrested: '🚔',  kill: '🗡️', poison: '⚗️', visit: '🛏️', heal: '⛑️', investigate: '🪪', vigil: '🗡️', clue: '🦇' };
socket.on('ability:result', (e) => {
  freshAbilityId = e.id;
  // Relics: what you found is shown as a little scene, searching a chest at the place you went to.
  if (e.explore) {
    if (exploreWaiting) return exploreWaiting(e.explore); // you were already standing in the room
    clueQueue.push({ __result: () => exploreScene(e.explore) });
    return showNextClue();
  }
  // Blackmail has its own pop-up.
  if ((e.kind === 'blackmail' || e.kind === 'task') && e.clue) {
    clueQueue.push({ __result: () => showClue(e.clue, true) });
    return showNextClue();
  }
  // Show it as a pop-up after the morning news.
  const show = () =>
    openModal((card) => {
      const art = el('div', 'art role');
      art.innerHTML = ART[state?.me?.role] || '';
      card.append(art);
      card.append(el('div', 'role-kicker', `Night ${e.night} · your ability result`));
      card.append(el('h2', 'ability-text ' + (e.tone || ''), e.text));
      card.append(el('p', 'hint', relicsLook() && !isPhone() ? 'Saved under Abilities at the top.' : 'Saved in the Ability results box on the left.'));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  clueQueue.push({ __result: show });
  showNextClue();
});

// ---------- Left sidebar box ----------
// Players with an ability see their own results; the moderator sees every ability player.
let freshAbilityId = null;
const ABILITY_ROLES = ['alien', 'alienspawn', 'stalker', 'watcher', 'watcher2', 'crookedcop', 'cupid', 'demon', 'prostitute', 'prophet', 'dkjoker', 'ivy', 'clayface', 'werewolf', 'serialkiller', 'joker', 'doctor', 'detective', 'officer', 'vigilante', 'batman', 'mother', 'father', 'son'];
const ACTION_WORD = { interrogate: 'interrogate', kill: 'kill', heal: 'heal', investigate: 'check', vigil: 'kill' };
function renderSideBox() {
  const box = $('sideBox');
  if (!state) return;
  if (amMod()) return renderModAbilityBox(box);
  const log = state.me.abilityLog || [];
  const show = !!(state.me.action || log.length || state.me.role === 'batman');
  box.classList.toggle('hidden', !show);
  if (!show) return;
  const sig = 'p|' + log.map((e) => e.id + (e.pending ? 'p' : '') + e.text).join(',');
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  const head = el('div', 'side-box-title');
  if (state.me.role) head.append(roleIcon(state.me.role));
  head.append(document.createTextNode(' Ability results'));
  box.append(head);
  if (!log.length) {
    box.append(el('p', 'side-box-empty', 'Use your night action. What you find out shows up here in the morning.'));
    return;
  }
  const list = el('div', 'side-box-list');
  for (const e of [...log].reverse()) {
    const row = el('div', 'ab-row ' + (e.tone || 'neutral') + (e.pending ? ' pending' : '') + (e.id === freshAbilityId ? ' fresh' : ''));
    row.append(el('div', 'ab-night', e.kind === 'rise' ? '🪨 Day ' + (e.night + 1) : `${ownKill(e.kind) || ABILITY_ICON[e.kind] || '📋'} Night ${e.night}`));
    row.append(el('div', 'ab-text', e.text));
    if (e.pending) row.append(el('div', 'ab-sub', 'Waiting for the moderator…'));
    list.append(row);
  }
  box.append(list);
}

function renderModAbilityBox(box) {
  const roles = state.modView?.roles || {};
  const actions = state.modView?.nightActions || [];
  const people = Object.entries(roles)
    .filter(([, r]) => ABILITY_ROLES.includes(r))
    .sort((a, b) => ABILITY_ROLES.indexOf(a[1]) - ABILITY_ROLES.indexOf(b[1]));
  box.classList.toggle('hidden', !people.length);
  if (!people.length) return;
  const sig = 'm|' + JSON.stringify([people, actions, state.dead, channel, selectedThread, [...unreadThreads]]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  box.append(el('div', 'side-box-title', '🎭 Ability players'));
  const list = el('div', 'side-box-list');
  for (const [k, r] of people) {
    const name = displayName(k);
    const dead = isDeadName(name);
    const open = channel === 'mod' && selectedThread === k;
    const b = el('button', 'ap-row' + (dead ? ' dead' : '') + (open ? ' on' : ''));
    b.type = 'button';
    b.title = `Open your chat with ${name}`;
    b.append(avatar(name, 'sm'));
    const t = el('div', 'ap-text');
    t.append(el('div', 'ap-name', name + (dead ? ' 💀' : '')));
    t.append(roleLabel('ap-role', r, ROLE[r].label));
    const act = actions.find((a) => key(a.actor) === k);
    if (act?.target || act?.skip) t.append(el('div', 'ap-pick', `${state.phase === 'night' ? 'Tonight' : 'Last night'}: ${ACTION_WORD[act.kind]} ${act.skip ? 'nobody' : act.target}`));
    b.append(t);
    if (unreadThreads.has(k)) b.append(el('span', 'new'));
    b.onclick = () => {
      selectedThread = k;
      unreadThreads.delete(k);
      switchChannel('mod');
    };
    list.append(b);
  }
  box.append(list);
}

// Manual roles: the moderator gives each player a role, then starts the game.
// Roles only one player can have at a time.
const UNIQUE_ROLES = ['mother', 'father', 'son', 'joker', 'vigilante', 'batman', 'dkjoker', 'harley', 'ivy', 'clayface'];
// Is this unique role already given to someone other than this player?
function roleTakenByOther(role, name) {
  if (!UNIQUE_ROLES.includes(role)) return false;
  return Object.entries(state.modView?.roles || {}).some(([k, r]) => r === role && k !== key(name));
}
const assignRoles = () => (sickoMode() ? ['civilian', 'sicko', 'investigator'] : trialsMode() ? ['civilian', 'werewolf', 'demon', 'doctor'] : dkMode() ? ['civilian', 'doctor', 'detective', 'officer', ...DK_VILLAINS] : ['civilian', 'werewolf', 'doctor', 'detective', 'officer', 'prostitute', 'prophet', 'cupid', 'demon', 'crookedcop', 'stalker', 'alien', 'mother', 'father', 'son', 'sicko', 'psychopath']);
// How far the role strips are slid sideways (kept when the list redraws).
let assignScroll = 0;
function renderAssigning(card, players) {
  const roles = state.modView?.roles || {};
  if (!amMod()) {
    card.append(el('p', 'start-sub', `⏳ Waiting for ${state.moderator || 'the moderator'} to assign roles…`));
    card.append(el('p', 'hint', 'You get a pop-up with your secret role. The game starts right after.'));
    return;
  }
  const given = players.filter((u) => roles[key(u.name)]).length;
  const killers = Object.values(roles).filter((r) => (dkMode() ? r === 'dkjoker' : r === 'werewolf' || r === 'serialkiller')).length;
  card.append(el('p', 'start-sub', 'Give every player a role, then start the game.'));
  card.append(el('div', 'start-label', `Roles given (${given} / ${players.length})`));
  const list = el('div', 'assign-list');
  for (const u of players) {
    const row = el('div', 'assign-row');
    const who = el('div', 'assign-who');
    who.append(avatar(u.name, 'sm'), el('span', '', u.name + (u.bot ? ' 🤖' : '')));
    row.append(who);
    const cur = roles[key(u.name)];
    if (isPhone()) {
      // Phone: tap the role to pick from a box of role tiles, like the tiles on computers and iPads.
      const shown = cur === 'serialkiller' ? 'werewolf' : cur;
      const chip = el('button', 'assign-chip' + (cur ? ' has ' + shown : ''));
      chip.type = 'button';
      chip.setAttribute('aria-label', `Pick a role for ${u.name}`);
      if (cur) chip.append(roleIcon(cur), el('span', 'assign-chip-label', ROLE[cur].label));
      else chip.append(el('span', 'assign-none', 'Pick role'));
      chip.append(el('span', 'assign-chip-caret', '▾'));
      chip.onclick = () => openRolePicker(u.name);
      row.append(chip);
      list.append(row);
      continue;
    }
    // Computers and iPads: the role buttons in a strip that slides with the arrows (all rows together),
    // so the names on the left always show in full.
    const btns = el('div', 'assign-btns assign-strip');
    for (const r of assignRoles()) {
      const on = cur === r || (r === 'werewolf' && cur === 'serialkiller');
      const b = el('button', 'assign-btn' + (on ? ' on ' + r : ''));
      b.type = 'button';
      b.title = ROLE[r].label;
      b.append(roleIcon(r === 'werewolf' && killers <= 1 && (on || !killers) ? 'serialkiller' : r));
      b.onclick = () => socket.emit('mod:role', { to: u.name, role: on ? null : r });
      if (!on && roleTakenByOther(r, u.name)) {
        b.disabled = true;
        b.classList.add('taken');
        b.title = `${ROLE[r].label} is already given to someone else`;
      }
      btns.append(b);
    }
    const slide = (d) => {
      const strips = [...list.querySelectorAll('.assign-strip')];
      const s0 = strips[0];
      if (!s0) return;
      const max = s0.scrollWidth - s0.clientWidth;
      assignScroll = Math.max(0, Math.min(max, assignScroll + d * Math.max(84, s0.clientWidth - 42)));
      for (const st of strips) st.scrollTo({ left: assignScroll, behavior: 'smooth' });
      updateAssignArrows(list);
    };
    const prev = el('button', 'assign-nav prev', '‹');
    const next = el('button', 'assign-nav next', '›');
    prev.type = next.type = 'button';
    prev.setAttribute('aria-label', 'Previous roles');
    next.setAttribute('aria-label', 'More roles');
    prev.onclick = () => slide(-1);
    next.onclick = () => slide(1);
    row.append(prev, btns, next);
    list.append(row);
  }
  card.append(list);
  if (!isPhone()) {
    requestAnimationFrame(() => {
      for (const st of list.querySelectorAll('.assign-strip')) st.scrollLeft = assignScroll;
      updateAssignArrows(list);
    });
  }
  if (!killers) card.append(el('p', 'start-warn', dkMode() ? 'Give someone The Joker role: he is the one who kills.' : 'There needs to be at least one killer: give someone the Werewolf role.'));
  else card.append(el('p', 'hint', dkMode() ? 'The Joker picks a victim each night.' : killers === 1 ? 'One killer: they play as the Serial Killer.' : `${killers} werewolves share the wolf den.`));
  if (given < players.length) card.append(el('p', 'hint', `${players.length - given} player${players.length - given === 1 ? ' has' : 's have'} no role yet and will be ${players.length - given === 1 ? 'a Civilian' : 'Civilians'}.`));
  const go = btn('btn-primary btn-lg btn-block', '▶ Start game', () => socket.emit('game:begin'));
  go.disabled = !killers;
  card.append(go);
  card.append(btn('btn-ghost btn-block', '← Back', () => socket.emit('game:cancel')));
}

// Show the arrows only when there are more roles that way.
function updateAssignArrows(list) {
  const s0 = list.querySelector('.assign-strip');
  if (!s0) return;
  const max = s0.scrollWidth - s0.clientWidth;
  list.classList.toggle('no-prev', assignScroll <= 2);
  list.classList.toggle('no-next', assignScroll >= max - 2);
}

// ---------- Character select ----------
function myCharacter() {
  return state?.users.find((u) => key(u.name) === key(me))?.character || null;
}
function openCharSelect() {
  if (trialsMode()) return; // The Trials has no characters
  // On phones the character is picked before the game, not in the middle of it.
  if (isPhone() && state?.gameState === 'running') return;
  closeDrawers();
  $('charError').textContent = '';
  $('charSelect').classList.remove('hidden');
  setMenuMusic(true);
  window.PixelScene?.setPaused?.(true);
  renderCharGrid();
}
// On phones the screen shows one character at a time; arrows (or a swipe) browse.
let charIdx = null;
let charBrowsed = false; // true once the player used the arrows
function charOptions() {
  return [...(window.CHARACTERS || []).map((c) => ({ id: c.id, name: c.name, desc: c.desc, img: c.img, villager: !!c.villager })), { id: null, name: 'Random', desc: 'You get one of the villagers.' }];
}
function renderCharGrid() {
  const grid = $('charGrid');
  const mine = myCharacter();
  const opts = charOptions();
  const phone = isPhone();
  const takenBy = new Map((state?.users || []).filter((u) => u.character && key(u.name) !== key(me)).map((u) => [u.character, u.name]));
  // Start on your current character, or on the first free one if you have none yet.
  if (charIdx === null || charIdx >= opts.length || !charBrowsed) {
    charIdx = mine ? Math.max(0, opts.findIndex((o) => o.id === mine)) : Math.max(0, opts.findIndex((o) => !o.id || !takenBy.has(o.id)));
  }
  const sig = JSON.stringify([mine, [...takenBy], phone, phone && charIdx]);
  if (grid.dataset.sig === sig) return;
  grid.dataset.sig = sig;
  grid.innerHTML = '';
  grid.classList.toggle('carousel', phone);
  const pick = (id, then) => {
    $('charError').textContent = '';
    socket.emit('character:pick', id, (res) => {
      if (!res?.ok) $('charError').textContent = res?.error || 'Could not pick that character.';
      else then?.();
    });
  };
  opts.forEach((o, i) => {
    // Two groups: your own characters, then the villagers (Random gives you a villager too).
    const group = o.villager || !o.id ? 'Villagers' : 'Characters';
    const prevGroup = i > 0 && (opts[i - 1].villager || !opts[i - 1].id ? 'Villagers' : 'Characters');
    if (group !== prevGroup) {
      const cat = el('div', 'char-cat');
      const pill = el('span', 'char-cat-pill');
      pill.append(mmIcon(group === 'Villagers' ? 'home' : 'people'), el('span', '', group));
      cat.append(pill);
      grid.append(cat);
    }
    const holder = o.id && takenBy.get(o.id);
    const b = el('button', 'char-tile' + (mine === o.id ? ' on' : '') + (holder ? ' taken' : '') + (i === charIdx ? ' shown' : ''));
    b.type = 'button';
    b.disabled = !!holder;
    const pic = el('div', 'char-pic');
    pic.innerHTML = o.img ? `<img decoding="sync" src="${o.img}" alt="" draggable="false"${o.villager ? ' class="pixelated"' : ''}>` : '<div class="char-none">🎲</div>';
    b.append(pic);
    if (group === 'Villagers') b.append(el('div', 'char-kind', 'Villager'));
    b.append(el('div', 'char-name', o.name));
    // Only say something under the name when someone else already has this character.
    if (holder) b.append(el('div', 'char-desc', `Taken by ${holder}`));
    if (mine === o.id) b.append(el('span', 'char-check', '✓'));
    b.onclick = () => pick(o.id);
    grid.append(b);
  });
  const done = $('charDone');
  $('charBack').onclick = closeCharSelect;
  if (phone) {
    const go = (d) => {
      charBrowsed = true;
      charIdx = (charIdx + d + opts.length) % opts.length;
      renderCharGrid();
    };
    const prev = el('button', 'char-arrow prev', '‹');
    const next = el('button', 'char-arrow next', '›');
    prev.type = next.type = 'button';
    prev.setAttribute('aria-label', 'Previous character');
    next.setAttribute('aria-label', 'Next character');
    prev.onclick = () => go(-1);
    next.onclick = () => go(1);
    const dots = el('div', 'char-dots');
    opts.forEach((_, i) => {
      const d = el('button', 'char-dot' + (i === charIdx ? ' on' : ''));
      d.type = 'button';
      d.setAttribute('aria-label', `Character ${i + 1}`);
      d.onclick = () => {
        charBrowsed = true;
        charIdx = i;
        renderCharGrid();
      };
      dots.append(d);
    });
    grid.append(prev, next, dots);
    // Swipe left/right to browse.
    grid.ontouchstart = (e) => (grid._sx = e.touches[0].clientX);
    grid.ontouchend = (e) => {
      const dx = e.changedTouches[0].clientX - (grid._sx ?? 0);
      if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
    };
    const shown = opts[charIdx];
    const holder = shown.id && takenBy.get(shown.id);
    done.disabled = !!holder;
    done.textContent = holder ? `Taken by ${holder}` : shown.id ? `Play as ${shown.name} →` : 'Play as a random villager →';
    done.onclick = () => pick(shown.id, closeCharSelect);
  } else {
    grid.ontouchstart = grid.ontouchend = null;
    done.disabled = false;
    done.textContent = mine ? 'Confirm Selection →' : 'Play as a random villager →';
    done.onclick = closeCharSelect;
  }
}
function closeCharSelect() {
  $('charSelect').classList.add('hidden');
  setMenuMusic(!$('mainMenu').classList.contains('hidden'));
  window.PixelScene?.setPaused?.(!$('mainMenu').classList.contains('hidden'));
  charIdx = null;
  charBrowsed = false;
  focusComposer();
}

// After a reset the moderator picks a character again too.
socket.on('game:reset', () => {
  toast('🔄 Everyone was kicked and the game was reset.');
  menuClosed = false;
});

// ---------- Phone: fixed button menu (top left) and players list (top right) ----------
const isPhone = () => matchMedia('(max-width: 760px)').matches;
let playersExpanded = false;
try {
  playersExpanded = localStorage.getItem('playersExpanded') === '1';
} catch {}

function openPanel(side) {
  const el = $(side === 'left' ? 'sideLeft' : 'sideRight');
  el.classList.add('open');
  $('scrim').classList.add('on');
}

// Phone: the menu and panels stay pinned just under the top bar, whatever bars the chat shows.
function phoneTop() {
  const h = document.querySelector('.chat-header');
  return h.offsetTop + h.offsetHeight + 8;
}
let dockHidden = false;
try {
  dockHidden = localStorage.getItem('dockHidden') === '1';
} catch {}
function renderPhoneDock() {
  const dock = $('phoneDock');
  if (!state) return;
  dock.style.top = phoneTop() + 'px';
  const items = [];
  const pill = (n) => (n ? (n > 9 ? '9+' : String(n)) : '');
  // Nobody runs the game: anyone can step up (shown first so it's easy to find).
  if (!state.moderator && !amMuted()) items.push({ id: 'claim', icon: '🛡️', label: 'Be mod', badge: '!', go: () => socket.emit('mod:claim') });
  items.push({ id: 'lobby', icon: '#', label: 'Lobby', on: channel === 'lobby', badge: pill(lobbyUnread), go: () => switchChannel('lobby') });
  items.push({ id: 'mod', icon: '🛡️', label: amMod() ? 'Inbox' : 'Mod', on: channel === 'mod', badge: pill(modUnread), go: () => switchChannel('mod') });
  if (state.me.wolfAccess) items.push({ id: 'wolf', img: mafiaDen() ? 'godfather' : dkMode() ? 'dkjoker' : 'werewolf', label: mafiaDen() ? 'Mafia' : dkMode() ? 'Mile' : trialsMode() ? 'Coven' : 'Wolves', on: channel === 'wolf', badge: pill(wolfUnread), lock: state.phase !== 'night', go: () => switchChannel('wolf') });
  if (false && state.me.relic) items.push({ id: 'coins', icon: '🪙', label: String(state.me.relic.coins) + (state.me.relic.keys ? ' 🗝️' + state.me.relic.keys : ''), go: () => $('coinNav').onclick() });
  if (state.merchant && state.me.relic) items.push({ id: 'merchant', icon: '🛒', label: 'Merchant', badge: '!', go: () => $('merchantNav').onclick() });
  if (state.me.relic && state.me.relic.night && !state.me.relic.dead) items.push({ id: 'explore', icon: '🧭', label: 'Explore', badge: state.me.relic.explore ? '✓' : '', go: openRelicBox });
  if (state.me.infect && !state.me.infect.dead && state.me.infect.night && state.me.infect.left > 0) items.push({ id: 'alien', icon: '👽', pic: 'img/alien-turn.webp', label: 'Turn', badge: state.me.infect.target ? '✓' : '', go: openAlienBox });
  if (state.me.bag?.night) items.push({ id: 'bag', icon: '💰', label: 'Collect', badge: state.me.bag.targets.length ? '✓' : '', go: openBagBox });
  if (state.me.sickoTask) items.push({ id: 'task', icon: '🌀', label: 'Tasks', badge: state.me.sickoTask.open && !state.me.sickoTask.open.verdict ? '!' : state.me.sickoTask.pick ? '✓' : '', go: openTaskBox });
  if (state.me.blackmail) items.push({ id: 'blackmail', icon: '✉️', label: 'Blackmail', badge: state.me.blackmail.used ? '✓' : '', go: openBlackmailBox });
  if (state.me.cover?.night && (state.me.cover.left || state.me.cover.armed)) items.push({ id: 'cover', icon: '🕶️', label: 'Cover up', badge: state.me.cover.armed ? '✓' : '', go: openCoverBox });
  if (state.me.forge && !state.me.forge.dead && !state.me.forge.used) items.push({ id: 'forge', icon: '🕴️', label: 'Forge', badge: state.me.forge.target ? '' : '!', go: openForgeBox });
  if (state.me.cupid?.can) items.push({ id: 'cupid', icon: '🏹', label: 'Connect', badge: '!', go: openCupidBox });
  if (state.me.mayorVote) items.push({ id: 'mayor', icon: '🗳️', label: 'Mayor', badge: state.me.mayorVote.my ? '✓' : '!', go: openMayorBox });
  if (state.me.canCard) items.push({ id: 'card', img: 'card', label: 'Card', go: () => openNoteEditor('card') });
  if (!amMod()) items.push({ id: 'manifesto', icon: '📜', label: 'Will', go: () => openNoteEditor('manifesto') });
  if (state.me.disguise) items.push({ id: 'disguise', icon: '🥸', label: 'Disguise', go: openDisguisePicker });
  if (!amMod() && (state.me.action || state.me.abilityLog?.length || state.me.role === 'batman')) items.push({ id: 'results', icon: '📋', label: 'Results', on: resultsOpen, go: toggleResultsPop });
  if (amMod()) items.push({ id: 'abilities', icon: '💬', label: 'Chats', go: () => openPanel('left') });
  if (amMod()) {
    // The moderator's game panel: day/night, trials, roles, bots.
    items.push({ id: 'game', icon: '⚙️', label: 'Game', go: () => openPanel('right') });
  } else {
    // Players with an ability get a button for it: Kill, Protect or Investigate. Civilians get none.
    const a = state.me.action;
    if (a && state.gameState === 'running' && !amMuted()) {
      const [icon, label] = phoneAct(a.kind);
      const waiting = a.kind === 'arrest' ? state.phase === 'day' && !a.done : state.phase === 'night' && !a.target && !a.skip && !state.me.arrestedTonight;
      const chosen = a.kind === 'arrest' ? state.phase === 'day' && !!a.target : state.phase === 'night' && (!!a.target || !!a.skip);
      items.push({ id: 'act', icon, label, on: actionOpen, badge: waiting ? '!' : chosen ? '✓' : '', go: toggleActionPop });
    }
    // Vote to reset (wipe everything), with a counter.
    const n = state.wipe.votes;
    const need = state.wipe.needed;
    items.push({
      id: 'reset',
      icon: state.me.wiped ? '✓' : '🧹',
      label: 'Reset?',
      count: `${n}/${need}`,
      on: state.me.wiped,
      go: () => socket.emit('wipe:vote'),
    });
  }
  window.__dockItems = items.slice();
  // Characters are picked before a game, not during one.
  items.push({ id: 'menu', icon: '☰', label: 'Menu', go: openMainMenu });
  // − folds the menu into one small + button (remembered on this phone); + brings it back.
  const toggleDock = () => {
    dockHidden = !dockHidden;
    try {
      localStorage.setItem('dockHidden', dockHidden ? '1' : '0');
    } catch {}
    dock.dataset.sig = '';
    renderPhoneDock();
  };
  let shown = items;
  if (dockHidden) {
    // Still show that something needs you (a red dot when any button has a badge).
    const alert = items.some((i) => i.badge && i.badge !== '✓');
    shown = [{ id: 'show', icon: '+', label: 'Menu', badge: alert ? '!' : '', go: toggleDock, cls: 'dock-toggle' }];
  } else items.push({ id: 'hide', icon: '−', label: 'Hide', go: toggleDock, cls: 'dock-toggle' });
  dock.classList.toggle('folded', dockHidden);
  const sig = JSON.stringify([dockHidden, shown.map((i) => [i.id, i.on, i.badge, i.lock, i.label, i.count])]);
  // Leave room so the newest messages aren't hidden under the menu at first,
  // and keep the moderator's inbox bars below the panels.
  requestAnimationFrame(() => {
    const phone = isPhone();
    const gap = dock.offsetHeight + 16;
    // A bar above the chat (like a trial) goes below the menu; otherwise the messages start below it.
    const bars = ['trialBanner', 'threadTabs', 'roleBar'].map($);
    for (const b of bars) b.style.marginTop = '';
    const first = bars.find((b) => !b.classList.contains('hidden'));
    if (phone && first) first.style.marginTop = gap + 'px';
    $('messages').style.paddingTop = phone ? (first ? '12px' : gap + 'px') : '';
    // Moderator inbox: the players box sits on the left, so the messages move right.
    const threads = $('phoneThreads');
    $('messages').style.paddingLeft = phone && !threads.classList.contains('hidden') ? threads.offsetWidth + 16 + 'px' : '';
  });
  if (dock.dataset.sig === sig) return;
  dock.dataset.sig = sig;
  dock.innerHTML = '';
  for (const it of shown) {
    const b = el('button', 'dock-btn' + (it.on ? ' on' : '') + (it.label.length > 8 ? ' long' : '') + (it.cls ? ' ' + it.cls : ''));
    b.type = 'button';
    const ic = el('span', 'dock-icon');
    if (it.img === 'card') {
      const im = el('img', 'ri');
      im.src = 'img/calling-card-sm.webp';
      im.alt = '';
      ic.append(im);
    } else if (it.pic) {
      const im = el('img', 'turn-ico');
      im.src = it.pic;
      im.alt = '';
      ic.append(im);
    } else if (it.img) ic.append(roleIcon(it.img));
    else ic.textContent = it.icon;
    b.append(ic, el('span', 'dock-label', it.label));
    if (it.badge) b.append(el('span', 'dock-badge' + (it.badge === '✓' ? ' done' : ''), it.badge));
    if (it.count) b.append(el('span', 'dock-count', it.count));
    if (it.lock) b.append(el('span', 'dock-lock', '🔒'));
    b.onclick = it.go;
    dock.append(b);
  }
}

function renderPhonePlayers() {
  const box = $('phonePlayers');
  if (!state) return;
  box.style.top = phoneTop() + 'px';
  // In the moderator's inbox the players box on the left takes over.
  box.classList.toggle('in-inbox', amMod() && channel === 'mod');
  const roles = state.modView?.roles;
  const list = [...state.users].sort((a, b) => b.moderator - a.moderator);
  const sig = JSON.stringify([list, playersExpanded, roles, state.dead, me]);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = '';
  const head = el('div', 'pp-head');
  head.append(el('span', 'pp-title', `👥 Players ${list.length}`));
  const ctr = el('div', 'pp-ctr');
  // One button in the same place: + opens the list, − closes it.
  const toggle = el('button', 'pp-btn', playersExpanded ? '−' : '+');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', playersExpanded ? 'Show fewer players' : 'Show all players');
  toggle.disabled = !playersExpanded && list.length <= 1;
  const setExp = (v) => {
    playersExpanded = v;
    try {
      localStorage.setItem('playersExpanded', v ? '1' : '0');
    } catch {}
    renderPhonePlayers();
    renderCluesBar();
  };
  toggle.onclick = () => setExp(!playersExpanded);
  ctr.append(toggle);
  head.append(ctr);
  box.append(head);
  const rows = el('div', 'pp-list');
  for (const u of playersExpanded ? list : list.slice(0, 1)) {
    const isMe = key(u.name) === key(me);
    const dead = state.dead?.includes(key(u.name));
    const r = el(amMod() && !u.moderator ? 'button' : 'div', 'pp-row' + (dead ? ' dead' : ''));
    r.append(avatar(u.name, 'sm'));
    const t = el('div', 'pp-text');
    t.append(el('div', 'pp-name', u.name + (isMe ? ' (you)' : '')));
    const role = knownRole(u.name);
    const sub = el('div', 'pp-sub');
    if (u.moderator) sub.textContent = '🛡️ Moderator';
    else if (dead) sub.textContent = '💀 Dead';
    else if (u.muted) sub.textContent = '🔇 Muted';
    else if (role) sub.append(roleIcon(role), document.createTextNode(' ' + ROLE[role].label));
    else if (u.bot) sub.textContent = '🤖 Bot';
    if (sub.childNodes.length) t.append(sub);
    r.append(t);
    if (amMod() && !u.moderator) {
      r.type = 'button';
      r.title = `Open your chat with ${u.name}`;
      r.onclick = () => {
        selectedThread = key(u.name);
        switchChannel('mod');
      };
    }
    rows.append(r);
  }
  box.append(rows);
}

// ---------- Phone: small results window ----------
let resultsOpen = false;
function toggleResultsPop() {
  resultsOpen = !resultsOpen;
  if (resultsOpen) actionOpen = false;
  renderActionPop();
  renderResultsPop();
  $('phoneDock').dataset.sig = '';
  renderPhoneDock();
}
function renderResultsPop() {
  const pop = $('resultsPop');
  if (!state) return;
  const show = resultsOpen && isPhone() && !amMod();
  pop.classList.toggle('hidden', !show);
  if (!show) return;
  const dock = $('phoneDock');
  pop.style.top = (underRelicTop(pop) || dock.offsetTop + dock.offsetHeight + 6) + 'px';
  const log = state.me.abilityLog || [];
  const sig = JSON.stringify(log.map((e) => [e.id, e.text, e.pending]));
  if (pop.dataset.sig === sig) return;
  pop.dataset.sig = sig;
  pop.innerHTML = '';
  const head = el('div', 'rp-head');
  head.append(el('span', '', '📋 Your results'));
  const x = el('button', 'rp-close', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = toggleResultsPop;
  head.append(x);
  pop.append(head);
  if (!log.length) {
    pop.append(el('div', 'rp-empty', 'Nothing yet. Your result shows up here in the morning.'));
    return;
  }
  const list = el('div', 'rp-list');
  for (const e of [...log].reverse()) {
    const row = el('div', 'rp-row ' + (e.pending ? 'pending' : e.tone || 'neutral'));
    row.append(el('span', 'rp-night', `N${e.night}`), el('span', 'rp-text', e.pending ? 'Waiting for the moderator…' : e.text));
    list.append(row);
  }
  pop.append(list);
}
// Tap anywhere else to close it.
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#resultsPop, #actionPop, .dock-btn, #actionNav')) return;
  if (resultsOpen) toggleResultsPop();
  if (actionOpen) toggleActionPop();
});

// ---------- Phone: night action window (Kill / Protect / Investigate) ----------
// The Serial Killer has his own kill picture.
const SK_KILL = '⛏️';
const skKill = (kind) => kind === 'kill' && state?.me?.role === 'serialkiller';
const PSY_KILL = '⚰️';
const ownKill = (kind) => (skKill(kind) ? SK_KILL : kind === 'vigil' && state?.me?.role === 'psychopath' ? PSY_KILL : '');
const phoneAct = (kind) => (ownKill(kind) ? [ownKill(kind), PHONE_ACT[kind][1]] : PHONE_ACT[kind]);
const PHONE_ACT = { hit: ['🗡️', 'Kill'], stalk: ['🥷', 'Follow'], possess: ['🌫️', 'Possess'], visit: ['🛏️', 'Stay with'], poison: ['⚗️', 'Poison'], interrogate: ['🔦', 'Interrogate'], arrest: ['🚔', 'Arrest'], kill: ['🗡️', 'Kill'], heal: ['⛑️', 'Protect'], investigate: ['🪪', 'Investigate'], vigil: ['🗡️', 'Kill'] };
let actionOpen = false;
function toggleActionPop() {
  actionOpen = !actionOpen;
  if (actionOpen && resultsOpen) {
    resultsOpen = false;
    renderResultsPop();
  }
  renderActionPop();
  if (state) renderActionNav();
  $('phoneDock').dataset.sig = '';
  renderPhoneDock();
}
// Where the pick list opens: under the menu on phones, beside the left box on bigger screens.
function placeActionPop(pop) {
  if (isPhone()) {
    const dock = $('phoneDock');
    pop.style.top = (underRelicTop(pop) || dock.offsetTop + dock.offsetHeight + 6) + 'px';
    pop.style.left = '';
    return;
  }
  const side = $('sideLeft');
  const docked = getComputedStyle(side).position !== 'fixed';
  const tile = $('actionNav').getBoundingClientRect();
  const left = docked ? side.getBoundingClientRect().right + 12 : 16;
  let top = docked && tile.height ? tile.top - 8 : 80;
  top = Math.max(12, Math.min(top, innerHeight - pop.offsetHeight - 12));
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}
function renderActionPop() {
  const pop = $('actionPop');
  if (!state) return;
  const a = state.me.action;
  if (!a || amMod() || amMuted() || state.gameState !== 'running') actionOpen = false;
  const show = actionOpen;
  pop.classList.toggle('hidden', !show);
  if (!show) return;
  const night = state.phase === 'night';
  const sig = JSON.stringify([a, night, state.me.arrestedTonight]);
  if (pop.dataset.sig === sig) return placeActionPop(pop);
  pop.dataset.sig = sig;
  requestAnimationFrame(() => placeActionPop(pop));
  pop.innerHTML = '';
  const [icon, label] = phoneAct(a.kind);
  if (a.kind === 'arrest' || (state.me.arrestedTonight && night)) {
    const head = el('div', 'rp-head');
    head.append(el('span', '', `${icon} ${label}`));
    const x = el('button', 'rp-close', '✕');
    x.type = 'button';
    x.onclick = toggleActionPop;
    head.append(x);
    pop.append(head);
    if (a.kind !== 'arrest') return pop.append(el('div', 'rp-empty', 'You were arrested today, so you cannot use your ability tonight.'));
    return arrestBody(pop, a, 'ap-pick', 'rp-empty');
  }
  const head = el('div', 'rp-head');
  head.append(el('span', '', `${icon} ${label}`));
  const x = el('button', 'rp-close', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = toggleActionPop;
  head.append(x);
  pop.append(head);
  if (!night) {
    pop.append(el('div', 'rp-empty', a.target ? `Last night you chose ${a.target}. You can choose again at night.` : 'You can choose at night.'));
    return;
  }
  const hint = { stalk: 'Who do you want to follow? You keep following them until you pick someone else.', possess: 'Who do you want to possess? They look evil until you let go of them.', visit: 'Whose house do you spend the night at? Pick yourself to stay home.', poison: 'Who do you want to poison? Their ability gets confused tonight.', interrogate: 'Who do you want to interrogate? If they are innocent, you lose this ability.', vigil: 'Who do you want to kill?', kill: 'Who do you want to kill?', heal: 'Who do you want to protect?', investigate: 'Who do you want to investigate?' }[a.kind];
  pop.append(el('div', 'rp-empty', a.skip ? 'You chose to kill nobody tonight. Tap someone to change.' : a.target ? `You chose ${a.target}. Tap someone else to change.` : hint));
  if (a.noSelf) pop.append(el('div', 'rp-empty ap-noself', 'You protected yourself last night, so you can only protect someone else tonight.'));
  const list = el('div', 'rp-list');
  // Wolves: who in the pack picked whom, and how many votes each player has.
  const packSize = a.pack?.length ? a.pack.length + 1 : 0;
  const votersFor = (name) => {
    if (!packSize) return [];
    const v = a.pack.filter((p) => (name === null ? p.skip : !p.skip && p.target === name)).map((p) => p.name);
    if (name === null ? a.skip : !a.skip && a.target === name) v.unshift('you');
    return v;
  };
  const voteTag = (voters) => {
    const t = el('span', 'ap-votes' + (voters.length === packSize ? ' full' : ''));
    t.append(el('b', '', `${voters.length}/${packSize}`));
    t.title = voters.join(', ');
    return t;
  };
  for (const name of a.targets) {
    const on = a.target === name;
    const voters = votersFor(name);
    const b = el('button', 'ap-pick' + (on ? ' on ' + a.kind : '') + (voters.length ? ' voted' : ''));
    b.type = 'button';
    const nm = el('span', 'ap-pick-name');
    nm.append(el('span', 'ap-pick-who', name + (key(name) === key(me) ? ' (you)' : '')));
    if (voters.length) nm.append(el('span', 'ap-pick-by', 'Picked by ' + voters.join(', ')));
    b.append(avatar(name, 'sm'), nm);
    if (packSize && voters.length) b.append(voteTag(voters));
    else if (on) b.append(el('span', 'ap-pick-tick', '✓'));
    b.onclick = () => {
      instantPick(list, b, on, a.kind);
      socket.emit('night:choose', on ? null : name);
    };
    list.append(b);
  }
  for (const x of a.investigated || []) {
    const b = el('div', 'ap-pick done');
    b.append(avatar(x.name, 'sm'), el('span', 'ap-pick-name', x.name), el('span', 'ap-pick-note', x.label || '…'));
    list.append(b);
  }
  if (!a.targets.length && !a.investigated?.length) list.append(el('div', 'rp-empty', 'There is nobody to choose.'));
  if (a.kind === 'kill' || a.kind === 'vigil' || a.kind === 'hit') {
    const nb = el('button', 'ap-pick nobody' + (a.skip ? ' on kill' : ''));
    nb.type = 'button';
    nb.append(el('span', 'nobody-icon', '🚫'), el('span', 'ap-pick-name', 'Kill nobody tonight'));
    const nv = votersFor(null);
    if (packSize && nv.length) nb.append(voteTag(nv));
    else if (a.skip) nb.append(el('span', 'ap-pick-tick', '✓'));
    nb.onclick = () => {
      instantPick(list, nb, a.skip, 'kill');
      socket.emit('night:choose', a.skip ? null : '__nobody__');
    };
    list.append(nb);
  }
  pop.append(list);
  // Wolves: show whether the pack agrees.
  if (packSize) {
    let status = '✗ The pack must all pick the same player';
    if (!a.agreed && !a.agreedNobody) {
      // Point out the player closest to being agreed on.
      let best = null, most = 0;
      for (const n of a.targets) {
        const c = votersFor(n).length;
        if (c > most) [best, most] = [n, c];
      }
      if (best && most > 0) {
        const need = packSize - most;
        status = `${best} has ${most}/${packSize}: ${need} more ${need === 1 ? 'wolf needs' : 'wolves need'} to pick them`;
      }
    }
    pop.append(el('div', 'ap-pack ' + (a.agreed || a.agreedNobody ? 'ok' : 'no'), a.agreed ? `✓ Pack agrees: ${a.agreed}` : a.agreedNobody ? '✓ Pack agrees: nobody tonight' : status));
  }
}

// ---------- Officer: arrest one player by day ----------
function arrestBody(box, a, rowCls, hintCls) {
  const day = state.phase === 'day';
  if (!day) return box.append(el('div', hintCls, a.target ? `You arrested ${a.target} today.` : 'You can arrest someone during the day.'));
  if (a.target) return box.append(el('div', hintCls, `You arrested ${a.target}. They cannot vote today or use an ability tonight.`));
  if (a.done) return box.append(el('div', hintCls, 'Someone has already been arrested today.'));
  box.append(el('div', hintCls, 'Who do you want to arrest? They cannot vote today or use an ability tonight. This is final.'));
  const list = el('div', rowCls === 'ap-pick' ? 'rp-list' : 'target-list');
  for (const name of a.targets) {
    const b = el('button', rowCls);
    b.type = 'button';
    b.append(avatar(name, 'sm'), el('span', rowCls === 'ap-pick' ? 'ap-pick-name' : 'tname', name));
    b.onclick = () =>
      openModal((card) => {
        card.append(el('div', 'note-icon', '🚔'));
        card.append(el('h2', '', `Arrest ${name}?`));
        card.append(el('p', '', 'They cannot vote today and cannot use their ability tonight. You can only arrest one player a day.'));
        const actions = el('div', 'actions');
        actions.append(
          btn('btn-ghost', 'Cancel', closeModal),
          btn('btn-primary', `🚔 Arrest ${name}`, () => {
            socket.emit('arrest:choose', name);
            closeModal();
          })
        );
        card.append(actions);
      });
    list.append(b);
  }
  box.append(list);
}
function renderArrestCard(card, a) {
  const sig = JSON.stringify(['arrest', a, state.phase]);
  if (card.dataset.sig === sig) return;
  card.dataset.sig = sig;
  card.className = 'card action-card investigate';
  card.innerHTML = '';
  const title = el('div', 'card-title');
  title.append(roleIcon('officer'), document.createTextNode(' Your day action: Arrest'));
  card.append(title);
  arrestBody(card, a, 'target-btn', 'hint');
}
socket.on('arrested', () => {
  const show = () =>
    openModal((card) => {
      card.append(el('div', 'note-icon', '🚔'));
      card.append(el('h2', '', 'You have been arrested'));
      card.append(el('p', '', 'You cannot vote today, and you cannot use your ability tonight.'));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'OK', closeModal));
      card.append(actions);
    });
  if ($('modal').classList.contains('hidden')) show();
  else clueQueue.push({ __result: show });
});

// ---------- The Son becomes Batman ----------
socket.on('batman:rise', ({ you, name, secret }) => {
  const show = () =>
    openModal((card) => {
      const who = famSkinOff ? 'the Private Investigator' : 'Batman';
      const Who = famSkinOff ? 'The Private Investigator' : 'Batman';
      card.append(el('div', 'note-icon', famSkinOff ? '🕵️' : '🦇'));
      card.append(el('h2', '', you ? `You have become ${who}` : name ? `${name} has become ${who}` : `${Who} has risen`));
      if (!famSkinOff) card.append(killVideo('batman'));
      card.append(el('p', 'hint', you ? 'Your parents are gone. Every morning you get a clue about the night.' : secret ? `Hard mode: only you (the moderator) and ${who} see this.` : name ? 'Other players see this without the name.' : `The Son has become ${who}. Nobody knows who he is.`));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Close', closeModal));
      card.append(actions);
    });
  if ($('modal').classList.contains('hidden')) show();
  else clueQueue.push({ __result: show });
});

// ---------- Hover sound ----------
// A soft tick when the mouse moves onto something clickable. Made in the browser (no sound file).
// Browsers only allow sound after the first click or key press, so it starts after that.
let sfxOn = (() => {
  try {
    return localStorage.getItem('hoverSound') !== 'off';
  } catch {
    return true;
  }
})();
let sfxCtx = null;
let sfxLast = null;
let sfxAt = 0;
const CLICKABLE = 'button, a, select, summary, [role="button"], .char-tile, .tile';
for (const ev of ['pointerdown', 'keydown']) {
  document.addEventListener(ev, () => {
    try {
      sfxCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (sfxCtx.state === 'suspended') sfxCtx.resume();
    } catch {}
  }, { passive: true });
}
function hoverTick() {
  if (!sfxCtx || sfxCtx.state !== 'running') return;
  const t = sfxCtx.currentTime;
  const o = sfxCtx.createOscillator();
  const g = sfxCtx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(880, t);
  o.frequency.exponentialRampToValueAtTime(1320, t + 0.05);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.05, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(g).connect(sfxCtx.destination);
  o.start(t);
  o.stop(t + 0.1);
}
// The click: a lower, rounder "pop" that drops in pitch, so it can't be mistaken for the hover tick.
function clickPop() {
  if (!sfxCtx || !sfxOn) return;
  const play = () => {
    const t = sfxCtx.currentTime;
    const o = sfxCtx.createOscillator();
    const g = sfxCtx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(170, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.14, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(g).connect(sfxCtx.destination);
    o.start(t);
    o.stop(t + 0.14);
  };
  // The very first click also wakes the sound up: play as soon as it is running.
  if (sfxCtx.state === 'running') play();
  else sfxCtx.resume().then(play).catch(() => {});
}
let lastTouchAt = -1e9;
for (const ev of ['touchstart', 'touchend']) document.addEventListener(ev, () => (lastTouchAt = performance.now()), { passive: true });
document.addEventListener('pointerover', (e) => {
  // Touch screens have no hover (and some send a pretend mouse right after a tap).
  if (e.pointerType !== 'mouse' || performance.now() - lastTouchAt < 1200) return;
  const t = e.target.closest?.(CLICKABLE);
  if (t === sfxLast) return;
  sfxLast = t;
  if (!t || t.disabled || !sfxOn) return;
  if (t.matches('.ex-cam, .ex-shelf, .cam-hot, .ex-note')) return; // hidden secrets: no sound may give them away
  const now = performance.now();
  if (now - sfxAt < 45) return; // sweeping over a list: not a machine gun
  sfxAt = now;
  hoverTick();
}, { passive: true });

// ---------- Click effect ----------
// A small ring and a few sparks where you click or tap something clickable.
document.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  const t = e.target.closest?.('button, a, select, summary, [role="button"], .char-tile, .tile, label');
  if (!t || t.disabled) return;
  clickPop();
  const fx = el('div', 'click-fx');
  fx.style.left = e.clientX + 'px';
  fx.style.top = e.clientY + 'px';
  for (let i = 0; i < 6; i++) {
    const s = el('i');
    s.style.setProperty('--a', i * 60 + 15 + 'deg');
    fx.append(s);
  }
  document.body.append(fx);
  setTimeout(() => fx.remove(), 520);
}, { passive: true });


// ---------- The Trials: your hand of cards ----------
// A bar above the message box: whose turn it is, your secret cards, your hand, and Draw 2 / End turn.
// Tap a card to play it, then pick who it is for. Pop-ups ask for the Hex, a card to turn over, and dawn.
const TC_INFO = {
  peek: ['Peek', 'green', '👁️', "Secretly look at one of a player's hidden cards."],
  pickpocket: ['Pickpocket', 'green', '🫳', "Take a random card from a player's hand."],
  swap: ['Swap', 'green', '🔁', 'Swap your whole hand with a player.'],
  cleanse: ['Cleanse', 'green', '💧', 'Remove every blue card from a player.'],
  ward: ['Ward', 'blue', '🛡️', 'Protects a player from the night kill. Stays until removed.'],
  shackles: ['Shackles', 'blue', '⛓️', 'The player skips their next turn.'],
  lantern: ['Lantern', 'blue', '🏮', 'Nobody can accuse this player. Stays until removed.'],
  suspicion: ['Suspicion', 'red', '❓', '1 accusation point. At 5 points, the player turns over a secret card.'],
  accusation: ['Accusation', 'red', '☝️', '2 accusation points. At 5 points, the player turns over a secret card.'],
};
let tcPromptKey = '';
function tcBar() {
  let bar = $('tcBar');
  if (!bar) {
    bar = el('div', 'tc-bar hidden');
    bar.id = 'tcBar';
    $('composer').before(bar);
  }
  return bar;
}
function renderCardGame() {
  const g = state?.cards;
  const mine = state?.me?.cards;
  const bar = tcBar();
  const show = !!g && trialsMode() && channel === 'lobby' && !!mine && !mine.mod;
  bar.classList.toggle('hidden', !show);
  document.body.classList.toggle('tc-on', show);
  if (g && mine && !mine.mod) tcPrompts(g, mine);
  if (!show) return;
  const sig = JSON.stringify([g.stage, g.turn, g.deck, g.reveal, g.winner, mine]);
  if (bar.dataset.sig === sig) return;
  requestAnimationFrame(() => window.sceneRelayout?.());
  bar.dataset.sig = sig;
  bar.innerHTML = '';
  const top = el('div', 'tc-top');
  let status;
  if (g.stage === 'over') status = g.winner === 'village' ? '🕊️ The village wins!' : '🔥 The Witches win!';
  else if (g.stage === 'hex') status = '🕯️ The Witches are casting a Hex…';
  else if (g.stage === 'night') status = '🌑 Midnight. The night is long…';
  else if (g.stage === 'dawn') status = '🌅 Dawn. Did they come for you?';
  else if (g.reveal) status = `⚖️ ${g.reveal} must turn over a card…`;
  else if (mine.myTurn) status = mine.played ? '✨ Your turn: play more cards, or end your turn' : '✨ Your turn: draw 2, or play cards';
  else status = `⏳ ${g.turn || '…'}'s turn`;
  top.append(el('span', 'tc-status', status), el('span', 'tc-deck', `🂠 ${g.deck}`));
  const secrets = el('span', 'tc-secrets');
  for (const c of mine.secrets) secrets.append(el('i', 'tc-sec ' + c.type + (c.up ? ' up' : ''), c.type === 'witch' ? 'W' : 'I'));
  secrets.title = 'Your secret cards (I = Innocent, W = Witch). Faded ones are turned over for everyone to see.';
  top.append(secrets);
  if (mine.myTurn && !g.reveal) {
    const draw = btn('btn-primary tc-btn', 'Draw 2', () => socket.emit('tc:draw'));
    draw.disabled = mine.played;
    const end = btn('btn-ghost tc-btn', 'End turn', () => socket.emit('tc:end'));
    end.disabled = !mine.played;
    top.append(draw, end);
  }
  bar.append(top);
  const hand = el('div', 'tc-hand');
  if (!mine.hand.length) hand.append(el('span', 'tc-empty', 'No cards in your hand.'));
  for (const c of mine.hand) {
    const [name, color, icon, text] = TC_INFO[c.type] || [c.type, 'green', '🃏', ''];
    const b = el('button', 'tc-card ' + color);
    b.type = 'button';
    b.title = text;
    b.append(el('span', 'tc-ic', icon), el('span', 'tc-nm', name));
    b.disabled = !mine.myTurn || !!g.reveal;
    b.onclick = () => tcPickTarget(c);
    hand.append(b);
  }
  bar.append(hand);
}
function tcPickTarget(c) {
  const g = state.cards;
  const [name, color, icon, text] = TC_INFO[c.type];
  const selfOk = ['ward', 'lantern', 'cleanse'].includes(c.type);
  openModal((card) => {
    card.classList.add('desk-box', 'tc-pick');
    card.append(el('div', 'note-icon', icon), el('h2', '', `Play ${name}`), el('p', 'hint', text));
    const list = el('div', 'db-list');
    for (const seat of g.seats) {
      if (state.dead?.includes(key(seat.name))) continue;
      if (!selfOk && key(seat.name) === key(me)) continue;
      const blocked = color === 'red' && seat.blue.includes('lantern');
      const row = el('button', 'db-row');
      row.type = 'button';
      row.disabled = blocked;
      const info = `${seat.secrets.filter((x) => !x).length} hidden · ${seat.hand} in hand` + (seat.points ? ` · ⚖️ ${seat.points}/${g.accuseAt}` : '') + (seat.blue.length ? ' · ' + seat.blue.map((b) => TC_INFO[b][2]).join('') : '');
      row.append(avatar(seat.name, 'sm'), el('span', 'db-name', seat.name + (key(seat.name) === key(me) ? ' (you)' : '')), el('span', 'db-state', blocked ? '🏮 protected' : info));
      row.onclick = () => {
        socket.emit('tc:play', { card: c.id, target: seat.name });
        closeModal();
      };
      list.append(row);
    }
    card.append(list);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Cancel', closeModal));
    card.append(actions);
  });
}
// Pop-ups that need an answer: the Witches' Hex, turning over a card, and dawn.
function tcPrompts(g, mine) {
  const want = mine.hexPick ? 'hex' : mine.mustReveal ? 'reveal' : mine.dawn ? 'dawn' : '';
  const k = want + '|' + g.stage + '|' + (g.reveal || '') + '|' + (g.dawnUntil || '');
  if (!want) {
    if (tcPromptKey && $('modalCard').classList.contains('tc-ask')) closeModal();
    tcPromptKey = '';
    return;
  }
  const open = !$('modal').classList.contains('hidden');
  const asking = open && $('modalCard').classList.contains('tc-ask');
  if (asking && k === tcPromptKey) return;
  // Another pop-up is showing (like your role card): ask as soon as it is closed.
  if (open && !asking) return;
  tcPromptKey = k;
  const cardsRow = (onPick) => {
    const row = el('div', 'tc-secret-pick');
    mine.secrets.forEach((c, i) => {
      if (c.up) return;
      const b = el('button', 'tc-sec big ' + c.type);
      b.type = 'button';
      b.append(el('b', '', c.type === 'witch' ? 'Witch' : 'Innocent'));
      b.onclick = () => onPick(i);
      row.append(b);
    });
    return row;
  };
  openModal((card) => {
    card.classList.add('desk-box', 'tc-ask');
    if (want === 'hex') {
      card.append(el('div', 'note-icon', '🕯️'), el('h2', '', 'Cast the Hex'), el('p', 'hint', 'Pick the player who will take the first turn. The other Witches pick too.'));
      const list = el('div', 'db-list');
      for (const seat of g.seats) {
        if (key(seat.name) === key(me) || state.dead?.includes(key(seat.name))) continue;
        const row = el('button', 'db-row');
        row.type = 'button';
        row.append(avatar(seat.name, 'sm'), el('span', 'db-name', seat.name));
        row.onclick = () => {
          socket.emit('tc:hex', seat.name);
          closeModal();
        };
        list.append(row);
      }
      card.append(list);
    } else if (want === 'reveal') {
      card.append(el('div', 'note-icon', '⚖️'), el('h2', '', 'You have been accused'), el('p', 'hint', 'Choose one of your secret cards to turn over for everyone to see. If you wait too long, one is picked for you.'));
      card.append(cardsRow((i) => {
        socket.emit('tc:reveal', i);
        closeModal();
      }));
    } else {
      card.append(el('div', 'note-icon', '🌅'), el('h2', '', 'Dawn is coming'), el('p', 'hint', 'If you think the Witches came for you tonight, turn over one secret card to survive. Otherwise, stay quiet.'));
      card.append(cardsRow((i) => {
        socket.emit('tc:dawn', i);
        closeModal();
      }));
      const actions = el('div', 'actions');
      actions.append(btn('btn-primary', 'Stay quiet', () => {
        socket.emit('tc:dawn', null);
        closeModal();
      }));
      card.append(actions);
    }
  }, true);
}
socket.on('trials:event', (e) => {
  if (e.kind === 'hex') window.PixelScene?.event('hex', { name: e.name });
  if (e.kind === 'whispers') toast('🌀 Whispers! Secret cards were passed to the right.');
  if (e.kind === 'witch') toast(`🔥 ${e.name} was a Witch!`);
  if (e.kind === 'over') toast(e.winner === 'village' ? '🕊️ The village wins!' : '🔥 The Witches win!');
});


// ---------- Relics: the search scene ----------
// You stand in the place you chose, a chest in front of you. Tap it: it rattles, opens, and what you
// found rises out of it, one thing at a time.
// The part of the map behind you in each place (above its name label), in the scene's 3:2 shape.
const RELIC_VIEW = { forest: [130, 40, 360, 240], graveyard: [660, 30, 270, 180], hut: [1210, 150, 300, 200], warehouse: [20, 530, 345, 230], manor: [1130, 470, 360, 240], ruins: [540, 740, 400, 260] };
// The room you stand in is a painted picture (img/relics/room-<place>.webp) with three things to search.
// [left, top, width, height in % of the picture, its name, what the hint says after]
const RELIC_SPOTS = {
  forest: [[1, 37, 30, 42, 'In the bushes', 'Deep in the bushes'], [34, 58, 27, 26, 'Under the leaves', 'Under the leaves'], [68, 37, 31, 44, 'Under the rock', 'Under the rock']],
  graveyard: [[5, 8, 19, 68, 'Behind the headstone', 'Behind the headstone'], [36, 12, 28, 48, 'The crypt door', 'Inside the crypt'], [58, 52, 41, 42, 'In the fresh earth', 'In the fresh earth']],
  hut: [[3, 6, 18, 66, 'Behind the door', 'Behind the door'], [34, 39, 19, 44, 'In the barrel', 'At the bottom of the barrel'], [67, 62, 32, 34, 'Under the floor', 'Under the floorboards']],
  warehouse: [[2, 38, 27, 46, 'In the crate', 'Inside the crate'], [40, 27, 20, 33, 'Behind the planks', 'Behind the planks'], [75, 40, 20, 44, 'In the barrel', 'At the bottom of the barrel']],
  manor: [[1, 6, 15, 82, 'Behind the door', 'Behind the door'], [42, 24, 16, 43, 'The boarded cabinet', 'In the boarded-up cabinet'], [66, 64, 33, 32, 'Under the rug', 'Under the floorboards']],
  ruins: [[5, 20, 19, 54, 'Behind the planks', 'Behind the planks'], [38, 50, 22, 32, 'In the cracked urn', 'In the cracked urn'], [73, 34, 27, 58, 'Under the rubble', 'Under the rubble']],
};
// Notes that lie or hang in the rooms: pages of a story. id -> [place, x, y (% of the room picture, the middle
// of the note), width %, tilt, 'lie' | 'hang']. A page with no picture yet is not put out.
const RELIC_NOTES = {
  hag1: ['forest', 64.3, 78.2, 2.6, -24, 'lie'],
  hag2: ['hut', 85.6, 42.6, 2.5, 12, 'lie'],
  inv1: ['manor', 31, 66.5, 2.6, 18, 'lie'],
  // these two are only seen through the manor's cameras: the last number is the camera (x, y, width in % of its picture)
  inv2: ['manor', 37, 76, 4.2, -20, 'lie', 1],
  inv3: ['manor', 88, 86, 4, 24, 'lie', 0],
  dia1: ['ruins', 27.7, 48.6, 2.4, -5, 'hang'],
};
// Things you can press in a picture stay hidden until the picture itself is there, so they cannot be
// spotted floating on an empty background while it loads.
function waitForPic(box, url) {
  box.dataset.pic = url;
  box.classList.add('pic-wait');
  const im = new Image();
  im.onload = im.onerror = () => box.dataset.pic === url && box.classList.remove('pic-wait');
  im.src = url;
  if (im.complete && im.naturalWidth) box.classList.remove('pic-wait');
}
// A note you have just picked up, held in front of you over the scene.
function holdNote(scene, id) {
  const story = NOTE_STORIES.find((st) => st.parts.includes(id));
  const read = el('div', 'ex-read');
  const img = el('img');
  img.src = `img/relics/note-${id}.webp`;
  img.alt = 'The note';
  read.append(img, el('p', '', `${story.title} · page ${story.parts.indexOf(id) + 1}/${story.parts.length}. Saved under Clues, in Notes.`), btn('btn-primary', 'Put it away', () => read.remove()));
  scene.append(read);
}
// The stories the pages belong to, in reading order.
const NOTE_STORIES = [
  { id: 'hag', title: "The Witch's Note", parts: ['hag1', 'hag2'] },
  { id: 'inv', title: 'The Investigation', parts: ['inv1', 'inv2', 'inv3'] },
  // page 2 is sold by the merchant, page 3 is the paper on the library desk (camera 3)
  { id: 'dia', title: "The Explorer's Diary", parts: ['dia1', 'dia2', 'dia3'] },
];
const myNotes = () => state?.me?.relic?.notes || [];
// Read a page (or see which one is missing), and leaf through the rest of its story.
function openNote(id) {
  const story = NOTE_STORIES.find((st) => st.parts.includes(id));
  if (!story) return;
  let at = story.parts.indexOf(id);
  openModal((card) => {
    card.classList.add('note-read');
    const draw = () => {
      card.innerHTML = '';
      const part = story.parts[at];
      const have = myNotes().includes(part);
      card.append(el('div', 'nr-kicker', `📜 ${story.title}`), el('h2', '', `Page ${at + 1}/${story.parts.length}`));
      if (have) {
        const img = el('img', 'nr-page');
        img.src = `img/relics/note-${part}.webp`;
        img.alt = `Page ${at + 1} of ${story.title}`;
        const sc = el('div', 'nr-scroll');
        sc.append(img);
        card.append(sc);
      } else card.append(el('div', 'nr-missing', `Page ${at + 1} is missing.\nIt must still be lying out there somewhere.`));
      const row = el('div', 'actions');
      const prev = btn('btn-ghost', '← Page ' + at, () => { at--; draw(); });
      const next = btn('btn-ghost', 'Page ' + (at + 2) + ' →', () => { at++; draw(); });
      if (at > 0) row.append(prev);
      row.append(btn('btn-primary', 'Close', closeModal));
      if (at < story.parts.length - 1) row.append(next);
      card.append(row, el('p', 'hint', 'Only you can see your notes. They are kept under Clues, in Notes.'));
    };
    draw();
  });
}
// Lights in the room pictures that flicker. lamps: [x, y in % of the picture, size in % of its width, colour];
// dim: how dark the whole room gets when the flame sputters; storm: lightning now and then.
const RELIC_LIGHTS = {
  hut: { dim: 0.42, lamps: [[36.6, 23, 22, '255, 170, 70'], [43.5, 42, 26, '255, 190, 80'], [47, 13.5, 7, '90, 255, 140']] },
  warehouse: { dim: 0.45, lamps: [[30, 63, 34, '255, 170, 60'], [14, 55, 30, '255, 160, 60']] },
  manor: { dim: 0.3, storm: true, lamps: [[50, 8, 22, '255, 200, 120']] },
  graveyard: { storm: true, lamps: [] },
};
// ---------- Relics: the manor's camera system (a secret) ----------
// Four cameras. Something watches from the dark in the first three. A puzzle is spread over them:
// the hallway clock, the cellar lamp and both globes in the library. The fourth camera is dead until
// you have done all of it. Its chest is locked: the key is in the Witch hut (see the shelf in exploreScene).
// hide: where the watcher can be [pose, x of his feet, y of his feet, his height (all in % of the picture), which side of him is hidden behind something]
// The watcher's three poses (img/relics/watcher-<pose>.webp): how wide each is for its height, and where its eyes are (in % of the pose).
const WATCHER = {
  stand: { ar: 0.286, eyes: [[68.7, 6.1], [77.9, 7.3]], r: 2.6 },
  crouch: { ar: 0.714, eyes: [[45.7, 12.1], [54.0, 12.1]], r: 1.9 },
  corner: { ar: 0.251, eyes: [[76.2, 7.6], [87.6, 8.8]], r: 3.2 },
};
const WATCHER_CLOSE = { eyes: [[42.7, 32.5], [75.9, 36.1]], r: 2.8 };
// hot: things to click [part number, left, top, width, height in %]
const MANOR_CAMS = [
  { name: 'HALLWAY', img: () => 'cam-hall', sound: 'tick', still: true, close: true, hot: [[0, 23, 23, 10, 55]], hide: [['stand', 57.5, 37, 15, '']] }, // only ever at the far end of the hall (or right under the camera)
  { name: 'CELLAR', amb: 'eerie', img: (f) => (f.has(1) ? 'cam-cellar-dark' : 'cam-cellar'), sound: 'buzz', hot: [[1, 46.5, 8, 7, 18]] },
  { name: 'LIBRARY', img: (f) => (f.has(2) && f.has(3) ? 'cam-library-fallen' : 'cam-library'), hot: [[2, 31, 62, 10, 21], [3, 71.5, 23, 5, 9]], paper: ['dia3', 74.5, 53, 6, 7, 58.5] }, // paper: note, left, top, width, height, top once the painting has fallen
  { name: 'NO SIGNAL', dead: true },
  { name: 'PANTRY', tape: ['cam-tape1', 'cam-tape2'] }, // one of these recordings, picked at random, shown once to each player; after that only snow
];
// The sounds of the cameras, made on the spot (no sound files).
const camSound = (() => {
  let ctx = null, loop = null, nodes = [], lampBuf = null, lampLoading = false, clockBuf = null, clockLoading = false, chimeBuf = null, chimeLoading = false, onFlick = null;
  const ac = () => {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      ctx.resume?.();
    } catch {}
    return ctx;
  };
  const noise = (c, secs) => {
    const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * secs)), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = c.createBufferSource();
    n.buffer = buf;
    return n;
  };
  // The camera's own cheap microphone: everything in the rooms is heard through it. Thin and boxy (no
  // deep bass, no crisp treble), slightly crushed, the way sound from a security camera is.
  let camIn = null;
  const cam = (c) => {
    if (camIn) return camIn;
    camIn = c.createGain();
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 420;
    const mid = c.createBiquadFilter(); // the nasal honk of a small speaker
    mid.type = 'peaking';
    mid.frequency.value = 1500;
    mid.Q.value = 1.1;
    mid.gain.value = 7;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2900;
    lp.Q.value = 0.9;
    const crush = c.createWaveShaper();
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) curve[i] = Math.tanh((i / 256 - 1) * 2.2) / Math.tanh(2.2);
    crush.curve = curve;
    const out = c.createGain();
    out.gain.value = 0.8;
    camIn.connect(hp).connect(mid).connect(lp).connect(crush).connect(out).connect(c.destination);
    return camIn;
  };
  // The steady hiss and hum of the open microphone, under everything: it glues the other sounds together.
  let bed = null;
  const bedOn = (c) => {
    if (bed) return;
    const n = noise(c, 2);
    n.loop = true;
    const g = c.createGain();
    g.gain.value = 0.011;
    n.connect(g).connect(cam(c));
    const hum = c.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.value = 100;
    const hg = c.createGain();
    hg.gain.value = 0.004;
    hum.connect(hg).connect(c.destination);
    n.start();
    hum.start();
    bed = [n, hum];
  };
  const bedOff = () => {
    for (const n of bed || []) try { n.stop(); } catch {}
    bed = null;
  };
  // An echoing old house: a made-up room echo (decaying noise) that sounds can be sent through.
  const halls = {};
  const hall = (c, secs) => {
    if (halls[secs]) return halls[secs];
    const len = Math.floor(c.sampleRate * secs);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    const conv = c.createConvolver();
    conv.buffer = buf;
    const lp = c.createBiquadFilter(); // the echo is duller than the sound itself
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    conv.connect(lp).connect(cam(c));
    return (halls[secs] = conv);
  };
  // sound files, fetched once and kept
  const bufs = {};
  const getBuf = (c, url) => (bufs[url] = bufs[url] || fetch(url).then((r) => r.arrayBuffer()).then((ab) => c.decodeAudioData(ab)).catch(() => (delete bufs[url], null)));
  let run = 0, deepNode = null, ambNode = null;
  const deepStop = () => {
    if (!deepNode) return;
    deepNode.onended = null;
    try { deepNode.stop(); } catch {}
    deepNode = null;
  };
  const stop = () => {
    run++;
    deepStop();
    try { ambNode?.stop(); } catch {}
    ambNode = null;
    clearInterval(loop); // (also stops a timeout)
    loop = null;
    onFlick = null;
    for (const n of nodes) try { n.stop(); } catch {}
    nodes = [];
  };
  const tick = (c, high) => {
    const n = noise(c, 0.03);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = high ? 2600 : 1900;
    f.Q.value = 6;
    const g = c.createGain();
    g.gain.setValueAtTime(0.5, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.03);
    n.connect(f).connect(g).connect(c.destination);
    n.start();
  };
  return {
    stop,
    off() { stop(); bedOff(); }, // the monitor is switched off
    // the room's own sound, for as long as you watch it. flick(ms) is called at every lamp crackle.
    room(kind, flick, amb) {
      stop();
      onFlick = flick || null;
      const c = ac();
      if (!c) return;
      bedOn(c); // the microphone is always open, even in a silent room
      if (amb) {
        // the room's own unease, round and round, far in the background (audio/<amb>.wav)
        const mine = run;
        getBuf(c, `audio/${amb}.wav?v=1`).then((buf) => {
          if (!buf || mine !== run) return; // you already switched away
          const n = c.createBufferSource();
          n.buffer = buf;
          n.loop = true;
          const g = c.createGain();
          g.gain.setValueAtTime(0.0001, c.currentTime);
          g.gain.exponentialRampToValueAtTime(0.07, c.currentTime + 1.5);
          n.connect(g).connect(c.destination);
          n.start();
          ambNode = n;
        });
      }
      if (!kind) return;
      if (kind === 'tick') {
        // an old clock, from a real recording (audio/clock.wav): its tick, then its tock, once a second
        let tock = false;
        if (!clockBuf && !clockLoading) {
          clockLoading = true;
          fetch('audio/clock.wav?v=1').then((r) => r.arrayBuffer()).then((ab) => c.decodeAudioData(ab)).then((buf) => (clockBuf = buf)).catch(() => (clockLoading = false));
        }
        loop = setInterval(() => {
          tock = !tock;
          if (!clockBuf) return; // not loaded yet
          const n = c.createBufferSource();
          n.buffer = clockBuf;
          // Only the click itself is let through: the recording's hiss is cut away (it used to switch on
          // and off every second), the click fades out softly, and a little of it echoes in the hall.
          const t = c.currentTime;
          const hp = c.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = 350;
          const lp = c.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = tock ? 3800 : 5200; // the tock is a touch darker than the tick
          const g = c.createGain();
          g.gain.setValueAtTime(0.0001, t);
          g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
          g.gain.setValueAtTime(0.16, t + 0.05);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
          const wet = c.createGain();
          wet.gain.value = 0.6;
          n.connect(hp).connect(lp).connect(g).connect(cam(c));
          g.connect(wet).connect(hall(c, 0.7));
          n.start(0, tock ? 0.022 : 1.008, 0.22);
        }, 1000);
      } else if (kind === 'buzz') {
        // A failing lamp, cut from a real recording (audio/lamp.wav) into its separate crackles. They
        // are played in a random order: bursts of quick flicker, then calmer stretches.
        const lampWet = (cc) => { const w = cc.createGain(); w.gain.value = 0.3; w.connect(hall(cc, 1.1)); return w; }; // the stone cellar answers back
        const SLICES = [[0.02, 0.11], [0.31, 0.06], [0.39, 0.07], [0.45, 0.06], [0.39, 0.2]];
        let busy = 0;
        const crackle = () => {
          if (!lampBuf) return void (loop = setTimeout(crackle, 200)); // still loading
          const [at, len] = SLICES[Math.floor(Math.random() * SLICES.length)];
          const rate = 0.85 + Math.random() * 0.35;
          const n = c.createBufferSource();
          n.buffer = lampBuf;
          n.playbackRate.value = rate;
          const g = c.createGain();
          g.gain.value = 0.17 + Math.random() * 0.3;
          n.connect(g).connect(cam(c));
          g.connect(lampWet(c));
          n.start(0, at, len);
          nodes.push(n);
          if (nodes.length > 12) nodes.splice(0, 6);
          onFlick?.((len / rate) * 1000);
          // a flurry of 3-9 crackles close together, then a pause of up to a couple of seconds
          if (busy <= 0 && Math.random() < 0.4) busy = 3 + Math.floor(Math.random() * 7);
          const wait = busy-- > 0 ? 40 + Math.random() * 180 : 500 + Math.random() * 1900;
          loop = setTimeout(crackle, (len / rate) * 1000 + wait);
        };
        if (!lampBuf && !lampLoading) {
          lampLoading = true;
          fetch('audio/lamp.wav?v=1').then((r) => r.arrayBuffer()).then((ab) => c.decodeAudioData(ab)).then((buf) => (lampBuf = buf)).catch(() => (lampLoading = false));
        }
        loop = setTimeout(crackle, 300);
      }
    },
    // the clock strikes, once: a real chime (audio/chime.mp3)
    midnight() {
      stop();
      const c = ac();
      if (!c) return;
      const ring = () => {
        const n = c.createBufferSource();
        n.buffer = chimeBuf;
        n.playbackRate.value = 0.84; // a deeper, heavier bell
        // softer than the recording (which was harsh at full volume), and it rings on through the house
        const t = c.currentTime;
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 5000;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.42, t + 0.015);
        g.gain.setValueAtTime(0.42, t + 2.2);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 3.25);
        const wet = c.createGain();
        wet.gain.value = 0.5;
        n.connect(lp).connect(g).connect(cam(c));
        g.connect(wet).connect(hall(c, 4));
        n.start(); // it rings out even if you switch camera
      };
      if (chimeBuf) return ring();
      // not loaded yet: fetch it now and ring as soon as it is here
      fetch('audio/chime.mp3?v=1').then((r) => r.arrayBuffer()).then((ab) => c.decodeAudioData(ab)).then((buf) => { chimeBuf = buf; ring(); }).catch(() => {});
    },
    // He is right under the camera: a deep, echoing sound (audio/deep.mp3), played once. done() is called
    // when it has played to the end; not if you switch away first.
    deep(done) {
      const c = ac();
      if (!c) return;
      const mine = run;
      getBuf(c, 'audio/deep.mp3?v=1').then((buf) => {
        if (!buf || mine !== run) return;
        const n = c.createBufferSource();
        n.buffer = buf;
        const g = c.createGain();
        g.gain.value = 0.85;
        n.connect(g).connect(c.destination);
        n.onended = () => { deepNode = null; done?.(); };
        n.start();
        deepNode = n;
      });
    },
    // fetch the sounds ahead of time, so the first click is not silent
    load() {
      const c = ac();
      if (c) getBuf(c, 'audio/deep.mp3?v=1');
      new Image().src = 'img/relics/watcher-lunge.webp'; // so the fright does not have to wait for its picture
      loadJumpFilm();
      if (!c || chimeBuf || chimeLoading) return;
      chimeLoading = true;
      fetch('audio/chime.mp3?v=1').then((r) => r.arrayBuffer()).then((ab) => c.decodeAudioData(ab)).then((buf) => (chimeBuf = buf)).catch(() => (chimeLoading = false));
    },
    // the camera bugs out, and something heavy hits the floor
    glitch() {
      const c = ac();
      if (!c) return;
      const n = noise(c, 0.9);
      const g = c.createGain();
      for (let i = 0; i < 9; i++) g.gain.setValueAtTime(Math.random() < 0.3 ? 0.02 : 0.16, c.currentTime + i * 0.1);
      n.connect(g).connect(c.destination);
      n.start();
      const o = c.createOscillator();
      o.frequency.setValueAtTime(90, c.currentTime + 0.45);
      o.frequency.exponentialRampToValueAtTime(35, c.currentTime + 0.9);
      const og = c.createGain();
      og.gain.setValueAtTime(0.0001, c.currentTime);
      og.gain.setValueAtTime(0.5, c.currentTime + 0.45);
      og.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 1);
      o.connect(og).connect(c.destination);
      o.start();
      o.stop(c.currentTime + 1.1);
    },
    // the dread before the fright: a low rumble that swells while the room is black
    dread(secs) {
      const c = ac();
      if (!c) return;
      const t = c.currentTime;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + secs);
      g.gain.setValueAtTime(0.0001, t + secs + 0.01); // cut dead, a blink before the scream
      g.connect(c.destination);
      for (const hz of [41, 43.5]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz;
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 180;
        o.connect(lp).connect(g);
        o.start();
        o.stop(t + secs + 0.05);
      }
    },
    // the fright: a slam, then a long, tearing shriek
    scream() {
      const c = ac();
      if (!c) return;
      const t = c.currentTime;
      const LEN = 1.35;
      // everything goes through a hard clipper (it sounds torn) and a limiter (loud, but never painful)
      const lim = c.createDynamicsCompressor();
      lim.threshold.value = -8;
      lim.ratio.value = 20;
      lim.attack.value = 0.001;
      lim.connect(c.destination);
      const clip = c.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(((i / 512) - 1) * 5);
      clip.curve = curve;
      const out = c.createGain();
      out.gain.setValueAtTime(0.9, t);
      out.gain.setValueAtTime(0.9, t + LEN - 0.08); // it does not fade: it is cut off
      out.gain.exponentialRampToValueAtTime(0.0001, t + LEN);
      clip.connect(out).connect(lim);
      // the voices: a cluster of notes that clash, each one wobbling and sliding upwards
      for (const hz of [392, 415, 587, 622, 932, 1245]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(hz * 0.7, t);
        o.frequency.exponentialRampToValueAtTime(hz * 1.15, t + 0.12);
        o.frequency.linearRampToValueAtTime(hz * 1.5, t + LEN);
        const wob = c.createOscillator();
        wob.frequency.value = 11 + Math.random() * 14;
        const wg = c.createGain();
        wg.gain.value = hz * 0.06;
        wob.connect(wg).connect(o.frequency);
        const g = c.createGain();
        g.gain.value = 0.16;
        o.connect(g).connect(clip);
        o.start();
        wob.start();
        o.stop(t + LEN);
        wob.stop(t + LEN);
      }
      // breath and rasp
      const n = noise(c, LEN);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, t);
      bp.frequency.linearRampToValueAtTime(3200, t + LEN);
      bp.Q.value = 0.8;
      const ng = c.createGain();
      ng.gain.value = 0.55;
      n.connect(bp).connect(ng).connect(clip);
      n.start();
      // the slam you feel in the chest
      const th = c.createOscillator();
      th.frequency.setValueAtTime(140, t);
      th.frequency.exponentialRampToValueAtTime(32, t + 0.35);
      const tg = c.createGain();
      tg.gain.setValueAtTime(1, t);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      th.connect(tg).connect(lim);
      th.start();
      th.stop(t + 0.65);
    },
    // a globe turns: a soft creak
    creak() {
      const c = ac();
      if (!c) return;
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(420, c.currentTime);
      o.frequency.linearRampToValueAtTime(260, c.currentTime + 0.5);
      const g = c.createGain();
      g.gain.setValueAtTime(0.05, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.55);
      o.connect(g).connect(c.destination);
      o.start();
      o.stop(c.currentTime + 0.6);
    },
  };
})();
// The sounds of a room while you stand in it looking for loot: one long ambience going round and round,
// a second quiet loop under it, and now and then something that moves (audio/<place>/<name>.mp3).
// fx: [file, loudness, where it comes from (-1 left .. 1 right; null: anywhere), how often it is picked]
// search: what each of the three spots sounds like when you dig into it (one is picked if there are several)
const ROOM_SOUNDS = {
  manor: {
    loops: [['ambience', 0.55, 3], ['hum', 0.2, 1]], // the hum is the old television in the corner
    fx: [
      ['floor_creak_1', 0.5, null, 3], ['floor_creak_2', 0.5, null, 3], ['floor_creak_3', 0.5, null, 3],
      ['structure_groan', 0.5, 0, 2], ['distant_wind_howl', 0.6, 0.5, 3], ['window_rattle', 0.5, 0.6, 2],
      ['plaster_drop', 0.45, null, 2], ['rat_scurry', 0.4, null, 2], ['door_handle_jiggle', 0.45, -0.8, 1],
      ['cabinet_scratching', 0.45, 0, 1], ['cabinet_thud', 0.5, 0, 1],
    ],
    extra: ['crt_static_burst'],
  },
  graveyard: {
    loops: [['ambience', 0.55, 3]],
    fx: [['iron_gate_creak', 0.45, null, 1], ['distant_bell_toll', 0.5, 0, 1]],
    every: [14000, 20000], // only two sounds here: leave more quiet between them
  },
  forest: {
    loops: [['ambience', 0.55, 3], ['drone', 0.3, 3]],
    fx: [['owl_distant', 0.5, null, 3], ['twig_snap_offscreen', 0.5, null, 3], ['tree_creak', 0.45, null, 3], ['canopy_gust', 0.5, 0, 3], ['firefly_chime', 0.3, null, 2]],
    search: [['search_bushes_1', 'search_bushes_2'], ['search_leaves_1', 'search_leaves_2'], ['search_rock']],
    click: 'ui_click',
    whoosh: 'pan_whoosh',
  },
};
const roomSound = (() => {
  let ctx = null, out = null, run = 0, watch = null, nextFx = null, last = '', ducked = false, loc = 'manor', FX = [], whooshAt = 0;
  const bufs = {};
  const get = (name, at = loc) => (bufs[at + '/' + name] = bufs[at + '/' + name] || fetch(`audio/${at}/${name}.mp3?v=1`).then((r) => r.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab)).catch(() => (bufs[at + '/' + name] = null)));
  // A loop with no seam: each round fades in over the tail of the one before it.
  const loop = (name, vol, fade, mine) => {
    get(name).then((buf) => {
      if (!buf || mine !== run) return;
      const round = (at, first) => {
        if (mine !== run) return;
        const n = ctx.createBufferSource();
        n.buffer = buf;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.linearRampToValueAtTime(vol, at + (first ? 1.5 : fade));
        g.gain.setValueAtTime(vol, at + buf.duration - fade);
        g.gain.linearRampToValueAtTime(0.0001, at + buf.duration);
        n.connect(g).connect(out);
        n.start(at);
        n.stop(at + buf.duration + 0.1);
        const next = at + buf.duration - fade;
        setTimeout(() => round(next, false), Math.max(0, (next - ctx.currentTime - 1) * 1000));
      };
      round(ctx.currentTime + 0.05, true);
    });
  };
  const once = (name, vol, pan) => {
    const mine = run;
    get(name).then((buf) => {
      if (!buf || mine !== run) return;
      const n = ctx.createBufferSource();
      n.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = vol;
      let end = g;
      if (ctx.createStereoPanner) {
        end = ctx.createStereoPanner();
        end.pan.value = pan ?? Math.random() * 1.6 - 0.8;
        g.connect(end);
      }
      n.connect(g);
      end.connect(out);
      n.start();
    });
  };
  const plan = (ms) => {
    clearTimeout(nextFx);
    const mine = run;
    nextFx = setTimeout(() => {
      if (mine !== run) return;
      if (!ducked && !document.hidden) {
        const pool = FX.filter((f) => f[0] !== last);
        let pick = Math.random() * pool.reduce((a, f) => a + f[3], 0);
        const f = pool.find((x) => (pick -= x[3]) < 0) || pool[0];
        last = f[0];
        once(f[0], f[1] * (0.75 + Math.random() * 0.5), f[2]);
      }
      const [least, more] = ROOM_SOUNDS[loc]?.every || [9000, 14000];
      plan(least + Math.random() * more);
    }, ms);
  };
  const stop = () => {
    run++;
    clearInterval(watch);
    clearTimeout(nextFx);
    if (out && ctx) {
      const o = out;
      o.gain.cancelScheduledValues(ctx.currentTime);
      o.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      setTimeout(() => o.disconnect(), 900);
    }
    out = null;
  };
  return {
    stop,
    // the snow of the television as you bend down to it
    burst() {
      if (ctx && out) once('crt_static_burst', 0.6, 0.5);
    },
    // digging into one of the three spots
    search(n) {
      const names = ROOM_SOUNDS[loc]?.search?.[n];
      if (ctx && out && names) once(names[Math.floor(Math.random() * names.length)], 0.7, [-0.5, 0, 0.5][n]);
    },
    click() {
      if (ctx && out && ROOM_SOUNDS[loc]?.click) once(ROOM_SOUNDS[loc].click, 0.4, 0);
    },
    // turning your head: dir -1 left, 1 right. Not more than once in a while.
    whoosh(dir) {
      if (!ctx || !out || !ROOM_SOUNDS[loc]?.whoosh || Date.now() - whooshAt < 1400) return;
      whooshAt = Date.now();
      once(ROOM_SOUNDS[loc].whoosh, 0.22, dir * 0.6);
    },
    start(scene, where) {
      stop();
      const cfg = ROOM_SOUNDS[where];
      if (!cfg) return;
      loc = where;
      FX = cfg.fx;
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        ctx.resume?.();
      } catch {
        return;
      }
      const mine = run;
      const wake = () => ctx.resume?.();
      scene.addEventListener('pointerdown', wake);
      out = ctx.createGain();
      out.gain.value = 1;
      out.connect(ctx.destination);
      ducked = false;
      for (const [name, vol, fade] of cfg.loops) loop(name, vol, fade, mine);
      for (const name of [...FX.map((f) => f[0]), ...(cfg.extra || []), ...(cfg.search || []).flat(), cfg.click, cfg.whoosh]) if (name) get(name);
      plan(5000 + Math.random() * 5000);
      // Gone from the room: silence. Sitting at the monitor: the room is only faintly there behind the cameras' own sound.
      watch = setInterval(() => {
        if (mine !== run) return;
        if (!scene.isConnected || !scene.getClientRects().length) {
          // the window was closed (it is only hidden, not taken away): you are back in the village
          stop();
          if (scene.querySelector('.cam-ui')) camSound.off();
          scene.querySelectorAll('video').forEach((v) => v.pause());
          return;
        }
        const d = !!scene.querySelector('.cam-ui');
        if (d === ducked) return;
        ducked = d;
        out.gain.setTargetAtTime(d ? 0.12 : 1, ctx.currentTime, 0.4);
      }, 300);
    },
  };
})();
// The camcorder's tape: it plays over the whole monitor, as a home recording, with its own REC mark.
function playCorder(ui) {
  if (ui.querySelector('.corder')) return;
  const box = el('div', 'corder');
  const v = document.createElement('video');
  v.src = 'img/relics/cam-corder.mp4';
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.preload = 'auto';
  const hud = el('div', 'corder-hud');
  const rec = el('span', 'corder-rec', '● REC');
  const tc = el('span', 'corder-tc', '00:00:00');
  const date = el('span', 'corder-date', 'NOV 13 1994');
  const bat = el('span', 'corder-bat', '▮▮▯');
  hud.append(rec, el('span', 'corder-sp', 'SP'), bat, tc, date);
  const close = btn('corder-x', '■ STOP', () => end());
  box.append(v, el('div', 'corder-lines'), el('i', 'corder-frame'), hud, close);
  const tick = setInterval(() => {
    const t = Math.floor(v.currentTime || 0);
    tc.textContent = `00:${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }, 250);
  const end = () => {
    clearInterval(tick);
    v.pause();
    box.classList.add('off');
    setTimeout(() => box.remove(), 350);
  };
  v.onended = end;
  v.onerror = end;
  ui.append(box);
  const pr = v.play();
  if (pr) pr.catch(() => { v.muted = true; v.play().catch(end); });
}
// The jumpscare film, loaded while you sit at the monitor so it can start the instant you look up.
const JUMP_HIT = 0.12; // seconds in: the moment he reaches the lens
let jumpFilm = null;
function loadJumpFilm() {
  if (jumpFilm) return;
  jumpFilm = document.createElement('video');
  jumpFilm.className = 'scare-film';
  jumpFilm.src = 'img/relics/jumpscare.mp4';
  jumpFilm.preload = 'auto';
  jumpFilm.playsInline = true;
  jumpFilm.setAttribute('playsinline', '');
  jumpFilm.load();
}
function openManorCams(scene) {
  const takenNotes = new Set(); // picked up in this sitting, before the game has told us so
  if (scene.querySelector('.cam-ui')) return;
  const mine = () => state.me?.relic?.manor || { found: [], open: false, taken: false };
  const found = new Set(mine().found);
  let taken = mine().taken;
  const ui = el('div', 'cam-ui');
  const pic = el('div', 'cam-pic');
  const layer = el('div', 'cam-layer');
  const noise = document.createElement('canvas');
  noise.className = 'cam-noise';
  noise.width = 120;
  noise.height = 80;
  const label = el('span', 'cam-name');
  const clock = el('span', 'cam-clock');
  const hud = el('div', 'cam-hud');
  hud.append(el('span', 'cam-rec', '● REC'), label, clock);
  const bar = el('div', 'cam-bar');
  ui.append(pic, layer, noise, el('div', 'cam-lines'), hud, bar);
  ['pointerdown', 'pointermove', 'pointerup', 'click'].forEach((ev) => ui.addEventListener(ev, (e) => e.stopPropagation()));
  for (const n of ['cam-cellar-dark', 'cam-library-fallen', 'cam-red-open']) new Image().src = `img/relics/${n}.webp`;
  let cur = 0, stalker = null, lurkT = null, stareT = null, closeNext = false, hallDone = false;
  // The camera with a recording: it plays once, start to end (or until you look away), and is snow ever after.
  let tape = null, tapeDone = !!mine().tape;
  // Whoever took the Eye finds a camcorder in the red room on a later visit (not in the sitting they took it).
  const corderHere = !!(mine().taken && mine().taker);
  const stopTape = () => {
    if (!tape) return;
    tape.onplaying = tape.onended = tape.onerror = null;
    tape.pause();
    tape.remove();
    tape = null;
  };
  const playTape = (name) => {
    tape = document.createElement('video');
    tape.className = 'cam-vid';
    tape.src = `img/relics/${name}.mp4`;
    tape.playsInline = true;
    tape.setAttribute('playsinline', '');
    tape.preload = 'auto';
    tape.style.opacity = '0';
    const t = tape;
    t.onplaying = () => {
      if (tape !== t) return;
      t.style.opacity = '';
      ui.classList.remove('static');
      if (!tapeDone) socket.emit('relic:tape');
      tapeDone = true;
    };
    t.onended = t.onerror = () => {
      if (tape !== t) return;
      stopTape();
      ui.classList.add('static');
    };
    pic.after(t);
    const pr = t.play();
    if (pr) pr.catch(() => { t.muted = true; t.play().catch(() => t.onerror()); }); // no sound allowed: play it silent
  };
  const setPic = (name) => {
    pic.style.backgroundImage = name ? `url(img/relics/${name}.webp?v=2)` : 'none';
    if (name) waitForPic(layer, `img/relics/${name}.webp?v=2`);
    else layer.classList.remove('pic-wait');
  };
  for (const n of ['cam-hall', 'cam-cellar', 'cam-library']) new Image().src = `img/relics/${n}.webp?v=2`;
  const leave = () => {
    stopTape();
    clearTimeout(lurkT);
    clearTimeout(stareT);
    camSound.off();
    ui.remove();
    // You unlocked the secret camera, and now you look up from the monitor: the watcher is right there. Once.
    if (found.size >= 4 && mine().scare) {
      socket.emit('relic:scared');
      // The lights blink out for a moment, and then he is right in your face, over the whole screen:
      // the picture snaps between bone-pale and blood-red, grainy and shaking, and is gone as fast as it came.
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const WAIT = 280;
      const scare = el('div', 'ex-scare dark');
      scare.innerHTML = '<i></i><em></em>';
      document.body.append(scare);
      // The filmed version: he comes for you out of the dark, in motion, with his own shriek. If the film
      // cannot play (no sound allowed, a slow line), the old flash of his picture takes over at once.
      const film = jumpFilm;
      const old = () => {
        film?.pause();
        film?.remove();
        scare.classList.remove('dark', 'film');
        scare.classList.add('go');
        camSound.scream();
        if (!calm) try { navigator.vibrate?.([80, 30, 80, 30, 500]); } catch {}
        setTimeout(() => scare.remove(), 1300); // a hard cut back to the room
      };
      if (film && film.readyState >= 3 && !calm) {
        scare.classList.add('film');
        film.currentTime = 0;
        film.muted = false;
        scare.prepend(film);
        film.onended = () => scare.remove();
        film.ontimeupdate = () => {
          // the moment he hits the lens: the phone shakes
          if (film.currentTime > JUMP_HIT && !film.dataset.hit) {
            film.dataset.hit = '1';
            scare.classList.add('hit');
            try { navigator.vibrate?.([80, 30, 80, 30, 500]); } catch {}
          }
        };
        film.play().catch(old);
      } else setTimeout(old, WAIT);
    }
  };
  // the snow on the screen: a little on every camera, all of it on a dead one
  const g = noise.getContext('2d');
  const snow = () => {
    if (!ui.isConnected) return void (clearTimeout(lurkT), camSound.off());
    setTimeout(snow, 80);
    const d = g.createImageData(120, 80);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = Math.random() * 255;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
      d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    const t = new Date();
    clock.textContent = [t.getHours(), t.getMinutes(), t.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  };
  // The watcher: sometimes there, sometimes not, never in the same place for long. He hides behind
  // things, so part of him is cut off by what he stands behind.
  // Right under the camera, staring up into it. Only in the hallway.
  const placeClose = () => {
    stalker = el('i', 'cam-stalker close');
    for (const [ex, ey] of WATCHER_CLOSE.eyes) {
      const lid = el('b');
      lid.style.cssText = `left:${ex}%;top:${ey}%;width:${WATCHER_CLOSE.r * 2}%`;
      stalker.append(lid);
    }
    stalker.style.setProperty('--blink', (4 + Math.random() * 3).toFixed(1) + 's');
    layer.append(stalker);
    // His sound plays out; then the picture breaks up, and he is gone. He does not come back to the
    // hallway for as long as this monitor stays on.
    hallDone = true;
    const him = stalker;
    camSound.deep(() => {
      if (stalker !== him) return;
      bugOut(() => {
        him.remove();
        if (stalker === him) stalker = null;
      });
    });
  };
  const place = () => {
    const spots = MANOR_CAMS[cur].hide;
    const [pose, x, y, h, cut] = spots[Math.floor(Math.random() * spots.length)];
    const w = WATCHER[pose];
    stalker = el('i', 'cam-stalker' + (cut ? ' cut-' + cut : ''));
    stalker.style.cssText = `left:${x}%;top:${y}%;height:${h}%;aspect-ratio:${w.ar};background-image:url(img/relics/watcher-${pose}.webp)`;
    // his eyes are painted on; two dark lids close over them when he blinks
    for (const [ex, ey] of w.eyes) {
      const lid = el('b');
      lid.style.cssText = `left:${ex}%;top:${ey}%;width:${w.r * 2}%`;
      stalker.append(lid);
    }
    stalker.style.setProperty('--blink', (3 + Math.random() * 3).toFixed(1) + 's');
    layer.append(stalker);
  };
  const lurk = () => {
    clearTimeout(lurkT);
    lurkT = setTimeout(lurk, 3500 + Math.random() * 5000);
    if (!MANOR_CAMS[cur].hide || MANOR_CAMS[cur].still) return; // he never moves while you watch
    if (stalker) {
      const gone = stalker;
      stalker = null;
      gone.classList.add('gone');
      setTimeout(() => gone.remove(), 600);
    } else if (Math.random() < 0.45) place();
  };
  // the picture breaks up for a second, and is different afterwards
  const bugOut = (then) => {
    camSound.glitch();
    ui.classList.remove('wake');
    void ui.offsetWidth;
    ui.classList.add('wake');
    setTimeout(then, 450);
    setTimeout(() => ui.classList.remove('wake'), 1400);
  };
  // the lamp's light drops out exactly when it crackles
  const lampFlick = (ms) => {
    const glow = layer.querySelector('.cam-lampglow');
    if (!glow) return;
    glow.classList.add('synced');
    glow.style.opacity = (0.05 + Math.random() * 0.3).toFixed(2);
    pic.style.opacity = '0.8';
    setTimeout(() => { glow.style.opacity = '1'; pic.style.opacity = ''; }, ms);
  };
  const roomSound = (c) => camSound.room(c.sound === 'tick' && found.has(0) ? null : c.sound === 'buzz' && found.has(1) ? null : c.sound, lampFlick, c.amb);
  const show = (n) => {
    cur = n;
    const c = MANOR_CAMS[n];
    for (const part of mine().found) found.add(part); // what others have done since you sat down counts too
    taken = taken || mine().taken;
    const open = c.dead && (mine().open || found.size >= 4); // the dead camera wakes as soon as the puzzle is done
    layer.textContent = '';
    stalker = null;
    stopTape();
    ui.classList.toggle('static', (!!c.dead && !open) || !!c.tape); // the recording shows through the snow once it runs
    ui.classList.toggle('red', open);
    ui.classList.remove('switch');
    void ui.offsetWidth;
    ui.classList.add('switch'); // a burst of snow as the picture changes
    // nothing in the room may show through the snow before the picture itself does
    layer.classList.add('swap');
    clearTimeout(layer._swapT);
    layer._swapT = setTimeout(() => layer.classList.remove('swap'), 360);
    setPic(c.tape ? null : c.dead ? (open ? (taken ? 'cam-red-open' : 'cam-red') : null) : c.img(found));
    if (c.tape && !tapeDone && !mine().tape) playTape(c.tape[Math.floor(Math.random() * c.tape.length)]);
    label.textContent = `CAM 0${n + 1} · ${open ? '? ? ?' : c.name}`;
    [...bar.children].forEach((b, i) => b.classList.toggle('on', i === n));
    roomSound(c);
    // The hallway: he is only ever there when you switch to it, and then he stays until you switch away.
    // Watch him there for 8 seconds, and the next time you come back he is right under the camera.
    clearTimeout(stareT);
    if (c.close && hallDone) {
      // he has shown himself up close: the hallway stays empty now
    } else if (c.still) {
      if (c.close && (closeNext || Math.random() < 0.07)) {
        closeNext = false;
        placeClose();
      } else if (Math.random() < 0.4) {
        place();
        if (c.close) stareT = setTimeout(() => (closeNext = true), 8000);
      }
    } else if (c.hide && Math.random() < 0.4) place();
    clearTimeout(lurkT);
    lurkT = setTimeout(lurk, 3500 + Math.random() * 5000);
    if (n === 1 && !found.has(1)) layer.append(el('i', 'cam-lampglow'));
    // a page of a story lying in this room
    for (const [id, [, nx, ny, nw, tilt, how, cam]] of Object.entries(RELIC_NOTES)) {
      if (cam !== n || open || myNotes().includes(id) || takenNotes.has(id)) continue;
      const nb = el('button', 'ex-note cam-page ' + how);
      nb.type = 'button';
      nb.setAttribute('aria-label', 'A note');
      nb.style.cssText = `left:${nx}%;top:${ny}%;width:${nw}%;--tilt:${tilt}deg;background-image:url(img/relics/note-${id}-sm.webp)`;
      nb.onclick = () => {
        takenNotes.add(id);
        socket.emit('relic:note', id);
        nb.remove();
        holdNote(scene, id);
      };
      layer.append(nb);
    }
    // a paper in the picture itself that can be read: nothing marks it, and it stays where it is
    if (c.paper && !open) {
      const [pid, x, y0, w, h, y1] = c.paper;
      const y = found.has(2) && found.has(3) ? y1 : y0;
      const hot = el('button', 'cam-hot cam-paper');
      hot.type = 'button';
      hot.setAttribute('aria-label', 'Something in the room');
      hot.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
      hot.onclick = () => {
        if (scene.querySelector('.ex-read')) return;
        if (!myNotes().includes(pid)) socket.emit('relic:note', pid);
        holdNote(scene, pid);
      };
      layer.append(hot);
    }
    // the puzzle: nothing marks these, you have to try them
    for (const [part, x, y, w, h] of c.hot || []) {
      if (found.has(part)) continue;
      const hot = el('button', 'cam-hot');
      hot.type = 'button';
      hot.setAttribute('aria-label', 'Something in the room');
      hot.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
      hot.onclick = () => {
        if (found.has(part)) return;
        found.add(part);
        socket.emit('relic:symbol', part);
        hot.remove();
        if (part === 0) camSound.midnight(); // twelve strokes, then the clock is silent for good
        else if (part === 1) {
          roomSound(c); // the lamp is silent now; the cellar's own sound goes on
          bugOut(() => { layer.querySelector('.cam-lampglow')?.remove(); setPic(c.img(found)); });
        } else if (found.has(2) && found.has(3)) bugOut(() => { setPic(c.img(found)); const pp = layer.querySelector('.cam-paper'); if (pp && c.paper) pp.style.top = c.paper[5] + '%'; });
        else camSound.creak();
      };
      layer.append(hot);
    }
    if (open) {
      const box = el('button', 'cam-box' + (taken ? ' empty' : ''));
      box.type = 'button';
      box.setAttribute('aria-label', 'The chest');
      const note = el('div', 'cam-note', taken ? 'The chest is empty.' : '');
      box.onclick = () => {
        if (taken) return;
        if (!mine().key) return void (note.textContent = '🔒 The chest is locked. You need its key.');
        taken = true;
        socket.emit('relic:eye');
        box.classList.add('empty');
        setPic('cam-red-open');
        const prize = el('div', 'cam-eye');
        prize.innerHTML = '<img src="img/relics/eye.webp" alt="">';
        layer.append(prize);
        note.innerHTML = '<b>The All-Knowing Eye</b>Every morning it shows you who everyone visited in the night.';
      };
      layer.append(box, note);
      if (corderHere && taken) {
        // the camcorder lying on the floor, painted into the picture: nothing marks it
        setPic('cam-red-corder');
        const cc = el('button', 'cam-hot cam-corder');
        cc.type = 'button';
        cc.setAttribute('aria-label', 'Something on the floor');
        cc.onclick = () => playCorder(ui);
        layer.append(cc);
      }
    }
  };
  MANOR_CAMS.forEach((c, n) => bar.append(btn('cam-btn', `CAM ${n + 1}`, () => show(n))));
  bar.append(btn('cam-btn cam-off', '✕', leave));
  scene.append(ui);
  camSound.load();
  snow();
  show(0);
}
// x.pending: you are only looking in. Nothing has happened yet, and you can still go back to the map;
// the trip counts (and the loot is decided) the moment you search a spot or touch one of the secrets.
let exploreWaiting = null;
function exploreScene(x) {
  const toFinds = (list) => list.map((f) =>
    f.type === 'coins'
      ? { img: f.n >= 1000 ? 'coins-fortune' : f.n >= 200 ? 'coins-many' : 'coins-few', title: `${f.n} coin${f.n === 1 ? '' : 's'}`, sub: f.n >= 1000 ? 'A fortune!' : f.n >= 200 ? 'A heavy purse!' : 'A few coins.' }
      : f.type === 'key'
        ? { img: 'key', title: 'A key', sub: 'It opens the Haunted manor, once.' }
        : f.type === 'paw'
          ? { img: 'paw', title: "A Monkey's Paw", sub: 'It grants 4 wishes. Use it from Items.' }
          : f.type === 'grimoire'
          ? { img: 'grimoire', title: 'A Grimoire', sub: 'Make a player look good or evil to a Detective. Use it from Items.' }
          : f.type === 'book'
          ? { img: 'book', title: 'A Book of the Dead', sub: 'Ask a dead player one question. Use it from Items.' }
          : f.type === 'holy'
          ? { img: f.img, title: 'A Holy Book', sub: 'The Demon and all black magic cannot touch you while you carry it.' }
          : f.type === 'mark'
          ? { img: 'coins-few', emoji: '🐾', title: 'The Mark of the Beast', sub: 'It burned itself into your hand. You look like a Wolf to anyone who investigates you.' }
          : { img: 'cross', title: 'A cross', sub: 'It protects you from the Demon once.' }
  );
  const finds = x.pending ? [] : toFinds(x.finds);
  for (const f of finds) new Image().src = `img/relics/${f.img}.webp`;
  openModal((card) => {
    card.classList.add('explore-card');
    const [vx, vy, vw, vh] = RELIC_VIEW[x.loc] || [500, 360, 510, 310];
    const scene = el('div', 'ex-scene');
    const bg = el('div', 'ex-bg');
    bg.style.cssText = `background-size:${(1536 / vw) * 100}% ${(1024 / vh) * 100}%;background-position:${(vx / (1536 - vw)) * 100}% ${(vy / (1024 - vh)) * 100}%`;
    const place = el('div', 'ex-place', x.name);
    const chest = el('button', 'ex-chest');
    chest.type = 'button';
    chest.setAttribute('aria-label', 'Search the chest');
    // three painted pictures of the same chest: shut, the lid just lifting with light in the crack, and wide open
    chest.innerHTML = '<span class="ex-shadow"></span><span class="ex-rays"></span><span class="ex-glow"></span><img class="ex-c c0" src="img/relics/chest-closed.webp" alt="" draggable="false"><img class="ex-c c1" src="img/relics/chest-ajar.webp" alt="" draggable="false"><img class="ex-c c2" src="img/relics/chest-open.webp" alt="" draggable="false">';
    const item = el('div', 'ex-item');
    const text = el('div', 'ex-text');
    const hint = el('div', 'ex-hint', 'Look left and right. Tap a spot to search it');
    // First you look around the room and choose one spot. Behind it waits the chest.
    const room = el('div', 'ex-room');
    // Still only looking in? Then there is a way back. enter() makes the trip real, once.
    let entered = !x.pending;
    const back = x.pending
      ? btn('ex-back', '← Back to the map', () => {
          if (exploreWaiting) return;
          closeModal();
          openRelicBox();
        })
      : null;
    const enter = (then) => {
      if (entered) return then();
      if (exploreWaiting) return;
      back.remove();
      const giveUp = setTimeout(() => {
        if (!exploreWaiting) return;
        exploreWaiting = null; // the game said no (the night ended, perhaps)
        if (scene.isConnected) closeModal();
      }, 3000);
      exploreWaiting = (ex) => {
        clearTimeout(giveUp);
        exploreWaiting = null;
        if (!scene.isConnected) return exploreScene(ex);
        entered = true;
        Object.assign(x, ex, { pending: false });
        finds.push(...toFinds(ex.finds));
        for (const f of finds) new Image().src = `img/relics/${f.img}.webp`;
        then();
      };
      socket.emit('relic:explore', x.loc);
    };
    // The room is twice as wide as the screen. You stand still and turn your head: move the mouse to the
    // left or right edge, drag with a finger, or hold an arrow.
    const pan = el('div', 'ex-pan');
    room.append(pan);
    const roomLoc = RELIC_SPOTS[x.loc] ? x.loc : 'warehouse';
    pan.style.backgroundImage = `url(img/relics/room-${roomLoc}.webp)`;
    waitForPic(pan, `img/relics/room-${roomLoc}.webp`);
    pan.classList.add('loc-' + roomLoc);
    roomSound.start(scene, roomLoc); // silence, in a place that has no sounds of its own yet
    const lights = RELIC_LIGHTS[roomLoc];
    if (lights) {
      if (lights.dim) { const d = el('i', 'ex-dim'); d.style.setProperty('--dim', lights.dim); pan.append(d); }
      for (const [lx, ly, size, rgb] of lights.lamps) {
        const lamp = el('i', 'ex-light');
        lamp.style.cssText = `left:${lx}%;top:${ly}%;width:${size}%;--rgb:${rgb}`;
        pan.append(lamp);
      }
      if (lights.storm) pan.append(el('i', 'ex-bolt'));
    }
    let look = 0.5, turn = 0, lastT = 0, dragX = null, dragged = 0;
    if (roomLoc === 'hut') {
      // The shelf on the right shifts a little when you tap it: just a secret. But once the manor's
      // puzzle is done, the third tap tips the vase over, and the chest's key falls out of it.
      const m = () => state.me?.relic?.manor || {};
      let spilled = !!m().spilled, taps = 0;
      const hutPic = () => (pan.style.backgroundImage = `url(img/relics/room-hut${spilled ? '-vase' : ''}.webp)`);
      new Image().src = 'img/relics/room-hut-vase.webp';
      const shelf = el('button', 'ex-shelf');
      shelf.type = 'button';
      shelf.setAttribute('aria-label', 'A shelf');
      const keyBtn = el('button', 'ex-vasekey hidden');
      keyBtn.type = 'button';
      keyBtn.setAttribute('aria-label', 'A small key');
      keyBtn.innerHTML = '<img src="img/relics/key.webp" alt="">';
      const showKey = () => keyBtn.classList.toggle('hidden', !(spilled && !m().key && !m().taken && !m().keyOut) || keyBtn.classList.contains('got'));
      const dress = () => {
        hutPic();
        // the loose piece of the picture that jiggles: only while the shelf is still as painted
        shelf.style.backgroundImage = spilled ? 'none' : 'url(img/relics/room-hut.webp)';
        showKey();
      };
      shelf.onclick = () => {
        if (room.classList.contains('picked') || dragged > 10) return;
        shelf.classList.remove('nudge');
        void shelf.offsetWidth;
        shelf.classList.add('nudge');
        if (spilled || !m().open || ++taps < 3) return;
        spilled = true;
        enter(() => socket.emit('relic:vase', false));
        pan.classList.add('jolt');
        setTimeout(() => pan.classList.remove('jolt'), 500);
        dress();
      };
      keyBtn.onclick = () => {
        if (room.classList.contains('picked') || dragged > 10) return;
        enter(() => socket.emit('relic:vase', true));
        keyBtn.classList.add('got');
        hint.textContent = 'A small old key. It must open something.';
        setTimeout(() => keyBtn.remove(), 1200);
      };
      pan.append(shelf, keyBtn);
      dress();
    }
    if (roomLoc === 'manor') {
      // An old monitor on the floor: the manor's camera system. Nothing says it can be clicked.
      const cam = el('button', 'ex-cam');
      cam.type = 'button';
      cam.setAttribute('aria-label', 'An old monitor');
      cam.innerHTML = '<i></i>';
      cam.onclick = () => {
        if (room.classList.contains('picked') || dragged > 10) return;
        turn = 0;
        enter(() => { roomSound.burst(); openManorCams(scene); });
      };
      pan.append(cam);
    }
    const arrows = [-1, 1].map((d) => {
      const a = el('button', 'ex-look ' + (d < 0 ? 'left' : 'right'), d < 0 ? '‹' : '›');
      a.type = 'button';
      a.setAttribute('aria-label', d < 0 ? 'Look left' : 'Look right');
      a.onpointerdown = (e) => { e.stopPropagation(); turn = d * 1.2; roomSound.whoosh(d); };
      a.onpointerup = a.onpointercancel = () => (turn = 0);
      a.onpointerleave = (e) => e.pointerType !== 'mouse' && (turn = 0);
      a.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (look = Math.max(0, Math.min(1, look + d * 0.5)));
      room.append(a);
      return a;
    });
    const looking = (t) => {
      if (!room.isConnected) return;
      requestAnimationFrame(looking);
      const dt = Math.min(0.05, (t - (lastT || t)) / 1000);
      lastT = t;
      if (!room.classList.contains('picked')) look = Math.max(0, Math.min(1, look + turn * dt));
      scene.style.setProperty('--pan', look.toFixed(4));
      arrows[0].classList.toggle('end', look <= 0.01);
      arrows[1].classList.toggle('end', look >= 0.99);
    };
    requestAnimationFrame(looking);
    room.onpointermove = (e) => {
      const r = scene.getBoundingClientRect();
      if (dragX !== null) {
        look = Math.max(0, Math.min(1, look - (e.clientX - dragX) / Math.max(1, pan.offsetWidth - r.width))); // the picture follows the finger
        dragged += Math.abs(e.clientX - dragX);
        dragX = e.clientX;
      } else if (e.pointerType === 'mouse') {
        const f = (e.clientX - r.left) / r.width;
        const was = turn;
        turn = f < 0.28 ? -(0.28 - f) / 0.28 : f > 0.72 ? (f - 0.72) / 0.28 : 0;
        if (!was && turn) roomSound.whoosh(Math.sign(turn));
      }
    };
    room.onpointerdown = (e) => {
      if (e.pointerType !== 'mouse') { dragX = e.clientX; dragged = 0; }
    };
    room.onpointerup = room.onpointercancel = () => (dragX = null);
    room.onpointerleave = (e) => { if (e.pointerType === 'mouse') turn = 0; dragX = null; };
    RELIC_SPOTS[roomLoc].forEach(([l, t, w, h, label, found], n) => {
      const sp = el('button', `ex-spot slot-${'abc'[n]}`);
      sp.type = 'button';
      sp.setAttribute('aria-label', label);
      sp.style.cssText = `left:${l}%;top:${t}%;width:${w}%;height:${h}%`;
      const tag = el('span', 'sp-label', label);
      if (t + h > 88) tag.style.bottom = '42%'; // keep the name clear of the hint along the bottom
      sp.append(tag);
      sp.onclick = () => {
        if (room.classList.contains('picked') || dragged > 10) return; // a drag to look around is not a tap
        roomSound.click();
        enter(() => {
        roomSound.search(n);
        room.classList.add('picked');
        sp.classList.add('opened');
        hint.classList.add('hidden');
        // lean in towards the spot, then the chest is in front of you
        const r = sp.getBoundingClientRect();
        const s0 = scene.getBoundingClientRect();
        room.style.transformOrigin = `${((r.left + r.width / 2 - s0.left) / s0.width) * 100}% ${((r.top + r.height / 2 - s0.top) / s0.height) * 100}%`;
        setTimeout(() => room.classList.add('leave'), 650);
        setTimeout(() => {
          room.remove();
          scene.classList.remove('picking');
          hint.textContent = `${found}: a chest. Tap it`;
          hint.classList.remove('hidden');
        }, 1250);
        });
      };
      pan.append(sp);
    });
    // Notes lying or hanging in the room. Taking one counts as being here tonight, like searching does.
    for (const [id, [loc, nx, ny, nw, tilt, how, cam]] of Object.entries(RELIC_NOTES)) {
      if (loc !== roomLoc || cam !== undefined || myNotes().includes(id)) continue;
      const nb = el('button', 'ex-note ' + how);
      nb.type = 'button';
      nb.setAttribute('aria-label', 'A note');
      nb.style.cssText = `left:${nx}%;top:${ny}%;width:${nw}%;--tilt:${tilt}deg;background-image:url(img/relics/note-${id}-sm.webp)`;
      nb.onclick = () => {
        if (room.classList.contains('picked') || dragged > 10) return;
        enter(() => {
          socket.emit('relic:note', id);
          nb.remove();
          holdNote(scene, id);
        });
      };
      pan.append(nb);
    }
    const next = btn('btn-primary ex-next hidden', 'Next', () => step());
    const flash = el('div', 'ex-flash');
    scene.classList.add('picking');
    scene.append(bg, el('div', 'ex-dark'), el('div', 'ex-hands'), room, place, chest, item, text, hint, next, flash);
    if (back) scene.append(back);
    // Sparks (and a few coins) thrown up out of the chest.
    const burst = (n, coins) => {
      for (let k = 0; k < n; k++) {
        const sp = el('i', 'ex-spark' + (coins && k % 3 === 0 ? ' coin' : ''));
        const a = (Math.random() - 0.5) * 2.2; // spread to both sides
        const far = 0.5 + Math.random() * 0.7;
        sp.style.setProperty('--dx', Math.round(Math.sin(a) * scene.clientWidth * 0.3 * far) + 'px');
        sp.style.setProperty('--dy', -Math.round(scene.clientHeight * (0.22 + Math.random() * 0.38) * far) + 'px');
        sp.style.setProperty('--s', 5 + Math.round(Math.random() * 9) + 'px');
        sp.style.setProperty('--t', (0.7 + Math.random() * 0.7).toFixed(2) + 's');
        sp.style.animationDelay = (Math.random() * 0.12).toFixed(2) + 's';
        scene.append(sp);
        setTimeout(() => sp.remove(), 1700);
      }
    };
    card.append(scene);
    let i = -1;
    const notesOf = () => [x.others?.length ? `You were not alone: you saw ${x.others.join(' and ')} here.` : '', x.tired ? 'You are exhausted, and cannot explore tomorrow night.' : ''].filter(Boolean).join(' ');
    const end = () => {
      next.textContent = 'Back to the village';
      next.onclick = closeModal;
    };
    const step = () => {
      i++;
      const notes = notesOf();
      const f = finds[i];
      item.classList.remove('up');
      text.classList.remove('pop');
      chest.classList.remove('puff');
      void item.offsetWidth;
      if (!f) {
        item.innerHTML = '';
        text.innerHTML = '';
        text.append(el('b', '', finds.length ? 'That was everything.' : 'Empty. Nothing but dust.'));
        if (notes) text.append(el('span', '', notes));
        end();
      } else {
        item.innerHTML = f.emoji ? `<span class="ex-emoji">${f.emoji}</span>` : `<img decoding="sync" src="img/relics/${f.img}.webp" alt="" draggable="false">`;
        item.classList.add('up');
        chest.classList.add('puff');
        burst(f.img.startsWith('coins') ? 16 : 9, f.img.startsWith('coins'));
        text.classList.add('pop');
        text.innerHTML = '';
        text.append(el('b', '', f.title), el('span', '', f.sub));
        if (i === finds.length - 1 && !notes) end();
      }
      next.classList.remove('hidden');
    };
    chest.onclick = () => {
      if (chest.classList.contains('open') || chest.classList.contains('shake')) return;
      hint.classList.add('hidden');
      chest.classList.add('shake');
      setTimeout(() => {
        chest.classList.remove('shake');
        chest.classList.add('open');
        flash.classList.add('go');
        burst(18, false);
        setTimeout(step, 600);
      }, 1050);
    };
  }, true);
}


// ---------- Relics: its own look ----------
// A top bar (Lobby, Abilities, Items, Shop, coins, players, settings), a day card on the left and an
// Items box on the right. Only on computers and iPads; phones keep their button menu.
const RELIC_SVG = {
  chat: '<path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/>',
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/>',
  box: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
  cart: '<path d="M3 4h2l2.4 11h10.2L20 7H6.2"/><circle cx="9" cy="19" r="1.6"/><circle cx="17" cy="19" r="1.6"/>',
  users: '<circle cx="9" cy="8" r="3.4"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.900 1.900 6.500 5.500"/><path d="M16 5a3.300 3.300 0 0 1 0 6.400M18 14.800c2 .700 3.200 2.400 3.600 5.200"/>',
  gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M4.900 19.100L7 17M17 7l2.100-2.100"/>',
};
const RELIC_PIC = { cart: 'shop', box: 'items', star: 'abilities', home: 'lobby' };
const relicIcon = (n) => RELIC_PIC[n] ? `<img decoding="sync" class="rb-pic" src="img/relics/${RELIC_PIC[n]}.webp" alt="">` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RELIC_SVG[n]}</svg>`;
let relicLastChat = 'mod';
document.addEventListener('click', (e) => {
  if (!document.body.classList.contains('relic-abil')) return;
  if (e.target.closest('#abilityBox') && !e.target.closest('.nav-item')) return;
  document.body.classList.remove('relic-abil');
  if ($('relicBar')) $('relicBar').dataset.sig = '';
  renderRelicUI();
});
// When a bar is redrawn, put the pictures that were already on screen back in place of the freshly made
// ones. A picture that never leaves memory never blinks (iPads show a new one a moment late).
const picsIn = (...roots) => roots.flatMap((c) => (c ? [...c.querySelectorAll('img')] : []));
function keepPics(root, old) {
  if (!root) return;
  for (const img of root.querySelectorAll('img')) {
    const i = old.findIndex((o) => o && o !== img && !o.isConnected && o.getAttribute('src') === img.getAttribute('src') && o.className === img.className);
    if (i < 0) continue;
    img.replaceWith(old[i]);
    old[i] = null;
  }
}
function renderRelicUI() {
  if (relicsMode()) warmShop();
  renderRelicPhone();
  const on = relicsLook() && !!state && !isPhone();
  document.body.classList.toggle('relic-ui', on);
  let bar = $('relicBar');
  // the abilities drop down from the top bar here, so they can't live in the (hidden) profile box
  if (on && $('abilityBox').parentElement === $('profileBox')) document.querySelector('.side-left .nav').after($('abilityBox'));
  else if (!on && document.body.classList.contains('relic-ui-was')) placeAbilityBox();
  document.body.classList.toggle('relic-ui-was', on);
  // a player's ability results live in the same drop-down; the moderator's list stays on the left
  const sb = $('sideBox');
  const inDrop = on && !amMod();
  if (inDrop && sb.parentElement !== $('abilityBox')) $('abilityBox').append(sb);
  else if (!inDrop && sb.parentElement !== $('sideLeft')) $('sideLeft').append(sb);
  $('abilityBox').classList.toggle('has-results', inDrop && !sb.classList.contains('hidden'));
  if (!on) {
    bar?.remove();
    $('relicDay')?.remove();
    $('relicItems')?.remove();
    $('relicSide')?.remove();
    $('relicChatTabs')?.remove();
    document.body.classList.remove('relic-abil');
    return;
  }
  const r = state.me.relic;
  const players = state.users.filter((u) => !u.moderator).length;
  const sig = JSON.stringify([state.wipe, channel, r, !!state.merchant, players, state.phase, state.nightNumber, state.gameState, state.me.role, me, !!state.me.action, myCharacter(), modUnread + wolfUnread, $('wolfNav').classList.contains('hidden'), $('abilityBox').classList.contains('hidden'), $('sideBox').classList.contains('hidden')]);
  if (!bar) {
    bar = el('div', 'relic-bar');
    bar.id = 'relicBar';
    $('app').before(bar);
  }
  if (!$('relicDay')) {
    const d = el('div', 'relic-day');
    d.id = 'relicDay';
    $('profileBox').after(d);
  }
  if (!$('relicSide')) {
    const n = el('div', 'relic-nav');
    n.id = 'relicSide';
    document.querySelector('#sideLeft .nav').after(n);
  }
  if (plainLook()) $('relicItems')?.remove();
  else if (!$('relicItems')) {
    const it = el('section', 'card relic-items');
    it.id = 'relicItems';
    $('sideRight').append(it);
  }
  if (bar.dataset.sig === sig) return;
  bar.dataset.sig = sig;
  const oldPics = picsIn(bar, $('relicSide'), $('relicItems'));
  // top bar
  bar.innerHTML = '';
  const who = el('button', 'rb-me');
  who.type = 'button';
  const roleName = amMod() ? 'Moderator' : state.me.role ? ROLE[state.me.role].label : 'No role yet';
  const txt = el('span', 'rb-me-text');
  txt.append(el('b', '', me), el('small', '', roleName));
  who.append(avatar(me, ''), txt);
  who.onclick = openMainMenu;
  const tabs = el('div', 'rb-tabs');
  const tab = (icon, label, active, go, badge) => {
    const b = el('button', 'rb-tab' + (active ? ' on' : ''));
    b.type = 'button';
    b.innerHTML = relicIcon(icon);
    b.append(el('span', '', label));
    if (badge) b.append(el('i', 'rb-dot'));
    b.onclick = go;
    tabs.append(b);
  };
  tab('home', 'Lobby', channel === 'lobby', () => document.querySelector('.nav-item[data-channel="lobby"]').click());
  tab('star', 'Abilities', document.body.classList.contains('relic-abil'), (e) => {
    e.stopPropagation();
    if ($('abilityBox').classList.contains('hidden') && !$('abilityBox').classList.contains('has-results')) return toast('You have nothing to use right now.');
    document.body.classList.toggle('relic-abil');
    bar.dataset.sig = '';
    renderRelicUI();
  }, !!state.me.action && state.phase === 'night');
  if (!plainLook()) tab('box', 'Items', false, () => $('coinNav').onclick());
  if (!plainLook()) tab('cart', 'Shop', false, () => (state.merchant ? $('merchantNav').onclick() : toast('🛒 The merchant is not in the village. He comes every third day.')), !!state.merchant);
  const right = el('div', 'rb-right');
  const coin = el('button', 'rb-pill rb-coins');
  coin.type = 'button';
  coin.innerHTML = '<img decoding="sync" src="img/relics/coins-few.webp" alt="">';
  coin.append(el('span', '', r ? `${r.coins} Coin${r.coins === 1 ? '' : 's'}` : 'Coins'));
  coin.onclick = () => (amMod() ? openRelicBox() : $('coinNav').onclick());
  const pl = el('div', 'rb-pill');
  pl.innerHTML = relicIcon('users');
  pl.append(el('span', '', `${players} Player${players === 1 ? '' : 's'}`));
  const gear = el('button', 'rb-gear');
  gear.type = 'button';
  gear.innerHTML = relicIcon('gear');
  gear.setAttribute('aria-label', 'Menu');
  gear.onclick = openMainMenu;
  if (plainLook()) right.append(pl, gear);
  else right.append(coin, pl, gear);
  bar.append(who, tabs, right);
  keepPics(bar, oldPics);
  // day card
  const day = $('relicDay');
  const night = state.phase === 'night';
  day.className = 'relic-day' + (night ? ' night' : '');
  const SUN = '<svg viewBox="0 0 64 44" aria-hidden="true"><g stroke="#ffd98a" stroke-width="3" stroke-linecap="round"><path d="M32 3v7M11 12l5 5M53 12l-5 5M3 33h7M61 33h-7"/></g><path d="M16 38a16 16 0 0 1 32 0z" fill="#ffd27a"/><path d="M24 38a8 8 0 0 1 16 0z" fill="#fff1c4" opacity=".7"/></svg>';
  const MOON = '<svg viewBox="0 0 64 44" aria-hidden="true"><path d="M40 6a17 17 0 1 0 12 28A14 14 0 0 1 40 6z" fill="#f4ecd0"/><circle cx="14" cy="10" r="1.6" fill="#fff"/><circle cx="54" cy="12" r="1.200" fill="#fff"/><circle cx="20" cy="32" r="1.200" fill="#fff"/></svg>';
  day.innerHTML = `<div class="rd-sky"></div><div class="rd-hills"></div><div class="rd-icon">${night ? MOON : SUN}</div><div class="rd-name">${state.gameState === 'running' ? (night ? 'Night ' : 'Day ') + ((state.nightNumber || 0) + (night ? 0 : 1)) : 'Waiting'}</div><div class="rd-time" id="relicTime"></div>`;
  // Players and Vote to Wipe, under the chats
  const nav = $('relicSide');
  nav.innerHTML = '';
  const side = (icon, label, on, go, badge) => {
    const b = el('button', 'rn-item' + (on ? ' on' : ''));
    b.type = 'button';
    b.innerHTML = `<span class="nav-icon">${relicIcon(icon)}</span><span class="nav-label">${label}</span>`;
    if (badge) b.append(el('span', 'pill', String(badge)));
    b.onclick = go;
    nav.append(b);
    return b;
  };
  const teamChat = !$('wolfNav').classList.contains('hidden');
  side('home', 'Main Lobby', channel === 'lobby', () => switchChannel('lobby'));
  side('chat', 'Chat', channel !== 'lobby', () => switchChannel(relicLastChat === 'wolf' && teamChat ? 'wolf' : 'mod'), modUnread + wolfUnread);
  if (channel !== 'lobby') relicLastChat = channel;
  // inside Chat: pick between the private chats, when there is more than one
  $('relicChatTabs')?.remove();
  if (channel !== 'lobby' && teamChat) {
    const ct = el('div', 'relic-chat-tabs');
    ct.id = 'relicChatTabs';
    for (const [c, label, n] of [['mod', amMod() ? 'Players' : 'Moderator', modUnread], ['wolf', $('wolfNav').querySelector('.nav-label').textContent, wolfUnread]]) {
      const b = el('button', 'rct' + (c === channel ? ' on' : ''), label + (n ? ` (${n})` : ''));
      b.type = 'button';
      b.onclick = () => switchChannel(c);
      ct.append(b);
    }
    $('headerActions').before(ct);
  }
  // Players: shows and hides the player list on the right
  const pb = el('button', 'rn-item' + (document.body.classList.contains('rl-noplayers') ? ' rn-off' : ''));
  pb.type = 'button';
  pb.innerHTML = `<span class="nav-icon">${relicIcon('users')}</span><span class="nav-label">Players</span>`;
  pb.setAttribute('aria-pressed', String(!document.body.classList.contains('rl-noplayers')));
  pb.onclick = () => {
    const off = document.body.classList.toggle('rl-noplayers');
    pb.classList.toggle('rn-off', off);
    pb.setAttribute('aria-pressed', String(!off));
    try { localStorage.setItem('ccNoPlayers', off ? '1' : ''); } catch {}
  };
  nav.append(pb);
  const w = state.wipe;
  if (w && !amMod() && state.gameState !== 'waiting') {
    const wb = el('button', 'relic-wipe' + (state.me.wiped ? ' on' : ''));
    wb.type = 'button';
    wb.append(el('span', 'rw-icon', '🧹'), el('span', 'rw-label', state.me.wiped ? 'Voted to Wipe' : 'Vote to Wipe'), el('span', 'rw-count', `${w.votes} / ${w.needed}`));
    wb.title = 'When every player votes, the game is wiped and starts over. Tap again to take your vote back.';
    wb.onclick = () => socket.emit('wipe:vote');
    nav.append(wb);
  }
  keepPics(nav, oldPics);
  // items box
  const box = $('relicItems');
  if (!box) return;
  box.innerHTML = '';
  const head = el('div', 'ri-head');
  head.innerHTML = relicIcon('box');
  head.append(el('span', '', 'Items'));
  if (r?.space) head.append(el('span', 'ri-space' + (r.space.used >= r.space.max ? ' full' : ''), `${r.space.used}/${r.space.max}`));
  box.append(head);
  const rows = [];
  if (r?.keys) rows.push(['key', 'Manor key', `×${r.keys} · opens the Haunted manor`, null, 'key']);
  for (const it of r?.items || []) rows.push([relicPicOf(it), it.name, (it.n > 1 ? `×${it.n} · ` : '') + it.desc + usesText(it), it.icon, it.id, it.usable]);
  if (!rows.length) box.append(el('p', 'ri-empty', amMod() ? 'Open Coins to see what everyone carries.' : r ? 'Nothing yet. Explore at night to find things.' : 'Items show up here during the game.'));
  for (const c of r?.curses || []) box.append(el('p', 'ri-curse', c));
  for (const [img, name, sub, icon, id, usable] of rows) {
    const row = el('div', 'ri-row');
    const pic = el('div', 'ri-pic');
    if (img) pic.innerHTML = `<img decoding="sync" src="img/relics/${img}.webp" alt="">`;
    else pic.textContent = icon || '📦';
    const t = el('div', 'ri-text');
    t.append(el('b', '', name), el('small', '', sub));
    row.append(pic, t);
    if (usable && !r.dead) row.append(btn('ri-give ri-use', 'Use', () => useRelicItem(id)));
    if (!r.dead && !(id === 'voodoo' && r.doll) && !r.items.find((i) => i.id === id)?.stuck) {
      const g = btn('ri-give', 'Give', () => openGiveBox(id, name));
      g.title = 'Give this to another player';
      row.append(g);
    }
    box.append(row);
  }
  keepPics(box, oldPics);
}
setInterval(() => {
  const t = $('relicTime');
  if (t) t.textContent = $('phaseTimerTime')?.textContent || '';
}, 500);


// ---------- Relics on phones ----------
// Top: you and your coins, then the day and the player count. Bottom: a tab bar
// (Lobby, Abilities, Items, Shop, Players). Everything the old button menu had is under Abilities.
function renderRelicPhone() {
  const on = relicsLook() && !!state && isPhone();
  document.body.classList.toggle('relic-phone', on);
  if (!on) {
    for (const id of ['relicPTop', 'relicTabs', 'relicPWipe', 'relicPage', 'relicSheet']) $(id)?.remove();
    relicTab = 'lobby';
    document.body.classList.remove('relic-page');
    return;
  }
  if (plainLook() && (relicTab === 'items' || relicTab === 'shop')) relicTab = 'lobby';
  let top = $('relicPTop');
  if (!top) {
    top = el('div', 'rp-top');
    top.id = 'relicPTop';
    const tabs = el('nav', 'rp-tabs');
    tabs.id = 'relicTabs';
    $('app').before(top, tabs);
  }
  const tabs = $('relicTabs');
  const r = state.me.relic;
  const players = state.users.filter((u) => !u.moderator).length;
  const dock = (window.__dockItems || []).filter((i) => !['lobby', 'coins', 'merchant', 'reset', 'claim'].includes(i.id));
  const alert = dock.some((i) => i.badge && i.badge !== '✓');
  const night = state.phase === 'night';
  // Vote to Wipe, above the message box
  $('relicPWipe')?.remove();
  if (!amMod() && state.gameState !== 'waiting' && channel === 'lobby') {
    const w = state.wipe;
    const wb = el('button', 'relic-wipe rp-wipe' + (state.me.wiped ? ' on' : ''));
    wb.id = 'relicPWipe';
    wb.type = 'button';
    wb.append(el('span', 'rw-icon', '🧹'), el('span', 'rw-label', state.me.wiped ? 'Voted to Wipe' : 'Vote to Wipe'), el('span', 'rw-count', `${w.votes} / ${w.needed}`));
    wb.onclick = () => socket.emit('wipe:vote');
    $('composer').before(wb);
  }
  renderRelicPage();
  const sig = JSON.stringify([relicTab, channel, r, !!state.merchant, players, state.phase, state.nightNumber, state.gameState, state.me.role, me, alert, state.wipe, state.me.wiped, myCharacter(), !state.moderator]);
  if (top.dataset.sig === sig) return;
  top.dataset.sig = sig;
  const oldPics = picsIn(top, tabs);
  top.innerHTML = '';
  const who = el('button', 'rb-me');
  who.type = 'button';
  const txt = el('span', 'rb-me-text');
  txt.append(el('b', '', me), el('small', '', amMod() ? 'Moderator' : state.me.role ? ROLE[state.me.role].label : 'No role yet'));
  who.append(avatar(me, ''), txt);
  who.onclick = openMainMenu;
  const coin = el('button', 'rb-pill rb-coins');
  coin.type = 'button';
  coin.innerHTML = '<img decoding="sync" src="img/relics/coins-few.webp" alt="">';
  coin.append(el('span', '', r ? String(r.coins) : '–'));
  coin.onclick = () => (amMod() ? openRelicBox() : $('coinNav').onclick());
  const row1 = el('div', 'rph-row');
  if (plainLook()) row1.append(who);
  else row1.append(who, coin);
  const day = el('div', 'rp-day' + (night ? ' night' : ''));
  const dt = el('div', 'rp-day-text');
  dt.append(el('b', '', state.gameState === 'running' ? (night ? 'Night ' : 'Day ') + ((state.nightNumber || 0) + (night ? 0 : 1)) : 'Waiting'), Object.assign(el('span', ''), { id: 'relicTime' }));
  day.append(el('span', 'rp-day-icon', night ? '🌙' : '☀️'), dt);
  const pl = el('button', 'rb-pill');
  pl.type = 'button';
  pl.innerHTML = relicIcon('users');
  pl.append(el('span', '', `${players} Player${players === 1 ? '' : 's'}`));
  const goPlayers = () => {
    openMainMenu();
    menuGo('players');
  };
  pl.onclick = goPlayers;
  const row2 = el('div', 'rph-row');
  row2.append(day, pl);
  top.append(row1, row2);
  keepPics(top, oldPics);
  // the tab bar
  tabs.innerHTML = '';
  const tab = (icon, label, active, go, badge) => {
    const b = el('button', 'rp-tab' + (active ? ' on' : ''));
    b.type = 'button';
    b.innerHTML = relicIcon(icon);
    b.append(el('span', '', label));
    if (badge) b.append(el('i', 'rb-dot'));
    b.onclick = go;
    tabs.append(b);
  };
  const go = (id) => () => {
    if (id === 'lobby') switchChannel('lobby');
    relicTab = id;
    renderRelicPhone();
  };
  tab('home', 'Lobby', relicTab === 'lobby', go('lobby'));
  tab('star', 'Abilities', relicTab === 'abilities', go('abilities'), alert || !state.moderator);
  if (!plainLook()) tab('box', 'Items', relicTab === 'items', go('items'));
  if (!plainLook()) tab('cart', 'Shop', relicTab === 'shop', go('shop'), !!state.merchant);
  tab('users', 'Players', relicTab === 'players', go('players'));
  keepPics(tabs, oldPics);
}
// The pages behind the tabs. They slide in over the village; Lobby closes them.
try { if (localStorage.getItem('ccNoPlayers')) document.body.classList.add('rl-noplayers'); } catch {}
let relicTab = 'lobby';
const RELIC_ABOUT = {
  claim: 'Nobody runs the game yet. Step up.',
  mod: 'A private chat with the moderator.',
  wolf: 'Plan the night with your pack.',
  explore: 'Go out tonight and search for coins and items.',
  act: 'Use your role at the right time.',
  manifesto: 'Your last words, shown when you die.',
  results: 'What your abilities have told you.',
  mayor: 'Vote for a mayor with the other Civilians.',
  card: 'The card you leave with your victims.',
  forge: "Fake one player's last words.",
  cupid: 'Connect two players as lovers.',
  alien: 'Turn a player into one of your own.',
  bag: 'Take coins from up to three players.',
  cover: "Hide what tonight's Mafia victim was.",
  blackmail: 'Send an unsigned note to one player.',
  task: 'Give a player a task, and judge if they did it.',
  disguise: 'Choose what others see when they check you.',
  abilities: 'Every private chat with a player.',
  game: 'Day and night, trials, roles and bots.',
};
// Items opens as a sheet that slides up from the bottom: the village stays in view above it.
let relicSheetPick = null;
function renderRelicSheet() {
  let sheet = $('relicSheet');
  if (relicTab !== 'items') {
    if (sheet && !sheet.classList.contains('out')) {
      sheet.classList.add('out');
      setTimeout(() => $('relicSheet')?.classList.contains('out') && $('relicSheet').remove(), 260);
    }
    return;
  }
  const r = state.me.relic;
  const tiles = [];
  if (amMod()) tiles.push({ id: 'mod', pic: '🪙', name: 'Everyone', sub: 'Coins and items', desc: "See every player's coins, keys and items.", go: openRelicBox });
  if (r?.keys) tiles.push({ id: 'key', pic: 'img/relics/key.webp', name: 'Manor key', sub: '× ' + r.keys, desc: 'Opens the Haunted manor once. It is used up when you go in.' });
  for (const it of r?.items || []) tiles.push({ id: it.id, usable: it.usable, pic: relicPicOf(it) ? `img/relics/${relicPicOf(it)}.webp` : it.icon, name: it.name, sub: '× ' + it.n, desc: it.desc, uses: usesText(it) });
  if (!tiles.some((t) => t.id === relicSheetPick)) relicSheetPick = tiles[0]?.id || null;
  const sig = JSON.stringify([tiles.map((t) => [t.id, t.sub, t.uses, t.pic]), relicSheetPick, r?.curses]);
  if (sheet && !sheet.classList.contains('out') && sheet.dataset.sig === sig) return;
  if (!sheet || sheet.classList.contains('out')) {
    sheet?.remove();
    sheet = el('div', 'rp-sheet');
    sheet.id = 'relicSheet';
    $('app').before(sheet);
  }
  sheet.dataset.sig = sig;
  sheet.innerHTML = '';
  const close = () => {
    relicTab = 'lobby';
    renderRelicPhone();
  };
  const handle = el('button', 'rs-handle');
  handle.type = 'button';
  handle.setAttribute('aria-label', 'Close');
  handle.onclick = close;
  const head = el('div', 'rs-head');
  head.innerHTML = relicIcon('box');
  const x = el('button', 'rs-x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = close;
  head.append(el('h2', '', 'Items' + (r?.space ? ` · ${r.space.used}/${r.space.max}` : '')), x);
  const row = el('div', 'rs-tiles');
  for (const t of tiles) {
    const b = el('button', 'rs-tile' + (t.id === relicSheetPick ? ' on' : ''));
    b.type = 'button';
    const pic = el('span', 'rs-tpic');
    if (/\.webp/.test(t.pic)) pic.innerHTML = `<img decoding="sync" src="${t.pic}" alt="">`;
    else pic.textContent = t.pic;
    b.append(pic, el('b', '', t.name), el('small', '', t.sub));
    b.onclick = () => {
      if (t.go) return t.go();
      relicSheetPick = t.id;
      renderRelicSheet();
    };
    row.append(b);
  }
  const plus = el('button', 'rs-tile rs-more', '+');
  plus.type = 'button';
  plus.setAttribute('aria-label', 'Get more items in the shop');
  plus.onclick = () => {
    relicTab = 'shop';
    renderRelicPhone();
  };
  row.append(plus);
  sheet.append(handle, head, row);
  const cur = tiles.find((t) => t.id === relicSheetPick);
  for (const c of r?.curses || []) sheet.append(el('p', 'ri-curse', c));
  if (cur?.usable && !r?.dead) sheet.append(btn('rs-give rs-use', cur.id === 'coffee' ? '☕ Drink the coffee' : cur.id === 'stone' ? '🪨 Lay down the stone' : cur.id === 'flute' ? '🎶 Play the flute' : cur.id === 'forbidden' ? '📖 Read the forbidden grimoire' : cur.id === 'book' ? '📕 Open the book' : cur.id === 'grimoire' ? '📓 Open the grimoire' : '✨ Make a wish', () => useRelicItem(cur.id)));
  if (cur && cur.id !== 'mod' && !r?.dead && !(cur.id === 'voodoo' && r?.doll) && !r?.items.find((i) => i.id === cur.id)?.stuck) sheet.append(btn('rs-give', '🎁 Give to a player', () => openGiveBox(cur.id, cur.name)));
  sheet.append(el('p', 'rs-desc', cur ? cur.desc + (cur.uses || '') : 'Nothing yet. Explore at night, or visit the shop when the merchant is in the village.'));
  // swipe down to close
  let sy = null;
  sheet.ontouchstart = (e) => (sy = e.touches[0].clientY);
  sheet.ontouchend = (e) => {
    if (sy != null && e.changedTouches[0].clientY - sy > 60) close();
    sy = null;
  };
}
function renderRelicPage() {
  renderRelicSheet();
  const open = relicTab !== 'lobby' && relicTab !== 'items';
  document.body.classList.toggle('relic-page', open);
  let page = $('relicPage');
  if (!open) {
    if (page) {
      page.classList.add('out');
      setTimeout(() => $('relicPage')?.classList.contains('out') && $('relicPage').remove(), 200);
    }
    return;
  }
  const r = state.me.relic;
  const m = state.merchant;
  const dock = (window.__dockItems || []).filter((i) => !['lobby', 'coins', 'merchant', 'reset'].includes(i.id));
  const sig = JSON.stringify([relicTab, r, m, state.users, state.dead, dock.map((i) => [i.id, i.label, i.badge, i.on]), state.phase]);
  if (page && !page.classList.contains('out') && page.dataset.sig === sig) return;
  const fresh = !page || page.classList.contains('out') || page.dataset.tab !== relicTab;
  if (!page) {
    page = el('div', 'rp-page');
    page.id = 'relicPage';
    $('app').before(page);
  }
  page.classList.remove('out');
  page.dataset.sig = sig;
  page.dataset.tab = relicTab;
  const keep = page.scrollTop;
  page.innerHTML = '';
  const body = el('div', 'rp-body' + (fresh ? ' in' : ''));
  page.append(body);
  const head = (icon, title, sub) => {
    const h = el('div', 'rpg-head');
    h.innerHTML = relicIcon(icon);
    h.append(el('h2', '', title));
    body.append(h);
    if (sub) body.append(el('p', 'rp-sub', sub));
  };
  const row = (pic, title, sub, right, onTap, cls = '') => {
    const b = el(onTap ? 'button' : 'div', 'rp-card ' + cls);
    if (onTap) {
      b.type = 'button';
      b.onclick = onTap;
    }
    const p = el('span', 'rp-pic');
    if (pic instanceof Node) p.append(pic);
    else if (/\.(webp|png)/.test(pic)) p.innerHTML = `<img decoding="sync" src="${pic}" alt="">`;
    else p.textContent = pic;
    const t = el('span', 'rp-text');
    t.append(el('b', '', title));
    if (sub) t.append(el('small', '', sub));
    b.append(p, t);
    if (right) b.append(right);
    body.append(b);
    return b;
  };
  const empty = (icon, text) => {
    const e = el('div', 'rp-empty');
    e.append(el('span', '', icon), el('p', '', text));
    body.append(e);
  };
  const pillEl = (text, cls = '') => el('span', 'rp-pillr ' + cls, text);
  if (relicTab === 'abilities') {
    head('star', 'Abilities', amMod() ? 'Your tools for running the game.' : 'What you can do right now.');
    dock.forEach((it, i) => {
      const pic = it.img ? (it.img === 'card' ? 'img/calling-card-sm.webp' : `img/roles/sm/${it.img}.webp`) : it.pic || it.icon;
      const names = { mod: amMod() ? 'Inbox' : 'Talk to moderator', manifesto: 'Your will', results: 'Results', abilities: 'Chats', game: 'Game panel' };
      const c = row(pic, names[it.id] || it.label, RELIC_ABOUT[it.id] || '', it.badge ? pillEl(it.badge, it.badge === '✓' ? 'ok' : 'alert') : null, () => {
        relicTab = 'lobby';
        renderRelicPhone();
        it.go();
      }, it.badge && it.badge !== '✓' ? 'hot' : '');
      c.style.animationDelay = i * 35 + 'ms';
    });
    if (!dock.length) empty('⭐', 'Nothing to do right now.');
  } else if (relicTab === 'items') {
    head('box', 'Items', 'What you carry. Only you and the moderator can see it.' + (r?.space ? ` Room: ${r.space.used} of ${r.space.max} used.` : ''));
    if (amMod()) row('🪙', 'Coins and explorers', "Everyone's coins, keys and items.", pillEl('Open'), openRelicBox);
    else {
      const rows = [];
      if (r?.keys) rows.push(['img/relics/key.webp', 'Manor key', 'Opens the Haunted manor once.', '× ' + r.keys]);
      for (const it of r?.items || []) rows.push([relicPicOf(it) ? `img/relics/${relicPicOf(it)}.webp` : it.icon, it.name, it.desc, '× ' + it.n]);
      rows.forEach(([pic, name, sub, n], i) => (row(pic, name, sub, pillEl(n)).style.animationDelay = i * 35 + 'ms'));
      if (!rows.length) empty('📦', r ? 'Nothing yet. Explore at night to find things.' : 'Items show up here during the game.');
    }
  } else if (relicTab === 'shop') {
    head('cart', 'Shop', m ? (m.kind === 'sale' ? 'The merchant is selling. He leaves at nightfall.' : 'The merchant is holding an auction.') : 'The merchant comes to the village every third day.');
    if (!m) empty('🛒', 'The stall is empty today.');
    else if (m.kind === 'sale') {
      const can = !amMod() && r && !r.dead && state.phase === 'day';
      m.items.forEach((it, i) => {
        const got = r?.bought.includes(it.id) || (it.note && myNotes().includes(it.note));
        const price = el('span', 'rp-price' + (got ? ' got' : ''));
        if (got) price.textContent = '✓ Bought';
        else {
          price.innerHTML = '<img decoding="sync" src="img/relics/coins-few.webp" alt="">';
          price.append(String(it.price));
        }
        const pic = it.id === 'key' ? 'img/relics/key.webp' : relicPicOf(it) ? `img/relics/${relicPicOf(it)}.webp` : it.icon;
        const c = row(pic, it.name, it.desc, price, can && !got && r.coins >= it.price ? () => socket.emit('merchant:buy', it.id) : null, !got && (!can || r.coins < it.price) ? 'dim' : '');
        c.style.animationDelay = i * 35 + 'ms';
      });
    } else {
      row(m.item.icon, m.item.name, m.item.desc, pillEl(m.top ? `Top bid ${m.top}` : `From ${m.min}`), () => $('merchantNav').onclick(), 'hot');
      body.append(el('p', 'rp-sub', r?.leading ? `You are the highest bidder with ${r.myBid} coins.` : 'Tap it to place a bid. Only the winner pays.'));
    }
  } else if (relicTab === 'players') {
    const list = state.users.filter((u) => !u.moderator);
    head('users', `Players (${list.length})`);
    const wrap = el('div', 'rpg-list');
    for (const u of state.users) {
      const mine = key(u.name) === key(me);
      const dead = state.dead?.includes(key(u.name)) || u.muted;
      const li = el('div', 'rp-player' + (dead ? ' dead' : ''));
      const t = el('span', 'rp-text');
      t.append(el('b', '', u.name));
      if (mine && state.me.role) t.append(el('small', 'role', ROLE[state.me.role].label));
      else if (dead) t.append(el('small', '', '💀 Dead'));
      li.append(avatar(u.name, 'sm'), t);
      if (mine) li.append(pillEl('You'));
      else if (u.moderator) li.append(pillEl('Mod'));
      else if (u.bot) li.append(el('span', 'rp-bot', '🤖 bot'));
      wrap.append(li);
    }
    body.append(wrap);
  }
  page.scrollTop = fresh ? 0 : keep;
}
// Everything you can do right now: chats, your night action, exploring, your will and so on.
function openRelicSheet() {
  const items = (window.__dockItems || []).filter((i) => !['lobby', 'coins', 'merchant', 'reset'].includes(i.id));
  openModal((card) => {
    card.classList.add('desk-box', 'relic-sheet');
    card.append(el('h2', '', '⭐ Abilities'));
    const grid = el('div', 'rs-grid');
    for (const it of items) {
      const b = el('button', 'rs-item' + (it.on ? ' on' : ''));
      b.type = 'button';
      const ic = el('span', 'rs-icon');
      if (it.img) ic.innerHTML = it.img === 'card' ? '<img src="img/calling-card-sm.webp" alt="">' : `<img decoding="sync" src="img/roles/sm/${it.img}.webp" alt="">`;
      else ic.textContent = it.icon;
      b.append(ic, el('span', '', it.label));
      if (it.badge) b.append(el('i', 'rs-badge', it.badge));
      b.onclick = () => {
        closeModal();
        it.go();
      };
      grid.append(b);
    }
    card.append(grid);
    const actions = el('div', 'actions');
    actions.append(btn('btn-ghost', 'Close', closeModal));
    card.append(actions);
  });
}

// ---------- Relics on phones: the "+" (who to message) and emoji buttons in the message box ----------
(() => {
  const input = $('msgInput');
  const closePop = () => {
    $('cxPop')?.remove();
    document.body.classList.remove('cx-open');
  };
  const pop = (cls) => {
    closePop();
    const p = el('div', 'cx-pop ' + cls);
    p.id = 'cxPop';
    // keep the keyboard open while tapping inside
    p.addEventListener('pointerdown', (e) => e.preventDefault());
    $('composer').append(p);
    document.body.classList.add('cx-open');
    return p;
  };
  for (const id of ['cxPlus', 'cxEmoji']) $(id).addEventListener('pointerdown', (e) => e.preventDefault());
  $('cxPlus').onclick = () => {
    if ($('cxPop')?.classList.contains('cx-who')) return closePop();
    const p = pop('cx-who');
    const names = { lobby: 'Everyone', mod: amMod() ? 'Players (private)' : 'Moderator (private)', wolf: 'Your team' };
    document.querySelectorAll('.nav-item[data-channel]').forEach((n) => {
      if (n.classList.contains('hidden') || n.hidden) return;
      const c = n.dataset.channel;
      const b = el('button', 'cx-who-btn' + (c === channel ? ' on' : ''), names[c] || c);
      b.type = 'button';
      b.onclick = () => {
        closePop();
        switchChannel(c);
      };
      p.append(b);
    });
  };
  const EMOJI = ['😀', '😂', '😅', '😉', '😎', '🤔', '😳', '😱', '😡', '😭', '🙏', '👍', '👎', '👀', '🔥', '💀', '🐺', '🔪', '🤝', '❤️', '🤫', '🤥', '👑', '🪙'];
  $('cxEmoji').onclick = () => {
    if ($('cxPop')?.classList.contains('cx-emo')) return closePop();
    const p = pop('cx-emo');
    for (const e of EMOJI) {
      const b = el('button', 'cx-emo-btn', e);
      b.type = 'button';
      b.onclick = () => {
        if (input.disabled) return;
        const a = input.selectionStart ?? input.value.length;
        const z = input.selectionEnd ?? a;
        input.value = (input.value.slice(0, a) + e + input.value.slice(z)).slice(0, 500);
        const at = Math.min(a + e.length, input.value.length);
        try { input.setSelectionRange(at, at); } catch {}
      };
      p.append(b);
    }
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#cxPop, #cxPlus, #cxEmoji')) closePop();
  });
  $('composer').addEventListener('submit', closePop);
})();

// ---------- Relics: "Choose an Action" at nightfall ----------
// Everyone picks: stay in the village (and use your ability) or go exploring.
// The wolves vote on it together: stay and kill, or all go exploring.
let planShownNight = null;
let planTimer = null;
function relicPlanCheck() {
  const r = state?.me?.relic;
  const card = $('modalCard');
  const open = !$('modal').classList.contains('hidden') && card.classList.contains('plan-box');
  const ok = relicsMode() && r && r.night && !r.dead && !amMod() && state.gameState === 'running';
  if (open) {
    if (!ok) return closeModal();
    if (r.plan?.result) {
      // the pack has decided
      closeModal();
      if (r.plan.result === 'explore' && !r.explore && !r.exhausted && !r.grounded) openRelicBox();
      return;
    }
    return buildPlanBox(card);
  }
  if (!ok || planShownNight === state.nightNumber) return;
  if (r.explore || state.me.arrestedTonight || ((r.exhausted || r.grounded) && !r.plan) || r.plan?.result) return void (planShownNight = state.nightNumber);
  clearTimeout(planTimer);
  // wait until no other pop-up is in the way
  if (!$('modal').classList.contains('hidden')) return void (planTimer = setTimeout(relicPlanCheck, 800));
  planShownNight = state.nightNumber;
  openModal(buildPlanBox);
}
function buildPlanBox(card) {
  const r = state.me.relic;
  const plan = r.plan;
  card.className = 'modal-card plan-box';
  card.innerHTML = '';
  const x = el('button', 'plan-x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = closeModal;
  const gem = el('div', 'plan-gem');
  gem.append(el('span', '', '⚔️'));
  card.append(gem, x, el('h2', '', 'Choose an Action'));
  card.append(el('p', 'plan-sub', plan ? (plan.total > 1 ? 'The pack votes together: stay and kill, or go exploring?' : 'Stay and kill, or go exploring tonight?') : 'What would you like to do tonight?'));
  const row = el('div', 'plan-row');
  const tile = (cls, icon, name, desc, on, count, go) => {
    const b = el('button', 'plan-tile ' + cls + (on ? ' on' : ''));
    b.type = 'button';
    b.append(el('span', 'plan-icon', icon), el('b', '', name), el('small', '', desc));
    if (/plan-pic/.test(cls)) b.setAttribute('aria-label', name + '. ' + desc);
    if (count != null) b.append(el('i', 'plan-count', count));
    b.onclick = go;
    row.append(b);
  };
  if (plan) {
    const votes = (n) => (plan.total > 1 ? `${n} / ${plan.total}` : null);
    tile('plan-red', '🗡️', 'Kill', 'Stay in the village and choose a victim.', plan.my === 'kill', votes(plan.kill), () => socket.emit('relic:plan', 'kill'));
    tile('plan-purple plan-pic pic-explore', '🔍', 'Explore', 'The whole pack goes out. Nobody is killed.', plan.my === 'explore', votes(plan.explore), () => socket.emit('relic:plan', 'explore'));
    card.append(row);
    if (plan.total > 1) card.append(el('p', 'plan-note', plan.my ? 'Waiting for the rest of the pack. You can change your vote until everyone has voted. A tie means kill.' : 'Most votes win. A tie means kill.'));
    if (r.exhausted) card.append(el('p', 'plan-note', '😮‍💨 You are exhausted: if the pack explores, you have to stay behind.'));
  } else {
    tile('plan-blue plan-pic pic-stay', '🏡', 'Stay', state.me.action ? 'Stay in the village and use your ability.' : 'Stay home in the village tonight.', false, null, closeModal);
    tile('plan-purple plan-pic pic-explore', '🔍', 'Explore', 'Search a place for coins and items instead.', false, null, openRelicBox);
    card.append(row);
  }
}

// ---------- Relics: the Monkey's Paw ----------
const PAW_WISHES = {
  wealth: { icon: '💰', name: 'Wish for Wealth', desc: 'Coins, paid for in blood: yours or another\'s.', opts: [{ id: 'wealth', name: 'Make me rich', desc: 'One of two things happens. Compensation: you are badly injured, get 2000 coins, and cannot explore for three days. Inheritance: a random other player dies and you get all their coins.' }] },
  knowledge: { icon: '📖', name: 'Wish for Knowledge', desc: "Learn a player's true role.", opts: [{ id: 'reveal', name: "Reveal a player's role", desc: 'You learn their role, and they learn yours.', pick: 'alive' }] },
  death: { icon: '💀', name: 'Wish for Death', desc: 'A player of your choice dies.', opts: [{ id: 'kill', name: 'Kill a player', desc: 'By day they die at once. At night they are found at sunrise.', pick: 'alive' }] },
  power: {
    icon: '⚡', name: 'Wish for Power', desc: 'Bend life, safety and time.',
    opts: [
      { id: 'revive', name: 'Bring a player back to life', desc: 'A dead player lives again. You are bound to them: if they die, you die.', pick: 'dead' },
      { id: 'protect', name: 'Protect a player', desc: 'Safe from the killers for one night. You can pick yourself. Whoever is protected pays the price: they take the Doctor\'s protection from whoever he chose, or, with no Doctor, end up in prison for two days or too afraid to ever explore again.', pick: 'self' },
      { id: 'force', name: 'Force night or day', desc: 'The day or night ends right now.' },
      { id: 'timer', name: 'Add a timer', desc: 'The day or night ends in 60 seconds, for everyone.' },
    ],
  },
};
function openPawBox(cat, opt) {
  const paw = state.me.relic?.items.find((i) => i.id === 'paw');
  if (!paw) return closeModal();
  const left = paw.left?.[0] || 0;
  openModal((card) => {
    card.className = 'modal-card paw-box';
    const x = el('button', 'plan-x', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close');
    x.onclick = closeModal;
    const pic = el('img', 'paw-pic');
    pic.src = `img/relics/${pawPic(left)}.webp`;
    pic.alt = '';
    card.append(x, pic, el('h2', '', "The Monkey's Paw"), el('p', 'paw-meta', 'Legendary · Active, cursed · Tradeable'), el('p', 'paw-left', `${left} wish${left === 1 ? '' : 'es'} left`));
    const list = el('div', 'paw-list');
    const row = (icon, name, desc, go, cls = '') => {
      const b = el('button', 'paw-row ' + cls);
      b.type = 'button';
      const t = el('span', 'paw-text');
      t.append(el('b', '', name), el('small', '', desc));
      if (icon) b.append(el('span', 'paw-icon', icon));
      b.append(t);
      b.onclick = go;
      list.append(b);
    };
    const back = (go) => {
      const b = btn('btn-ghost', '← Back', go);
      const a = el('div', 'actions');
      a.append(b);
      return a;
    };
    const send = (wish, target) => {
      socket.emit('paw:wish', { wish, target });
      closeModal();
    };
    if (!cat) {
      card.append(el('p', 'paw-sub', 'What do you wish for?'));
      for (const [id, c] of Object.entries(PAW_WISHES)) row(c.icon, c.name, c.desc, () => (c.opts.length === 1 ? openPawBox(id, c.opts[0]) : openPawBox(id)), 'paw-' + id);
      card.append(list);
      return;
    }
    const c = PAW_WISHES[cat];
    if (!opt) {
      card.append(el('p', 'paw-sub', c.name));
      for (const o of c.opts) row('', o.name, o.desc, () => openPawBox(cat, o));
      card.append(list, back(() => openPawBox()));
      return;
    }
    const up = () => (c.opts.length === 1 ? openPawBox() : openPawBox(cat));
    if (!opt.pick) {
      card.append(el('p', 'paw-sub', opt.name), el('p', 'hint', opt.desc + ' This uses one wish and cannot be undone.'));
      const a = back(up);
      a.append(btn('btn-primary', '✨ Make the wish', () => send(opt.id)));
      card.append(a);
      return;
    }
    card.append(el('p', 'paw-sub', opt.name), el('p', 'hint', opt.desc + ' Pick a player. This uses one wish.'));
    const isDead = (u) => u.muted || state.dead?.includes(key(u.name));
    const people = state.users.filter((u) => !u.moderator && (opt.pick === 'dead' ? isDead(u) : !isDead(u)) && (opt.pick === 'self' || u.name !== me));
    for (const u of people) {
      const b = el('button', 'paw-row');
      b.type = 'button';
      b.append(avatar(u.name, 'sm'), el('b', '', u.name + (u.name === me ? ' (you)' : '')));
      b.onclick = () => send(opt.id, u.name);
      list.append(b);
    }
    if (!people.length) list.append(el('p', 'hint', opt.pick === 'dead' ? 'Nobody is dead.' : 'There is nobody to pick.'));
    card.append(list, back(up));
  });
}
// ---------- The Book of the Dead: ask a dead player one question ----------
function bookShell(card, title, meta, picName = 'book') {
  card.className = 'modal-card paw-box book-box';
  const x = el('button', 'plan-x', '✕');
  x.type = 'button';
  x.setAttribute('aria-label', 'Close');
  x.onclick = closeModal;
  const pic = el('img', 'paw-pic');
  pic.src = `img/relics/${picName}.webp`;
  pic.alt = '';
  card.append(x, pic, el('h2', '', title), el('p', 'paw-meta', meta));
}
function bookField(placeholder) {
  const ta = el('textarea', 'book-text');
  ta.maxLength = 200;
  ta.rows = 3;
  ta.placeholder = placeholder;
  return ta;
}
function openBookBox(target, mode) {
  if (!state.me.relic?.items.find((i) => i.id === 'book')) return closeModal();
  openModal((card) => {
    bookShell(card, 'Book of the Dead', 'Rare · Active, one use · Tradeable');
    if (!target) {
      const hard = !!state.me.relic.hard;
      card.append(el('p', 'paw-sub', 'Whom do you call upon?'), el('p', 'hint', hard ? 'Ask a dead player one question, or see their role. You can only do one of the two: the book burns up.' : 'Ask a dead player one question. Only you receive their answer.'));
      const list = el('div', 'paw-list');
      const dead = state.users.filter((u) => !u.moderator && u.name !== state.me.name && (u.muted || state.dead?.includes(key(u.name))));
      for (const u of dead) {
        const b = el('button', 'paw-row');
        b.type = 'button';
        b.append(avatar(u.name, 'sm'), el('b', '', u.name));
        b.onclick = () => openBookBox(u.name);
        list.append(b);
      }
      if (!dead.length) list.append(el('p', 'hint', 'Nobody is dead yet. Keep the book for later.'));
      card.append(list);
      return;
    }
    // Hard difficulty: ask, or see their role. Never both.
    if (state.me.relic.hard && !mode) {
      card.append(el('p', 'paw-sub', `${target}: what do you want from the dead?`));
      const list = el('div', 'paw-list');
      for (const [m, icon, name, desc] of [['ask', '💬', 'Ask one question', 'They answer you privately.'], ['role', '🔮', 'See their role', 'The book shows you what they were.']]) {
        const b = el('button', 'paw-row');
        b.type = 'button';
        const t = el('span', 'paw-text');
        t.append(el('b', '', name), el('small', '', desc));
        b.append(el('span', 'paw-icon', icon), t);
        b.onclick = () => openBookBox(target, m);
        list.append(b);
      }
      const row = el('div', 'actions');
      row.append(btn('btn-ghost', '← Back', () => openBookBox()));
      card.append(list, el('p', 'hint', 'You can only choose one. The book burns up when it is used.'), row);
      return;
    }
    const up = () => (state.me.relic.hard ? openBookBox(target) : openBookBox());
    if (mode === 'role') {
      const row = el('div', 'actions');
      row.append(
        btn('btn-ghost', '← Back', up),
        btn('btn-primary', '🔮 See their role', () => {
          socket.emit('book:reveal', { to: target });
          closeModal();
        })
      );
      card.append(el('p', 'paw-sub', `See what ${target} was`), el('p', 'hint', 'Only you will see it. This burns the book up and cannot be undone.'), row);
      return;
    }
    card.append(el('p', 'paw-sub', `Your question to ${target}`));
    const ta = bookField('Write one question…');
    const row = el('div', 'actions');
    const ask = btn('btn-primary', '📕 Ask', () => {
      if (ta.value.trim().length < 3) return toast('Write your question first.');
      socket.emit('book:ask', { to: target, q: ta.value });
      closeModal();
    });
    row.append(btn('btn-ghost', '← Back', up), ask);
    card.append(ta, el('p', 'hint', 'This burns the book up and cannot be undone.'), row);
    setTimeout(() => ta.focus(), 50);
  });
}
// ---------- The Grimoire: a player looks good or evil to the next Detective who investigates them ----------
function openGrimBox(target) {
  if (!state.me.relic?.items.find((i) => i.id === 'grimoire')) return closeModal();
  openModal((card) => {
    bookShell(card, 'Grimoire', 'Rare · Active, one use · Tradeable', 'grimoire');
    const list = el('div', 'paw-list');
    if (!target) {
      card.append(el('p', 'paw-sub', 'Whom do you cast it on?'), el('p', 'hint', 'They will look good or evil the next time a Detective investigates them. You can pick yourself.'));
      const alive = state.users.filter((u) => !u.moderator && !u.muted && !state.dead?.includes(key(u.name)));
      for (const u of alive) {
        const b = el('button', 'paw-row');
        b.type = 'button';
        b.append(avatar(u.name, 'sm'), el('b', '', u.name + (u.name === state.me.name ? ' (you)' : '')));
        b.onclick = () => openGrimBox(u.name);
        list.append(b);
      }
      card.append(list);
      return;
    }
    const who = target === state.me.name ? 'you' : target;
    card.append(el('p', 'paw-sub', `How should ${who} look?`));
    for (const [look, icon, name, desc] of [['good', '😇', 'Look good', 'A Detective will see a Civilian.'], ['bad', '😈', 'Look evil', 'A Detective will see a killer.']]) {
      const b = el('button', 'paw-row');
      b.type = 'button';
      const t = el('span', 'paw-text');
      t.append(el('b', '', name), el('small', '', desc));
      b.append(el('span', 'paw-icon', icon), t);
      b.onclick = () => {
        socket.emit('grimoire:use', { to: target, look });
        closeModal();
      };
      list.append(b);
    }
    const row = el('div', 'actions');
    row.append(btn('btn-ghost', '← Back', () => openGrimBox()));
    card.append(list, el('p', 'hint', 'This uses the grimoire up and cannot be undone.'), row);
  });
}
// The dead player: a question has come through the book.
let bookSeen = new Set();
function openBookAnswer(a) {
  openModal((card) => {
    bookShell(card, 'A question from the living', 'Book of the Dead');
    card.append(el('p', 'paw-sub', `${a.from} asks you:`), el('p', 'book-q', `“${a.q}”`));
    const ta = bookField('Write your answer…');
    const row = el('div', 'actions');
    row.append(
      btn('btn-ghost', 'Later', closeModal),
      btn('btn-primary', '📕 Answer', () => {
        if (!ta.value.trim()) return toast('Write your answer first.');
        socket.emit('book:answer', { id: a.id, a: ta.value });
        closeModal();
      })
    );
    card.append(ta, el('p', 'hint', `Only ${a.from} will see your answer.`), row);
    setTimeout(() => ta.focus(), 50);
  });
}
function checkBookAsks() {
  const asks = state?.me?.relic?.bookAsks || [];
  const pill = $('bookAskPill');
  if (!asks.length) return void pill?.remove();
  // a small button stays until the question is answered, so "Later" loses nothing
  if (!pill) {
    const b = el('button', 'book-pill', '📕 Answer the Book of the Dead');
    b.id = 'bookAskPill';
    b.type = 'button';
    b.onclick = () => state.me.relic?.bookAsks?.[0] && openBookAnswer(state.me.relic.bookAsks[0]);
    document.body.append(b);
  }
  const fresh = asks.find((a) => !bookSeen.has(a.id));
  if (fresh && $('modal').classList.contains('hidden')) {
    bookSeen.add(fresh.id);
    openBookAnswer(fresh);
  }
}
// The 60 second countdown a wish can start: everyone sees it.
setInterval(() => {
  const a = state?.autoPhase;
  let pill = $('autoPhasePill');
  if (!a) return void pill?.remove();
  if (!pill) {
    pill = el('div', 'auto-phase');
    pill.id = 'autoPhasePill';
    document.body.append(pill);
  }
  const sec = Math.max(0, Math.ceil((a.at - (Date.now() + clockOffset)) / 1000));
  pill.textContent = `⏳ ${a.to === 'night' ? 'Night falls' : 'The sun rises'} in ${sec}s`;
}, 250);

// ---------- Items that have their own picture show it everywhere, instead of an emoji ----------
// The paw always; coins, key and cross while playing Relics (where they are items).
(() => {
  const PICS = { '⚰️': ['kill-psy', 'Kill'], '⚰': ['kill-psy', 'Kill'], '⛏️': ['kill-sk', 'Kill'], '⛏': ['kill-sk', 'Kill'], '⚗️': ['poison', 'Poison'], '⚗': ['poison', 'Poison'], '📋': ['results', 'Results'], '🛒': ['shop', 'Shop'], '🕶️': ['cover', 'Cover up'], '🕶': ['cover', 'Cover up'], '🗳️': ['vote', 'Vote'], '🗳': ['vote', 'Vote'], '🏹': ['cupid', 'Connect'], '🔦': ['interrogate', 'Interrogate'], '🪨': ['rise', 'Rise'], '🥸': ['disguise', 'Disguise'], '⛑️': ['heal', 'Protect'], '⛑': ['heal', 'Protect'], '🪪': ['investigate', 'Investigate'], '🕴️': ['forge', 'Forge'], '🕴': ['forge', 'Forge'], '🚔': ['arrest', 'Arrest'], '📜': ['manifesto', 'Manifesto'], '🛏️': ['visit', 'Stay with'], '🛏': ['visit', 'Stay with'], '🌫️': ['possess', 'Possess'], '🌫': ['possess', 'Possess'], '💰': ['collect', 'Collect'], '🥷': ['stalk', 'Stalk'], '✉️': ['blackmail', 'Blackmail'], '✉': ['blackmail', 'Blackmail'], '☕': ['coffee', 'Coffee'], '🗡️': ['kill', 'Kill'], '🗡': ['kill', 'Kill'], '🧭': ['explore', 'Explore'], '📓': ['grimoire', 'Grimoire'], '📕': ['book', 'Book of the Dead'], '🐒': ['paw', "Monkey's Paw"], '🪙': ['coins-few', 'Coins'], '🗝️': ['key', 'Manor key'], '🗝': ['key', 'Manor key'], '✝️': ['cross', 'Cross'], '✝': ['cross', 'Cross'] };
  const RE = /🐒|⚰️?|⛏️?|⚗️?|📋|🛒|🕶️?|🗳️?|🏹|🔦|🪨|🥸|⛑️?|🪪|🕴️?|🚔|📜|🛏️?|🌫️?|💰|🥷|✉️?|☕|🗡️?|🪙|🗝️?|✝️?|🧭|📓|📕/gu;
  const ALWAYS = (e) => e === '🐒' || /^(🕶|🗳|🏹|🔦|🪨|🥸|🛒|📋|⚗|⛏|⚰)/u.test(e) || e.startsWith('⛑') || e === '🪪' || e.startsWith('🕴') || e === '🚔' || e === '📜' || e.startsWith('🌫') || e.startsWith('🛏') || e === '💰' || e === '🥷' || e.startsWith('✉') || e.startsWith('🗡');
  const has = (t) => t.includes('🐒') || t.includes('🗡') || t.includes('🥷') || t.includes('🌫') || t.includes('📜') || /🕶|🗳|🏹|🔦|🪨|🥸|🛒|📋|⚗|⛏|⚰/u.test(t) || t.includes('⛑') || t.includes('🪪') || t.includes('🕴') || t.includes('🚔') || t.includes('🛏') || t.includes('💰') || t.includes('✉') || (window.RELICS && /☕|🪙|🗝|✝|🧭|📓|📕/u.test(t));
  const swap = (node) => {
    const p = node.parentElement;
    if (!p || p.closest('textarea, input, script, style, [contenteditable]')) return;
    const text = node.nodeValue;
    const frag = document.createDocumentFragment();
    let at = 0;
    let hit = false;
    for (const m of text.matchAll(RE)) {
      if (!ALWAYS(m[0]) && !window.RELICS) continue;
      hit = true;
      if (m.index > at) frag.append(document.createTextNode(text.slice(at, m.index)));
      const img = document.createElement('img');
      img.decoding = 'sync'; // no blank frame when a menu is redrawn
      img.className = m[0] === '🥷' || /^(🕶|🗳|🏹|🔦|🪨|🥸|🛒|📋|⚗|⛏|⚰)/u.test(m[0]) || m[0].startsWith('⛑') || m[0] === '🪪' || m[0].startsWith('🕴') || m[0] === '🚔' || m[0] === '📜' || m[0].startsWith('🌫') || m[0].startsWith('🛏') || m[0] === '💰' || m[0].startsWith('✉') ? 'paw-ico pic-ico' : m[0] === '🧭' ? 'paw-ico paw-ico-sq' : m[0].startsWith('🗡') ? 'paw-ico kill-ico' : 'paw-ico';
      img.src = `img/relics/${m[0] === '🐒' ? myPawPic() : PICS[m[0]][0]}.webp`;
      img.alt = PICS[m[0]][1];
      frag.append(img);
      at = m.index + m[0].length;
    }
    if (!hit) return;
    if (at < text.length) frag.append(document.createTextNode(text.slice(at)));
    node.replaceWith(frag);
  };
  const scan = (root) => {
    if (root.nodeType === 3) return has(root.nodeValue) && swap(root);
    if (root.nodeType !== 1 || !has(root.textContent)) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const hits = [];
    while (w.nextNode()) if (has(w.currentNode.nodeValue)) hits.push(w.currentNode);
    hits.forEach(swap);
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') scan(m.target);
      else m.addedNodes.forEach(scan);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
})();

// A wish was granted: the paw shows itself. The first wish plays the finger curling down (once);
// later wishes show the paw with one more finger down.
socket.on('ability:result', (e) => {
  if (e?.wishLeft == null) return;
  $('pawShow')?.remove();
  const first = e.wishLeft === 3;
  const box = el('div', 'paw-show');
  box.id = 'pawShow';
  const img = el('img');
  img.alt = '';
  img.src = first ? 'img/relics/paw-wish.webp?' + Date.now() : `img/relics/${pawPic(e.wishLeft)}.webp`;
  if (!first) img.className = 'pop';
  box.append(img, el('b', '', e.wishLeft ? `${e.wishLeft} wish${e.wishLeft === 1 ? '' : 'es'} left` : 'The last wish is spent'));
  document.body.append(box);
  const done = () => {
    if (first) img.src = 'img/relics/paw-3.webp';
    box.classList.add('out');
    setTimeout(() => box.remove(), 450);
  };
  box.onclick = done;
  setTimeout(done, first ? 3200 : 2000);
});
for (const n of ['paw-wish', 'paw-3', 'paw-2', 'paw-1', 'paw-0']) setTimeout(() => window.RELICS && (new Image().src = `img/relics/${n}.webp`), 8000);

// Keep the small button pictures decoded and in memory, so they never blink out when a bar is redrawn.
window.__icoKeep = ['lobby', 'shop', 'items', 'abilities', 'coins-few', 'kill', 'kill-sk', 'kill-psy', 'stalk', 'blackmail', 'collect', 'possess', 'visit', 'manifesto', 'arrest', 'forge', 'investigate', 'heal', 'cover', 'interrogate', 'rise', 'cupid', 'vote', 'disguise', 'results', 'poison'].map((n) => {
  const im = new Image();
  im.decoding = 'sync';
  im.src = `img/relics/${n}.webp`;
  im.decode?.().catch(() => {});
  return im;
});
