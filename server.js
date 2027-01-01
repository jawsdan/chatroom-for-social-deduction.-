const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const DEATH_LINES = require('./deaths');
const ai = require('./ai');
// Characters players can pick on the character select screen (see public/characters.js).
const CHARACTERS = ['firekeeper', 'snout', 'joker', 'boo', 'grinny', 'gunslinger', 'daisy', 'watcher', 'mishka', 'v-baker', 'v-farmer', 'v-smith', 'v-fisher', 'v-weaver', 'v-miller', 'v-herbalist', 'v-tailor'];

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const MAX_MSG = 500;
const MAX_HISTORY = 300;
const ROLES = ['civilian', 'sicko', 'psychopath', 'investigator', 'mafioso', 'godfather', 'mossad', 'bagman', 'dajjal', 'prostitute', 'prophet', 'demon', 'crookedcop', 'stalker', 'alien', 'alienspawn', 'cupid', 'werewolf', 'doctor', 'detective', 'officer', 'mother', 'father', 'son', 'joker', 'vigilante', 'batman', 'dkjoker', 'harley', 'ivy', 'clayface'];
// Game mode "The Dark Knight": Citizen, Thomas Wayne (doctor), The Batman (detective), Commissioner Gordon (officer)
// against The Joker (the only killer), Harley Quinn (sidekick), Poison Ivy (poisons) and Clayface (disguise).
let gameMode = 'classic'; // 'classic' | 'darkknight' | 'relics' | 'sicko' (the Relics look, one villain: the Sicko) | 'trials' (the Original roles at a card table with a pentagram)
// Chosen by the moderator for everyone: the background (live pixel village or videos) and whether role filters are allowed.
const display = { background: 'pixel', filters: true, batman: false };
// Batman filter off (Original mode): the Mother becomes the Maniac instead of the Joker, the Son the Private Investigator instead of Batman.
const famName = (r) => (display.batman ? { joker: 'Joker', batman: 'Batman' } : { joker: 'Maniac', batman: 'Private Investigator' })[r];
const dk = () => gameMode === 'darkknight';
const DK_VILLAINS = ['dkjoker', 'harley', 'ivy', 'clayface'];
const sickoGame = () => gameMode === 'sicko';
const roleList = () => (dk() ? DK_ROLES : sickoGame() ? ['civilian', 'sicko', 'investigator'] : gameMode === 'trials' ? ['civilian', 'doctor', 'werewolf', 'demon'] : CLASSIC_ROLES);
const DK_ROLES = ['civilian', 'doctor', 'detective', 'officer', ...DK_VILLAINS];
const CLASSIC_ROLES = ['civilian', 'sicko', 'psychopath', 'mafioso', 'godfather', 'mossad', 'bagman', 'dajjal', 'prostitute', 'prophet', 'demon', 'crookedcop', 'stalker', 'alien', 'alienspawn', 'cupid', 'werewolf', 'doctor', 'detective', 'officer', 'mother', 'father', 'son', 'joker', 'vigilante', 'batman'];
const DK_LABEL = { civilian: 'Citizen', doctor: 'Thomas Wayne', detective: 'The Batman', officer: 'Commissioner Gordon', dkjoker: 'The Joker', harley: 'Harley Quinn', ivy: 'Poison Ivy', clayface: 'Clayface' };
const CLAY_OPTIONS = ['civilian', 'doctor', 'officer', 'dkjoker', 'harley', 'ivy']; // every role except Batman
let disguises = new Map(); // Clayface's key -> the role Batman sees
// Roles on the killers' side. The Joker joins the wolves when the Son dies.
const WOLF_ROLES = ['werewolf', 'joker', 'demon', 'crookedcop', 'stalker', 'alien', 'alienspawn', ...['dkjoker', 'harley', 'ivy', 'clayface']];
// The Mafia: a third team, only in Relics and only when the moderator switches it on.
// While it is in the game the Crooked Cop works for the Mafia instead of the wolves.
const MAFIA_ROLES = ['mafioso', 'godfather', 'mossad', 'bagman', 'dajjal'];
const mafiaOn = () => gameMode === 'relics' && !!roleConfig.mafia;
const isMafiaRole = (r) => MAFIA_ROLES.includes(r) || (r === 'crookedcop' && mafiaOn());
const isWolfRole = (r) => WOLF_ROLES.includes(r) && !(r === 'crookedcop' && mafiaOn());
const FAMILY = ['mother', 'father', 'son'];
const UNIQUE_ROLES = ['sicko', 'psychopath', 'investigator', 'alien', 'mother', 'father', 'son', 'joker', 'vigilante', 'batman', 'dkjoker', 'harley', 'ivy', 'clayface'];

// ---- State ----
const users = new Map(); // socketId -> { id, name }
let moderatorId = null;
let lobby = [];
let modThreads = new Map(); // lowercase name -> [messages]  (private player <-> moderator)
let wolfChat = []; // night-only chat for werewolves
let mafiaChat = []; // night-only chat for the Mafia team (Relics)
let roles = new Map(); // lowercase name -> role (one of ROLES)
let protectedNames = new Set(); // lowercase names the moderator marked as protected
let mutedNames = new Set(); // lowercase names muted until the chat is wiped
let phase = 'day';
let phaseStartedAt = Date.now(); // when the current day/night began, for the timer
// 'waiting' = start menu before a game; 'running' = a game is on. People can join either way.
let gameState = 'waiting';
let trial = null; // { accusedName, votes: Map(name -> 'guilty'|'innocent'), open, result }
let wipeVotes = new Set(); // socket ids of players who voted to wipe everything
// family: 'auto' = the Mother/Father/Son trio is dealt when 20+ players joined; 'on' / 'off' to force it.
// difficulty: 'normal' announces family changes and shows the werewolf death animation; 'hard' reveals nothing on death.
// interrogate: Batman's Interrogate ability (only in games that started with 4+ wolves).
const roleConfig = { werewolf: 2, doctor: 1, detective: 1, officer: 0, prostitute: 0, prophet: 0, demon: 0, cupid: 0, crookedcop: 0, stalker: 0, alien: 0, sicko: 0, psychopath: 0, mafia: false, mafioso: 1, godfather: 0, mossad: 0, bagman: 0, dajjal: 0, family: 'auto', difficulty: 'normal', interrogate: true, harley: true, ivy: true, clayface: true }; // the rest are civilians
let nextMsgId = 1;
let nextBotId = 1;
// The Officer's arrest: made by day; the arrested player can't vote that day
// and can't use their ability the following night.
let dayArrest = null; // { by: officer key, target: name } for today
let arrestedTonight = null; // lowercase name, blocked during the current night
// Night actions: lowercase actor name -> { kind: 'kill'|'heal'|'investigate', target: name }.
// Cleared when a new night starts.
let nightActions = new Map();
const autoProtected = new Map(); // doctor key -> target key they protected
let selfHealedLastNight = new Set(); // doctors who protected themselves last night (they can't do it twice in a row)
// Notes revealed on death: the Serial Killer's calling card and every other player's manifesto.
const CARD_MAX = 200;
const MANIFESTO_MAX = 200;
let callingCards = new Map(); // killer key -> text
let manifestos = new Map(); // player key -> text
let killedNames = new Set(); // lowercase names the moderator marked dead
let deathAt = new Map(); // lowercase name -> when they died or were voted out (the AI helper's knowledge stops there)
let clues = []; // revealed notes everyone can inspect
let privateClues = new Map(); // detective key -> [check results only they can see]
// Each ability player's own results, shown in their "Ability results" tab.
let abilityLog = new Map(); // player key -> [{ id, night, kind, text, tone, target }]
let nightNumber = 0;
// 'auto': the Detective learns good/bad at sunrise by themselves. 'manual': the moderator answers.
let detectiveMode = 'auto';
let pendingReveals = []; // deaths at night, revealed when day starts
// The Prophet: the first time he dies he rises again on the third day after his death (the day he died doesn't count).
// On Hard only a death by trial counts. prophetRise: key -> the day he comes back. prophetUsed: his second life is spent.
let prophetRise = new Map();
// The Crooked Cop: once per game he picks a player and writes a fake manifesto for them.
// It replaces their real one when they die. He can rewrite it until then.
let forged = null; // { by, target, text, used }
function forgeView(k) {
  if (roles.get(k) !== 'crookedcop' || gameState !== 'running') return null;
  return {
    target: forged ? userByName(forged.target)?.name || forged.target : null,
    text: forged?.text || '',
    used: !!forged?.used,
    dead: isDeadKey(k),
    candidates: mayorCandidates().filter((n) => key(n) !== k),
  };
}
// Cupid: once, on the first day or night, he connects two players. If one dies, the other dies of a broken heart.
let lovers = null; // { a, b, by } (keys)
const cupidCanLink = (k) => roles.get(k) === 'cupid' && !lovers && gameState === 'running' && nightNumber <= 1 && !isDeadKey(k);
// The Demon: demon key -> the player he is attached to. They look evil to anyone who investigates them.
let possessed = new Map();
let shunned = new Map(); // demon key -> the last night he is shunned (a cross burned him)
let prophetUsed = new Set();
// Day 1 is the first day; night N belongs to day N (it follows it).
const dayNumber = () => (phase === 'day' ? nightNumber + 1 : nightNumber);
let nextClueId = 1;
const BOT_NAMES = ['Astrid', 'Bjorn', 'Cora', 'Dag', 'Edda', 'Finn', 'Greta', 'Hugo', 'Ingrid', 'Jonas', 'Kari', 'Leif', 'Mia', 'Nils', 'Oda', 'Per', 'Runa', 'Sven', 'Tora', 'Ulf'];
const humans = () => [...users.values()].filter((u) => !u.bot);
const bots = () => [...users.values()].filter((u) => u.bot);

const key = (name) => String(name).toLowerCase();
const now = () => Date.now();

function msg(from, text, extra = {}) {
  return { id: nextMsgId++, from, text, ts: now(), ...extra };
}
function push(list, m) {
  list.push(m);
  if (list.length > MAX_HISTORY) list.splice(0, list.length - MAX_HISTORY);
}
function systemLobby(text) {
  const m = msg(null, text, { system: true });
  push(lobby, m);
  io.emit('lobby:message', m);
}
// ---- The moderator's test seat ----
// A player called Tester that the moderator can look through: they pick a role for it and their own
// screen switches to that player's view, so everything can be tried without a second device.
const TEST_ID = 'test:seat';
let modPlays = false; // true while the moderator's screen shows the test seat
let testRole = null; // the role the moderator wants the test seat to have
const seatId = (sid) => (sid === moderatorId && modPlays && users.has(TEST_ID) ? TEST_ID : sid);
const isMod = (socket) => socket.id === moderatorId && seatId(socket.id) === socket.id;
function removeTestSeat() {
  const t = users.get(TEST_ID);
  modPlays = false;
  testRole = null;
  if (!t) return;
  users.delete(TEST_ID);
  roles.delete(key(t.name));
  protectedNames.delete(key(t.name));
}
function userByName(name) {
  for (const u of users.values()) if (key(u.name) === key(name)) return u;
  return null;
}
function cleanText(t) {
  return typeof t === 'string' ? t.trim().slice(0, MAX_MSG) : '';
}

// ---- Roles ----
// The killers on the wolf team (the Demon is on their side, but doesn't kill, so a lone werewolf is still the Serial Killer).
function wolfCount() {
  let n = 0;
  for (const r of roles.values()) if (isWolfRole(r) && !['demon', 'crookedcop', 'stalker'].includes(r)) n++;
  return n;
}
// Everyone on the wolf team, the Demon included.
function teamCount() {
  let n = 0;
  for (const r of roles.values()) if (isWolfRole(r)) n++;
  return n;
}
// A lone werewolf is shown as a Serial Killer.
function displayRole(name) {
  const r = roles.get(key(name));
  if (!r) return null;
  // The Trials has no Serial Killer: a lone Witch is still a Witch.
  if (r === 'werewolf' && wolfCount() === 1 && gameMode !== 'trials') return 'serialkiller';
  // Two Stalkers in play are the Watchers (each with their own picture).
  if (r === 'stalker') {
    const all = [...roles.entries()].filter(([, x]) => x === 'stalker').map(([k]) => k);
    if (all.length >= 2) return all.indexOf(key(name)) === 1 ? 'watcher2' : 'watcher';
  }
  return r;
}
function displayRoleMap() {
  const out = new Map();
  for (const k of roles.keys()) out.set(k, displayRole(k));
  return out;
}
// The wolf den is for werewolves when there are at least two of them. The moderator always has access.
function hasWolfAccess(socketId) {
  if (socketId === moderatorId) return true;
  const u = users.get(socketId);
  if (gameState === 'assigning') return false; // nothing is revealed until the game starts
  // The Trials: the coven is the Witches only (the Demons don't know who the Witches are).
  if (gameMode === 'trials') return !!u && roles.get(key(u.name)) === 'werewolf' && wolfCount() >= 2;
  return !!u && isWolfRole(roles.get(key(u.name))) && teamCount() >= 2;
}
// The evil players this player knows. The Trials: Witches know the Witches, Demons know the Demons.
function knownMates(myRole) {
  // The Sicko knows who the Investigator is (and can never kill him).
  if (myRole === 'sicko') return [...roles.entries()].filter(([, r]) => r === 'investigator').map(([k]) => userByName(k)?.name || k);
  if (isMafiaRole(myRole)) return [...roles.entries()].filter(([, r]) => isMafiaRole(r)).map(([k]) => userByName(k)?.name || k);
  if (!isWolfRole(myRole)) return [];
  if (gameMode !== 'trials') return wolfNames();
  const mine = myRole === 'demon' ? 'demon' : 'werewolf';
  return [...roles.entries()].filter(([, r]) => r === mine).map(([k]) => userByName(k)?.name || k);
}
function wolfNames() {
  return [...roles.entries()].filter(([, r]) => isWolfRole(r)).map(([k]) => userByName(k)?.name || k);
}

// The Trials: every player gets one of their role's card pictures at random (as different from each other as possible).
// How many pictures each role has: Villager 9, Priest 1, Witch 2, Demon 3.
const LOOKS = { civilian: 9, doctor: 1, werewolf: 2, demon: 3 };
let looks = new Map(); // player key -> { role, n }
// What everyone else sees: every player looks like a Villager. A Villager's cover is their own card.
let covers = new Map(); // player key -> villager picture 0..8
function ensureLooks() {
  if (gameMode !== 'trials') return;
  for (const [k, l] of [...looks]) if (roles.get(k) !== l.role) looks.delete(k);
  for (const [k, r] of roles) {
    const total = LOOKS[r];
    if (!total || looks.has(k)) continue;
    const used = [...looks.values()].filter((l) => l.role === r).map((l) => l.n);
    const count = (n) => used.filter((x) => x === n).length;
    const least = Math.min(...Array.from({ length: total }, (_, n) => count(n)));
    const free = Array.from({ length: total }, (_, n) => n).filter((n) => count(n) === least);
    looks.set(k, { role: r, n: free[Math.floor(Math.random() * free.length)] });
  }
  for (const k of [...covers.keys()]) if (!roles.has(k)) covers.delete(k);
  for (const [k, r] of roles) {
    if (r === 'civilian') {
      covers.set(k, looks.get(k).n);
      continue;
    }
    if (covers.has(k)) continue;
    const used = [...covers.values()];
    const count = (n) => used.filter((x) => x === n).length;
    const least = Math.min(...Array.from({ length: LOOKS.civilian }, (_, n) => count(n)));
    const free = Array.from({ length: LOOKS.civilian }, (_, n) => n).filter((n) => count(n) === least);
    covers.set(k, free[Math.floor(Math.random() * free.length)]);
  }
}
const lookOf = (k) => (looks.has(k) ? looks.get(k).n : null);
// Tell players whose shown role changed, with a pop-up and a note in their moderator chat.
function announceRoleChanges(before, force = false) {
  ensureLooks();
  const after = displayRoleMap();
  const modName = users.get(moderatorId)?.name || 'Moderator';
  const keys = new Set([...before.keys(), ...after.keys()]);
  for (const k of keys) {
    const role = after.get(k) || null;
    if (!force && before.get(k) === role) continue;
    if (role) pushModThread(k, msg(modName, `role: ${role}`, { moderator: true, role }));
    const u = userByName(k);
    if (u) io.to(u.id).emit('role:assigned', { role, look: lookOf(k) });
  }
  sendWolfHistoryToAll();
}

// ---- State broadcast ----
// During a game, everyone without a role is a Civilian (late joiners, skipped players, new bots…).
let fillingCivilians = false;
function fillCivilians() {
  if (gameState !== 'running' || fillingCivilians) return;
  const missing = [...users.values()].filter((u) => u.id !== moderatorId && !roles.has(key(u.name)));
  if (!missing.length) return;
  fillingCivilians = true;
  const before = displayRoleMap();
  for (const u of missing) roles.set(key(u.name), 'civilian');
  announceRoleChanges(before);
  fillingCivilians = false;
}

function broadcastState() {
  fillCivilians();
  tgSweep();
  const trialPublic = trial
    ? {
        accused: trial.accusedName,
        open: trial.open,
        result: trial.result,
        // While voting is open, only show who has voted, not what.
        votes: [...trial.votes.entries()].map(([name, vote]) => ({ name, vote: trial.open ? 'hidden' : vote })),
      }
    : null;
  const base = {
    users: [...users.values()].map((u) => ({
      name: u.name,
      moderator: u.id === moderatorId,
      muted: mutedNames.has(key(u.name)),
      bot: !!u.bot,
      character: u.character || null,
    })),
    moderator: moderatorId && users.get(moderatorId) ? users.get(moderatorId).name : null,
    phase,
    phaseStartedAt,
    nightNumber,
    mode: gameMode,
    display,
    mayor,
    gameState,
    over: gameOver,
    serverNow: Date.now(),
    autoPhase: autoPhase ? { at: autoPhase.at, to: autoPhase.to } : null,
    trial: trialPublic,
    wipe: { votes: wipeVotes.size, needed: wipeVoters().length, voters: [...wipeVotes].map((id) => users.get(id)?.name).filter(Boolean), eligible: wipeVoters().map((u) => u.name) },
    clues,
    dead: [...killedNames],
    mafia: mafiaOn(),
    deadRoles: easyMode() && gameState === 'running' ? Object.fromEntries([...roles.keys()].filter((k) => isDeadKey(k) && !coveredDead.has(k) && !hiddenDead(k)).map((k) => [k, publicDeadRole(k)])) : null,
    covers: gameMode === 'trials' && gameState !== 'waiting' ? Object.fromEntries(covers) : null,
    cards: tgPublic(),
    merchant: merchantPublic(),
    relics: gameMode === 'relics' ? Object.entries(RELIC_LOCS).map(([id, L]) => ({ id, name: L.name, icon: L.icon, desc: L.desc, tiring: L.tiring, needsKey: !!L.needsKey })) : null,
  };
  for (const [sid, sock] of io.sockets.sockets) {
    if (!users.has(sid)) continue;
    const id = seatId(sid); // the moderator may be looking through the test seat
    const u = users.get(id);
    const s = { ...base };
    // Roles stay secret from players until the game starts.
    const myRole = gameState === 'assigning' && id !== moderatorId ? null : displayRole(u.name);
    s.me = {
      name: u.name,
      moderator: id === moderatorId,
      testing: id !== sid,
      muted: mutedNames.has(key(u.name)),
      wiped: wipeVotes.has(id),
      dead: killedNames.has(key(u.name)) || mutedNames.has(key(u.name)),
      canCard: myRole === 'serialkiller' || myRole === 'psychopath',
      blackmail: blackmailView(key(u.name)),
      sickoTask: sickoTaskView(key(u.name)),
      callingCard: myRole === 'serialkiller' || myRole === 'psychopath' ? callingCards.get(key(u.name)) || '' : null,
      manifesto: id === moderatorId ? null : manifestos.get(key(u.name)) || '',
      privateClues: privateClues.get(key(u.name)) || [],
      abilityLog: abilityLog.get(key(u.name)) || [],
      role: id === moderatorId ? null : myRole,
      wolfAccess: hasWolfAccess(id) || hasMafiaAccess(id),
      den: hasMafiaAccess(id) ? 'mafia' : null,
      // The family (Mother, Father, Son) know each other. On Hard they only see the family roles, not what anyone turned into.
      family: familyFor(u.name, id),
      // Civilians who are alive can vote for a mayor until one is elected (secret: only the counts are shown).
      mayorVote: gameState === 'running' && !mayor && id !== moderatorId && isCivilianVoter(key(u.name)) ? { ...mayorTally(), my: mayorVotes.get(key(u.name)) || null, candidates: mayorCandidates() } : null,
      look: gameMode === 'trials' ? lookOf(key(u.name)) : null,
      // Witches and Demons see each other's cards, so they also get their pictures.
      packLooks: gameMode === 'trials' ? Object.fromEntries(knownMates(myRole).map((n) => [key(n), lookOf(key(n))])) : {},
      wolfmates: knownMates(myRole),
      forge: id !== moderatorId ? forgeView(key(u.name)) : null,
      infect: id !== moderatorId ? alienView(key(u.name)) : null,
      relic: gameMode === 'relics' && id !== moderatorId && gameState === 'running' ? { coins: coins.get(key(u.name)) || 0, keys: relicKeys.get(key(u.name)) || 0, items: Object.entries(inventory.get(key(u.name)) || {}).map(([i, n]) => ({ id: i, n, ...RELIC_ITEMS[i], left: itemUses.get(key(u.name))?.[i] || null })), bought: [...(merchant?.bought?.get(key(u.name)) || [])], myBid: merchant?.bids?.get(key(u.name)) || 0, leading: topBid()?.[0] === key(u.name), explore: explore.get(key(u.name)) || null, notes: [...(notesFound.get(key(u.name)) || [])], exhausted: phase === 'night' ? tiredTonight.has(key(u.name)) : tired.has(key(u.name)), night: phase === 'night', dead: isDeadKey(key(u.name)), plan: wolfPlanView(key(u.name)), grounded: phase === 'night' ? groundedWhy(key(u.name)) : null, curses: curseList(key(u.name)), bookAsks: bookAsksFor(key(u.name)), hard: hardMode(), bookOffer: bookOfferFor(key(u.name)), shopCount: shopCount.get(key(u.name)) || 0, space: { used: invUsed(key(u.name)), max: invMax(key(u.name)) }, doll: dollCurse.get(key(u.name))?.left || 0, borrowed: borrowed.get(key(u.name))?.night === (phase === 'night' ? nightNumber : nightNumber + 1) ? borrowed.get(key(u.name)).role : null, manor: manorView(key(u.name)), free: id === TEST_ID || godMode.has(key(u.name)), god: godMode.has(key(u.name)), catalog: id === TEST_ID ? Object.entries(RELIC_ITEMS).map(([i, it]) => ({ id: i, name: it.name, icon: it.icon })) : undefined, others: id === TEST_ID ? [...users.values()].filter((x) => x.id !== moderatorId && x.id !== TEST_ID && roles.has(key(x.name))).map((x) => ({ name: x.name, coins: coins.get(key(x.name)) || 0, god: godMode.has(key(x.name)) })) : undefined } : null,
      cupid: id !== moderatorId && myRole === 'cupid' && gameState === 'running' ? { can: cupidCanLink(key(u.name)), lovers: lovers ? [lovers.a, lovers.b].map((k) => userByName(k)?.name || k) : null, candidates: mayorCandidates() } : null,
      lover: lovers && (lovers.a === key(u.name) || lovers.b === key(u.name)) ? userByName(lovers.a === key(u.name) ? lovers.b : lovers.a)?.name || (lovers.a === key(u.name) ? lovers.b : lovers.a) : null,
      packRoles: Object.fromEntries(knownMates(myRole).map((n) => [key(n), displayRole(n)])),
      disguise: myRole === 'clayface' ? { role: disguises.get(key(u.name)) || 'civilian', options: CLAY_OPTIONS } : null,
      ai: { enabled: aiHelper.enabled, left: aiHelper.questionsLeft(key(u.name)), max: aiHelper.maxPerGame, busy: aiHelper.isBusy(key(u.name)) },
    };
    s.me.cards = tgPrivate(u.name, id === moderatorId);
    s.me.arrestedToday = !!dayArrest && key(dayArrest.target) === key(u.name);
    s.me.arrestedTonight = arrestedTonight === key(u.name);
    if (id !== moderatorId && myRole === 'officer' && !killedNames.has(key(u.name))) {
      s.me.action = { kind: 'arrest', target: dayArrest && dayArrest.by === key(u.name) ? dayArrest.target : null, targets: arrestTargets(u.name), done: !!dayArrest };
    }
    const kind = id === moderatorId || !myRole ? null : actionKindFor(u.name);
    if (kind) {
      const mine = nightActions.get(key(u.name));
      s.me.action = { kind, target: mine?.target || null, skip: !!mine?.skip, targets: validTargets(u.name) };
      if (kind === 'heal' && selfHealedLastNight.has(key(u.name))) s.me.action.noSelf = true;
      if (kind === 'investigate') {
        s.me.action.investigated = [...investigatedBy(u.name)]
          .map(([k, label]) => ({ name: userByName(k)?.name || k, label }))
          .filter((x) => userByName(x.name) && !mutedNames.has(key(x.name)));
      }
      // Wolves see what the rest of the pack picked.
      if (kind === 'kill' && isWolfRole(myRole)) {
        const o = nightOutcome();
        s.me.action.agreed = o.reason === 'killed' || o.reason === 'saved' ? o.victim || o.target : null;
        s.me.action.agreedNobody = o.reason === 'skipped';
        s.me.action.pack = wolfNames().filter((n) => key(n) !== key(u.name) && actionKindFor(n) === 'kill').map((n) => ({ name: n, target: nightActions.get(key(n))?.target || null, skip: !!nightActions.get(key(n))?.skip }));
      }
    }
      if (kind === 'hit' && s.me.action) {
        const o = mafiaOutcome();
        s.me.action.agreed = o.reason === 'killed' || o.reason === 'saved' || o.reason === 'away' ? o.victim || o.target : null;
        s.me.action.agreedNobody = o.reason === 'skipped';
        s.me.action.pack = mafiaKillers().filter((m) => m !== key(u.name)).map((m) => ({ name: userByName(m)?.name || m, target: nightActions.get(m)?.target || null, skip: !!nightActions.get(m)?.skip, boss: roles.get(m) === 'godfather' }));
        s.me.action.boss = myRole === 'godfather';
      }
    if (id !== moderatorId && mafiaOn() && gameState === 'running') {
      const mk = key(u.name);
      if (myRole === 'bagman') s.me.bag = { night: phase === 'night' && !isDeadKey(mk), targets: (bagPicks.get(mk) || []).map((x) => userByName(x)?.name || x), options: bagOptions(mk) };
      if (myRole === 'mossad' && easyMode()) s.me.cover = { left: coverLeft(mk), armed: coverArmed.has(mk), night: phase === 'night' && !isDeadKey(mk) };
    }
    if (id === moderatorId) {
      s.modView = {
        testSeat: users.has(TEST_ID) ? { name: users.get(TEST_ID).name, role: roles.get(key(users.get(TEST_ID).name)) || testRole || null } : null,
        roles: Object.fromEntries(displayRoleMap()),
        protected: [...protectedNames],
        roleConfig,
        wolfCount: wolfCount(),
        nightActions: nightActionList(),
        arrest: dayArrest ? { by: userByName(dayArrest.by)?.name || dayArrest.by, target: dayArrest.target } : null,
        arrestedTonight: arrestedTonight ? userByName(arrestedTonight)?.name || arrestedTonight : null,
        outcome: phase === 'night' ? OUTCOME_TEXT[nightOutcome().reason](nightOutcome()) : null,
        detectiveMode,
        disguises: Object.fromEntries(disguises),
        possessed: [...possessedNow().values()].map((k) => userByName(k)?.name || k),
        forged: forged ? { by: userByName(forged.by)?.name || forged.by, target: userByName(forged.target)?.name || forged.target, text: forged.text, used: !!forged.used } : null,
        lovers: lovers ? [lovers.a, lovers.b].map((k) => userByName(k)?.name || k) : null,
        relic: gameMode === 'relics' ? { god: [...users.values()].filter((x) => godMode.has(key(x.name))).map((x) => x.name), catalog: Object.entries(RELIC_ITEMS).map(([i, it]) => ({ id: i, name: it.name, icon: it.icon })), items: Object.fromEntries([...inventory].map(([k, inv]) => [userByName(k)?.name || k, Object.entries(inv).map(([i, n]) => `${RELIC_ITEMS[i].icon}${n > 1 ? '×' + n : ''}`).join(' ')])), bids: merchant?.bids ? Object.fromEntries([...merchant.bids].map(([k, n]) => [userByName(k)?.name || k, n])) : null, coins: Object.fromEntries([...users.values()].filter((x) => x.id !== moderatorId).map((x) => [x.name, coins.get(key(x.name)) || 0])), keys: Object.fromEntries([...relicKeys].filter(([, n]) => n > 0).map(([k, n]) => [userByName(k)?.name || k, n])), explore: Object.fromEntries([...explore].map(([k, l]) => [userByName(k)?.name || k, RELIC_LOCS[l].name])), tired: [...(phase === 'night' ? tiredTonight : tired)].map((k) => userByName(k)?.name || k) } : null,
        looks: gameMode === 'trials' ? Object.fromEntries([...looks].map(([k, l]) => [k, l.n])) : {},
        notes: Object.fromEntries([...roles.keys()].map((k) => [k, { manifesto: manifestos.get(k) || '', card: callingCards.get(k) || '' }])),
      };
    }
    sock.emit('state', s);
  }
}

// ---- "Seen by": who has read up to which message ----
let seenLobby = new Map(); // name -> id of the newest lobby message they have seen
let seenMod = new Map(); // thread key -> Map(name -> id)
function sendSeen(socket) {
  const u = users.get(seatId(socket.id));
  if (!u) return;
  const mod = {};
  for (const [k, m] of seenMod) if (isMod(socket) || k === key(u.name)) mod[k] = Object.fromEntries(m);
  socket.emit('seen:all', { lobby: Object.fromEntries(seenLobby), mod });
}

// ---- Private moderator threads ----
function sendModThreads() {
  const sock = moderatorId && io.sockets.sockets.get(moderatorId);
  if (sock) {
    sendSeen(sock);
    sock.emit('mod:threads', Object.fromEntries(modThreads));
    // The moderator can also read what each player asks the AI helper.
    sock.emit('ai:threads', Object.fromEntries(aiChats));
  }
}
function sendOwnThread(socket) {
  const u = users.get(seatId(socket.id));
  if (u) socket.emit('mod:thread', modThreads.get(key(u.name)) || []);
}
// Change a message already in a private thread (same id) and tell both sides.
function updateModThread(memberName, m) {
  const k = key(memberName);
  const member = userByName(k);
  if (member) io.to(member.id).emit('mod:update', { thread: k, message: m });
  if (moderatorId && moderatorId !== member?.id) io.to(moderatorId).emit('mod:update', { thread: k, message: m });
}
// Each actor gets one night-action message per night; changing the pick edits it.
let actionMsgs = new Map(); // actor key -> message object in their thread
function lockActionMessages() {
  for (const [k, m] of actionMsgs) {
    m.action.locked = true;
    updateModThread(k, m);
  }
  actionMsgs = new Map();
}

function pushModThread(memberName, m) {
  const k = key(memberName);
  if (!modThreads.has(k)) modThreads.set(k, []);
  push(modThreads.get(k), m);
  const member = userByName(k);
  if (member) io.to(member.id).emit('mod:message', { thread: k, message: m });
  if (moderatorId && moderatorId !== member?.id) io.to(moderatorId).emit('mod:message', { thread: k, message: m });
}

// ---- Wolf den ----
// The Mafia team has its own private chat. It uses the same chat tab as the wolf den, but the two
// teams never see each other's messages. The moderator reads both in one place (Mafia marked 🎩).
function hasMafiaAccess(socketId) {
  if (socketId === moderatorId || !mafiaOn() || gameState === 'assigning') return false;
  const u = users.get(socketId);
  if (!u || !isMafiaRole(roles.get(key(u.name)))) return false;
  let n = 0;
  for (const r of roles.values()) if (isMafiaRole(r)) n++;
  return n >= 2;
}
const forMod = (m) => ({ ...m, text: '🎩 Mafia · ' + m.text });
function denHistory(id) {
  if (id === moderatorId) return mafiaChat.length ? [...wolfChat, ...mafiaChat.map(forMod)].sort((a, b) => a.ts - b.ts || a.id - b.id) : wolfChat;
  if (hasMafiaAccess(id)) return mafiaChat;
  return hasWolfAccess(id) ? wolfChat : null;
}
function sendWolfHistoryToAll() {
  for (const [sid, sock] of io.sockets.sockets) {
    if (!users.has(sid)) continue;
    sock.emit('wolf:history', denHistory(seatId(sid)));
  }
}
function pushWolf(m) {
  push(wolfChat, m);
  for (const id of users.keys()) if (hasWolfAccess(id) && !hasMafiaAccess(id)) io.to(id).emit('wolf:message', m);
}
function pushMafia(m) {
  push(mafiaChat, m);
  for (const id of users.keys()) if (hasMafiaAccess(id)) io.to(id).emit('wolf:message', m);
  if (moderatorId && seatId(moderatorId) === moderatorId) io.to(moderatorId).emit('wolf:message', forMod(m));
}

// ---- Votes ----
// Real players vote. Bots and the moderator don't need to.
function wipeVoters() {
  return humans().filter((u) => u.id !== moderatorId && u.id !== TEST_ID);
}
function checkWipe() {
  const voters = new Set(wipeVoters().map((u) => u.id));
  for (const id of wipeVotes) if (!voters.has(id)) wipeVotes.delete(id);
  if (voters.size === 0 || wipeVotes.size < voters.size) return false;
  wipeEverything('Everyone voted.');
  return true;
}
// A fresh game: every chat, role, protection and mute is cleared.
function wipeEverything(reason) {
  resetWin();
  wipeVotes = new Set();
  seenLobby = new Map();
  seenMod = new Map();
  io.emit('seen:all', { lobby: {}, mod: {} });
  lobby = [];
  modThreads = new Map();
  wolfChat = [];
  mafiaChat = [];
  roles = new Map();
  protectedNames = new Set();
  mutedNames = new Set();
  nightActions = new Map();
  actionMsgs = new Map();
  autoProtected.clear();
  dayArrest = null;
  arrestedTonight = null;
  lastArrest = null;
  callingCards = new Map();
  manifestos = new Map();
  family = {};
  familyFlags = {};
  batmanSeen = new Set();
  startWolves = 0;
  killedNames = new Set();
  mayor = null;
  mayorVotes = new Map();
  mayorBallots = new Map();
  disguises = new Map();
  selfHealedLastNight = new Set();
  deathAt = new Map();
  clues = [];
  privateClues = new Map();
  abilityLog = new Map();
  nightNumber = 0;
  pendingReveals = [];
  prophetRise = new Map();
  prophetUsed = new Set();
  mafiaReset();
  possessed = new Map();
  shunned = new Map();
  lovers = null;
  forged = null;
  stalking = new Map();
  alienPick = null;
  alienTurned = 0;
  looks = new Map();
  covers = new Map();
  tgStop();
  relicReset();
  trial = null;
  phase = 'day';
  phaseStartedAt = Date.now();
  io.emit('lobby:history', []);
  for (const [id, sock] of io.sockets.sockets) if (users.has(id)) sock.emit('mod:thread', []);
  aiNewGame(true);
  sendModThreads();
  sendWolfHistoryToAll();
  io.emit('role:cleared');
  io.emit('trial:cleared');
  gameState = 'waiting';
  systemLobby(`${reason} All chats were wiped. Waiting for the moderator to start a new game.`);
  io.emit('phase:changed', { phase, silent: true });
}

// ---- The mayor: the Civilians elect one player once per game; the mayor's trial vote counts double ----
let mayor = null; // the elected player's name
let mayorVotes = new Map(); // civilian key -> candidate name (secret ballot)
let mayorBallots = new Map(); // the ballots of the election that is over
const isCivilianVoter = (k) => roles.get(k) === 'civilian' && !isDeadKey(k);
function mayorCandidates() {
  return [...users.values()].filter((u) => u.id !== moderatorId && !isDeadKey(key(u.name))).map((u) => u.name);
}
function mayorTally() {
  const voters = [...roles.keys()].filter(isCivilianVoter);
  const counts = {};
  for (const k of voters) {
    const c = mayorVotes.get(k);
    if (c && userByName(c) && !isDeadKey(key(c))) counts[c] = (counts[c] || 0) + 1;
  }
  // A candidate needs more than half of the living Civilians.
  return { counts, voters: voters.length, needed: Math.floor(voters.length / 2) + 1 };
}
function checkMayor() {
  if (mayor || gameState !== 'running') return;
  const t = mayorTally();
  if (!t.voters) return;
  const winner = Object.entries(t.counts).find(([, n]) => n >= t.needed);
  if (!winner) return;
  mayor = userByName(winner[0])?.name || winner[0];
  mayorBallots = new Map(mayorVotes); // kept, in secret, for the Pied Piper's Flute
  mayorVotes = new Map();
  systemLobby(`🎩 The villagers have spoken: ${mayor} is the new mayor! Their vote in trials now counts double.`);
  io.emit('mayor:elected', { name: mayor });
}
// Bot Civilians follow the leading candidate a little after someone votes.
function scheduleBotMayorVotes() {
  for (const b of bots()) {
    const k = key(b.name);
    if (!isCivilianVoter(k) || mayorVotes.has(k)) continue;
    setTimeout(() => {
      if (mayor || !isCivilianVoter(k) || mayorVotes.has(k)) return;
      const t = mayorTally();
      const lead = Object.entries(t.counts).sort((a, c) => c[1] - a[1])[0]?.[0];
      const pool = mayorCandidates();
      mayorVotes.set(k, lead || pool[Math.floor(Math.random() * pool.length)]);
      checkMayor();
      broadcastState();
    }, 1500 + Math.random() * 3000);
  }
}
const voteWeight = (name) => (mayor && key(name) === key(mayor) && !isDeadKey(key(mayor)) ? 2 : 1);

function finishTrial() {
  if (!trial || !trial.open) return;
  let guilty = 0;
  let innocent = 0;
  for (const [n, v] of trial.votes) v === 'guilty' ? (guilty += voteWeight(n)) : (innocent += voteWeight(n));
  trial.open = false;
  trial.result = guilty > innocent ? 'guilty' : 'innocent';
  if (trial.result === 'guilty') {
    mutedNames.add(key(trial.accusedName));
    deathAt.set(key(trial.accusedName), now());
    prophetDied(key(trial.accusedName), 'trial', dayNumber());
  }
  const breakdown = [...trial.votes.entries()].map(([n, v]) => `${n}${voteWeight(n) > 1 ? ' (mayor, ×2)' : ''}: ${v}`).join(', ') || 'no votes';
  systemLobby(
    `Trial of ${trial.accusedName} is over: ${trial.result.toUpperCase()} (${guilty} guilty / ${innocent} innocent). Votes — ${breakdown}.` +
      (trial.result === 'guilty' ? (toArkham(trial.accusedName) ? ` 🏚️ ${trial.accusedName} is sent to Arkham Asylum.` : ` ${trial.accusedName} is muted and can only talk to the moderator.`) : '')
  );
  io.emit('trial:result', {
    accused: trial.accusedName,
    result: trial.result,
    guilty,
    innocent,
    votes: [...trial.votes.entries()].map(([name, vote]) => ({ name, vote, mayor: voteWeight(name) > 1 })),
    wolf: trial.result === 'guilty' && isWerewolf(trial.accusedName) && !hardMode(),
    // The Demon on the gallows: a demon flies out of the body (not on Hard, which reveals nothing).
    demon: trial.result === 'guilty' && roles.get(key(trial.accusedName)) === 'demon' && !hardMode(),
  });
  if (trial.result === 'guilty') revealDeath({ victim: trial.accusedName, card: null, announce: false });
}
// The Dark Knight: villains are not killed, they are sent to Arkham (not said out loud on Hard).
function toArkham(name) {
  return dk() && DK_VILLAINS.includes(roles.get(key(name))) && !hardMode();
}
function eligibleVoters() {
  if (!trial) return [];
  return [...users.values()].filter(
    (u) => u.id !== moderatorId && key(u.name) !== key(trial.accusedName) && !mutedNames.has(key(u.name)) && !(dayArrest && key(dayArrest.target) === key(u.name))
  );
}
function maybeAutoFinishTrial() {
  if (!trial || !trial.open) return;
  const voters = eligibleVoters();
  if (voters.length > 0 && voters.every((u) => trial.votes.has(u.name))) finishTrial();
}

function becomeModerator(socket) {
  const u = users.get(socket.id);
  const before = displayRoleMap();
  moderatorId = socket.id;
  // The moderator does not play a role.
  if (roles.delete(key(u.name))) announceRoleChanges(before);
  protectedNames.delete(key(u.name));
  wipeVotes.delete(socket.id);
  sendModThreads();
  sendWolfHistoryToAll();
  checkWipe();
}

// ---- Night actions ----
const ACTION_FOR_ROLE = { alien: 'kill', alienspawn: 'kill', stalker: 'stalk', demon: 'possess', prostitute: 'visit', werewolf: 'kill', joker: 'kill', dkjoker: 'kill', ivy: 'poison', doctor: 'heal', detective: 'investigate', vigilante: 'vigil', mafioso: 'hit', godfather: 'hit', mossad: 'investigate' };
const ACTION_VERB = { stalk: 'follow', possess: 'possess', visit: 'spend the night with', kill: 'kill', heal: 'heal', investigate: 'investigate', vigil: 'kill', poison: 'poison', hit: 'kill' };
// ---- Forbidden grimoire: for one night you act with a dead player's ability instead of your own ----
// Only abilities that one person can use alone, in one night, can be taken this way.
const COPY_ROLES = ['doctor', 'detective', 'prostitute', 'vigilante'];
let borrowed = new Map(); // player key -> { role, night }
// The role a player ACTS with tonight: their own, unless a forbidden grimoire lent them another for this night.
const actRole = (k) => (gameMode === 'relics' && borrowed.get(k)?.night === nightNumber ? borrowed.get(k).role : roles.get(k));
function forbiddenUse(name) {
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running') return 'You cannot read it right now.';
  if (isDeadKey(k)) return 'The dead cannot read it.';
  const night = phase === 'night' ? nightNumber : nightNumber + 1;
  if (borrowed.get(k)?.night === night) return 'You have already read one for this night.';
  if (phase === 'night' && explore.has(k)) return 'You went exploring tonight, so there is no time left to use an ability. Read it another night.';
  const inv = inventory.get(k);
  if (!(inv?.forbidden > 0)) return 'You do not have a forbidden grimoire.';
  inv.forbidden--;
  if (!inv.forbidden) delete inv.forbidden;
  const when = phase === 'night' ? 'tonight' : 'in the coming night';
  const pool = [...killedNames].map((d) => roles.get(d)).filter((r) => COPY_ROLES.includes(r));
  if (!pool.length) {
    sendAbilityResult(k, { kind: 'forbidden', text: '📖 You read the forbidden grimoire, but none of the dead had an ability to take. The pages burn to ash. You learned nothing.', tone: 'neutral' });
    return null;
  }
  const role = pool[Math.floor(Math.random() * pool.length)];
  if (phase === 'night' && nightActions.has(k)) setNightAction(name, null); // what you had chosen with your own ability is undone
  borrowed.set(k, { role, night });
  const label = ai.ROLE_LABEL[role] || role;
  sendAbilityResult(k, { kind: 'forbidden', text: `📖 You read the forbidden grimoire. ${when[0].toUpperCase() + when.slice(1)} you have the ability of the dead ${label}, instead of your own. The pages burn to ash.`, tone: 'good' });
  return null;
}
function actionKindFor(name) {
  const r = actRole(key(name));
  if (r === 'batman') return canInterrogate(key(name)) ? 'interrogate' : null;
  // Outside his own mode the Sicko is a lone killer with a kill of his own each night.
  if (r === 'sicko') return null; // he kills through tasks, not with a night pick (see sickoTaskView)
  if (r === 'psychopath') return 'vigil'; // the Psychopath: another lone killer
  return ACTION_FOR_ROLE[r] || null;
}
// Batman's Interrogate: only if the game started with 4+ wolves, the moderator allows it,
// and he hasn't lost it by interrogating someone innocent.
let startWolves = 0;
function canInterrogate(k) {
  return roles.get(k) === 'batman' && roleConfig.interrogate && startWolves >= 4 && !familyFlags.interrogateLost && !isDeadKey(k);
}
const hardMode = () => roleConfig.difficulty === 'hard';
// Easy: every dead player's role is shown to everyone.
const easyMode = () => roleConfig.difficulty === 'easy' && gameMode !== 'trials';
// What everyone is told a dead player was. The Dajjal passes for the Prophet while he waits to rise.
const hiddenDead = () => false;
const publicDeadRole = (k) => (roles.get(k) === 'dajjal' && prophetRise.has(k) ? 'prophet' : displayRole(k) || 'civilian');
const deadRoleLabel = (name) => {
  const r = publicDeadRole(key(name));
  return (dk() && DK_LABEL[r]) || ai.ROLE_LABEL[r] || r;
};
// Players this actor may pick tonight.
// Players this Detective already investigated (result known or waiting on the moderator).
// lowercase name -> 'Wolf' | 'Killer' | 'Civilian' | null (still waiting)
function investigatedBy(actorName) {
  const out = new Map();
  for (const e of abilityLog.get(key(actorName)) || []) {
    if (e.kind !== 'investigate' || !e.target) continue;
    const label = e.pending ? null : e.clue?.label || (e.tone === 'bad' ? (/Killer/.test(e.text) ? 'Killer' : 'Wolf') : 'Civilian');
    out.set(key(e.target), label);
  }
  return out;
}
function validTargets(actorName) {
  const kind = actionKindFor(actorName);
  if (!kind) return [];
  // A Detective can't waste a night on someone they already investigated.
  const done = kind === 'investigate' ? investigatedBy(actorName) : new Map();
  return [...users.values()].filter((u) => {
    if (done.has(key(u.name))) return false;
    if (u.id === moderatorId || mutedNames.has(key(u.name))) return false;
    const self = key(u.name) === key(actorName);
    if (kind === 'heal') return !self || !selfHealedLastNight.has(key(actorName)); // themselves too, but not two nights in a row
    if (kind === 'visit') return true; // her own place counts as staying home
    if (self) return false;
    if ((kind === 'kill' || kind === 'poison' || kind === 'possess') && isWolfRole(roles.get(key(u.name)))) return false; // villains don't target each other
    if (isMafiaRole(roles.get(key(actorName))) && isMafiaRole(roles.get(key(u.name)))) return false; // the Mafia knows its own
    if (roles.get(key(actorName)) === 'sicko' && roles.get(key(u.name)) === 'investigator') return false; // the Sicko cannot kill the Investigator
    return true;
  }).map((u) => u.name);
}
const NO_KILL = '__nobody__';
function setNightAction(actorName, targetName) {
  const k = key(actorName);
  const kind = actionKindFor(actorName);
  if (!kind) return 'You have no night action.';
  if (phase !== 'night') return 'You can only choose at night.';
  if (mutedNames.has(k)) return 'You are muted and cannot act.';
  if (targetName && silenced()) return STONE_MSG;
  if (gameMode === 'relics' && kind === 'kill' && isWolfRole(roles.get(k)) && targetName) {
    if (wolfPlan.result === 'explore') return 'The pack went exploring tonight. Nobody is killed.';
    if (!wolfPlan.result && livingWolves().length > 1) return 'The pack has to vote first: kill or explore.';
  }
  if (targetName && inPrison(k)) return 'You are locked in the prison for your own safety. You cannot use your ability.';
  if (kind === 'possess' && targetName && (shunned.get(k) || 0) >= nightNumber) return 'You are shunned: a cross burned you. You cannot possess anyone tonight.';
  if (kind === 'heal' && autoProtected.has(k)) {
    protectedNames.delete(autoProtected.get(k));
    autoProtected.delete(k);
  }
  if (!targetName) {
    nightActions.delete(k);
  } else if (targetName === NO_KILL) {
    // The killer decides not to kill anyone tonight.
    if (kind !== 'kill' && kind !== 'vigil') return 'You cannot choose that.';
    if (nightActions.get(k)?.skip) return null;
    nightActions.set(k, { kind, target: null, skip: true });
  } else {
    const target = validTargets(actorName).find((n) => key(n) === key(targetName));
    if (!target) return 'You cannot choose that player.';
    if (nightActions.get(k)?.target === target) return null;
    nightActions.set(k, { kind, target });
    if (kind === 'heal') {
      protectedNames.add(key(target));
      autoProtected.set(k, key(target));
    }
  }
  const actor = userByName(k)?.name || actorName;
  const act = nightActions.get(k);
  const text = act?.skip ? 'chose to kill nobody tonight' : act ? `chose to ${ACTION_VERB[kind]} ${act.target}` : 'has not chosen yet';
  const existing = actionMsgs.get(k);
  if (existing && modThreads.get(k)?.includes(existing)) {
    existing.text = text;
    existing.action = { kind, target: act?.target || null, skip: !!act?.skip, changes: (existing.action.changes || 0) + 1 };
    existing.edited = now();
    updateModThread(k, existing);
  } else {
    const m = msg(actor, text, { action: { kind, target: act?.target || null, skip: !!act?.skip, changes: 0 } });
    actionMsgs.set(k, m);
    pushModThread(k, m);
  }
  return null;
}
function nightActionList() {
  const out = [];
  for (const [k, r] of roles) {
    const kind = actionKindFor(k);
    if (!kind) continue;
    const a = nightActions.get(k);
    out.push({ actor: userByName(k)?.name || k, role: displayRole(k), kind, target: a?.target || null, skip: !!a?.skip, muted: mutedNames.has(k) });
  }
  return out;
}
// Bots with a role pick someone at random a few seconds into the night.
function scheduleBotActions() {
  for (const b of bots()) {
    if (!actionKindFor(b.name)) continue;
    setTimeout(() => {
      if (phase !== 'night' || !users.has(b.id) || nightActions.has(key(b.name)) || arrestedTonight === key(b.name) || explore.has(key(b.name))) return;
      const options = validTargets(b.name);
      if (!options.length) return;
      // Bot wolves go along with a packmate's pick so the pack can agree.
      const packPick = actionKindFor(b.name) === 'kill' ? livingKillers().map((k) => nightActions.get(k)?.target).find(Boolean) : null;
      setNightAction(b.name, packPick || options[Math.floor(Math.random() * options.length)]);
      broadcastState();
    }, 2000 + Math.random() * 4000);
  }
}

// Night kills rotate at random between the killer's own animation and the "body found" one.
// The same animation never plays three times in a row. Add names to the list to grow the rotation.
let recentNightAnimations = [];
function pickNightAnimation(own) {
  let options = [own, 'found'];
  const [a, b] = recentNightAnimations.slice(-2);
  if (a && a === b) options = options.filter((o) => o !== a);
  const pick = options[Math.floor(Math.random() * options.length)];
  recentNightAnimations = [...recentNightAnimations, pick].slice(-2);
  return pick;
}

// True if this player is a werewolf (not a lone Serial Killer).
function isWerewolf(name) {
  return displayRole(name) === 'werewolf' || displayRole(name) === 'joker';
}

// ---- The Officer's arrest (by day) ----
function arrestTargets(officerName) {
  return [...users.values()]
    .filter((u) => u.id !== moderatorId && key(u.name) !== key(officerName) && !killedNames.has(key(u.name)) && !mutedNames.has(key(u.name)))
    .map((u) => u.name);
}
function makeArrest(officerName, targetName) {
  const k = key(officerName);
  if (roles.get(k) !== 'officer') return 'Only the Officer can arrest.';
  if (gameState !== 'running' || phase !== 'day') return 'You can only arrest during the day.';
  if (mutedNames.has(k) || killedNames.has(k)) return 'You cannot arrest anyone now.';
  if (dayArrest) return 'Someone has already been arrested today.';
  const target = arrestTargets(officerName).find((n) => key(n) === key(targetName));
  if (!target) return 'You cannot arrest that player.';
  dayArrest = { by: k, target };
  // They can't vote today: drop a vote they already cast.
  if (trial && trial.open && trial.votes.delete(target)) maybeAutoFinishTrial();
  systemLobby(`🚔 ${target} was arrested by the Officer. They cannot vote today or use an ability tonight.`);
  const u = userByName(target);
  if (u) io.to(u.id).emit('arrested');
  if (moderatorId) io.to(moderatorId).emit('notice', `🚔 ${userByName(k)?.name || k} arrested ${target}.`);
  return null;
}
// A bot Officer arrests someone at random a few seconds into the day.
function scheduleBotArrest() {
  for (const b of bots()) {
    if (roles.get(key(b.name)) !== 'officer') continue;
    setTimeout(() => {
      if (phase !== 'day' || dayArrest || !users.has(b.id)) return;
      const options = arrestTargets(b.name);
      if (options.length && !makeArrest(b.name, options[Math.floor(Math.random() * options.length)])) broadcastState();
    }, 3000 + Math.random() * 4000);
  }
}

// ---- Settling the night ----
// Living wolves (not dead or muted) are the ones who must agree.
function livingWolves() {
  return [...roles.entries()].filter(([k, r]) => isWolfRole(r) && !killedNames.has(k) && !mutedNames.has(k)).map(([k]) => k);
}
// The villains who pick the night's victim (in The Dark Knight only The Joker).
function livingKillers() {
  return livingWolves().filter((k) => actionKindFor(k) === 'kill');
}
// Players Poison Ivy confused tonight: their ability fails (Thomas Wayne) or lies (The Batman).
function poisonedTonight() {
  const out = new Set();
  for (const [k, a] of nightActions) if (a.kind === 'poison' && a.target && !isDeadKey(k) && arrestedTonight !== k) out.add(key(a.target));
  return out;
}
// Who the Demon is attached to right now: tonight's pick (if he made one), else the one he already holds.
// It lets go when the Demon or that player dies.
function possessedNow() {
  const out = new Map();
  for (const [k, r] of roles) {
    if (r !== 'demon' || isDeadKey(k)) continue;
    if ((shunned.get(k) || 0) >= nightNumber) continue; // shunned: he holds nobody
    const pick = arrestedTonight === k ? null : nightActions.get(k);
    const t = pick?.kind === 'possess' && pick.target ? key(pick.target) : possessed.get(k);
    // Relics: the Demon cannot possess someone who carries a cross.
    if (t && !isDeadKey(t) && !hasCross(t) && !hasHoly(t)) out.set(k, t); // nor someone who carries a holy book
  }
  return out;
}
const isPossessed = (name) => [...possessedNow().values()].includes(key(name));
// The Alien (the original one) can turn up to 3 players into Aliens, one a night.
// They join the killers and hunt with them; only the original can turn others.
const ALIEN_MAX = 3;
let alienPick = null; // { by, target } for tonight
let alienTurned = 0;
function alienView(k) {
  if (roles.get(k) !== 'alien' || gameState !== 'running') return null;
  return {
    left: ALIEN_MAX - alienTurned,
    night: phase === 'night',
    dead: isDeadKey(k),
    target: alienPick?.by === k ? userByName(alienPick.target)?.name || alienPick.target : null,
    candidates: mayorCandidates().filter((n) => !isWolfRole(roles.get(key(n)))),
  };
}
function alienChoose(k, name) {
  if (roles.get(k) !== 'alien' || isDeadKey(k) || gameState !== 'running') return 'Only the original Alien can do that.';
  if (phase !== 'night') return 'You can only do this at night.';
  if (arrestedTonight === k) return 'You were arrested today, so you cannot use your ability tonight.';
  if (alienTurned >= ALIEN_MAX) return 'You have already turned three players.';
  if (!name) {
    alienPick = null;
    return null;
  }
  const t = mayorCandidates().find((n) => key(n) === key(name) && !isWolfRole(roles.get(key(n))));
  if (!t) return 'Pick a living player who is not already on your side.';
  alienPick = { by: k, target: key(t) };
  if (moderatorId) io.to(moderatorId).emit('notice', `👽 The Alien chose to turn ${t} tonight.`);
  return null;
}
// At sunrise: tonight's chosen player (if still alive) becomes an Alien.
function alienSunrise() {
  const p = alienPick;
  alienPick = null;
  if (!p || isDeadKey(p.by) || roles.get(p.by) !== 'alien') return;
  const name = userByName(p.target)?.name || p.target;
  if (isDeadKey(p.target) || isWolfRole(roles.get(p.target))) {
    sendAbilityResult(p.by, { kind: 'infect', text: `You tried to turn ${name}, but it did not take.`, tone: 'neutral', target: name });
    return;
  }
  const before = displayRoleMap();
  roles.set(p.target, 'alienspawn');
  alienTurned++;
  announceRoleChanges(before);
  sendAbilityResult(p.by, { kind: 'infect', text: `You turned ${name} into an Alien. They now hunt with you. (${ALIEN_MAX - alienTurned} left)`, tone: 'bad', target: name });
  if (moderatorId) io.to(moderatorId).emit('notice', `👽 ${name} has been turned into an Alien.`);
}
// ---------- Relics: exploring at night ----------
// The Original game with places to explore. At night a player may go exploring instead of using their
// ability. If one of the killers goes, nobody is killed that night. Coins are the most common find.
// The richest places are exhausting: no exploring the night after.
const RELIC_LOCS = {
  forest: { name: 'Forest', icon: '🌲', find: 0.7, coins: [50, 120], tiring: false, desc: 'Close to the village and easy going. Small finds.' },
  graveyard: { name: 'Graveyard', icon: '🪦', find: 0.6, holy: 0.04, mark: 0.05, coins: [70, 180], tiring: false, cross: 0.15, desc: 'The dead keep a few coins. Not everyone dares to look.' },
  warehouse: { name: 'Abandoned warehouse', icon: '🏚️', find: 0.5, mark: 0.04, coins: [90, 260], tiring: false, key: 0.15, cross: 0.06, desc: 'Often empty, sometimes generous. A key may lie among the crates.' },
  hut: { name: 'Witch hut', icon: '🛖', find: 0.8, holy: 0.05, mark: 0.06, coins: [140, 360], tiring: true, key: 0.3, cross: 0.1, desc: 'Good loot, and the best chance of a key. Exhausting.' },
  manor: { name: 'Haunted manor', icon: '🏰', find: 0.7, holy: 0.08, mark: 0.06, coins: [220, 500], tiring: true, needsKey: true, cross: 0.2, fortune: 0.06, paw: 0.2, grimoire: 0.1, desc: "The best loot around, and the only place the Monkey's Paw and the Grimoire can be found. Locked: you need a key to get in. Exhausting." },
  ruins: { name: 'Ancient ruins', icon: '🏛️', find: 0.6, holy: 0.06, mark: 0.08, coins: [120, 420], tiring: true, fortune: 0.04, desc: 'Old stones by the river. Exhausting.' },
};
let explore = new Map(); // player key -> location id, for tonight
let coins = new Map(); // player key -> coins
let relicKeys = new Map(); // player key -> keys to the Haunted manor
let tired = new Set(); // went somewhere exhausting last night
let tiredTonight = new Set(); // ...so they cannot explore tonight
// ---- The merchant: every third day he sells 4-5 objects, or auctions one rare object ----
// The real objects come later; until then he carries manor keys and a few curios that do nothing yet.
const RELIC_ITEMS = {
  key: { name: 'Manor key', icon: '🗝️', price: 250, noShop: true, desc: 'Opens the Haunted manor once.' },
  cross: { name: 'Cross', icon: '✝️', price: 4000, rare: true, desc: 'Protects you from the Demon once: it burns up when he tries to possess you, and he is shunned for two nights.' },
  lantern: { name: 'Old lantern', icon: '🏮', price: 150, desc: 'Its use is not known yet.' },
  charm: { name: 'Silver charm', icon: '🧿', price: 200, desc: 'Its use is not known yet.' },
  dagger: { name: 'Rusty dagger', icon: '🔪', price: 300, desc: 'Its use is not known yet.' },
  vial: { name: 'Cloudy vial', icon: '🧪', price: 225, desc: 'Its use is not known yet.' },
  map: { name: 'Torn map', icon: '🗺️', price: 175, desc: 'Its use is not known yet.' },
  paw: { name: "Monkey's Paw", icon: '🐒', price: 1500, noShop: true, uses: 4, usable: true, rarity: 'Legendary', kind: 'Active, cursed', desc: 'Grants 4 wishes: wealth, knowledge, death or power. Every wish has a price.' },
  book: { name: 'Book of the Dead', icon: '📕', price: 4500, noShop: true, usable: true, rarity: 'Rare', kind: 'Active, one use', desc: 'Ask a dead player one question and receive their answer privately. On hard difficulty it can show a dead player\'s role instead. It burns up when used.' },
  grimoire: { name: 'Grimoire', icon: '📓', price: 350, noShop: true, usable: true, rarity: 'Rare', kind: 'Active, one use', desc: 'Make a player look good or evil the next time a Detective investigates them. One use.' },
  coffee: { name: 'Coffee', icon: '☕', price: 300, usable: true, rarity: 'Common', kind: 'Active, one use', desc: 'Drink it to stay awake for one night. In the morning you learn who came to your house, but not why. It does not protect you.' },
  eye: { name: 'All-Knowing Eye', icon: '👁️', price: 9999, noShop: true, rarity: 'Mythic', kind: 'Passive', desc: 'Every morning it shows you who everyone visited in the night, and where the explorers went. It cannot be bought: it can only be found.' },
  page: { name: 'Torn diary page', icon: '📜', price: 15, noShop: true, note: 'dia2', desc: 'A page torn out of somebody\'s diary. The merchant has no idea what it is worth. It goes into your Notes.' },
  idol: { name: 'Strange idol', icon: '🗿', price: 375, rare: true, desc: 'A rare thing. Its use is not known yet.' },
  forbidden: { name: 'Forbidden grimoire', icon: '📖', price: 500, rare: true, usable: true, rarity: 'Legendary', kind: 'Active, one use', desc: 'Read it and for one night you have the ability of a dead player, instead of your own. If nobody dead had an ability worth taking, you get nothing. It burns up either way.' },
  voodoo: { name: 'Voodoo doll', icon: '🪆', price: 600, rare: true, nospace: true, rarity: 'Legendary', kind: 'Cursed', desc: 'Give it to another player. From then on they cannot get rid of it, and they die after three nights unless the curse is lifted.' },
  mark: { name: 'Mark of the Beast', icon: '🐾', price: 0, noShop: true, stuck: true, nospace: true, rarity: 'Cursed', kind: 'Passive, cursed', desc: 'A bad thing to find. As long as you carry it, you look like a Wolf to anyone who investigates you. You cannot give it away or get rid of it yourself.' },
  flute: { name: "Pied Piper's Flute", icon: '🎶', price: 350, usable: true, rarity: 'Rare', kind: 'Active, one use', desc: 'Play it to learn who voted against you in a secret vote: everyone who gave their vote to somebody else in the mayor election. One use.' },
  bag: { name: "Merchant's Bag", icon: '🎒', price: 500, nospace: true, fromVisit: 2, rarity: 'Common', kind: 'Passive', desc: 'Lets you carry more: room for 10 items instead of 5. Takes no room itself.' },
  crate: { name: "Merchant's Crate", icon: '📦', price: 500, nospace: true, fromVisit: 3, rarity: 'Common', kind: 'Passive', desc: 'Room for 5 more items. With the Merchant\'s Bag as well you can carry 15. Takes no room itself.' },
  holy1: { name: 'The Holy Book', icon: '📖', price: 0, noShop: true, holy: true, rarity: 'Legendary', kind: 'Passive, holy', desc: 'Holy. While you carry it the Demon cannot possess you, and no black magic or cursed object can touch you: no voodoo doll, no Mark of the Beast, no Grimoire spell, no wish from a Monkey\'s Paw. Ordinary abilities still work on you. There are only three in a game.' },
  holy2: { name: 'The Holy Book', icon: '📖', price: 0, noShop: true, holy: true, rarity: 'Legendary', kind: 'Passive, holy', desc: 'Holy. While you carry it the Demon cannot possess you, and no black magic or cursed object can touch you: no voodoo doll, no Mark of the Beast, no Grimoire spell, no wish from a Monkey\'s Paw. Ordinary abilities still work on you. There are only three in a game.' },
  holy3: { name: 'The Holy Book', icon: '📖', price: 0, noShop: true, holy: true, rarity: 'Legendary', kind: 'Passive, holy', desc: 'Holy. While you carry it the Demon cannot possess you, and no black magic or cursed object can touch you: no voodoo doll, no Mark of the Beast, no Grimoire spell, no wish from a Monkey\'s Paw. Ordinary abilities still work on you. There are only three in a game.' },
  stone: { name: 'Tarnished stone', icon: '🪨', price: 450, rare: true, usable: true, rarity: 'Rare', kind: 'Active, one use', desc: 'Lay it down and no role ability works for one night: nobody kills, heals, investigates or anything else. Exploring and items still work. It crumbles when used.' },
};
const hasMark = (k) => gameMode === 'relics' && (inventory.get(k)?.mark || 0) > 0 && !hasHoly(k); // a holy book hides the mark
// Taking the mark off someone (for the objects that remove artifacts, when they come).
function markLift(k) {
  const inv = inventory.get(k);
  if (!inv?.mark) return false;
  delete inv.mark;
  return true;
}
// ---- The Holy Book: three in a game (each with its own picture). Whoever carries one cannot be possessed,
// and no black magic or cursed object can touch them. Ordinary abilities still work on them. ----
const HOLY_IDS = ['holy1', 'holy2', 'holy3'];
let holySpawned = new Set(); // the ones that have come into this game
const hasHoly = (k) => gameMode === 'relics' && HOLY_IDS.some((i) => (inventory.get(k)?.[i] || 0) > 0);
function hasCross(k) {
  return gameMode === 'relics' && (inventory.get(k)?.cross || 0) > 0;
}
let merchant = null; // { kind: 'sale', items: [id], bought: Map(key -> Set(id)) } | { kind: 'auction', item, bids: Map(key -> amount) }
let inventory = new Map(); // player key -> { itemId: count }
// Items with a limited number of uses (uses: n in RELIC_ITEMS) remember how many are left, per copy.
// That number travels with the item when it is given away: it never resets.
let itemUses = new Map(); // player key -> { itemId: [uses left for each copy] }
function giveItem(k, id, left) {
  if (HOLY_IDS.includes(id)) holySpawned.add(id); // however it came into the game, it is one of the three
  if (RELIC_ITEMS[id]?.note) {
    // a page of a story: it goes into your notes, not your bag
    if (!notesFound.has(k)) notesFound.set(k, new Set());
    return notesFound.get(k).add(RELIC_ITEMS[id].note);
  }
  if (id === 'key') return relicKeys.set(k, (relicKeys.get(k) || 0) + 1);
  const inv = inventory.get(k) || {};
  inv[id] = (inv[id] || 0) + 1;
  inventory.set(k, inv);
  if (RELIC_ITEMS[id]?.uses) {
    const u = itemUses.get(k) || {};
    (u[id] = u[id] || []).push(left ?? RELIC_ITEMS[id].uses);
    itemUses.set(k, u);
  }
}
// ---- Room to carry things: 5 items, 10 with the Merchant's Bag, 5 more with the Merchant's Crate ----
// Coins and manor keys take no room, and neither do the bag, the crate, or a curse you cannot put down.
const BASE_SPACE = 5;
const invUsed = (k) => Object.entries(inventory.get(k) || {}).reduce((n, [i, c]) => n + (RELIC_ITEMS[i]?.nospace ? 0 : c), 0);
const invMax = (k) => BASE_SPACE + (inventory.get(k)?.bag ? 5 : 0) + (inventory.get(k)?.crate ? 5 : 0);
const hasRoom = (k, id) => !!RELIC_ITEMS[id]?.nospace || invUsed(k) < invMax(k);
const FULL_MSG = "You have no room for it: you already carry all you can. Use or give something away, or get a Merchant's Bag or Crate.";
const isHolder = (id) => id === 'bag' || id === 'crate';
// One player hands one of their items (or a manor key) to another.
// ---- Voodoo doll: whoever is GIVEN the doll is cursed. They cannot give it away, and die after three nights ----
let dollCurse = new Map(); // cursed player key -> { from, left: nights still to live through }
const DOLL_NIGHTS = 3;
// Lifting the curse (for the objects that remove artifacts, when they come): the doll goes with it.
function dollLift(k) {
  if (!dollCurse.has(k)) return false;
  dollCurse.delete(k);
  const inv = inventory.get(k);
  if (inv?.voodoo) {
    inv.voodoo--;
    if (!inv.voodoo) delete inv.voodoo;
  }
  return true;
}
// Every dawn the doll counts one night. Returns the names of those it kills this morning.
function dollAtDawn() {
  const dead = [];
  for (const [k, c] of [...dollCurse]) {
    if (isDeadKey(k)) {
      dollCurse.delete(k);
      continue;
    }
    if (hasHoly(k)) continue; // a holy book holds the curse still: no night is counted while they carry it
    c.left--;
    if (c.left > 0) addAbilityResult(k, { kind: 'voodoo', text: `🪆 The voodoo doll tightens its grip. You die in ${c.left} more night${c.left === 1 ? '' : 's'} unless the curse is lifted.`, tone: 'bad' });
    else {
      dollLift(k);
      dead.push(userByName(k)?.name || k);
    }
  }
  return dead;
}
function relicGive(fromName, id, toName) {
  const k = key(fromName);
  const t = key(toName || '');
  if (gameMode !== 'relics' || gameState !== 'running') return 'There is nothing to give right now.';
  if (isDeadKey(k)) return 'The dead cannot give anything away.';
  if (inPrison(k) || inPrison(t)) return inPrison(k) ? 'You are locked in the prison and cannot trade.' : 'That player is locked in the prison and cannot trade.';
  const to = userByName(t);
  if (!to || t === k || to.id === moderatorId || !roles.has(t)) return 'Pick another player.';
  if (isDeadKey(t)) return 'That player is dead.';
  if (RELIC_ITEMS[id]?.stuck) return `The ${RELIC_ITEMS[id].name} is burned into you. You cannot give it away.`;
  if (id !== 'key' && RELIC_ITEMS[id] && inventory.get(k)?.[id] > 0) {
    if (isHolder(id) && inventory.get(t)?.[id]) return 'That player already has one.';
    if (!hasRoom(t, id)) return 'That player has no room for it: they already carry all they can.';
    if (isHolder(id) && inventory.get(k)[id] === 1 && invUsed(k) > invMax(k) - 5) return 'You carry too much to give that away. Make room first.';
  }
  if (id === 'voodoo' && dollCurse.has(k)) return 'The doll will not leave you. You cannot give it away.';
  if (id === 'voodoo' && dollCurse.has(t)) return 'That player already carries a doll.';
  if (id === 'voodoo' && hasHoly(t)) return 'The doll has no power over that player: something holy protects them. It stays with you.';
  let left;
  if (id === 'key') {
    if (!(relicKeys.get(k) > 0)) return 'You have no key.';
    relicKeys.set(k, relicKeys.get(k) - 1);
  } else {
    const inv = inventory.get(k);
    if (!RELIC_ITEMS[id] || !(inv?.[id] > 0)) return 'You do not have that item.';
    inv[id]--;
    if (!inv[id]) delete inv[id];
    left = itemUses.get(k)?.[id]?.shift(); // the most used copy goes first
  }
  giveItem(t, id, left);
  const name = RELIC_ITEMS[id].name;
  const me = userByName(k)?.name || fromName;
  if (id === 'voodoo') {
    dollCurse.set(t, { from: k, left: DOLL_NIGHTS });
    sendAbilityResult(t, { kind: 'voodoo', text: `🪆 ${me} gave you a voodoo doll. It is cursed: you cannot give it away, and you die after ${DOLL_NIGHTS} nights unless the curse is lifted.`, tone: 'bad' });
    return null;
  }
  if (!to.bot) io.to(to.id).emit('notice', `🎁 ${me} gave you: ${name}.`);
  return null;
}
// ---- The Book of the Dead: ask a dead player one question; only the asker gets the answer ----
let bookAsks = new Map(); // id -> { id, from, to, q }
let nextBookId = 1;
const cleanLine = (x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 200);
function bookAsk(name, targetName, question) {
  const k = key(name);
  const t = key(targetName || '');
  if (gameMode !== 'relics' || gameState !== 'running') return 'The book stays shut right now.';
  if (isDeadKey(k)) return 'The dead cannot use the book.';
  const inv = inventory.get(k);
  if (!(inv?.book > 0)) return 'You do not have a Book of the Dead.';
  const to = userByName(t);
  if (!to || t === k || !roles.has(t) || !isDeadKey(t)) return 'Pick a dead player.';
  const q = cleanLine(question);
  if (q.length < 3) return 'Write your question first.';
  inv.book--;
  if (!inv.book) delete inv.book;
  const me = userByName(k)?.name || name;
  if (to.bot) {
    sendAbilityResult(k, { kind: 'book', text: `📕 You asked ${to.name}: "${q}" The pages stay empty. ${to.name} does not answer. The book burns up.`, tone: 'neutral' });
    return null;
  }
  const id = nextBookId++;
  bookAsks.set(id, { id, from: k, to: t, q });
  sendAbilityResult(k, { kind: 'book', text: `📕 You asked ${to.name}: "${q}" The book burns up. Their answer will come to you here.`, tone: 'neutral' });
  io.to(to.id).emit('notice', `📕 ${me} asks you a question through the Book of the Dead.`);
  return null;
}
// Hard difficulty: instead of asking, the book can show the role of one dead player.
function bookReveal(name, targetName) {
  const k = key(name);
  const t = key(targetName || '');
  if (gameMode !== 'relics' || gameState !== 'running') return 'The book stays shut right now.';
  if (!hardMode()) return 'The book only shows roles on hard difficulty.';
  if (isDeadKey(k)) return 'The dead cannot use the book.';
  const inv = inventory.get(k);
  if (!(inv?.book > 0)) return 'You do not have a Book of the Dead.';
  const to = userByName(t);
  if (!to || t === k || !roles.has(t) || !isDeadKey(t)) return 'Pick a dead player.';
  inv.book--;
  if (!inv.book) delete inv.book;
  const r = displayRole(to.name);
  sendAbilityResult(k, { kind: 'book', text: `📕 The book shows you the dead: ${to.name} was: ${ai.ROLE_LABEL[r] || r}. The book burns up.`, tone: 'neutral' });
  return null;
}
function bookAnswer(name, id, answer) {
  const a = bookAsks.get(Number(id));
  if (!a || a.to !== key(name)) return 'That question is gone.';
  const text = cleanLine(answer);
  if (!text) return 'Write your answer first.';
  bookAsks.delete(a.id);
  const who = userByName(a.to)?.name || name;
  sendAbilityResult(a.from, { kind: 'book', text: `📕 ${who} answers from beyond the grave. You asked: "${a.q}" They say: "${text}"`, tone: 'good' });
  return null;
}
const bookAsksFor = (k) => [...bookAsks.values()].filter((a) => a.to === k).map((a) => ({ id: a.id, from: userByName(a.from)?.name || a.from, q: a.q }));
// ---- The Grimoire: a player looks good or evil the next time a Detective investigates them ----
let grimoire = new Map(); // player key -> 'good' | 'bad'
function grimoireUse(name, targetName, look) {
  const k = key(name);
  const t = key(targetName || '');
  if (gameMode !== 'relics' || gameState !== 'running') return 'The grimoire stays shut right now.';
  if (isDeadKey(k)) return 'The dead cannot use the grimoire.';
  const inv = inventory.get(k);
  if (!(inv?.grimoire > 0)) return 'You do not have a Grimoire.';
  const to = userByName(t);
  if (!to || to.id === moderatorId || !roles.has(t) || isDeadKey(t)) return 'Pick a living player.';
  if (look !== 'good' && look !== 'bad') return 'Choose how they should look.';
  inv.grimoire--;
  if (!inv.grimoire) delete inv.grimoire;
  grimoire.set(t, look);
  const who = t === k ? 'You' : to.name;
  sendAbilityResult(k, { kind: 'grimoire', text: `📓 The spell is cast. ${who} will look ${look === 'good' ? 'good' : 'evil'} the next time a Detective investigates ${t === k ? 'you' : 'them'}. The grimoire crumbles to dust.`, tone: 'neutral' });
  return null;
}
// ---- Tarnished stone: for one whole night, no role ability works (for anyone) ----
let stoneNight = 0; // the number of the night that is silenced
const STONE_MSG = '🪨 A tarnished stone lies over the village: no ability works tonight.';
const silenced = () => gameMode === 'relics' && gameState === 'running' && phase === 'night' && stoneNight === nightNumber;
function stoneUse(name) {
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running') return 'You cannot use the stone right now.';
  if (isDeadKey(k)) return 'The dead cannot use it.';
  const night = phase === 'night' ? nightNumber : nightNumber + 1;
  if (stoneNight === night) return `A stone already lies over ${phase === 'night' ? 'this' : 'the coming'} night.`;
  const inv = inventory.get(k);
  if (!(inv?.stone > 0)) return 'You do not have a tarnished stone.';
  inv.stone--;
  if (!inv.stone) delete inv.stone;
  if (phase === 'night') {
    // already under way: everything chosen so far tonight is undone
    for (const a of [...nightActions.keys()]) setNightAction(userByName(a)?.name || a, null);
    nightActions = new Map();
    alienPick = null;
    coverArmed = new Set();
  }
  stoneNight = night;
  sendAbilityResult(k, { kind: 'stone', text: `🪨 You lay down the tarnished stone. No role ability works ${phase === 'night' ? 'tonight' : 'through the coming night'}.`, tone: 'neutral' });
  systemLobby(`🪨 Someone has laid down a tarnished stone. No role ability works ${phase === 'night' ? 'tonight' : 'in the coming night'}.`);
  return null;
}
// ---- Pied Piper's Flute: who voted against you in a secret vote (the mayor election is the secret one) ----
function fluteUse(name) {
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running') return 'You cannot play it right now.';
  if (isDeadKey(k)) return 'The dead cannot play it.';
  const inv = inventory.get(k);
  if (!(inv?.flute > 0)) return "You do not have the Pied Piper's Flute.";
  const ballots = mayor ? mayorBallots : mayorVotes;
  if (!ballots.size) return 'Nobody has cast a secret vote yet. Keep the flute until they have.';
  inv.flute--;
  if (!inv.flute) delete inv.flute;
  const against = [...ballots].filter(([v, c]) => v !== k && key(c) !== k).map(([v]) => userByName(v)?.name || v);
  const text = against.length
    ? `🎶 You play the flute, and the ballots come dancing out. In the mayor election, ${against.join(', ')} gave ${against.length === 1 ? 'their vote' : 'their votes'} to somebody else, not to you.`
    : '🎶 You play the flute, and the ballots come dancing out. In the mayor election, nobody voted against you.';
  sendAbilityResult(k, { kind: 'flute', text, tone: 'neutral' });
  return null;
}
// ---- Coffee: stay awake for one night and see who comes to your house (never why) ----
let awake = new Set(); // player keys who drank coffee for the coming (or current) night
function coffeeUse(name) {
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running') return 'You cannot drink the coffee right now.';
  if (isDeadKey(k)) return 'The dead do not drink coffee.';
  if (awake.has(k)) return 'You already drank a coffee. You will stay awake tonight.';
  const inv = inventory.get(k);
  if (!(inv?.coffee > 0)) return 'You do not have any coffee.';
  inv.coffee--;
  if (!inv.coffee) delete inv.coffee;
  awake.add(k);
  sendAbilityResult(k, { kind: 'coffee', text: `☕ You drink the coffee. You will stay awake ${phase === 'night' ? 'tonight' : 'through the coming night'} and see who comes to your house.`, tone: 'neutral' });
  return null;
}
// Who came to k's house tonight. The killers only count when the pack really attacked k.
function nightVisitors(k, outcome, vig) {
  const killers = new Set(livingKillers());
  const attacked = outcome.target ? key(outcome.target) : outcome.victim ? key(outcome.victim) : null;
  const names = [];
  for (const [a, act] of nightActions) {
    if (a === k || a === arrestedTonight || explore.has(a) || !roles.has(a)) continue;
    if (!act || act.skip || !act.target || key(act.target) !== k) continue;
    if (act.kind === 'kill' && killers.has(a) && attacked !== k) continue;
    if (act.kind === 'hit' && key(lastHit.victim || lastHit.target || '') !== k) continue;
    names.push(userByName(a)?.name || a);
  }
  for (const [b, picks] of bagPicks) if (picks.includes(k) && roles.get(b) === 'bagman' && !isDeadKey(b) && b !== arrestedTonight && !explore.has(b) && !names.some((n) => key(n) === b)) names.push(userByName(b)?.name || b);
  for (const v of vig) if (key(v.target) === k && !names.some((n) => key(n) === v.actor)) names.push(userByName(v.actor)?.name || v.actor);
  return names;
}
// ---------- Relics: the manor's secret ----------
// Inside the Haunted manor is an old camera system, and a puzzle: stop the clock in the hallway, bring
// down the lamp in the cellar, and spin both globes in the library. A player who has done all four can,
// see the dead camera's red room. Its chest is locked. The key is in the Witch hut: once the puzzle is
// done, three taps on the hut's shelf tip a vase over, and the key falls out. The chest holds the All-Knowing Eye.
const MANOR_PARTS = 4; // 0 clock, 1 lamp, 2 floor globe, 3 small globe
// The secret is one thing for the whole game, shared by everyone: what one player starts, another can go
// on with, and it can only be done once.
// Notes lying around in the places: pages of a story. Each player finds them for themselves, and what
// they have found is kept under Clues, in their own Notes. id -> where it lies.
const RELIC_NOTES = { hag1: 'forest', hag2: 'hut', inv1: 'manor', inv2: 'manor', inv3: 'manor', dia1: 'ruins', dia3: 'manor' }; // dia2 is sold by the merchant
let notesFound = new Map(); // player key -> Set of note ids
let manorFound = new Set(); // the parts done so far, by anyone
let manorVisits = new Map(); // player key -> how many times they have entered the manor
let manorDone = false; // the puzzle is finished: the dead camera works
let hutSpilled = false; // the vase in the Witch hut has tipped over
let chestKey = null; // the player key of whoever carries the chest key
let godMode = new Set(); // player keys the moderator has freed of every limit on exploring
let tapeSeen = new Set(); // players who have watched the pantry camera's one recording
let manorScared = false; // someone has had the fright that follows the puzzle
let eyeTaken = false; // the chest has been opened
let eyeTaker = null; // who took the Eye: a camcorder waits for them in the red room after that
let visitLog = []; // [{ night, text }]: who went where, every night of this game
const inManorTonight = (k) => gameMode === 'relics' && gameState === 'running' && phase === 'night' && !isDeadKey(k) && explore.get(k) === 'manor';
const manorOpen = () => manorDone;
const inHutTonight = (k) => gameMode === 'relics' && gameState === 'running' && phase === 'night' && !isDeadKey(k) && explore.get(k) === 'hut';
// If whoever carries the key dies, it finds its way back into the vase.
const keyHolder = () => (chestKey && isDeadKey(chestKey) ? (chestKey = null) : chestKey);
const manorView = (k) => ({ found: [...manorFound], open: manorDone, taken: eyeTaken, taker: !!eyeTaker && eyeTaker === k, spilled: hutSpilled, key: keyHolder() === k, keyOut: !!keyHolder() && keyHolder() !== k, scare: manorDone && !manorScared, tape: tapeSeen.has(k) });
function manorSymbol(name, n) {
  const k = key(name);
  if (!inManorTonight(k) || !Number.isInteger(n) || n < 0 || n >= MANOR_PARTS) return;
  manorFound.add(n);
  if (manorFound.size === MANOR_PARTS) manorDone = true;
}
function manorTakeEye(name) {
  const k = key(name);
  if (!inManorTonight(k) || !manorDone) return 'The chest will not open.';
  if (eyeTaken) return 'The chest is empty.';
  if (keyHolder() !== k) return 'The chest is locked. You need its key.';
  chestKey = null; // the key stays in the lock
  eyeTaken = true;
  eyeTaker = k;
  giveItem(k, 'eye');
  const past = visitLog.map((v) => `Night ${v.night}: ${v.text}`).join(' ');
  sendAbilityResult(k, { kind: 'eye', text: `👁️ You took the All-Knowing Eye. From now on it shows you every morning who everyone visited.${past ? ' It also remembers: ' + past : ''}`, tone: 'neutral' });
  return null;
}
// The Witch hut's shelf: the vase tips over (only once the manor's puzzle is done), then the key is taken.
function hutVase(name, take) {
  const k = key(name);
  if (!inHutTonight(k) || !manorDone) return;
  if (!take) hutSpilled = true;
  else if (hutSpilled && !eyeTaken && !keyHolder()) chestKey = k;
}
// What the Eye saw tonight: every visit and every trip. Told to whoever carries it.
function eyeResults(outcome, vig) {
  if (gameMode !== 'relics') return [];
  const lines = [];
  for (const k of roles.keys()) {
    const nm = userByName(k)?.name || k;
    if (explore.has(k)) lines.push(`${nm} went to the ${RELIC_LOCS[explore.get(k)].name}.`);
    for (const v of nightVisitors(k, outcome, vig)) lines.push(`${v} visited ${nm}.`);
  }
  const text = lines.length ? lines.join(' ') + ' Everyone else stayed home.' : 'Nobody left their house.';
  visitLog.push({ night: nightNumber, text });
  const out = [];
  for (const [k, inv] of inventory) if (inv.eye > 0 && !isDeadKey(k)) out.push([k, { kind: 'eye', text: `👁️ The All-Knowing Eye saw last night: ${text}`, tone: 'neutral' }]);
  return out;
}
function coffeeResults(outcome, vig) {
  const out = [];
  for (const k of awake) {
    if (isDeadKey(k)) continue;
    const who = nightVisitors(k, outcome, vig);
    const list = who.length > 1 ? who.slice(0, -1).join(', ') + ' and ' + who[who.length - 1] : who[0];
    out.push([k, { kind: 'coffee', text: who.length ? `☕ You stayed awake. ${list} came to your house last night. You could not tell why.` : '☕ You stayed awake all night. Nobody came to your house.', tone: 'neutral' }]);
  }
  awake = new Set();
  return out;
}
// ---- The Monkey's Paw: 4 wishes ----
// wealth: 2000 coins. knowledge: learn a player's role. death: kill a player.
// power: revive a player, protect a player (like the Doctor; yourself too), force day/night now,
// or start a 60 second countdown to the end of the day/night.
let pawShield = new Set(); // protection wished for by day: it holds through the coming night
let pawGuard = new Set(); // protected by a wish tonight
let pawSteal = new Set(); // wishers who pulled the Doctor's protection onto themselves tonight
let pawStealNext = new Set(); // the same, wished for by day
let pawBond = new Map(); // revived player -> the one who wished them back (if they die again, so does the wisher)
let pawSpawned = false; // only one Monkey's Paw per match
let noExplore = new Map(); // player key -> last night they cannot explore (Infinity = never again)
let prison = new Map(); // player key -> last night they sit in the prison
let autoPhase = null; // { at, to, timer } the countdown started by a wish
const nightNow = () => (phase === 'night' ? nightNumber : nightNumber + 1); // tonight, or the coming night
const inPrison = (k) => (prison.get(k) || 0) >= nightNow();
function groundedWhy(k) {
  if (inPrison(k)) return 'You are locked in the prison for your own safety and cannot leave.';
  const n = noExplore.get(k) || 0;
  if (n === Infinity) return 'You are too afraid to leave your house. You cannot explore for the rest of the game.';
  if (n >= nightNow()) return 'You are badly injured and cannot explore yet.';
  return null;
}
function curseList(k) {
  const out = [];
  const left = (until) => until - nightNow() + 1;
  if (inPrison(k)) out.push(`⛓️ In prison: no exploring, trading or night ability for ${left(prison.get(k))} more night${left(prison.get(k)) === 1 ? '' : 's'}.`);
  const n = noExplore.get(k) || 0;
  if (n === Infinity) out.push('😨 Paranoia: you cannot explore for the rest of the game.');
  else if (n >= nightNow()) out.push(`🩹 Injured: no exploring for ${left(n)} more night${left(n) === 1 ? '' : 's'}.`);
  if (dollCurse.has(k)) out.push(`🪆 Voodoo doll: you die in ${dollCurse.get(k).left} night${dollCurse.get(k).left === 1 ? '' : 's'} unless the curse is lifted. You cannot give the doll away.`);
  for (const [r, w] of pawBond) if (w === k && !isDeadKey(r)) out.push(`🔗 Bound to ${userByName(r)?.name || r}: if they die, you die.`);
  return out;
}
// The one who wished a player back to life dies with them.
function checkPawBond() {
  for (const [r, w] of [...pawBond]) {
    if (!isDeadKey(r)) continue;
    pawBond.delete(r);
    if (isDeadKey(w) || gameState !== 'running') continue;
    const name = userByName(w)?.name || w;
    const lost = userByName(r)?.name || r;
    killPlayer(name);
    systemLobby(hardMode() ? `☠️ ${name} has died.` : `🐒 ${name} wished ${lost} back to life, and was bound to them. ${lost} died, and so ${name} died too.`);
    io.emit('death:shown', { victim: name, wolf: isWerewolf(name) && !hardMode() });
    revealDeath({ victim: name, card: null, announce: false });
  }
}
function clearAutoPhase() {
  if (autoPhase) clearTimeout(autoPhase.timer);
  autoPhase = null;
}
function pawDeath(tName) {
  killPlayer(tName);
  const reveal = { victim: tName, card: null };
  if (phase === 'night') pendingReveals.push(reveal);
  else {
    io.emit('death:shown', { victim: tName, wolf: isWerewolf(tName) && !hardMode() });
    revealDeath(reveal);
  }
}
function pawWish(name, wish, targetName) {
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running') return 'There is nothing to wish for right now.';
  if (isDeadKey(k)) return 'The dead cannot make wishes.';
  const left = itemUses.get(k)?.paw;
  if (!(inventory.get(k)?.paw > 0) || !left?.length) return "You do not have a Monkey's Paw.";
  const me = userByName(k)?.name || name;
  const needsTarget = ['reveal', 'kill', 'revive', 'protect'].includes(wish);
  const label = (x) => ai.ROLE_LABEL[displayRole(x)] || displayRole(x);
  let t = null;
  let tName = null;
  if (needsTarget) {
    t = key(targetName || '');
    const tu = userByName(t);
    if (!roles.has(t) || (tu && tu.id === moderatorId)) return 'Pick a player.';
    tName = tu?.name || targetName;
    if (wish === 'revive' ? !killedNames.has(t) : isDeadKey(t)) return wish === 'revive' ? 'That player is not dead.' : 'That player is dead.';
    if (t === k && wish !== 'protect') return 'Pick another player.';
  }
  const until = (nights) => nightNow() + nights - 1;
  let text;
  if (needsTarget && t !== k && wish !== 'revive' && hasHoly(t)) {
    // black magic cannot touch whoever carries a holy book: the wish is spent on nothing
    text = `You made your wish, but the paw has no power over ${tName}: something holy protects them. The wish is wasted.`;
  } else if (wish === 'wealth') {
    const others = [...roles.keys()].filter((o) => o !== k && !isDeadKey(o) && userByName(o)?.id !== moderatorId);
    if (others.length && Math.random() < 0.5) {
      // Inheritance: a random other player dies, and the wisher gets what they had.
      const v = others[Math.floor(Math.random() * others.length)];
      const vName = userByName(v)?.name || v;
      const got = coins.get(v) || 0;
      coins.set(v, 0);
      coins.set(k, (coins.get(k) || 0) + got);
      pawDeath(vName);
      text = `You wished for wealth. Inheritance: ${vName} died, and you inherit everything they had: ${got} coin${got === 1 ? '' : 's'}.`;
    } else {
      // Compensation: a serious injury, paid for in coins.
      coins.set(k, (coins.get(k) || 0) + 2000);
      noExplore.set(k, Math.max(noExplore.get(k) || 0, until(3)));
      text = 'You wished for wealth. Compensation: you suffer a serious injury and receive 2000 coins for it. You cannot explore for the next three days.';
    }
  } else if (wish === 'reveal') {
    text = `You wished for knowledge. ${tName} is: ${label(t)}. In return, ${tName} learned your role too.`;
    sendAbilityResult(t, { kind: 'paw', text: `🐒 ${me} used a Monkey's Paw to learn your role. The paw shows you theirs in return: ${me} is: ${label(k)}.`, tone: 'neutral' });
  } else if (wish === 'kill') {
    pawDeath(tName);
    text = `You wished for death. ${tName} is dead${phase === 'night' ? ' and will be found at sunrise' : ''}.`;
  } else if (wish === 'revive') {
    killedNames.delete(t);
    mutedNames.delete(t);
    deathAt.delete(t);
    prophetRise.delete(t);
    pendingReveals = pendingReveals.filter((r) => key(r.victim) !== t);
    pawBond.set(t, k);
    systemLobby(`✨ ${tName} is back among the living.`);
    text = `You wished for power over death. ${tName} lives again, but you are bound to them now: if ${tName} dies, you die too.`;
  } else if (wish === 'protect') {
    const when = phase === 'night' ? 'tonight' : 'this coming night';
    (phase === 'night' ? pawGuard : pawShield).add(t);
    if (phase === 'night') protectedNames.add(t);
    // The price is paid by whoever is protected: you, or the player you chose.
    const self = t === k;
    const who = self ? 'You are' : `${tName} is`;
    const head = self ? 'You wished for your own safety.' : `You wished for ${tName}'s safety.`;
    let told;
    const doctor = [...roles.entries()].some(([d, r]) => r === 'doctor' && !isDeadKey(d) && arrestedTonight !== d && !inPrison(d));
    if (doctor) {
      (phase === 'night' ? pawSteal : pawStealNext).add(t);
      text = `${head} The Doctor's protection is pulled to ${self ? 'you' : tName} ${when}: ${self ? 'you are' : 'they are'} safe, and whoever the Doctor chose is not.`;
      told = `🐒 ${me} used a Monkey's Paw to protect you. The Doctor's protection is pulled to you ${when}: you are safe, and whoever the Doctor chose is not.`;
    } else if (Math.random() < 0.5) {
      prison.set(t, Math.max(prison.get(t) || 0, until(2)));
      nightActions.delete(t);
      text = `${head} ${who} locked inside a prison for ${self ? 'your' : 'their'} own safety: safe ${when}, but ${self ? 'you' : 'they'} cannot explore, trade or use ${self ? 'your' : 'their'} night ability for two days.`;
      told = `🐒 ${me} used a Monkey's Paw to protect you. You are locked inside a prison for your own safety: you are safe ${when}, but you cannot explore, trade or use your night ability for two days.`;
    } else {
      noExplore.set(t, Infinity);
      text = `${head} Paranoia: ${self ? "you are" : tName + " is"} safe ${when}, but ${self ? 'you become' : 'they become'} so afraid of being attacked that ${self ? 'you refuse to leave your' : 'they refuse to leave their'} house. ${self ? 'You' : 'They'} cannot explore for the remainder of the game.`;
      told = `🐒 ${me} used a Monkey's Paw to protect you. Paranoia: you are safe ${when}, but you become so afraid of being attacked that you refuse to leave your house. You cannot explore for the remainder of the game.`;
    }
    if (!self) sendAbilityResult(t, { kind: 'paw', text: told, tone: 'neutral' });
  } else if (wish === 'force') {
    text = `You wished for ${phase === 'night' ? 'the sun to rise' : 'night to fall'}.`;
  } else if (wish === 'timer') {
    if (autoPhase) return 'A countdown is already running.';
    const to = phase === 'night' ? 'day' : 'night';
    autoPhase = { at: Date.now() + 60000, to, timer: setTimeout(() => { autoPhase = null; if (gameState === 'running' && phase !== to) setPhaseServer(to); }, 60000) };
    systemLobby(`⏳ Something stirs. ${phase === 'night' ? 'The night' : 'The day'} ends in 60 seconds.`);
    text = `You wished for time to run out. The ${phase} ends in 60 seconds.`;
  } else return 'Unknown wish.';
  // one wish is spent; the paw crumbles after the last
  left[0]--;
  const wishLeft = Math.max(0, left[0]);
  if (left[0] <= 0) {
    left.shift();
    const inv = inventory.get(k);
    inv.paw--;
    if (!inv.paw) delete inv.paw;
    text += ' That was its last wish: the paw crumbles to dust.';
  } else text += ` ${left[0]} wish${left[0] === 1 ? '' : 'es'} left.`;
  sendAbilityResult(k, { kind: 'paw', text, tone: 'neutral', wishLeft });
  if (moderatorId) io.to(moderatorId).emit('notice', `🐒 ${me} used the Monkey's Paw: ${wish}${tName ? ' on ' + tName : ''}.`);
  if (wish === 'force') setPhaseServer(phase === 'night' ? 'day' : 'night');
  return null;
}
// The Book of the Dead is never on the counter. The first player to buy 6 objects gets a chance,
// each time the merchant comes, that he offers it to them alone. Once offered, the offer stays
// on every visit until they buy it.
let shopCount = new Map(); // player key -> objects bought from the merchant
let bookOffer = { to: null, offered: false, sold: false };
const BOOK_OFFER_AFTER = 6;
function bookOfferRoll() {
  if (bookOffer.sold) return;
  if (bookOffer.to && (isDeadKey(bookOffer.to) || !roles.has(bookOffer.to))) bookOffer = { to: null, offered: false, sold: false };
  if (!bookOffer.to) {
    const ready = [...shopCount].filter(([k, n]) => n >= BOOK_OFFER_AFTER && roles.has(k) && !isDeadKey(k) && !userByName(k)?.bot).map(([k]) => k);
    if (!ready.length) return;
    bookOffer.to = ready[Math.floor(Math.random() * ready.length)];
  }
  if (!bookOffer.offered && Math.random() < 0.5) bookOffer.offered = true;
  const u = userByName(bookOffer.to);
  if (bookOffer.offered && u) io.to(u.id).emit('notice', `📕 The merchant has a special offer for you alone: the Book of the Dead, for ${RELIC_ITEMS.book.price} coins.`);
}
const bookOfferFor = (k) => (merchant && bookOffer.offered && !bookOffer.sold && bookOffer.to === k ? RELIC_ITEMS.book.price : 0);
let merchantVisits = 0; // how many times he has come to the village this game
function merchantArrive() {
  bookOfferRoll();
  merchantVisits++;
  // some wares he only brings once he knows the village: the bag from his 2nd visit, the crate from his 3rd
  const ids = Object.keys(RELIC_ITEMS).filter((i) => !RELIC_ITEMS[i].noShop && !(RELIC_ITEMS[i].fromVisit > merchantVisits));
  if (Math.random() < 0.5) {
    const rare = ids.filter((i) => RELIC_ITEMS[i].rare);
    merchant = { kind: 'auction', item: rare[Math.floor(Math.random() * rare.length)], bids: new Map() };
    systemLobby(`🛒 The merchant has come to the village with one rare object to auction: ${RELIC_ITEMS[merchant.item].icon} ${RELIC_ITEMS[merchant.item].name}. Bids close at nightfall.`);
  } else {
    const pool = ids.filter((i) => !RELIC_ITEMS[i].rare).sort(() => Math.random() - 0.5);
    merchant = { kind: 'sale', items: pool.slice(0, 4 + Math.floor(Math.random() * 2)), bought: new Map() };
    if (Math.random() < 0.5) merchant.items.push('page'); // sometimes he has a page of the diary among his wares
    systemLobby(`🛒 The merchant has come to the village with ${merchant.items.length} objects for sale. He leaves at nightfall.`);
  }
  io.emit('merchant:here', { kind: merchant.kind });
}
const topBid = () => (merchant?.kind === 'auction' ? [...merchant.bids].filter(([k, n]) => !isDeadKey(k) && (coins.get(k) || 0) >= n).sort((a, b) => b[1] - a[1])[0] || null : null);
function merchantLeave() {
  if (!merchant) return;
  if (merchant.kind === 'auction') {
    const win = topBid();
    const it = RELIC_ITEMS[merchant.item];
    if (win) {
      coins.set(win[0], (coins.get(win[0]) || 0) - win[1]);
      giveItem(win[0], merchant.item);
      shopCount.set(win[0], (shopCount.get(win[0]) || 0) + 1);
      sendAbilityResult(win[0], { kind: 'merchant', text: `You won the auction: ${it.icon} ${it.name} for ${win[1]} coins.`, tone: 'good' });
      systemLobby(`🛒 The auction is over. The ${it.name} went to the highest bidder for ${win[1]} coins. The merchant has left.`);
    } else systemLobby('🛒 Nobody bid at the auction. The merchant has left.');
  } else systemLobby('🛒 The merchant has packed up and left.');
  merchant = null;
}
function merchantBuy(k, id) {
  if (id === 'book') {
    // the special offer: on sale days and auction days alike
    if (!merchant || phase !== 'day' || !bookOfferFor(k)) return 'He does not have that.';
    if (isDeadKey(k)) return 'The dead cannot trade.';
    if (inPrison(k)) return 'You are locked in the prison and cannot trade.';
    const price = RELIC_ITEMS.book.price;
    if (!hasRoom(k, 'book')) return FULL_MSG;
    if ((coins.get(k) || 0) < price) return `You need ${price} coins for that.`;
    coins.set(k, coins.get(k) - price);
    bookOffer.sold = true;
    giveItem(k, 'book');
    return null;
  }
  if (!merchant || merchant.kind !== 'sale' || phase !== 'day') return 'The merchant is not selling right now.';
  if (isDeadKey(k)) return 'The dead cannot trade.';
  if (inPrison(k)) return 'You are locked in the prison and cannot trade.';
  if (!merchant.items.includes(id)) return 'He does not have that.';
  const mine = merchant.bought.get(k) || new Set();
  if (mine.has(id)) return 'You already bought that one.';
  const it = RELIC_ITEMS[id];
  if (it.note && notesFound.get(k)?.has(it.note)) return 'You already have that page.';
  if (isHolder(id) && inventory.get(k)?.[id]) return 'You already have one. A second would not help.';
  if (!it.note && !hasRoom(k, id)) return FULL_MSG;
  if ((coins.get(k) || 0) < it.price) return `You need ${it.price} coins for that.`;
  coins.set(k, coins.get(k) - it.price);
  mine.add(id);
  merchant.bought.set(k, mine);
  if (!it.note) shopCount.set(k, (shopCount.get(k) || 0) + 1);
  giveItem(k, id);
  return null;
}
function merchantBid(k, amount) {
  if (!merchant || merchant.kind !== 'auction' || phase !== 'day') return 'There is no auction right now.';
  if (isDeadKey(k)) return 'The dead cannot trade.';
  if (inPrison(k)) return 'You are locked in the prison and cannot trade.';
  if (!hasRoom(k, merchant.item)) return FULL_MSG;
  const n = Math.floor(Number(amount));
  const top = topBid();
  const min = top ? top[1] + 10 : RELIC_ITEMS[merchant.item].price;
  if (!Number.isFinite(n) || n < min) return `Bid at least ${min} coins.`;
  if ((coins.get(k) || 0) < n) return 'You do not have that many coins.';
  merchant.bids.set(k, n);
  return null;
}
function merchantPublic() {
  if (gameMode !== 'relics' || !merchant) return null;
  const item = (id) => ({ id, ...RELIC_ITEMS[id] });
  if (merchant.kind === 'sale') return { kind: 'sale', items: merchant.items.map(item) };
  const top = topBid();
  return { kind: 'auction', item: item(merchant.item), top: top ? top[1] : 0, min: top ? top[1] + 10 : RELIC_ITEMS[merchant.item].price };
}
function relicReset() {
  merchant = null;
  holySpawned = new Set();
  merchantVisits = 0;
  inventory = new Map();
  itemUses = new Map();
  pawShield = new Set();
  pawGuard = new Set();
  pawSteal = new Set();
  pawStealNext = new Set();
  pawBond = new Map();
  pawSpawned = false;
  bookAsks = new Map();
  grimoire = new Map();
  awake = new Set();
  stoneNight = 0;
  borrowed = new Map();
  dollCurse = new Map();
  shopCount = new Map();
  bookOffer = { to: null, offered: false, sold: false };
  noExplore = new Map();
  manorFound = new Set();
  notesFound = new Map();
  manorVisits = new Map();
  hutSpilled = false;
  chestKey = null;
  manorScared = false;
  tapeSeen = new Set();
  godMode = new Set();
  manorDone = false;
  eyeTaken = false;
  eyeTaker = null;
  visitLog = [];
  prison = new Map();
  clearAutoPhase();
  explore = new Map();
  coins = new Map();
  relicKeys = new Map();
  tired = new Set();
  tiredTonight = new Set();
}
// Relics: the wolves decide together each night: stay and kill, or go exploring.
// Every living wolf votes; when all have voted the majority wins (a tie means kill).
let wolfPlan = { votes: new Map(), result: null };
function wolfPlanVote(name, choice) {
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running' || phase !== 'night') return 'You can only vote at night.';
  if (!isWolfRole(roles.get(k)) || isDeadKey(k)) return 'Only the pack votes on this.';
  if (wolfPlan.result) return 'The pack has already decided tonight.';
  if (choice !== 'kill' && choice !== 'explore') return 'Unknown choice.';
  wolfPlan.votes.set(k, choice);
  const pack = livingWolves();
  if (pack.every((w) => wolfPlan.votes.has(w))) {
    const ex = pack.filter((w) => wolfPlan.votes.get(w) === 'explore').length;
    wolfPlan.result = ex > pack.length - ex ? 'explore' : 'kill';
    for (const w of pack) {
      const sock = [...users.entries()].find(([, u]) => key(u.name) === w && !u.bot)?.[0];
      if (sock) io.to(sock).emit('notice', wolfPlan.result === 'explore' ? '🧭 The pack goes exploring tonight. Nobody is killed.' : '🗡️ The pack stays to kill tonight.');
    }
  }
  return null;
}
function wolfPlanView(k) {
  if (gameMode !== 'relics' || !isWolfRole(roles.get(k))) return null;
  const pack = livingWolves();
  return { my: wolfPlan.votes.get(k) || null, kill: pack.filter((w) => wolfPlan.votes.get(w) === 'kill').length, explore: pack.filter((w) => wolfPlan.votes.get(w) === 'explore').length, total: pack.length, result: wolfPlan.result };
}
function relicExplore(name, loc, free = false) {
  // free: the moderator's test seat. No limits: any place, as often as they like.
  const k = key(name);
  if (gameMode !== 'relics' || gameState !== 'running') return 'There is nothing to explore right now.';
  if (phase !== 'night') return 'You can only explore at night.';
  if (isDeadKey(k)) return 'The dead stay where they are.';
  if (explore.has(k) && !free) return 'You have already been out tonight.';
  if (!loc || loc === 'village') return null;
  const L = RELIC_LOCS[loc];
  if (!L) return 'Unknown place.';
  if (free) return relicSearch(name, loc, true);
  if (tiredTonight.has(k)) return 'You are exhausted from last night and must stay in the village tonight.';
  if (L.needsKey && !(relicKeys.get(k) > 0)) return `The ${L.name} is locked. You need a key to get in.`;
  if (arrestedTonight === k) return 'You were arrested today and cannot leave the village tonight.';
  if (groundedWhy(k)) return groundedWhy(k);
  if (isWolfRole(roles.get(k)) && wolfPlan.result !== 'explore') return wolfPlan.result ? 'The pack voted to stay and kill tonight.' : 'The pack has to vote first: kill or explore.';
  return relicSearch(name, loc, false);
}
function relicSearch(name, loc, free) {
  const k = key(name);
  const L = RELIC_LOCS[loc];
  // Exploring replaces your ability for the night. You go there, and search, right away.
  if (nightActions.has(k) && !free) setNightAction(name, null);
  if (L.needsKey && !free) relicKeys.set(k, relicKeys.get(k) - 1); // the key is used up getting in
  const me = userByName(k)?.name || name;
  const there = [...explore].filter(([o, l]) => o !== k && l === loc && !isDeadKey(o)).map(([o]) => o);
  const others = there.map((o) => userByName(o)?.name || o);
  explore.set(k, loc);
  if (loc === 'manor') manorVisits.set(k, (manorVisits.get(k) || 0) + 1);
  let text;
  const finds = [];
  // The fortune: 1000 coins at once. The rarest cash find, and only in the rare places.
  if (L.fortune && Math.random() < L.fortune) {
    coins.set(k, (coins.get(k) || 0) + 1000);
    finds.push({ type: 'coins', n: 1000 });
    text = `You explored the ${L.name} and found a fortune: 1000 coins! 💰`;
  } else if (Math.random() < L.find) {
    const n = L.coins[0] + Math.floor(Math.random() * (L.coins[1] - L.coins[0] + 1));
    coins.set(k, (coins.get(k) || 0) + n);
    finds.push({ type: 'coins', n });
    text = `You explored the ${L.name} and found ${n} coin${n === 1 ? '' : 's'}.`;
  } else text = `You explored the ${L.name} but found nothing.`;
  if (L.key && Math.random() < L.key) {
    relicKeys.set(k, (relicKeys.get(k) || 0) + 1);
    text += ' You also found a key to the Haunted manor! 🗝️';
    finds.push({ type: 'key' });
  }
  // With no room left, the things in the chest stay there (coins and keys always fit).
  const room = () => invUsed(k) < invMax(k) || ((noRoom = true), false);
  let noRoom = false;
  if (L.cross && !hasCross(k) && Math.random() < L.cross && room()) {
    giveItem(k, 'cross');
    text += ' You also found a cross! ✝️ It protects you from the Demon once.';
    finds.push({ type: 'cross' });
  }
  if (L.grimoire && !(inventory.get(k)?.grimoire > 0) && !userByName(k)?.bot && Math.random() < L.grimoire && room()) {
    giveItem(k, 'grimoire');
    text += ' You also found a Grimoire! 📓 It changes how a player looks to a Detective.';
    finds.push({ type: 'grimoire' });
  }
  if (L.paw && !pawSpawned && !userByName(k)?.bot && Math.random() < L.paw && room()) {
    pawSpawned = true; // only one per match
    giveItem(k, 'paw');
    text += " You also found a Monkey's Paw! 🐒 It grants 4 wishes.";
    finds.push({ type: 'paw' });
  }
  // A holy book: only three ever come into one game, each a different one.
  const holyLeft = HOLY_IDS.filter((i) => !holySpawned.has(i));
  if (L.holy && holyLeft.length && !hasHoly(k) && !userByName(k)?.bot && Math.random() < L.holy && room()) {
    const hid = holyLeft[Math.floor(Math.random() * holyLeft.length)];
    holySpawned.add(hid);
    giveItem(k, hid);
    text += ' You also found a Holy Book! 📖 While you carry it, the Demon and all black magic cannot touch you.';
    finds.push({ type: 'holy', img: hid });
  }
  if (noRoom) text += ' There was something more in the chest, but you had no room to carry it.';
  // The Mark of the Beast: a bad find. It burns itself into whoever opens the wrong chest.
  if (L.mark && !(inventory.get(k)?.mark > 0) && !hasHoly(k) && !userByName(k)?.bot && Math.random() < L.mark) {
    giveItem(k, 'mark');
    text += ' Something in the chest burned your hand: the Mark of the Beast! 🐾 You now look like a Wolf to anyone who investigates you.';
    finds.push({ type: 'mark' });
  }
  if (others.length) text += ` You were not alone: you saw ${others.join(' and ')} there.`;
  if (L.tiring && !free) {
    tired.add(k);
    text += ' You are exhausted and cannot explore tomorrow night.';
  }
  sendAbilityResult(k, { kind: 'explore', text, tone: 'neutral', explore: { loc, name: L.name, finds, others, tired: !!L.tiring && !free } });
  // Those who were already there see the newcomer arrive.
  for (const o of there) {
    addAbilityResult(o, { kind: 'explore', text: `While you were at the ${L.name}, you saw ${me} arrive.`, tone: 'neutral' });
    const ou = userByName(o);
    if (ou) io.to(ou.id).emit('notice', `👀 You saw ${me} arrive at the ${L.name}.`);
  }
  return null;
}
// Sunrise: every third day the merchant comes by.
function relicSunrise() {
  if (gameMode !== 'relics') return;
  if (dayNumber() % 3 === 0) merchantArrive();
}
// The Stalker keeps following the same player until he picks someone else (or one of them dies).
let stalking = new Map(); // stalker key -> followed key
function stalkNow(k) {
  if (roles.get(k) !== 'stalker' || isDeadKey(k)) return null;
  const pick = arrestedTonight === k ? null : nightActions.get(k);
  const t = pick?.kind === 'stalk' && pick.target ? key(pick.target) : stalking.get(k);
  return t && !isDeadKey(t) ? t : null;
}
// Looks evil to the Detective and the Private Investigator: the wolf team, and anyone the Demon is attached to.
// On Hard the Stalker looks like an ordinary villager to the Detective.
const looksEvil = (name) => ['sicko', 'psychopath'].includes(roles.get(key(name))) || (isWolfRole(roles.get(key(name))) && !(hardMode() && roles.get(key(name)) === 'stalker')) || (isMafiaRole(roles.get(key(name))) && roles.get(key(name)) !== 'godfather') || isPossessed(name);
// Did a (clear-headed) doctor protect this player tonight?
function isHealed(target) {
  // The Trials: a Ward, or a confession at dawn, saves the Witches' target.
  if (tg?.saved?.has(key(target))) return true;
  if (pawGuard.has(key(target))) return true; // a Monkey's Paw wish
  if (pawSteal.size) return false; // a wish pulled the Doctor's protection away from his own pick
  const poisoned = poisonedTonight();
  return [...nightActions].some(([k, a]) => a.kind === 'heal' && a.target && key(a.target) === key(target) && !poisoned.has(k));
}
// What happens at sunrise with tonight's picks.
// Where the Prostitute spends the night: her key -> the host's key (her own key = home).
function prostituteVisits() {
  const out = new Map();
  for (const [k, a] of nightActions) if (a.kind === 'visit' && a.target && !isDeadKey(k) && arrestedTonight !== k) out.set(k, key(a.target));
  return out;
}
function prostituteAway(name) {
  const host = prostituteVisits().get(key(name));
  return !!host && host !== key(name);
}
function prostituteGuestsAt(name) {
  return [...prostituteVisits()].filter(([k, host]) => host === key(name) && k !== key(name)).map(([k]) => k);
}
function nightOutcome() {
  const all = livingKillers();
  if (!all.length) return { victim: null, reason: 'nokiller' };
  // Relics: if one of the killers is out exploring, there is no kill tonight.
  if (gameMode === 'relics' && all.some((k) => explore.has(k))) return { victim: null, reason: 'exploring' };
  // An arrested wolf sits this night out; if every killer is arrested, nobody dies.
  const wolves = all.filter((k) => k !== arrestedTonight);
  if (!wolves.length) return { victim: null, reason: 'arrested' };
  const acts = wolves.map((k) => nightActions.get(k));
  // Everyone chose "nobody": an agreed night without a kill.
  if (acts.every((a) => a?.skip)) return { victim: null, reason: 'skipped' };
  if (acts.some((a) => a?.skip)) return { victim: null, reason: 'disagree' };
  const picks = acts.map((a) => a?.target || null);
  if (picks.some((t) => !t)) return { victim: null, reason: wolves.length > 1 ? 'disagree' : 'nopick', picks };
  if (new Set(picks.map(key)).size > 1) return { victim: null, reason: 'disagree', picks };
  const target = picks[0];
  if (!userByName(target) || killedNames.has(key(target))) return { victim: null, reason: 'nopick' };
  // The Prostitute: if she spends the night somewhere else she isn't home, so an attack on her finds nobody.
  const away = prostituteAway(target);
  if (away) return { victim: null, reason: 'away', target };
  if (isHealed(target)) return { victim: null, reason: 'saved', target };
  // Everyone staying the night at the victim's house dies with them.
  const guests = prostituteGuestsAt(target).filter((g) => !isHealed(userByName(g)?.name || g));
  return { victim: target, reason: 'killed', guests: guests.map((g) => userByName(g)?.name || g) };
}
const OUTCOME_TEXT = {
  killed: (o) => `${o.victim} will die` + (o.guests?.length ? `, and ${o.guests.join(' and ')} who stayed the night with them` : ''),
  away: (o) => `${o.target} was attacked, but she spent the night somewhere else`,
  saved: (o) => `${o.target} was attacked but ${dk() ? 'Thomas Wayne' : 'the Doctor'} saved them`,
  disagree: () => 'The wolves did not agree on one victim',
  nopick: () => 'The killer did not choose anyone',
  skipped: () => 'The killer chose not to kill anyone',
  arrested: () => 'The killer was arrested and could not kill',
  nokiller: () => 'There is no killer alive',
  exploring: () => 'One of the killers went exploring, so nobody is killed',
};
function killPlayer(name, day = dayNumber()) {
  const k = key(name);
  killedNames.add(k);
  deathAt.set(k, now());
  mutedNames.add(k);
  nightActions.delete(k);
  prophetDied(k, 'kill', day);
  setTimeout(sickoWinCheck, 2500);
}
// ---- The ending (Original, Relics and The Dark Knight): who has won? ----
// The village wins when no killer is left alive. The wolves (villains, Mafia) win when they are at least as many
// as everyone else and no rival killer is left. Anyone whose role can no longer kill for their team does not keep it going.
const ENDING_MODES = ['classic', 'relics', 'darkknight'];
const WIN_DELAY = 11000; // the last death gets its own animation and story first
let gameOver = null; // { id, at, winner, players } once a side has won, until the lobby comes back
let hadKillers = false; // the village can only win a game that had a killer in it
let wasOpen = false; // at some point no side had won yet. A small game can start with the sides already equal:
// then the wolves do not win at once, but only when they get there again, or when nobody else is left
let soloGame = false; // the moderator's solo test run never ends by itself
let winTimer = null;
function winningSide() {
  // a Prophet waiting to rise on the third day still counts
  const alive = [...roles].filter(([k]) => !isDeadKey(k) || prophetRise.has(k)).map(([, r]) => r);
  const wolves = alive.filter(isWolfRole);
  const mafia = alive.filter(isMafiaRole);
  const loners = alive.filter((r) => r === 'sicko' || r === 'psychopath').length;
  const wolfKillers = wolves.filter((r) => ACTION_FOR_ROLE[r] === 'kill').length;
  const mafiaKillers = mafia.filter((r) => ACTION_FOR_ROLE[r] === 'hit').length;
  if (!wolfKillers && !mafiaKillers && !loners) return 'village';
  if (wolfKillers && !mafiaKillers && !loners && wolves.length * 2 >= alive.length) return 'wolves';
  if (mafiaKillers && !wolfKillers && !loners && mafia.length * 2 >= alive.length) return 'mafia';
  return null;
}
function noteSides() {
  const side = winningSide();
  if (side !== 'village') hadKillers = true;
  if (!side) wasOpen = true;
  return side;
}
function resetWin() {
  clearTimeout(winTimer);
  winTimer = null;
  gameOver = null;
  hadKillers = false;
  wasOpen = false;
  soloGame = false;
}
function scheduleWinCheck() {
  if (gameState !== 'running' || gameOver || soloGame || !ENDING_MODES.includes(gameMode)) return;
  clearTimeout(winTimer);
  winTimer = setTimeout(() => {
    winTimer = null;
    if (gameState !== 'running' || gameOver || soloGame) return;
    if (phase === 'night' && pendingReveals.length) return; // those deaths are still secret: sunrise checks again
    const side = noteSides();
    if (!side) return;
    const others = [...roles].some(([k, r]) => (!isDeadKey(k) || prophetRise.has(k)) && sideOf(r) !== side);
    if (side === 'village' ? hadKillers : wasOpen || !others) endWith(side);
  }, WIN_DELAY);
}
const sideOf = (r) => (isWolfRole(r) ? 'wolves' : isMafiaRole(r) ? 'mafia' : r === 'sicko' || r === 'psychopath' ? 'solo' : 'village');
function endingFor(winner) {
  return {
    id: crypto.randomUUID(), at: Date.now(), winner,
    players: [...roles].map(([k, r]) => ({ name: userByName(k)?.name || k, role: displayRole(k) || r, side: sideOf(r), dead: isDeadKey(k) })),
  };
}
function endWith(winner) {
  clearAutoPhase();
  gameOver = endingFor(winner);
  const who = { village: dk() ? '🦇 The last killer is gone. Gotham wins!' : '🏡 The last killer is gone. The village wins!', wolves: dk() ? '🃏 Nobody can stop them now. The villains win!' : '🐺 Nobody can stop them now. The wolves win!', mafia: '🎩 Nobody can stop them now. The Mafia wins!' }[winner];
  if (who) systemLobby(who);
  broadcastState();
}
// Outside his own mode the Sicko is on his own team: he wins when he is the last one standing.
let sickoWon = false;
function sickoWinCheck() {
  if (sickoWon || sickoGame() || gameState !== 'running') return;
  const alive = [...roles.keys()].filter((k) => !isDeadKey(k) && userByName(k));
  if (alive.length !== 1 || !['sicko', 'psychopath'].includes(roles.get(alive[0])) || prophetRise.size) return;
  sickoWon = true;
  const who = roles.get(alive[0]) === 'sicko' ? 'Sicko' : 'Psychopath';
  systemLobby(`${who === 'Sicko' ? '🌀' : '🔪'} Everyone else is dead. ${userByName(alive[0]).name} was the ${who}, and the ${who} wins!`);
  if (!soloGame && !gameOver && ENDING_MODES.includes(gameMode)) endWith('solo');
}
// The Prophet's second life: he will rise on the third day. cause: 'trial' | 'kill'.
function prophetDied(k, cause, day) {
  if (!['prophet', 'dajjal'].includes(roles.get(k)) || prophetUsed.has(k) || gameState !== 'running') return;
  if (hardMode() && cause !== 'trial') return;
  prophetUsed.add(k);
  prophetRise.set(k, day + 3);
  if (moderatorId) io.to(moderatorId).emit('notice', `🪨 ${userByName(k)?.name || k} is the ${roles.get(k) === 'dajjal' ? 'Dajjal (he will pass for the Prophet)' : 'Prophet'} and will rise again on day ${day + 3}.`);
}
// At sunrise: a Prophet whose third day has come is alive again.
function raiseProphets() {
  const today = dayNumber();
  for (const [k, d] of [...prophetRise]) {
    if (d > today) continue;
    prophetRise.delete(k);
    if (!roles.has(k)) continue;
    killedNames.delete(k);
    mutedNames.delete(k);
    deathAt.delete(k);
    const name = userByName(k)?.name || k;
    // The Dajjal rises with the very same words as the Prophet: everyone is told he is the Prophet.
    systemLobby(`🪨 On the third day after their death, ${name} has risen from the dead! ${name} is the Prophet, and walks among the living again.`);
    io.emit('prophet:risen', { name });
    sendAbilityResult(k, { kind: 'rise', text: roles.get(k) === 'dajjal' ? 'On the third day after your death you rose from the dead, and everyone was told you are the Prophet. Play along. This was your second life: if you die again, it is for good.' : 'On the third day after your death you rose from the dead. This was your second life: if you die again, it is for good.', tone: 'good' });
  }
}

// ---- Ability results ----
let nextAbilityId = 1;
function addAbilityResult(k, entry) {
  const e = { id: nextAbilityId++, night: entry.night ?? nightNumber, ts: now(), ...entry };
  if (!abilityLog.has(k)) abilityLog.set(k, []);
  abilityLog.get(k).push(e);
  return e;
}
function sendAbilityResult(k, entry) {
  const e = addAbilityResult(k, entry);
  if (e.publicClue) addClue('interrogate', e.publicClue.about, e.publicClue.text);
  const u = userByName(k);
  if (u) io.to(u.id).emit('ability:result', e);
  // An automatic detective result is also a private clue, like a moderator answer.
  if (e.clue) {
    if (!privateClues.has(k)) privateClues.set(k, []);
    privateClues.get(k).push(e.clue);
  }
}
// What each ability player learns at sunrise. Worked out before anyone dies.
let lastArrest = null; // yesterday's arrest, for the Officer's morning result
function abilityResults(outcome, vig = []) {
  const out = [];
  const single = dk() || wolfCount() === 1;
  const poisoned = poisonedTonight();
  // Everyone attacked tonight who survived because the Doctor protected them.
  const saved = new Set([...(outcome.reason === 'saved' ? [key(outcome.target)] : []), ...(lastHit.reason === 'saved' ? [key(lastHit.target)] : []), ...vig.filter((v) => v.saved).map((v) => key(v.target))]);
  for (const [k, own] of roles) {
    const r = actRole(k); // a forbidden grimoire may have lent them another ability for this night
    if (!['stalker', 'demon', 'prostitute', 'werewolf', 'joker', 'dkjoker', 'ivy', 'doctor', 'detective', 'vigilante', 'batman', 'officer', 'mafioso', 'godfather', 'mossad', 'sicko', 'psychopath'].includes(r) || killedNames.has(k) || mutedNames.has(k)) continue;
    const pick = nightActions.get(k)?.target || null;
    if (r === 'officer') {
      if (lastArrest && lastArrest.by === k) out.push([k, { kind: 'arrest', text: `You arrested ${lastArrest.target}. They could not use an ability last night.`, tone: 'neutral', target: lastArrest.target }]);
    } else if (arrestedTonight === k) {
      out.push([k, { kind: 'arrested', text: 'You were arrested, so you could not use your ability last night.', tone: 'bad' }]);
    } else if (r === 'batman') {
      out.push([k, batmanClue(k)]);
      // Interrogate: a villain is exposed to everyone; an innocent costs Batman the ability.
      const q = nightActions.get(k);
      if (q?.kind === 'interrogate' && q.target) {
        if (looksEvil(q.target)) {
          out.push([k, { kind: 'interrogate', text: `You interrogated ${q.target}: they are a villain! Everyone can now see it in the clues.`, tone: 'bad', target: q.target, publicClue: { about: q.target, text: `${q.target} is a villain.` } }]);
        } else {
          familyFlags.interrogateLost = true;
          out.push([k, { kind: 'interrogate', text: `You interrogated ${q.target}: they are innocent. You can no longer interrogate.`, tone: 'good', target: q.target }]);
        }
      }
    } else if (r === 'vigilante' || r === 'psychopath' || (r === 'sicko' && sickoGame())) {
      const mine = vig.find((v) => v.actor === k);
      if (nightActions.get(k)?.skip) out.push([k, { kind: 'vigil', text: 'You chose not to kill anyone last night.', tone: 'neutral' }]);
      else if (!mine) out.push([k, { kind: 'vigil', text: 'You did not choose anyone last night.', tone: 'neutral' }]);
      else if (mine.saved) out.push([k, { kind: 'vigil', text: `You ${r !== 'vigilante' ? 'went for' : 'shot at'} ${mine.target}, but they survived. Someone protected them.`, tone: 'neutral', target: mine.target }]);
      else out.push([k, { kind: 'vigil', text: `You killed ${mine.target}.`, tone: 'bad', target: mine.target }]);
    } else if (r === 'stalker') {
      // Where the player he follows went tonight: who they went to, or that they stayed home. Never their role.
      const t = stalkNow(k);
      const tName = t ? userByName(t)?.name || t : null;
      const a = t ? nightActions.get(t) : null;
      let text;
      if (!tName) text = 'You did not follow anyone last night.';
      else if (explore.has(t)) text = `You followed ${tName}. Last night they went to the ${RELIC_LOCS[explore.get(t)].name}.`;
      else if (arrestedTonight === t) text = `You followed ${tName}. They were under arrest and stayed home.`;
      else if (!a || a.skip || !a.target || key(a.target) === t) text = `You followed ${tName}. They stayed home last night.`;
      else text = `You followed ${tName}. Last night they went to ${a.target}.`;
      out.push([k, { kind: 'stalk', text, tone: 'neutral', target: tName }]);
    } else if (r === 'demon') {
      const held = possessedNow().get(k);
      const heldName = held ? userByName(held)?.name || held : null;
      if (pick && hasHoly(key(pick))) out.push([k, { kind: 'possess', text: `You tried to possess ${pick}, but something holy protects them. You could not get in.`, tone: 'neutral', target: pick }]);
      else if (pick && hasCross(key(pick))) out.push([k, { kind: 'possess', text: `You tried to possess ${pick}, but their cross burned you. You are shunned: you cannot possess anyone tonight or tomorrow night.`, tone: 'neutral', target: pick }]);
      else if (pick && heldName) out.push([k, { kind: 'possess', text: `You possessed ${heldName}. As long as you hold them, they look evil to anyone who investigates them.`, tone: 'bad', target: heldName }]);
      else if (heldName) out.push([k, { kind: 'possess', text: `You are still attached to ${heldName}. They look evil to anyone who investigates them.`, tone: 'bad', target: heldName }]);
      else out.push([k, { kind: 'possess', text: 'You are not attached to anyone.', tone: 'neutral' }]);
    } else if (r === 'mafioso' || r === 'godfather') {
      const h = lastHit;
      let text, tone;
      if (h.reason === 'killed') [text, tone] = [`The Mafia killed ${h.victim}.`, 'bad'];
      else if (h.reason === 'away') [text, tone] = [`The Mafia went to ${h.target}'s house, but nobody was home.`, 'neutral'];
      else if (h.reason === 'saved') [text, tone] = [`The Mafia attacked ${h.target}, but they survived. Someone protected them.`, 'neutral'];
      else if (h.reason === 'disagree') [text, tone] = ['The Mafia did not agree on one victim, so nobody was killed.', 'neutral'];
      else if (h.reason === 'skipped') [text, tone] = ['The Mafia chose not to kill anyone last night.', 'neutral'];
      else if (h.reason === 'dead') [text, tone] = [`${h.target} is dead. The wolves went for the same victim as the Mafia last night.`, 'bad'];
      else [text, tone] = ['Nobody was chosen, so the Mafia killed nobody.', 'neutral'];
      out.push([k, { kind: 'hit', text, tone, target: h.victim || h.target || pick }]);
    } else if (r === 'ivy') {
      if (!pick) out.push([k, { kind: 'poison', text: 'You did not poison anyone last night.', tone: 'neutral' }]);
      else out.push([k, { kind: 'poison', text: `You poisoned ${pick}. If they have an ability, it was confused last night.`, tone: 'bad', target: pick }]);
    } else if (isWolfRole(r)) {
      let text, tone;
      if (outcome.reason === 'killed') [text, tone] = [`You killed ${outcome.victim}.`, 'bad'];
      else if (outcome.reason === 'away') [text, tone] = [`You broke into ${outcome.target}'s house, but nobody was home.`, 'neutral'];
      else if (outcome.reason === 'saved') [text, tone] = [`You attacked ${outcome.target}, but they survived. Someone protected them.`, 'neutral'];
      else if (outcome.reason === 'exploring') [text, tone] = [explore.has(k) ? 'You went exploring, so nobody was killed last night.' : 'One of the pack went exploring, so nobody was killed last night.', 'neutral'];
      else if (outcome.reason === 'disagree') [text, tone] = ['The pack did not agree on one victim, so nobody was killed.', 'neutral'];
      else if (outcome.reason === 'skipped') [text, tone] = [single ? 'You chose not to kill anyone last night.' : 'The pack chose not to kill anyone last night.', 'neutral'];
      else [text, tone] = [single ? 'You did not choose anyone, so nobody was killed.' : 'Nobody was chosen, so nobody was killed.', 'neutral'];
      out.push([k, { kind: 'kill', text, tone, target: outcome.victim || outcome.target || pick }]);
    } else if (r === 'prostitute') {
      const host = pick;
      if (!host || key(host) === k) {
        if (arrestedTonight === k) continue;
        out.push([k, { kind: 'visit', text: 'You spent the night at home.', tone: 'neutral' }]);
      } else if (outcome.reason === 'away' && key(outcome.target) === k) {
        out.push([k, { kind: 'visit', text: `The wolves came for you last night, but you were at ${host}'s place. You survived!`, tone: 'good', target: host }]);
      } else out.push([k, { kind: 'visit', text: `You spent the night with ${host}. It was a quiet night.`, tone: 'neutral', target: host }]);
    } else if (r === 'doctor') {
      if (poisoned.has(k)) out.push([k, { kind: 'heal', text: 'You were poisoned last night and too dizzy to protect anyone.', tone: 'bad', target: pick }]);
      else if (!pick) out.push([k, { kind: 'heal', text: 'You did not protect anyone last night.', tone: 'neutral' }]);
      else if (saved.has(key(pick))) out.push([k, { kind: 'heal', text: `You protected ${pick}. They were attacked, and you saved them!`, tone: 'good', target: pick }]);
      else out.push([k, { kind: 'heal', text: `You protected ${pick}. It was a quiet night for them.`, tone: 'neutral', target: pick }]);
    } else if (r === 'detective' || r === 'mossad') {
      if (!pick) out.push([k, { kind: 'investigate', text: 'You did not investigate anyone last night.', tone: 'neutral' }]);
      else if (dk()) {
        // The Batman learns the player's role. Clayface shows as his disguise; a poisoned Batman gets wrong intel.
        let shown = roles.get(key(pick)) || 'civilian';
        if (shown === 'clayface') shown = disguises.get(key(pick)) || 'civilian';
        if (poisoned.has(k)) {
          const wrong = DK_ROLES.filter((x) => x !== shown && x !== 'detective' && x !== roles.get(key(pick)));
          shown = wrong[Math.floor(Math.random() * wrong.length)];
        }
        const bad = DK_VILLAINS.includes(shown);
        const label = DK_LABEL[shown];
        const text = `${pick} is ${label}.`;
        const clue = { id: nextClueId++, kind: 'check', about: pick, result: bad ? 'wolf' : 'civilian', label, text, ts: now(), private: true };
        out.push([k, { kind: 'investigate', text, tone: bad ? 'bad' : 'good', target: pick, clue }]);
      } else if (r === 'mossad') {
        // Mossad learns the player's actual role (spells and possession do not fool him).
        const shown = displayRole(pick) || 'civilian';
        const label = ai.ROLE_LABEL[shown] || shown;
        const bad = isWolfRole(roles.get(key(pick)));
        const text = `${pick} is ${/^the /i.test(label) ? label : (/^[aeiou]/i.test(label) ? 'an ' : 'a ') + label}.`;
        const clue = { id: nextClueId++, kind: 'check', about: pick, result: bad ? 'wolf' : 'civilian', label, text, ts: now(), private: true };
        out.push([k, { kind: 'investigate', text, tone: bad ? 'bad' : 'good', target: pick, clue }]);
      } else if (detectiveMode === 'manual') out.push([k, { kind: 'investigate', text: `You investigated ${pick}. The moderator will tell you what they found.`, tone: 'neutral', target: pick, pending: true }]);
      else {
        const tr = displayRole(pick);
        // Relics: a Grimoire's spell decides this one investigation, then it is spent.
        let spell = gameMode === 'relics' ? grimoire.get(key(pick)) : null;
        if (spell) grimoire.delete(key(pick));
        if (spell && hasHoly(key(pick))) spell = null; // the spell falls off someone who carries a holy book
        const marked = hasMark(key(pick)); // the Mark of the Beast: always a Wolf to a Detective, whatever else is true
        const bad = marked || (spell ? spell === 'bad' : looksEvil(pick));
        // Anyone evil reads like the killers in this game: "the Killer" with a lone killer, else "a Wolf".
        const mob = bad && !spell && !marked && isMafiaRole(roles.get(key(pick))) && !isPossessed(pick);
        const label = mob ? 'Mafia' : marked ? 'Wolf' : bad && sickoGame() ? 'the Sicko' : bad ? (tr === 'serialkiller' || (!isWolfRole(roles.get(key(pick))) || tr === 'demon') && wolfCount() === 1 ? 'Killer' : 'Wolf') : 'Civilian';
        const text = mob ? `${pick} is in the Mafia.` : `${pick} is ${label === 'Killer' ? 'the Killer' : /^the /.test(label) ? label : 'a ' + label}.`;
        const clue = { id: nextClueId++, kind: 'check', about: pick, result: bad ? 'wolf' : 'civilian', label, text, ts: now(), private: true };
        out.push([k, { kind: 'investigate', text, tone: bad ? 'bad' : 'good', target: pick, clue }]);
      }
    }
  }
  return out;
}

// ---- Deaths, calling cards and manifestos ----
function addClue(kind, about, text) {
  const clue = { id: nextClueId++, kind, about, text, ts: now() };
  clues.push(clue);
  const m = msg(null, text, { clue });
  push(lobby, m);
  io.emit('lobby:message', m);
  io.emit('clue:reveal', clue);
}
// Announce a death and reveal any notes. card = the killer's calling card text, if any.
// Pick a random funny death line, avoiding the last few used.
let recentDeathLines = [];
function deathLine(victim) {
  // Each game mode has its own stories.
  const lines = dk() ? DEATH_LINES.darkknight : DEATH_LINES.classic;
  const fresh = lines.map((_, i) => i).filter((i) => !recentDeathLines.includes(i));
  const i = fresh[Math.floor(Math.random() * fresh.length)];
  recentDeathLines = [...recentDeathLines, i].slice(-10);
  return lines[i].replace(/\{name\}/g, victim);
}
let recentPairLines = [];
function pairLine(host, guest) {
  const lines = DEATH_LINES.pair;
  const fresh = lines.map((_, i) => i).filter((i) => !recentPairLines.includes(i));
  const i = fresh[Math.floor(Math.random() * fresh.length)];
  recentPairLines = [...recentPairLines, i].slice(-6);
  return lines[i].replace(/\{name\}/g, host).replace(/\{guest\}/g, guest);
}
function revealDeath({ victim, card, announce = true, together }) {
  // The death story is shown in the morning pop-up; the chat only gets a short line.
  if (announce) systemLobby(toArkham(victim) ? `🏚️ ${victim} was sent to Arkham Asylum.` : together ? `☠️ ${victim} and ${together} were found dead together.` : `☠️ ${victim} was found dead.`);
  if (easyMode() && roles.has(key(victim)) && !coveredDead.has(key(victim)) && !hiddenDead(key(victim))) systemLobby(`🪦 ${victim} was: ${deadRoleLabel(victim)}.`);
  if (card) addClue('card', victim, card);
  // The Crooked Cop's forgery replaces the victim's real manifesto.
  const fake = forged && forged.target === key(victim) && forged.text ? forged.text : null;
  if (forged && forged.target === key(victim)) forged.used = true;
  const manifesto = fake || manifestos.get(key(victim));
  if (manifesto) addClue('manifesto', victim, manifesto);
  checkFamily();
  checkLovers();
  checkPawBond();
  scheduleWinCheck();
}
// Cupid connects two players.
function cupidLink(cupidName, aName, bName) {
  const k = key(cupidName);
  if (!cupidCanLink(k)) return lovers ? 'You already connected two players.' : 'You can only connect players on the first day or night.';
  const pool = mayorCandidates();
  const a = pool.find((n) => key(n) === key(aName || ''));
  const b = pool.find((n) => key(n) === key(bName || ''));
  if (!a || !b || key(a) === key(b)) return 'Pick two different living players.';
  lovers = { a: key(a), b: key(b), by: k };
  sendAbilityResult(k, { kind: 'love', text: `You connected ${a} and ${b}. If one of them dies, the other dies of a broken heart.`, tone: 'neutral' });
  for (const [me, other] of [[a, b], [b, a]]) sendAbilityResult(key(me), { kind: 'love', text: `Cupid's arrow hit you: you are in love with ${other}. If one of you dies, the other dies of a broken heart.`, tone: 'good', target: other });
  if (moderatorId) io.to(moderatorId).emit('notice', `🏹 Cupid connected ${a} and ${b}.`);
  return null;
}
// A lover died: the other one dies of a broken heart (once).
function checkLovers() {
  if (!lovers || lovers.broken || gameState !== 'running') return;
  const { a, b } = lovers;
  const dead = isDeadKey(a) ? a : isDeadKey(b) ? b : null;
  if (!dead) return;
  const other = dead === a ? b : a;
  lovers.broken = true;
  if (isDeadKey(other)) return;
  killPlayer(userByName(other)?.name || other);
  const name = userByName(other)?.name || other;
  const lost = userByName(dead)?.name || dead;
  systemLobby(hardMode() ? `☠️ ${name} has died.` : `💔 ${name} could not live without ${lost}, and died of a broken heart.`);
  io.emit('death:shown', { victim: name, heartbreak: hardMode() ? null : lost });
  revealDeath({ victim: name, card: null, announce: false });
}

// ---- The family: Mother, Father and Son ----
// Remember who the family members are (their role changes later).
let family = {};
let familyFlags = {};
function familyFor(name, id) {
  if (id === moderatorId || gameState !== 'running') return null;
  const mine = Object.entries(family).find(([, k]) => k === key(name));
  if (!mine) return null;
  return Object.entries(family)
    .filter(([, k]) => k !== key(name))
    .map(([orig, k]) => ({ name: userByName(k)?.name || k, role: hardMode() ? orig : displayRole(k) || orig }));
}
function syncFamily() {
  for (const [k, r] of roles) if (FAMILY.includes(r)) family[r] = k;
}
const isDeadKey = (k) => killedNames.has(k) || mutedNames.has(k);
function checkFamily() {
  syncFamily();
  const { mother, father, son } = family;
  // The Son dies: the Mother turns Joker (joins the wolves), the Father turns Vigilante.
  if (son && isDeadKey(son) && !familyFlags.sonDown) {
    familyFlags.sonDown = true;
    const before = displayRoleMap();
    if (mother && !isDeadKey(mother) && roles.get(mother) === 'mother') roles.set(mother, 'joker');
    if (father && !isDeadKey(father) && roles.get(father) === 'father') roles.set(father, 'vigilante');
    announceRoleChanges(before);
    if (moderatorId) io.to(moderatorId).emit('notice', `🃏 The Son died: the Mother is now the ${famName('joker')} and the Father is the Vigilante.`);
    if (!hardMode()) systemLobby(`🃏 The Son is dead. Grief changes his parents: the Mother has become the ${famName('joker')}, and the Father has become the Vigilante.`);
  }
  // Both parents die: the Son becomes Batman.
  if (mother && father && son && isDeadKey(mother) && isDeadKey(father) && !isDeadKey(son) && !familyFlags.batman && roles.get(son) === 'son') {
    familyFlags.batman = true;
    const before = displayRoleMap();
    roles.set(son, 'batman');
    if (moderatorId) io.to(moderatorId).emit('notice', `${display.batman ? '🦇' : '🕵️'} Both parents died: the Son is now the ${famName('batman')}.`.replace('the Batman', 'Batman'));
    if (!hardMode()) systemLobby(display.batman ? '🦇 Both parents are gone. Their Son has become Batman, and he is watching the village.' : '🕵️ Both parents are gone. Their Son has become the Private Investigator, and he wants justice.');
    // The Batman reveal video: everyone on Normal, only Batman and the moderator on Hard.
    // Other players never learn who he is, only that Batman exists.
    const b = userByName(son);
    for (const [sid, sock] of io.sockets.sockets) {
      if (!users.has(sid)) continue;
      const id = seatId(sid);
      if (b && id === b.id) sock.emit('batman:rise', { you: true });
      else if (id === moderatorId) sock.emit('batman:rise', { name: b?.name || son, secret: hardMode() });
      else if (!hardMode()) sock.emit('batman:rise', {});
    }
    // Then Batman's role card (after the video).
    announceRoleChanges(before);
  }
}
// Batman's clue each morning: someone who used an ability, or someone an ability was used on.
// Never about the same player twice.
let batmanSeen = new Set();
const PAST = { possess: 'possessed', visit: 'visited', poison: 'poisoned', kill: 'attacked', vigil: 'attacked', heal: 'protected', investigate: 'investigated', interrogate: 'interrogated' };
function batmanClue(self) {
  const options = [];
  for (const [actor, a] of nightActions) {
    if (!a.target || a.skip || actor === self) continue; // nothing he already knows
    const actorName = userByName(actor)?.name || actor;
    options.push({ about: key(actorName), text: `${actorName} used an ability tonight.` });
    options.push({ about: key(a.target), text: `${a.target} was ${PAST[a.kind]} tonight.` });
  }
  const fresh = options.filter((o) => !batmanSeen.has(o.about) && o.about !== self);
  if (!fresh.length) return { kind: 'clue', text: 'The night was quiet. You learned nothing new.', tone: 'neutral' };
  const pick = fresh[Math.floor(Math.random() * fresh.length)];
  batmanSeen.add(pick.about);
  return { kind: 'clue', text: pick.text, tone: 'neutral' };
}
// The Vigilante's shot at sunrise: kills unless the Doctor protected the target.
function vigilanteOutcome() {
  const out = [];
  for (const [k, a] of nightActions) {
    if (a.kind !== 'vigil' || !a.target || isDeadKey(k)) continue;
    if (!userByName(a.target) || killedNames.has(key(a.target))) continue;
    out.push({ actor: k, target: a.target, saved: isHealed(a.target) });
  }
  return out;
}
// ---- The Mafia's night ----
// The Mafioso and the Godfather choose one victim. The Godfather's choice is final; without him
// (or if he has not chosen) the others have to agree.
function mafiaKillers() {
  return [...roles.entries()].filter(([k, r]) => (r === 'mafioso' || r === 'godfather') && !killedNames.has(k) && !mutedNames.has(k)).map(([k]) => k);
}
function mafiaOutcome() {
  if (!mafiaOn()) return { victim: null, reason: 'off' };
  const act = mafiaKillers().filter((k) => k !== arrestedTonight && !explore.has(k));
  if (!act.length) return { victim: null, reason: 'nokiller' };
  const boss = act.find((k) => roles.get(k) === 'godfather');
  const bossAct = boss ? nightActions.get(boss) : null;
  let target = null;
  if (bossAct?.skip) return { victim: null, reason: 'skipped' };
  if (bossAct?.target) target = bossAct.target;
  else {
    const acts = act.filter((k) => k !== boss).map((k) => nightActions.get(k));
    if (!acts.length) return { victim: null, reason: 'nopick' };
    if (acts.every((a) => a?.skip)) return { victim: null, reason: 'skipped' };
    if (acts.some((a) => a?.skip)) return { victim: null, reason: 'disagree' };
    const picks = acts.map((a) => a?.target || null);
    if (picks.some((x) => !x)) return { victim: null, reason: acts.length > 1 ? 'disagree' : 'nopick' };
    if (new Set(picks.map(key)).size > 1) return { victim: null, reason: 'disagree' };
    target = picks[0];
  }
  if (!userByName(target) || killedNames.has(key(target))) return { victim: null, reason: 'nopick' };
  if (prostituteAway(target)) return { victim: null, reason: 'away', target };
  if (isHealed(target)) return { victim: null, reason: 'saved', target };
  return { victim: target, reason: 'killed' };
}
let lastHit = { victim: null, reason: 'off' }; // how the Mafia's last night went
// The Banker (internal name: bagman): collects from up to three players each night. 10 coins each, 100 from anyone holding over 1000.
let bagPicks = new Map(); // bagman key -> [player keys] for tonight
function bagOptions(k) {
  return [...users.values()].filter((u) => u.id !== moderatorId && roles.has(key(u.name)) && key(u.name) !== k && !isDeadKey(key(u.name)) && !isMafiaRole(roles.get(key(u.name)))).map((u) => u.name);
}
function bagChoose(k, names) {
  if (!mafiaOn() || roles.get(k) !== 'bagman' || gameState !== 'running') return 'You cannot do that.';
  if (phase !== 'night') return 'You can only collect at night.';
  if (isDeadKey(k)) return 'The dead collect nothing.';
  if (arrestedTonight === k) return 'You were arrested, so you cannot collect tonight.';
  if (explore.has(k)) return 'You went exploring tonight, so you cannot collect.';
  const ok = new Set(bagOptions(k).map(key));
  const picks = [...new Set((Array.isArray(names) ? names : []).map((n) => key(String(n))))].filter((n) => ok.has(n));
  if (picks.length > 3) return 'You can collect from three players at most.';
  bagPicks.set(k, picks);
  return null;
}
function bagSettle() {
  const out = [];
  for (const [k, picks] of bagPicks) {
    if (roles.get(k) !== 'bagman' || isDeadKey(k) || arrestedTonight === k || explore.has(k) || !picks.length) continue;
    const parts = [];
    let total = 0;
    for (const t of picks) {
      const have = coins.get(t) || 0;
      const take = Math.min(have, have > 1000 ? 100 : 10);
      if (take) {
        coins.set(t, have - take);
        total += take;
      }
      parts.push(`${take || 'nothing'} from ${userByName(t)?.name || t}`);
    }
    coins.set(k, (coins.get(k) || 0) + total);
    out.push([k, { kind: 'bag', text: `💰 You collected ${total} coin${total === 1 ? '' : 's'} last night: ${parts.join(', ')}.`, tone: total ? 'good' : 'neutral' }]);
  }
  bagPicks = new Map();
  return out;
}
// Mossad, on Easy: cover up a Mafia kill so the victim's role is not shown. Three times per game.
let coverUsed = new Map(); // mossad key -> cover-ups used
let coverArmed = new Set(); // mossad keys covering tonight's kill
let coveredDead = new Set(); // victims whose role stays hidden
const coverLeft = (k) => Math.max(0, 3 - (coverUsed.get(k) || 0));
function coverSet(k, on) {
  if (!mafiaOn() || roles.get(k) !== 'mossad' || gameState !== 'running') return 'You cannot do that.';
  if (!easyMode()) return 'Cover-ups are only used on Easy difficulty.';
  if (phase !== 'night') return 'You can only cover up a kill at night.';
  if (isDeadKey(k)) return 'The dead cover up nothing.';
  if (on && !coverLeft(k)) return 'You have no cover-ups left.';
  if (on) coverArmed.add(k);
  else coverArmed.delete(k);
  return null;
}
function mafiaReset() {
  lastHit = { victim: null, reason: 'off' };
  bagPicks = new Map();
  coverUsed = new Map();
  coverArmed = new Set();
  coveredDead = new Set();
}
// ---- The Psychopath's blackmail ----
// Like a calling card, but for one living player: it lands in their private clues straight away,
// unsigned, for them to keep as evidence. One per day and one per night.
let blackmailSent = new Map(); // psychopath key -> 'night:3' / 'day:3' of the last one
const blackmailSlot = () => `${phase}:${nightNumber}`;
function blackmailView(k) {
  if (roles.get(k) !== 'psychopath' || gameState !== 'running' || isDeadKey(k)) return null;
  return { used: blackmailSent.get(k) === blackmailSlot(), max: CARD_MAX, targets: [...users.values()].filter((x) => x.id !== moderatorId && roles.has(key(x.name)) && key(x.name) !== k && !isDeadKey(key(x.name))).map((x) => x.name) };
}
function blackmailSend(k, to, text) {
  const v = blackmailView(k);
  if (!v) return 'You cannot send blackmail right now.';
  if (v.used) return `You already sent a blackmail this ${phase}. You can send another ${phase === 'night' ? 'in the morning' : 'tonight'}.`;
  const t = userByName(String(to || ''));
  if (!t || !v.targets.includes(t.name)) return 'Pick a living player.';
  const body = typeof text === 'string' ? text.trim().slice(0, CARD_MAX) : '';
  if (!body) return 'Write something first.';
  blackmailSent.set(k, blackmailSlot());
  const clue = { id: nextClueId++, kind: 'blackmail', about: t.name, text: body, ts: now(), private: true };
  sendAbilityResult(key(t.name), { kind: 'blackmail', text: `✉️ Blackmail: "${body}"`, tone: 'bad', clue });
  const pu = userByName(k);
  if (pu) io.to(pu.id).emit('notice', `✉️ Your blackmail was delivered to ${t.name}.`);
  if (moderatorId) io.to(moderatorId).emit('notice', `✉️ The Psychopath sent blackmail to ${t.name}: "${body}"`);
  return null;
}
// ---- The Sicko's tasks (every mode but his own) ----
// He does not kill with his own hands. Each night he picks one player and writes them a task. They get it
// in the morning and have the day to do it. The Sicko then judges: failed means they die at the end of the
// next night (a Doctor can still save them); done, or no verdict, means they live.
let sickoPick = new Map(); // sicko key -> { to, text }: tonight's choice, can be changed until morning
let sickoOpen = new Map(); // sicko key -> { to, text, verdict }: the task handed out this morning
function sickoTaskView(k) {
  if (roles.get(k) !== 'sicko' || sickoGame() || gameState !== 'running' || isDeadKey(k)) return null;
  const open = sickoOpen.get(k);
  return {
    night: phase === 'night' && arrestedTonight !== k,
    max: CARD_MAX,
    targets: [...users.values()].filter((x) => x.id !== moderatorId && roles.has(key(x.name)) && key(x.name) !== k && !isDeadKey(key(x.name))).map((x) => x.name),
    pick: sickoPick.get(k) || null,
    open: open && !isDeadKey(key(open.to)) ? open : null,
  };
}
function sickoTaskGive(k, to, text) {
  const v = sickoTaskView(k);
  if (!v) return 'You cannot give a task right now.';
  if (phase !== 'night') return 'You hand out tasks at night.';
  if (!v.night) return 'You were arrested today, so you cannot give a task tonight.';
  const t = userByName(String(to || ''));
  if (!t || !v.targets.includes(t.name)) return 'Pick a living player.';
  const body = typeof text === 'string' ? text.trim().slice(0, CARD_MAX) : '';
  if (!body) return 'Write the task first.';
  sickoPick.set(k, { to: t.name, text: body });
  const su = userByName(k);
  if (su) io.to(su.id).emit('notice', `🌀 ${t.name} gets your task in the morning. You can change it until then.`);
  return null;
}
function sickoTaskJudge(k, verdict) {
  const v = sickoTaskView(k);
  if (!v?.open || !['pass', 'fail', null].includes(verdict)) return 'There is no task to judge.';
  sickoOpen.get(k).verdict = verdict;
  return null;
}
// Morning: yesterday's task is settled, tonight's is handed out. Returns the names that die.
function sickoTasksAtDawn() {
  const dead = [];
  for (const [k, o] of sickoOpen) {
    sickoOpen.delete(k);
    const su = userByName(k);
    if (isDeadKey(k) || roles.get(k) !== 'sicko' || !userByName(o.to) || killedNames.has(key(o.to))) continue;
    if (o.verdict !== 'fail') {
      if (moderatorId) io.to(moderatorId).emit('notice', `🌀 The Sicko let ${o.to} live (${o.verdict === 'pass' ? 'task done' : 'no verdict'}).`);
      continue;
    }
    if (isHealed(o.to)) {
      if (su) io.to(su.id).emit('notice', `🌀 ${o.to} failed your task, but someone protected them tonight.`);
      if (moderatorId) io.to(moderatorId).emit('notice', `🌀 The Sicko wanted ${o.to} dead for failing a task, but they were protected.`);
      continue;
    }
    dead.push(o.to);
    if (moderatorId) io.to(moderatorId).emit('notice', `🌀 ${o.to} failed the Sicko's task and died.`);
  }
  for (const [k, p] of sickoPick) {
    sickoPick.delete(k);
    if (isDeadKey(k) || roles.get(k) !== 'sicko' || arrestedTonight === k) continue;
    const t = userByName(p.to);
    if (!t || killedNames.has(key(t.name)) || dead.some((d) => key(d) === key(t.name))) continue;
    sickoOpen.set(k, { to: t.name, text: p.text, verdict: null });
    const clue = { id: nextClueId++, kind: 'task', about: t.name, text: p.text, ts: now(), private: true };
    sendAbilityResult(key(t.name), { kind: 'task', text: `🌀 The Sicko gave you a task: "${p.text}"`, tone: 'bad', clue });
    const su = userByName(k);
    if (su) io.to(su.id).emit('notice', `🌀 ${t.name} got your task. Watch them today, then decide if they did it.`);
    if (moderatorId) io.to(moderatorId).emit('notice', `🌀 The Sicko gave ${t.name} a task: "${p.text}"`);
  }
  return dead;
}
// The Serial Killer's calling card is left if the victim is the one they picked tonight.
function callingCardFor(victimName) {
  for (const [k, a] of nightActions) {
    if (a.kind === 'kill' && key(a.target) === key(victimName) && displayRole(k) === 'serialkiller') {
      const card = callingCards.get(k) || null;
      // The card is left with this victim, so it's used up: the killer writes a new one for the next.
      if (card) {
        callingCards.delete(k);
        const u = userByName(k);
        if (u) io.to(u.id).emit('notice', '🃏 Your calling card was left with ' + victimName + '. Write a new one for your next victim.');
      }
      return card;
    }
  }
  return null;
}

function familyInPlay(playerCount) {
  return roleConfig.family === 'on' || (roleConfig.family === 'auto' && playerCount >= 20);
}
// If one family member is in play, all three must be.
function familyProblem() {
  const have = FAMILY.filter((r) => [...roles.values()].includes(r));
  if (have.length && have.length < 3) return `The family plays together: also give out ${FAMILY.filter((r) => !have.includes(r)).map((r) => r[0].toUpperCase() + r.slice(1)).join(' and ')}.`;
  return null;
}

// Shuffle roles out to every player. Returns an error message, or null.
// quiet = don't announce yet (the game start does that).
function randomizeRoles(quiet = false) {
  const players = [...users.values()].filter((u) => u.id !== moderatorId);
  // The family (Mother, Father, Son) is dealt with 20+ players, or when switched on.
  // The Trials only has Villagers, Priests (doctor), Witches (werewolf) and Demons.
  const trials = gameMode === 'trials';
  const only = (n) => (trials || sickoGame() ? 0 : n);
  const docs = sickoGame() ? 0 : roleConfig.doctor; // Sicko mode has only the Sicko, the Investigator and Civilians
  // Sicko: one villain (the Sicko) against the village. Only Doctors, Detectives and Officers besides.
  const sk = sickoGame();
  const withFamily = !dk() && !trials && !sk && familyInPlay(players.length);
  // The Dark Knight: one Joker, plus the villains that are switched on.
  const villains = dk() ? ['dkjoker', ...['harley', 'ivy', 'clayface'].filter((r) => roleConfig[r])] : sk ? ['sicko', 'investigator'] : Array(roleConfig.werewolf).fill('werewolf');
  const pros = dk() || trials || sk ? 0 : roleConfig.prostitute || 0;
  const prophets = dk() || trials || sk ? 0 : roleConfig.prophet || 0;
  const demons = dk() || sk ? 0 : roleConfig.demon || 0;
  const cupids = dk() || trials || sk ? 0 : roleConfig.cupid || 0;
  const cops = dk() || trials || sk ? 0 : roleConfig.crookedcop || 0;
  const stalkers = dk() || trials || sk ? 0 : roleConfig.stalker || 0;
  const aliens = dk() || trials || sk ? 0 : Math.min(1, roleConfig.alien || 0);
  const solo = !dk() && !trials && !sk ? ['sicko', 'psychopath'].filter((r) => roleConfig[r]) : [];
  const mob = mafiaOn() ? MAFIA_ROLES.flatMap((r) => Array(r === 'godfather' ? Math.min(1, roleConfig[r] || 0) : roleConfig[r] || 0).fill(r)) : [];
  const special = solo.length + mob.length + villains.length + docs + only(roleConfig.detective) + only(roleConfig.officer) + pros + prophets + demons + cupids + cops + stalkers + aliens + (withFamily ? 3 : 0);
  if (players.length === 0) return 'There are no players to give roles to.';
  if (special > players.length) return `Not enough players: you picked ${special} special roles but there are only ${players.length} players.`;
  const deck = [...solo, ...mob, ...villains, ...Array(pros).fill('prostitute'), ...Array(prophets).fill('prophet'), ...Array(demons).fill('demon'), ...Array(cupids).fill('cupid'), ...Array(cops).fill('crookedcop'), ...Array(stalkers).fill('stalker'), ...Array(aliens).fill('alien'), ...Array(docs).fill('doctor'), ...Array(only(roleConfig.detective)).fill('detective'), ...Array(only(roleConfig.officer)).fill('officer'), ...(withFamily ? FAMILY : [])];
  while (deck.length < players.length) deck.push('civilian');
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const before = displayRoleMap();
  roles = new Map(players.map((p, i) => [key(p.name), deck[i]]));
  looks = new Map();
  covers = new Map();
  protectedNames = new Set();
  prophetRise = new Map();
  prophetUsed = new Set();
  possessed = new Map();
  shunned = new Map();
  lovers = null;
  forged = null;
  stalking = new Map();
  alienPick = null;
  alienTurned = 0;
  family = {};
  familyFlags = {};
  batmanSeen = new Set();
  startWolves = 0;
  sickoWon = false;
  blackmailSent = new Map();
  sickoPick = new Map();
  sickoOpen = new Map();
  syncFamily();
  if (!quiet) {
    announceRoleChanges(before, true);
    systemLobby('The moderator handed out secret roles. Yours is shown under your name. Tap My role in Talk to moderator to read what it does.');
  }
  return null;
}

// ---- Test bots ----
function addBots(n) {
  const added = [];
  for (let i = 0; i < n; i++) {
    let name = BOT_NAMES.find((b) => !userByName(b));
    if (!name) name = `Bot ${nextBotId}`;
    while (userByName(name)) name = `Bot ${++nextBotId}`;
    const id = `bot:${nextBotId++}`;
    users.set(id, { id, name, bot: true });
    added.push(name);
  }
  if (added.length) systemLobby(`🤖 Added ${added.length} test bot${added.length === 1 ? '' : 's'}: ${added.join(', ')}.`);
}
function removeBots() {
  const list = bots();
  if (!list.length) return;
  const before = displayRoleMap();
  for (const b of list) {
    users.delete(b.id);
    roles.delete(key(b.name));
    protectedNames.delete(key(b.name));
  }
  announceRoleChanges(before);
  systemLobby(`🤖 Removed ${list.length} test bot${list.length === 1 ? '' : 's'}.`);
  maybeAutoFinishTrial();
}
// Bots vote at random a few seconds after a trial starts.
function scheduleBotVotes() {
  const t = trial;
  for (const b of bots()) {
    setTimeout(() => {
      if (trial !== t || !t.open || !users.has(b.id)) return;
      if (!eligibleVoters().some((v) => v.id === b.id)) return;
      t.votes.set(b.name, Math.random() < 0.5 ? 'guilty' : 'innocent');
      maybeAutoFinishTrial();
      broadcastState();
    }, 1500 + Math.random() * 3500);
  }
}

// ---- AI helper ----
// Players can ask the AI about the game. It only answers questions; it never runs the game.
// Each question's context is built by ai.playerView from what that player may know (see ai.js).
const aiHelper = new ai.AiHelper({ url: process.env.OLLAMA_URL, model: process.env.AI_MODEL || 'qwen2.5:3b' });
let aiChats = new Map(); // player key -> [{ id, role: 'user'|'assistant', text, ts, game, pending, error }]
let aiGameNo = 1; // which game a message belongs to; only this game's messages go to the AI as history
let nextAiId = 1;
// A new game: everyone gets their questions back. A wipe also clears the AI chats, like every other chat.
function aiNewGame(clearChats) {
  aiGameNo++;
  aiHelper.resetCounts();
  if (clearChats) {
    aiChats = new Map();
    for (const [id, sock] of io.sockets.sockets) if (users.has(id)) sock.emit('ai:history', []);
  }
}
function aiThread(name) {
  return aiChats.get(key(name)) || [];
}
function aiPush(name, m) {
  const k = key(name);
  if (!aiChats.has(k)) aiChats.set(k, []);
  const list = aiChats.get(k);
  list.push(m);
  if (list.length > 40) list.splice(0, list.length - 40);
  const u = userByName(name);
  if (u) io.to(u.id).emit('ai:message', m);
  aiToModerator(name, m, u);
  return m;
}
function aiUpdate(name, m) {
  const u = userByName(name);
  if (u) io.to(u.id).emit('ai:update', m);
  if (!m.pending) aiToModerator(name, m, u);
}
// The moderator sees each player's AI chat in their inbox tab (not their own, if they are the one asking).
function aiToModerator(name, m, u) {
  if (moderatorId && moderatorId !== u?.id) io.to(moderatorId).emit('ai:mod', { thread: key(name), message: m });
}
// The game as the AI module reads it. ai.playerView copies out only what one player may know.
function aiGame() {
  return {
    phase,
    nightNumber,
    gameState,
    difficulty: roleConfig.difficulty,
    moderator: moderatorId && users.get(moderatorId) ? users.get(moderatorId).name : null,
    players: [...users.values()].map((u) => ({ name: u.name, key: key(u.name), moderator: u.id === moderatorId, bot: !!u.bot })),
    deathAt,
    lobby,
    trial,
    abilityLog,
    privateClues,
    modThreads,
    manifestos,
    callingCards,
    nightActions,
    mode: gameMode,
    batmanOff: !display.batman,
    displayRole: (k) => displayRole(k),
    roleOf: (k) => roles.get(key(k)) || null,
    isVillain: (k) => isWolfRole(roles.get(key(k))),
    disguiseOf: (k) => (roles.get(key(k)) === 'clayface' ? disguises.get(key(k)) || 'civilian' : null),
    wolfNames: () => wolfNames(),
    actionFor: (name) => aiActionFor(name),
  };
}
// The player's own ability right now, like the action box on their screen.
function aiActionFor(name) {
  const k = key(name);
  if (displayRole(name) === 'officer' && !killedNames.has(k)) {
    return { kind: 'arrest', target: dayArrest && dayArrest.by === k ? dayArrest.target : null, targets: arrestTargets(name), done: !!dayArrest };
  }
  const kind = actionKindFor(name);
  if (!kind) return null;
  const mine = nightActions.get(k);
  return { kind, target: mine?.target || null, skip: !!mine?.skip, targets: validTargets(name), blocked: arrestedTonight === k };
}
function aiAsk(u, rawText) {
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  if (!text) return;
  if (text.length > aiHelper.maxChars) return io.to(u.id).emit('notice', `Questions can be at most ${aiHelper.maxChars} characters.`);
  const k = key(u.name);
  if (aiHelper.isBusy(k)) return io.to(u.id).emit('notice', 'Wait for your last answer first.');
  const history = aiThread(u.name).filter((m) => m.game === aiGameNo && !m.pending && !m.error && !m.fixed);
  aiPush(u.name, { id: nextAiId++, role: 'user', text, ts: now(), game: aiGameNo });
  const view = ai.playerView(aiGame(), u.name);
  // Fixed answers first: always right, instant and free.
  const fixed = ai.fixedAnswer(text, view);
  if (fixed) return aiPush(u.name, { id: nextAiId++, role: 'assistant', text: fixed, ts: now(), game: aiGameNo, fixed: true });
  // The answer's bubble shows up first ("Waiting in line…"), then fills in.
  const answer = aiPush(u.name, { id: nextAiId++, role: 'assistant', text: '', ts: now(), game: aiGameNo, pending: 'waiting' });
  const res = aiHelper.ask({
    player: k,
    messages: ai.buildMessages(view, history, text),
    onStart: () => {
      answer.pending = 'thinking';
      aiUpdate(u.name, answer);
    },
    onToken: (piece) => {
      answer.text += piece;
      const v = userByName(u.name);
      if (v) io.to(v.id).emit('ai:delta', { id: answer.id, piece });
    },
    onDone: (full) => {
      answer.text = full;
      delete answer.pending;
      aiUpdate(u.name, answer);
      broadcastState();
    },
    onError: (msgText) => {
      answer.text = msgText;
      answer.error = true;
      delete answer.pending;
      aiUpdate(u.name, answer);
      broadcastState();
    },
  });
  if (!res.ok) {
    answer.text = res.text;
    answer.error = true;
    delete answer.pending;
    aiUpdate(u.name, answer);
  }
  broadcastState();
}

// ---------- The Trials: the card game ----------
// Every player holds hidden Secret cards (Innocent or Witch) that work as lives, and a hand of action cards.
// On your turn: draw 2 cards, or play cards on other players. Accusations add points; at 5 points the
// accused turns over one of their secret cards. A Witch card turned over exposes a Witch. A deck event,
// Whispers, passes secret cards around; Midnight (the last card) brings the night.
const TC = {
  peek: { name: 'Peek', color: 'green', icon: '👁️', text: "Secretly look at one of a player's hidden cards." },
  pickpocket: { name: 'Pickpocket', color: 'green', icon: '🫳', text: "Take a random card from a player's hand." },
  swap: { name: 'Swap', color: 'green', icon: '🔁', text: 'Swap your whole hand with a player.' },
  cleanse: { name: 'Cleanse', color: 'green', icon: '💧', text: 'Remove every blue card from a player.' },
  ward: { name: 'Ward', color: 'blue', icon: '🛡️', text: 'Protects the player from the night kill. Stays until removed.' },
  shackles: { name: 'Shackles', color: 'blue', icon: '⛓️', text: 'The player skips their next turn.' },
  lantern: { name: 'Lantern', color: 'blue', icon: '🏮', text: 'Nobody can accuse this player. Stays until removed.' },
  suspicion: { name: 'Suspicion', color: 'red', icon: '❓', points: 1, text: '1 accusation point.' },
  accusation: { name: 'Accusation', color: 'red', icon: '☝️', points: 2, text: '2 accusation points.' },
  whispers: { name: 'Whispers', color: 'event', icon: '🌀', text: 'Everyone passes a random hidden card to the player on their right.' },
  midnight: { name: 'Midnight', color: 'event', icon: '🌑', text: 'Night falls.' },
};
const ACCUSE_AT = 5;
let tg = null;
let tgCardId = 1;
const tgName = (k) => userByName(k)?.name || k;
const tgShuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const tgCard = (type) => ({ id: tgCardId++, type });
const tgAlive = (k) => !isDeadKey(k) && !!userByName(k);
function tgClearTimers() {
  if (!tg) return;
  for (const t of Object.values(tg.timers)) clearTimeout(t);
  tg.timers = {};
}
function tgTimer(name, ms, fn) {
  clearTimeout(tg.timers[name]);
  tg.timers[name] = setTimeout(() => tg && fn(), ms);
}
function tgStop() {
  tgClearTimers();
  tg = null;
}
function tgStart() {
  tgStop();
  const seats = [...users.values()].filter((u) => u.id !== moderatorId).map((u) => key(u.name));
  const n = seats.length;
  if (n < 2) return;
  const per = n <= 5 ? 5 : n <= 7 ? 4 : 3;
  const actions = [];
  const add = (t, c) => {
    for (let i = 0; i < c; i++) actions.push(tgCard(t));
  };
  add('peek', 2);
  add('pickpocket', 2);
  add('swap', 1);
  add('cleanse', 2);
  add('ward', 2);
  add('shackles', 2);
  add('lantern', 1);
  add('suspicion', Math.max(8, n * 2));
  add('accusation', Math.max(4, n));
  tgShuffle(actions);
  tg = { seats, secrets: new Map(), hands: new Map(), blue: new Map(), points: new Map(), deck: [], discard: [], turn: -1, stage: 'hex', hex: new Map(), hexed: null, reveal: null, played: false, dawn: null, saved: new Set(), gone: new Set(), timers: {}, winner: null, turnEndsAt: 0 };
  for (const k of seats) {
    const witch = roles.get(k) === 'werewolf';
    const cards = Array.from({ length: per }, (_, i) => ({ type: witch && i === 0 ? 'witch' : 'innocent', up: false }));
    tg.secrets.set(k, tgShuffle(cards));
    tg.hands.set(k, actions.splice(0, 3));
    tg.blue.set(k, new Set());
    tg.points.set(k, 0);
  }
  tg.deck = actions;
  tg.deck.splice(Math.floor(Math.random() * Math.max(1, tg.deck.length * 0.7)), 0, tgCard('whispers'));
  tg.deck.push(tgCard('midnight'));
  systemLobby(`🃏 The cards are dealt: ${per} secret cards and 3 action cards each. Before the first turn, the Witches cast a Hex.`);
  tgHexBots();
  tgTimer('hex', 45000, () => tgHexDone(true));
}
const tgWitches = () => tg.seats.filter((k) => roles.get(k) === 'werewolf' && tgAlive(k));
function tgHexBots() {
  for (const k of tgWitches()) {
    if (!userByName(k)?.bot) continue;
    setTimeout(() => {
      if (!tg || tg.stage !== 'hex') return;
      const pool = tg.seats.filter((o) => o !== k && tgAlive(o) && roles.get(o) !== 'werewolf');
      if (pool.length) tgHex(k, pool[Math.floor(Math.random() * pool.length)]);
      broadcastState();
    }, 1200 + Math.random() * 1500);
  }
  if (!tgWitches().length) setTimeout(() => tg && tg.stage === 'hex' && (tgHexDone(true), broadcastState()), 800);
}
function tgHex(k, target) {
  if (!tg || tg.stage !== 'hex' || roles.get(k) !== 'werewolf') return 'Only the Witches cast the Hex.';
  const t = key(target);
  if (!tg.seats.includes(t) || !tgAlive(t)) return 'Pick a living player.';
  tg.hex.set(k, t);
  if (tgWitches().every((w) => tg.hex.has(w))) tgHexDone(false);
  return null;
}
function tgHexDone(timeout) {
  if (!tg || tg.stage !== 'hex') return;
  clearTimeout(tg.timers.hex);
  const votes = [...tg.hex.values()];
  let pick = votes.length ? votes.sort((a, b) => votes.filter((v) => v === b).length - votes.filter((v) => v === a).length)[0] : null;
  if (!pick) {
    const pool = tg.seats.filter((k) => tgAlive(k));
    pick = pool[Math.floor(Math.random() * pool.length)];
  }
  tg.hexed = pick;
  tg.stage = 'turns';
  systemLobby(`🕯️ A Hex has fallen on ${tgName(pick)}. ${tgName(pick)} takes the first turn, then play goes clockwise.`);
  io.emit('trials:event', { kind: 'hex', name: tgName(pick) });
  tg.turn = tg.seats.indexOf(pick) - 1;
  tgNextTurn();
}
function tgNextTurn() {
  if (!tg || tg.stage !== 'turns') return;
  tg.played = false;
  for (let i = 0; i < tg.seats.length; i++) {
    tg.turn = (tg.turn + 1) % tg.seats.length;
    const k = tg.seats[tg.turn];
    if (!tgAlive(k)) continue;
    if (tg.blue.get(k).has('shackles')) {
      tg.blue.get(k).delete('shackles');
      tg.discard.push(tgCard('shackles'));
      systemLobby(`⛓️ ${tgName(k)} is in shackles and skips this turn.`);
      continue;
    }
    tg.turnEndsAt = Date.now() + 90000;
    tgTimer('turn', 90000, () => {
      // Too slow: the turn ends by itself (drawing 2 if nothing was played).
      const who = tg.seats[tg.turn];
      if (tg.played) tgEndTurn(who);
      else tgDraw(who);
      broadcastState();
    });
    if (userByName(k)?.bot) tgTimer('bot', 1800 + Math.random() * 1500, () => tgBotTurn(k));
    return;
  }
}
const tgIsTurn = (k) => tg && tg.stage === 'turns' && tg.seats[tg.turn] === k && !tg.reveal;
function tgEndTurn(k) {
  if (!tg || tg.seats[tg.turn] !== k || tg.stage !== 'turns') return;
  if (tg.reveal) {
    tg.endAfterReveal = true;
    return;
  }
  tgNextTurn();
}
function tgDraw(k) {
  if (!tgIsTurn(k)) return 'It is not your turn.';
  if (tg.played) return 'You already played cards this turn. End your turn instead.';
  const got = [];
  for (let i = 0; i < 2; i++) {
    const c = tg.deck.shift();
    if (!c) break;
    if (c.type === 'whispers') {
      tg.discard.push(c);
      tgWhispers();
      continue;
    }
    if (c.type === 'midnight') {
      if (got.length) tg.hands.get(k).push(...got.splice(0));
      systemLobby(`🌑 ${tgName(k)} drew Midnight. Night falls…`);
      tgMidnight();
      return null;
    }
    got.push(c);
  }
  tg.hands.get(k).push(...got);
  systemLobby(`🃏 ${tgName(k)} drew ${got.length} card${got.length === 1 ? '' : 's'}.`);
  tgEndTurn(k);
  return null;
}
function tgPlay(k, cardId, targetName) {
  if (!tgIsTurn(k)) return 'It is not your turn.';
  const hand = tg.hands.get(k);
  const i = hand.findIndex((c) => c.id === cardId);
  if (i < 0) return 'You do not have that card.';
  const card = hand[i];
  const def = TC[card.type];
  const t = key(targetName || '');
  if (!tg.seats.includes(t) || !tgAlive(t)) return 'Pick a living player.';
  const self = t === k;
  if (self && !['ward', 'lantern', 'cleanse'].includes(card.type)) return 'You cannot play that card on yourself.';
  if (def.color === 'red' && tg.blue.get(t).has('lantern')) return `${tgName(t)} has a Lantern: nobody can accuse them.`;
  if (def.color === 'blue' && tg.blue.get(t).has(card.type)) return `${tgName(t)} already has ${def.name}.`;
  hand.splice(i, 1);
  tg.played = true;
  const who = tgName(k);
  const to = tgName(t);
  if (card.type === 'peek') {
    const hidden = tg.secrets.get(t).filter((c) => !c.up);
    if (hidden.length) {
      const c = hidden[Math.floor(Math.random() * hidden.length)];
      const looks = c.type === 'witch' || [...possessedNow().values()].includes(t) ? 'Witch' : 'Innocent';
      sendAbilityResult(k, { kind: 'peek', text: `You peeked at one of ${to}'s hidden cards: ${looks}.`, tone: looks === 'Witch' ? 'bad' : 'good', target: to });
    }
    systemLobby(`👁️ ${who} peeked at one of ${to}'s cards.`);
  } else if (card.type === 'pickpocket') {
    const th = tg.hands.get(t);
    if (th.length) hand.push(th.splice(Math.floor(Math.random() * th.length), 1)[0]);
    systemLobby(`🫳 ${who} pickpocketed ${to}.`);
  } else if (card.type === 'swap') {
    const mine = tg.hands.get(k);
    tg.hands.set(k, tg.hands.get(t));
    tg.hands.set(t, mine);
    systemLobby(`🔁 ${who} swapped hands with ${to}.`);
  } else if (card.type === 'cleanse') {
    for (const b of tg.blue.get(t)) tg.discard.push(tgCard(b));
    tg.blue.get(t).clear();
    systemLobby(`💧 ${who} cleansed ${to}: their blue cards are gone.`);
  } else if (def.color === 'blue') {
    tg.blue.get(t).add(card.type);
    systemLobby(`${def.icon} ${who} put ${def.name} on ${self ? 'themselves' : to}.`);
    tg.discard.push(card);
    return null;
  } else if (def.color === 'red') {
    const pts = (tg.points.get(t) || 0) + def.points;
    tg.points.set(t, pts);
    systemLobby(`${def.icon} ${who} played ${def.name} on ${to} (${Math.min(pts, ACCUSE_AT)}/${ACCUSE_AT}).`);
    if (pts >= ACCUSE_AT) {
      tg.points.set(t, 0);
      tgAskReveal(t, 'accused');
    }
  }
  tg.discard.push(card);
  return null;
}
// The accused (or a player at dawn) turns over one of their hidden secret cards.
function tgAskReveal(k, reason) {
  tg.reveal = { k, reason };
  systemLobby(`⚖️ ${tgName(k)} has been accused enough: they must turn over one of their secret cards.`);
  if (userByName(k)?.bot) tgTimer('reveal', 1500, () => tgReveal(k, null));
  else tgTimer('reveal', 25000, () => tgReveal(k, null));
}
function tgFlip(k, idx) {
  const cards = tg.secrets.get(k);
  const hidden = cards.map((c, i) => (c.up ? -1 : i)).filter((i) => i >= 0);
  if (!hidden.length) return null;
  const i = hidden.includes(idx) ? idx : hidden[Math.floor(Math.random() * hidden.length)];
  cards[i].up = true;
  const name = tgName(k);
  if (cards[i].type === 'witch') {
    systemLobby(`🔥 ${name} turned over a WITCH card! ${name} is exposed and out.`);
    io.emit('trials:event', { kind: 'witch', name });
    killPlayer(name);
    revealDeath({ victim: name, card: null, announce: false });
  } else {
    systemLobby(`🕊️ ${name} turned over an Innocent card.`);
    if (cards.every((c) => c.up)) {
      systemLobby(`☠️ ${name} has no secrets left. ${name} is dead.`);
      killPlayer(name);
      revealDeath({ victim: name, card: null, announce: false });
    }
  }
  return cards[i].type;
}
function tgReveal(k, idx) {
  if (!tg || !tg.reveal || tg.reveal.k !== k) return 'You do not need to turn over a card now.';
  clearTimeout(tg.timers.reveal);
  tg.reveal = null;
  tgFlip(k, idx);
  tgSweep();
  if (tg && tg.stage === 'turns') {
    const cur = tg.seats[tg.turn];
    if (tg.endAfterReveal || !tgAlive(cur)) {
      tg.endAfterReveal = false;
      tgNextTurn();
    } else if (userByName(cur)?.bot) tgTimer('bot', 1200, () => tgBotTurn(cur));
  }
  broadcastState();
  return null;
}
function tgWhispers() {
  const order = tg.seats.filter((k) => tgAlive(k));
  if (order.length < 2) return;
  const passed = order.map((k) => {
    const hidden = tg.secrets.get(k).filter((c) => !c.up);
    if (!hidden.length) return null;
    const c = hidden[Math.floor(Math.random() * hidden.length)];
    tg.secrets.get(k).splice(tg.secrets.get(k).indexOf(c), 1);
    return c;
  });
  const before = displayRoleMap();
  order.forEach((k, i) => {
    const c = passed[(i - 1 + order.length) % order.length];
    if (!c) return;
    tg.secrets.get(k).push(c);
    // Whoever receives a Witch card becomes a Witch (losing one does not make you innocent).
    if (c.type === 'witch' && roles.get(k) !== 'werewolf') roles.set(k, 'werewolf');
  });
  announceRoleChanges(before);
  systemLobby('🌀 Whispers! Everyone passed one hidden secret card to the player on their right…');
  io.emit('trials:event', { kind: 'whispers' });
}
function tgMidnight() {
  clearTimeout(tg.timers.turn);
  clearTimeout(tg.timers.bot);
  tg.stage = 'night';
  tg.saved = new Set();
  tg.midnightBy = tg.turn;
  setPhaseServer('night');
  const started = Date.now();
  const check = () => {
    if (!tg || tg.stage !== 'night') return;
    const actors = [...roles.entries()].filter(([k, r]) => tgAlive(k) && (r === 'werewolf' || r === 'doctor' || r === 'demon')).map(([k]) => k);
    const done = actors.every((k) => nightActions.has(k));
    if (done || Date.now() - started > 60000) tgDawn();
    else tgTimer('night', 2000, check);
  };
  tgTimer('night', 4000, check);
}
// Dawn: anyone who fears they were the target may turn over a secret card to survive.
function tgDawn() {
  tg.stage = 'dawn';
  tg.dawn = new Map(); // key -> card index, or -1 for "no"
  tg.dawnUntil = Date.now() + 20000;
  systemLobby('🌅 Dawn is coming. If you think the Witches came for you, turn over a secret card to survive.');
  for (const k of tg.seats) {
    if (!tgAlive(k) || !userByName(k)?.bot) continue;
    tg.dawn.set(k, Math.random() < 0.25 ? null : -1);
  }
  tgTimer('dawn', 20000, tgDawnEnd);
  tgDawnCheck();
}
function tgDawnAnswer(k, idx) {
  if (!tg || tg.stage !== 'dawn' || !tgAlive(k)) return 'It is not dawn.';
  tg.dawn.set(k, idx === null || idx === undefined ? -1 : Number(idx));
  tgDawnCheck();
  return null;
}
function tgDawnCheck() {
  if (tg.seats.filter((k) => tgAlive(k)).every((k) => tg.dawn.has(k))) tgDawnEnd();
}
function tgDawnEnd() {
  if (!tg || tg.stage !== 'dawn') return;
  clearTimeout(tg.timers.dawn);
  for (const [k, idx] of tg.dawn) {
    if (idx === -1 || !tgAlive(k)) continue;
    systemLobby(`🕯️ ${tgName(k)} confesses at dawn and turns over a card.`);
    tgFlip(k, idx);
    tg.saved.add(k);
  }
  for (const k of tg.seats) if (tg.blue.get(k).has('ward')) tg.saved.add(k);
  tg.stage = 'turns';
  setPhaseServer('day');
  // After the morning news: a fresh deck (everything played so far, with Midnight at the bottom again).
  tgTimer('morning', 3200, () => {
    tg.deck = tgShuffle([...tg.deck, ...tg.discard.filter((c) => c.type !== 'midnight')]);
    tg.discard = [];
    tg.deck.push(tgCard('midnight'));
    tgSweep();
    if (tg && tg.stage === 'turns') {
      tg.turn = tg.midnightBy;
      tgNextTurn();
    }
    broadcastState();
  });
}
// Dead players: their cards are all shown, their hand and blue cards are gone. Then: has a side won?
function tgSweep() {
  if (!tg) return;
  for (const k of tg.seats) {
    if (!isDeadKey(k) || tg.gone.has(k)) continue;
    tg.gone.add(k);
    for (const c of tg.secrets.get(k)) c.up = true;
    tg.discard.push(...tg.hands.get(k));
    tg.hands.set(k, []);
    tg.blue.get(k).clear();
  }
  if (tg.stage === 'over') return;
  const alive = tg.seats.filter((k) => tgAlive(k));
  const witches = alive.filter((k) => roles.get(k) === 'werewolf');
  let winner = null;
  if (!witches.length) winner = 'village';
  else if (alive.every((k) => isWolfRole(roles.get(k)))) winner = 'witches';
  if (!winner) return;
  tgClearTimers();
  tg.stage = 'over';
  tg.winner = winner;
  systemLobby(winner === 'village' ? '🕊️ Every Witch has been found. The village wins!' : '🔥 Only the wicked remain. The Witches win!');
  io.emit('trials:event', { kind: 'over', winner });
}
function tgBotTurn(k) {
  if (!tgIsTurn(k)) return;
  const hand = tg.hands.get(k);
  const others = tg.seats.filter((o) => o !== k && tgAlive(o));
  const evil = isWolfRole(roles.get(k));
  const pool = others.filter((o) => !tg.blue.get(o).has('lantern') && !(evil && isWolfRole(roles.get(o))));
  const red = hand.find((c) => TC[c.type].color === 'red');
  if (red && pool.length && Math.random() < 0.7) {
    tgPlay(k, red.id, tgName(pool[Math.floor(Math.random() * pool.length)]));
    if (!tg.reveal) tgEndTurn(k);
    else tg.endAfterReveal = true;
  } else tgDraw(k);
  broadcastState();
}
// What everyone may see of the card game, and what only this player sees.
function tgPublic() {
  if (!tg) return null;
  return {
    stage: tg.stage,
    turn: tg.stage === 'turns' && tg.turn >= 0 ? tgName(tg.seats[tg.turn]) : null,
    turnEndsAt: tg.turnEndsAt,
    deck: tg.deck.length,
    discard: tg.discard.length,
    hexed: tg.hexed ? tgName(tg.hexed) : null,
    reveal: tg.reveal ? tgName(tg.reveal.k) : null,
    dawnUntil: tg.stage === 'dawn' ? tg.dawnUntil : null,
    winner: tg.winner,
    accuseAt: ACCUSE_AT,
    seats: tg.seats.map((k) => ({ name: tgName(k), secrets: tg.secrets.get(k).map((c) => (c.up ? c.type : null)), hand: tg.hands.get(k).length, blue: [...tg.blue.get(k)], points: tg.points.get(k) || 0 })),
  };
}
function tgPrivate(name, isModerator) {
  if (!tg) return null;
  const k = key(name);
  if (isModerator) return { mod: true, secrets: Object.fromEntries(tg.seats.map((s) => [tgName(s), tg.secrets.get(s).map((c) => c.type)])) };
  if (!tg.seats.includes(k)) return null;
  return {
    hand: tg.hands.get(k).map((c) => ({ id: c.id, type: c.type })),
    secrets: tg.secrets.get(k).map((c) => ({ type: c.type, up: c.up })),
    myTurn: tgIsTurn(k),
    played: tg.played,
    mustReveal: !!tg.reveal && tg.reveal.k === k,
    hexPick: tg.stage === 'hex' && roles.get(k) === 'werewolf' && tgAlive(k) && !tg.hex.has(k),
    dawn: tg.stage === 'dawn' && tgAlive(k) && !tg.dawn.has(k),
  };
}

// Day or night (the moderator's buttons, or The Trials' Midnight card).
function setPhaseServer(p) {
  const newNight = p === 'night' && phase !== 'night';
  const wasNight = phase === 'night';
  phase = p;
  phaseStartedAt = Date.now();
  clearAutoPhase();
  // Sunrise locks in tonight's picks; the next night starts new messages.
  if (p === 'day') lockActionMessages();
  if (newNight) {
    // Yesterday's arrest now blocks that player's ability for the night.
    arrestedTonight = dayArrest ? key(dayArrest.target) : null;
    lastArrest = dayArrest;
    dayArrest = null;
    nightNumber++;
    // A fresh night: everyone picks again, and last night's protections end.
    // Remember which doctors protected themselves, so they can't do it again tonight.
    selfHealedLastNight = new Set([...nightActions].filter(([k, a]) => a.kind === 'heal' && a.target && key(a.target) === k).map(([k]) => k));
    actionMsgs = new Map();
    nightActions = new Map();
    autoProtected.clear();
    protectedNames = new Set(pawShield);
    pawGuard = pawShield;
    pawSteal = pawStealNext;
    pawShield = new Set();
    pawStealNext = new Set();
    merchantLeave();
    explore = new Map();
    wolfPlan = { votes: new Map(), result: null };
    // bot wolves always vote to kill
    if (gameMode === 'relics') for (const bw of bots()) if (isWolfRole(roles.get(key(bw.name))) && !isDeadKey(key(bw.name))) wolfPlanVote(bw.name, 'kill');
    tiredTonight = tired;
    tired = new Set();
    // Relics: bots that are not killers go exploring now and then.
    if (gameMode === 'relics') for (const bx of bots()) if (!isDeadKey(key(bx.name)) && actionKindFor(bx.name) !== 'kill' && Math.random() < 0.3) relicExplore(bx.name, Object.keys(RELIC_LOCS)[Math.floor(Math.random() * 4)]);
    scheduleBotActions();
    // A bot Alien turns someone now and then.
    for (const ba of bots()) {
      if (roles.get(key(ba.name)) !== 'alien' || alienTurned >= ALIEN_MAX || Math.random() < 0.5) continue;
      setTimeout(() => {
        const pool = alienView(key(ba.name))?.candidates || [];
        if (pool.length && !alienChoose(key(ba.name), pool[Math.floor(Math.random() * pool.length)])) broadcastState();
      }, 3000);
    }
    for (const bc of bots()) {
      if (!cupidCanLink(key(bc.name))) continue;
      setTimeout(() => {
        const pool = mayorCandidates().sort(() => Math.random() - 0.5);
        if (pool.length >= 2 && !cupidLink(bc.name, pool[0], pool[1])) broadcastState();
      }, 2500);
    }
  }
  io.emit('phase:changed', { phase });
  systemLobby(p === 'night' ? (dk() ? 'Night falls over Gotham.' : 'Night falls over the village.') : dk() ? 'The sun rises over Gotham. It is day.' : 'The sun rises. It is day.');
  if (p === 'day' && wasNight) {
    // Settle the night: the agreed, unhealed victim dies.
    const outcome = nightOutcome();
    lastHit = mafiaOutcome(); // decided before anyone dies: both attacks happen in the same night
    let list = pendingReveals;
    pendingReveals = [];
    if (outcome.victim) {
      const card = callingCardFor(outcome.victim);
      killPlayer(outcome.victim, nightNumber);
      if (!list.some((r) => key(r.victim) === key(outcome.victim))) list = [{ victim: outcome.victim, card }, ...list];
      // The Prostitute dies too if she stayed the night at the victim's house.
      for (const g of outcome.guests || []) {
        if (killedNames.has(key(g))) continue;
        killPlayer(g, nightNumber);
        list.push({ victim: g, card: null, guestOf: outcome.victim });
      }
    }
    if (moderatorId) io.to(moderatorId).emit('notice', `🌅 ${OUTCOME_TEXT[outcome.reason](outcome)}.`);
    // The Vigilante's shot.
    const vig = vigilanteOutcome();
    for (const v of vig) {
      if (v.saved || list.some((r) => key(r.victim) === key(v.target))) continue;
      killPlayer(v.target, nightNumber);
      // The Psychopath leaves his calling card with his victim; it is used up, like the Serial Killer's.
      let vCard = null;
      if (roles.get(v.actor) === 'psychopath' && callingCards.get(v.actor)) {
        vCard = callingCards.get(v.actor);
        callingCards.delete(v.actor);
        const pu = userByName(v.actor);
        if (pu) io.to(pu.id).emit('notice', '🃏 Your calling card was left with ' + v.target + '. Write a new one for your next victim.');
      }
      list.push({ victim: v.target, card: vCard });
      if (moderatorId) io.to(moderatorId).emit('notice', `🎯 The ${{ sicko: 'Sicko', psychopath: 'Psychopath' }[roles.get(v.actor)] || 'Vigilante'} killed ${v.target}.`);
    }
    // The Sicko: whoever failed yesterday's task dies, and tonight's task is handed out.
    for (const name of sickoTasksAtDawn()) {
      if (list.some((r) => key(r.victim) === key(name))) continue;
      killPlayer(name, nightNumber);
      list.push({ victim: name, card: null });
    }
    // The voodoo doll: the third night is over for whoever has carried it that long.
    for (const name of dollAtDawn()) {
      if (list.some((r) => key(r.victim) === key(name))) continue;
      killPlayer(name, nightNumber);
      list.push({ victim: name, card: null });
      if (moderatorId) io.to(moderatorId).emit('notice', `🪆 The voodoo doll killed ${name}.`);
    }
    // The Mafia's victim.
    if (lastHit.victim) {
      if (list.some((r) => key(r.victim) === key(lastHit.victim))) lastHit = { victim: null, reason: 'dead', target: lastHit.victim };
      else {
        const hk = key(lastHit.victim);
        // Mossad covers it up (Easy): the role of this victim is never shown.
        const spook = [...coverArmed].find((m) => roles.get(m) === 'mossad' && !isDeadKey(m) && arrestedTonight !== m && coverLeft(m) > 0);
        if (spook && easyMode()) {
          coverUsed.set(spook, (coverUsed.get(spook) || 0) + 1);
          coveredDead.add(hk);
          addAbilityResult(spook, { kind: 'cover', text: `🕶️ You covered up the killing of ${lastHit.victim}. Nobody will be told what they were. ${coverLeft(spook)} cover-up${coverLeft(spook) === 1 ? '' : 's'} left.`, tone: 'neutral' });
        }
        killPlayer(lastHit.victim, nightNumber);
        list.push({ victim: lastHit.victim, card: null });
      }
    }
    coverArmed = new Set();
    if (mafiaOn() && moderatorId && lastHit.reason !== 'off' && lastHit.reason !== 'nokiller') io.to(moderatorId).emit('notice', `🎩 Mafia: ${lastHit.reason === 'killed' ? lastHit.victim + ' will die' : lastHit.reason === 'saved' ? lastHit.target + ' was attacked but saved' : lastHit.reason === 'away' ? lastHit.target + ' was not home' : lastHit.reason === 'dead' ? 'same victim as the wolves (' + lastHit.target + '), so only that one player dies' : 'no kill (' + lastHit.reason + ')'}.`);
    const eyes = eyeResults(outcome, vig); // before anyone's night action is forgotten
    const coffee = coffeeResults(outcome, vig);
    const results = [...abilityResults(outcome, vig), ...coffee, ...eyes, ...bagSettle()];
    // Relics: a cross burns up when the Demon tries to possess its carrier, and the Demon is shunned
    // for the rest of this night and all of the next.
    for (const [dk, r] of roles) {
      const pick = nightActions.get(dk);
      if (r !== 'demon' || isDeadKey(dk) || arrestedTonight === dk || pick?.kind !== 'possess' || !pick.target) continue;
      const t = key(pick.target);
      if (!hasCross(t) || isDeadKey(t) || hasHoly(t)) continue; // a holy book stops him first: the cross is not needed
      const inv = inventory.get(t);
      inv.cross--;
      if (!inv.cross) delete inv.cross;
      shunned.set(dk, nightNumber + 1);
      addAbilityResult(t, { kind: 'cross', text: '✝️ Your cross burned to ash in the night. A demon tried to possess you, and it drove him off.', tone: 'good' });
    }
    possessed = possessedNow();
    stalking = new Map([...roles.keys()].map((k) => [k, stalkNow(k)]).filter(([, t]) => t));
    // Give the sunrise animation a moment before the news.
    setTimeout(() => {
      // Night deaths get a funny morning story.
      // A host and the Prostitute who stayed the night with them are found together: one story for both.
      const pairs = new Map(list.filter((r) => r.guestOf).map((r) => [key(r.guestOf), r]));
      for (const r of list) {
        if (r.guestOf && list.some((h) => key(h.victim) === key(r.guestOf))) r.line = null;
        else if (pairs.has(key(r.victim))) r.line = pairLine(r.victim, pairs.get(key(r.victim)).victim);
        else r.line = toArkham(r.victim) ? `🏚️ ${r.victim} was sent to Arkham Asylum.` : deathLine(r.victim);
      }
      // Which animation to show: a lone Serial Killer or the wolf pack.
      // A werewolf among the dead gets the silver-bullet animation instead.
      const killer = list.some((r) => isWerewolf(r.victim)) && !hardMode() ? 'wolfdeath' : pickNightAnimation(dk() || wolfCount() === 1 ? 'killer' : 'night');
      io.emit('night:result', { victims: list.map((r) => r.victim), lines: list.map((r) => r.line).filter(Boolean), killer });
      if (!list.length) systemLobby('🌅 Nobody died last night.');
      // A Prostitute found with her host shares the host's story, so she isn't announced twice.
      for (const r of list) revealDeath({ ...r, announce: r.line !== null, together: pairs.get(key(r.victim))?.victim });
      // Then each ability player gets their own result.
      for (const [k, entry] of results) sendAbilityResult(k, entry);
      alienSunrise();
      relicSunrise();
      // A Prophet whose third day has come rises again.
      raiseProphets();
      arrestedTonight = null;
      lastArrest = null;
      scheduleBotArrest();
      scheduleWinCheck();
      broadcastState();
    }, 1800);
  }
  broadcastState();
}

// ---- Names that insult God or Allah ----
// The name is lowercased, look-alike characters are swapped back (0 -> o, @ -> a, ...) and everything
// that is not a letter is removed, so "G0d_sucks" and "a.l.l.a.h" are caught too.
// A name is caught when it names God / Allah together with an insult (in English or Norwegian).
const DEITY = ['god', 'allah', 'gud', 'alah', 'alla'];
const INSULT = [
  'fuck', 'fuk', 'fck', 'shit', 'damn', 'dammit', 'bitch', 'bastard', 'ass', 'dick', 'cock', 'cunt', 'piss', 'crap', 'whore', 'slut', 'retard', 'idiot',
  'stupid', 'dumb', 'hate', 'sucks', 'suck', 'gay', 'fag', 'dead', 'isdead', 'fake', 'notreal', 'isntreal', 'lie', 'loser', 'trash', 'pig', 'devil', 'satan',
  'kill', 'die', 'burn', 'rape', 'poop', 'kys', 'noob', 'weak', 'ugly', 'fat', 'bad', 'evil', 'hell', 'hore', 'faen', 'fan', 'dritt', 'jaevla', 'jevla',
  'javla', 'kuk', 'fitte', 'homo', 'hater', 'dum', 'idiot', 'drit', 'pule', 'pikk', 'satan', 'helvete', 'helvette', 'svin', 'tull', 'teit', 'falsk',
];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '€': 'e', 'æ': 'ae', 'ø': 'o', 'å': 'a', 'ä': 'a', 'ö': 'o' };
function isBlasphemous(name) {
  const t = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[0134578@$!€æøåäö]/g, (c) => LEET[c] || c)
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');
  if (/goddam|godam|godsake/.test(t)) return true;
  // "goddess" or "godfrey" alone are fine: only a deity next to an insult counts.
  if (!DEITY.some((d) => t.includes(d))) return false;
  return INSULT.some((w) => t.includes(w));
}
// A word meaning sin in Islam, made unique if someone already has it.
const SIN_NAMES = ['Haram', 'Ithm', 'Dhanb', 'Fasiq', 'Khatiah', 'Astaghfirullah'];
function sinName() {
  const base = SIN_NAMES[Math.floor(Math.random() * SIN_NAMES.length)];
  if (!userByName(base)) return base;
  for (let i = 2; i < 999; i++) if (!userByName(base + ' ' + i)) return base + ' ' + i;
  return base;
}

// ---- Sockets ----
io.on('connection', (socket) => {
  const me = () => users.get(seatId(socket.id));

  socket.on('join', (rawName, ack) => {
    let name = cleanText(rawName).replace(/\s+/g, ' ').slice(0, 20);
    // A name that insults God or Allah is replaced by a word for sin.
    if (name && isBlasphemous(name)) name = sinName();
    if (!name) return ack?.({ ok: false, error: 'Please enter a name.' });
    if (userByName(name)) return ack?.({ ok: false, error: 'That name is already taken.' });
    if (users.has(socket.id)) return ack?.({ ok: false, error: 'Already joined.' });
    users.set(socket.id, { id: socket.id, name });
    ack?.({ ok: true, name });
    socket.emit('lobby:history', lobby);
    sendOwnThread(socket);
    sendSeen(socket);
    socket.emit('ai:history', aiThread(name));
    socket.emit('wolf:history', denHistory(socket.id));
    socket.emit('phase:changed', { phase, silent: true });
    systemLobby(`${name} joined the lobby.`);
    broadcastState();
  });

  // Character select: each character can be picked by one player at a time.
  socket.on('character:pick', (id, ack) => {
    const u = me();
    if (!u) return;
    if (id === null || id === undefined) {
      u.character = null;
    } else {
      if (!CHARACTERS.includes(id)) return ack?.({ ok: false, error: 'Unknown character.' });
      const holder = [...users.values()].find((o) => o !== u && o.character === id);
      if (holder) return ack?.({ ok: false, error: `${holder.name} already picked that character.` });
      u.character = id;
    }
    ack?.({ ok: true });
    broadcastState();
  });

  socket.on('lobby:send', (text) => {
    const u = me();
    const t = cleanText(text);
    if (!u || !t) return;
    if (mutedNames.has(key(u.name))) {
      return socket.emit('notice', 'You are muted. You can only talk to the moderator until the chat is wiped.');
    }
    // In the live pixel village the main chat is speech bubbles: at most 100 characters.
    if (display.background !== 'video' && t.length > 100) return socket.emit('notice', 'In the village you can say at most 100 characters at once.');
    const m = msg(u.name, t, { moderator: isMod(socket) });
    push(lobby, m);
    io.emit('lobby:message', m);
  });

  // ---- Moderator seat ----
  socket.on('mod:claim', () => {
    const u = me();
    if (!u) return;
    if (moderatorId && users.has(moderatorId)) return socket.emit('notice', 'There is already a moderator.');
    if (mutedNames.has(key(u.name))) return socket.emit('notice', 'Muted players cannot become moderator.');
    becomeModerator(socket);
    systemLobby(`${u.name} is now the moderator.`);
    broadcastState();
  });

  socket.on('mod:stepDown', () => {
    if (!isMod(socket)) return;
    removeTestSeat();
    socket.leave(TEST_ID);
    moderatorId = null;
    systemLobby(`${me().name} stepped down as moderator.`);
    sendOwnThread(socket);
    sendWolfHistoryToAll();
    broadcastState();
  });

  socket.on('mod:transfer', (targetName) => {
    if (!isMod(socket)) return;
    const target = userByName(String(targetName || ''));
    if (!target || target.id === socket.id) return;
    const targetSock = io.sockets.sockets.get(target.id);
    if (!targetSock) return;
    removeTestSeat();
    socket.leave(TEST_ID);
    becomeModerator(targetSock);
    systemLobby(`${me().name} handed the moderator role to ${target.name}.`);
    sendOwnThread(socket);
    sendWolfHistoryToAll();
    broadcastState();
  });

  // ---- Private moderator chat ----
  socket.on('mod:send', ({ to, text } = {}) => {
    const u = me();
    const t = cleanText(text);
    if (!u || !t) return;
    if (isMod(socket)) {
      const k = key(String(to || ''));
      if (!userByName(k) && !modThreads.has(k)) return socket.emit('notice', 'Pick a player to message.');
      pushModThread(k, msg(u.name, t, { moderator: true }));
    } else {
      pushModThread(u.name, msg(u.name, t));
      if (!moderatorId) socket.emit('notice', 'There is no moderator yet. Your message is saved for when one is chosen.');
    }
  });

  // ---- Roles ----
  // The moderator's test seat: pick a role and look through that player's eyes, or go back.
  socket.on('mod:playAs', ({ role, back, remove, phase: toPhase, solo, end, ending } = {}) => {
    if (socket.id !== moderatorId) return;
    // A solo test game: starts straight away with whoever is here, no bots or other roles needed.
    if (solo) {
      if (gameState === 'running' || !users.has(TEST_ID)) return;
      modPlays = true;
      socket.join(TEST_ID);
      beginGame(false, true);
      socket.emit('notice', '🧪 Solo test game started. Use the Testing button to turn day and night.');
      sendOwnThread(socket);
      sendWolfHistoryToAll();
      return broadcastState();
    }
    // End the test game from the test seat, back to the start menu (the test player stays).
    if (end) {
      if (gameState === 'waiting') return;
      wipeEverything('The moderator ended the test game.');
      sendOwnThread(socket);
      return broadcastState();
    }
    // Look at an ending without having to play to it: only the moderator sees it.
    if (ending) {
      if (gameState === 'running' && ENDING_MODES.includes(gameMode) && ['village', 'wolves'].includes(ending)) socket.emit('ending:preview', endingFor(ending));
      return;
    }
    // While testing, the moderator can still turn day and night without switching back.
    if (toPhase === 'day' || toPhase === 'night') {
      if (gameState === 'running') setPhaseServer(toPhase);
      return;
    }
    if (remove) {
      const before = displayRoleMap();
      removeTestSeat();
      socket.leave(TEST_ID);
      announceRoleChanges(before);
      socket.emit('notice', '🧪 The test player is gone.');
      sendOwnThread(socket);
      sendWolfHistoryToAll();
      return broadcastState();
    }
    if (back) {
      modPlays = false;
      sendOwnThread(socket);
      sendModThreads();
      sendWolfHistoryToAll();
      return broadcastState();
    }
    if (role != null && !roleList().includes(role)) return;
    if (!users.has(TEST_ID)) {
      let name = 'Tester';
      for (let i = 2; userByName(name); i++) name = `Tester ${i}`;
      users.set(TEST_ID, { id: TEST_ID, name, test: true });
      systemLobby(`🧪 ${name} joined (the moderator's test player).`);
    }
    const t = users.get(TEST_ID);
    if (role) {
      if (UNIQUE_ROLES.includes(role)) {
        const holder = [...roles.entries()].find(([k, r]) => r === role && k !== key(t.name));
        if (holder) return socket.emit('notice', `${userByName(holder[0])?.name || holder[0]} already has that role. Only one player can have it.`);
      }
      testRole = role;
      if (gameState !== 'waiting') {
        const before = displayRoleMap();
        roles.set(key(t.name), role);
        syncFamily();
        if (gameState !== 'assigning') announceRoleChanges(before);
      }
    }
    modPlays = true;
    socket.join(TEST_ID);
    sendOwnThread(socket);
    sendWolfHistoryToAll();
    broadcastState();
  });

  socket.on('mod:role', ({ to, role } = {}) => {
    if (!isMod(socket)) return;
    if (role !== null && !roleList().includes(role)) return;
    const target = userByName(String(to || ''));
    if (!target) return socket.emit('notice', 'That player is not online.');
    if (target.id === moderatorId) return;
    // Only one Mother, one Father and one Son (and one of each family transformation).
    if (UNIQUE_ROLES.includes(role)) {
      const holder = [...roles.entries()].find(([k, r]) => r === role && k !== key(target.name));
      if (holder) return socket.emit('notice', `${userByName(holder[0])?.name || holder[0]} is already ${DK_LABEL[role] && dk() ? DK_LABEL[role] : 'the ' + role[0].toUpperCase() + role.slice(1)}.`);
    }
    const before = displayRoleMap();
    if (role) roles.set(key(target.name), role);
    else roles.delete(key(target.name));
    syncFamily();
    // While the moderator is still handing out roles, players aren't told yet:
    // everyone gets their final role when the game starts.
    if (gameState !== 'assigning') announceRoleChanges(before);
    if (gameState === 'running' && FAMILY.includes(role)) {
      const fam = familyProblem();
      if (fam) socket.emit('notice', fam);
    }
    broadcastState();
  });

  // Detective check: the moderator answers "wolf" or "civilian" about a player. It stays in the asker's chat.
  socket.on('mod:check', ({ to, target, result } = {}) => {
    if (!isMod(socket)) return;
    if (result !== 'wolf' && result !== 'civilian') return;
    const asker = key(String(to || ''));
    if (!userByName(asker) && !modThreads.has(asker)) return socket.emit('notice', 'Pick a player to answer.');
    const t = userByName(String(target || ''));
    const targetName = t ? t.name : String(target || '').slice(0, 20);
    if (!targetName) return socket.emit('notice', 'Pick who they asked about.');
    // With a single wolf the answer reads "Killer" instead of "Wolf".
    const label = result === 'wolf' ? (sickoGame() ? 'the Sicko' : wolfCount() === 1 ? 'Killer' : 'Wolf') : 'Civilian';
    pushModThread(asker, msg(me().name, `${targetName} is ${label === 'Civilian' ? 'a civilian' : /^the /.test(label) ? label : 'the ' + label.toLowerCase()}`, {
      moderator: true,
      check: { target: targetName, result, label },
    }));
    // The result also goes into that detective's own, private clues.
    const clue = { id: nextClueId++, kind: 'check', about: targetName, result, label, text: `${targetName} is ${label === 'Killer' ? 'the Killer' : 'a ' + label}.`, ts: now(), private: true };
    if (!privateClues.has(asker)) privateClues.set(asker, []);
    privateClues.get(asker).push(clue);
    const detective = userByName(asker);
    if (detective) io.to(detective.id).emit('clue:reveal', clue);
    // Fill in a waiting result for this player if there is one, otherwise add a new one.
    const waiting = (abilityLog.get(asker) || []).filter((e) => e.pending && key(e.target || '') === key(targetName)).pop();
    const answer = { text: clue.text, tone: result === 'wolf' ? 'bad' : 'good', fromModerator: true, pending: false };
    if (waiting) Object.assign(waiting, answer);
    else addAbilityResult(asker, { kind: 'investigate', target: targetName, ...answer });
    broadcastState();
  });

  socket.on('detective:mode', (mode) => {
    if (!isMod(socket) || (mode !== 'auto' && mode !== 'manual')) return;
    detectiveMode = mode;
    socket.emit('notice', mode === 'auto' ? '🔍 Detectives now learn their results automatically at sunrise.' : '🔍 You now answer the Detective yourself.');
    broadcastState();
  });

  socket.on('bots:add', (n) => {
    if (!isMod(socket)) return;
    n = Math.max(1, Math.min(10, Number(n) || 1));
    if (bots().length + n > 30) return socket.emit('notice', 'That is a lot of bots. Remove some first.');
    addBots(n);
    broadcastState();
  });
  socket.on('bots:remove', () => {
    if (!isMod(socket)) return;
    removeBots();
    broadcastState();
  });

  socket.on('roles:config', (cfg = {}) => {
    if (!isMod(socket)) return;
    for (const r of ['werewolf', 'doctor', 'detective', 'officer', 'prostitute', 'prophet', 'demon', 'cupid', 'crookedcop', 'stalker', 'alien']) {
      const n = Number(cfg[r]);
      if (Number.isInteger(n) && n >= 0 && n <= 20) roleConfig[r] = n;
    }
    for (const r of MAFIA_ROLES) {
      const n = Number(cfg[r]);
      if (Number.isInteger(n) && n >= 0 && n <= 20) roleConfig[r] = r === 'godfather' ? Math.min(1, n) : n;
    }
    if (Number.isInteger(Number(cfg.psychopath))) roleConfig.psychopath = Math.max(0, Math.min(1, Number(cfg.psychopath)));
    if (Number.isInteger(Number(cfg.sicko))) roleConfig.sicko = Math.max(0, Math.min(1, Number(cfg.sicko)));
    if (typeof cfg.mafia === 'boolean') roleConfig.mafia = cfg.mafia;
    if (['auto', 'on', 'off'].includes(cfg.family)) roleConfig.family = cfg.family;
    if (['easy', 'normal', 'hard'].includes(cfg.difficulty)) roleConfig.difficulty = cfg.difficulty;
    if (typeof cfg.interrogate === 'boolean') roleConfig.interrogate = cfg.interrogate;
    for (const r of ['harley', 'ivy', 'clayface']) if (typeof cfg[r] === 'boolean') roleConfig[r] = cfg[r];
    broadcastState();
  });

  socket.on('roles:randomize', () => {
    if (!isMod(socket)) return;
    const err = randomizeRoles(gameState === 'assigning');
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  // Start a new game from the start menu.
  // New game from the start menu. With random roles it starts right away;
  // otherwise it waits while the moderator hands out roles by hand.
  socket.on('game:start', ({ randomize } = {}) => {
    if (!isMod(socket) || gameState !== 'waiting') return;
    if (randomize) {
      if (!dk() && roleConfig.werewolf < 1) return socket.emit('notice', 'Add at least one killer (Werewolf) to the roles first.');
      const err = randomizeRoles(true);
      if (err) return socket.emit('notice', err);
      return beginGame(true);
    }
    gameState = 'assigning';
    systemLobby('🎭 The moderator is handing out roles. The game starts soon…');
    broadcastState();
  });

  // Manual roles: start once at least one killer has a role.
  socket.on('game:begin', () => {
    if (!isMod(socket) || gameState !== 'assigning') return;
    if (dk() && ![...roles.values()].includes('dkjoker')) return socket.emit('notice', 'Give one player The Joker role first.');
    if (wolfCount() < 1) return socket.emit('notice', 'Give at least one player the Werewolf role first (one Werewolf plays as the Serial Killer).');
    const fam = familyProblem();
    if (fam) return socket.emit('notice', fam);
    syncFamily();
    beginGame(false);
  });

  // Back from handing out roles to the start menu.
  socket.on('game:cancel', () => {
    if (!isMod(socket) || gameState !== 'assigning') return;
    gameState = 'waiting';
    systemLobby('The moderator went back to the start menu.');
    broadcastState();
  });

  function beginGame(dealt, solo = false) {
    resetWin();
    soloGame = solo;
    gameState = 'running';
    aiNewGame(false);
    startWolves = wolfCount();
    nightNumber = 0;
    phase = 'day';
    phaseStartedAt = Date.now();
    io.emit('game:started');
    systemLobby('🎮 A new game has started! It is day.');
    // The moderator's test seat gets the role they picked for it.
    if (users.has(TEST_ID) && testRole && roleList().includes(testRole)) roles.set(key(users.get(TEST_ID).name), testRole);
    // Players without a role are Civilians; then everyone gets their final role at once.
    for (const u of users.values()) if (u.id !== moderatorId && !roles.has(key(u.name))) roles.set(key(u.name), 'civilian');
    announceRoleChanges(new Map(), true);
    systemLobby('Everyone has a secret role now. Yours is shown under your name. Tap My role in Talk to moderator to read what it does.');
    io.emit('phase:changed', { phase, silent: true });
    relicReset();
    if (gameMode === 'trials') tgStart();
    noteSides();
    broadcastState();
  }

  // ---- The Trials: card game ----
  const tgReply = (err) => {
    if (err) socket.emit('notice', err);
    broadcastState();
  };
  socket.on('tc:draw', () => me() && tg && tgReply(tgDraw(key(me().name))));
  socket.on('tc:play', ({ card, target } = {}) => me() && tg && tgReply(tgPlay(key(me().name), Number(card), String(target || ''))));
  socket.on('tc:end', () => {
    if (!me() || !tg) return;
    const k = key(me().name);
    if (!tgIsTurn(k)) return tgReply('It is not your turn.');
    if (!tg.played) return tgReply('Draw 2 cards, or play at least one card, before ending your turn.');
    tgEndTurn(k);
    tgReply(null);
  });
  socket.on('tc:reveal', (idx) => me() && tg && tgReply(tgReveal(key(me().name), Number.isInteger(idx) ? idx : null)));
  socket.on('tc:hex', (target) => me() && tg && tgReply(tgHex(key(me().name), String(target || ''))));
  socket.on('tc:dawn', (idx) => me() && tg && tgReply(tgDawnAnswer(key(me().name), Number.isInteger(idx) ? idx : null)));
  socket.on('tc:skip', () => {
    if (!isMod(socket) || !tg || tg.stage !== 'turns') return;
    systemLobby(`⏭️ The moderator skipped ${tgName(tg.seats[tg.turn])}'s turn.`);
    tg.reveal = null;
    tgNextTurn();
    broadcastState();
  });

  // End the game: wipe everything and go back to the start menu.
  socket.on('game:end', () => {
    if (!isMod(socket) || gameState === 'waiting') return;
    wipeEverything('The moderator ended the game.');
    broadcastState();
  });

  // The moderator removes a player from the game. Their role and protection are cleared.
  // Kick everyone and reset: all players (and bots) go back to the join screen,
  // everything is wiped and character picks are cleared.
  // After the tutorial (which runs on the player's own screen): send them everything as it really is.
  socket.on('resync', () => {
    const u = me();
    if (!u) return;
    socket.emit('lobby:history', lobby);
    sendOwnThread(socket);
    sendSeen(socket);
    socket.emit('ai:history', aiThread(u.name));
    socket.emit('wolf:history', denHistory(socket.id));
    socket.emit('phase:changed', { phase, silent: true });
    if (socket.id === moderatorId) sendModThreads();
    broadcastState();
  });
  // Settings → Code. "wipe": everyone else is sent back to the join screen, everything is reset, and
  // whoever typed it becomes the moderator. A way out when the game is stuck without a moderator.
  socket.on('code:enter', (code) => {
    const u = me();
    if (!u) return;
    if (String(code || '').trim().toLowerCase() !== 'wipe') return socket.emit('code:result', { ok: false, text: 'That code does nothing.' });
    removeTestSeat();
    modPlays = false;
    socket.leave(TEST_ID);
    moderatorId = null;
    mutedNames.delete(key(u.name));
    becomeModerator(socket);
    socket.emit('code:result', { ok: true, text: 'Everyone was kicked. You are the moderator now.' });
    kickEveryoneElse();
  });
  function kickEveryoneElse() {
    for (const u of [...users.values()]) {
      if (u.id === socket.id) continue;
      users.delete(u.id);
      if (u.bot) continue;
      const sock = io.sockets.sockets.get(u.id);
      sock?.emit('kicked', { reset: true });
      sock?.disconnect(true);
    }
    me().character = null;
    wipeEverything('The moderator reset the game.');
    lobby = [];
    io.emit('lobby:history', []);
    systemLobby('🔄 The game was reset. Waiting for players to join.');
    socket.emit('game:reset');
    broadcastState();
  }
  socket.on('mod:kickAll', () => {
    if (!isMod(socket)) return;
    kickEveryoneElse();
  });

  socket.on('mod:kick', (name) => {
    if (!isMod(socket)) return;
    const target = userByName(String(name || ''));
    if (!target || target.id === socket.id) return;
    const before = displayRoleMap();
    roles.delete(key(target.name));
    protectedNames.delete(key(target.name));
    wipeVotes.delete(target.id);
    if (trial && trial.open) trial.votes.delete(target.name);
    nightActions.delete(key(target.name));
    autoProtected.delete(key(target.name));
    manifestos.delete(key(target.name));
    callingCards.delete(key(target.name));
    if (target.bot) {
      users.delete(target.id);
    } else {
      target.kicked = true;
      const sock = io.sockets.sockets.get(target.id);
      sock?.emit('kicked');
      users.delete(target.id);
      sock?.disconnect(true);
    }
    announceRoleChanges(before);
    systemLobby(`${target.name} was kicked by the moderator.`);
    checkWipe();
    maybeAutoFinishTrial();
    broadcastState();
  });

  // The Sicko's tasks.
  socket.on('task:give', ({ to, text } = {}) => {
    const u = me();
    if (!u) return;
    if (silenced()) return socket.emit('notice', STONE_MSG);
    const err = sickoTaskGive(key(u.name), to, text);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  socket.on('task:judge', (verdict) => {
    const u = me();
    if (!u) return;
    const err = sickoTaskJudge(key(u.name), verdict === 'pass' || verdict === 'fail' ? verdict : null);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  // The Psychopath's blackmail: an unsigned note that goes to one player only.
  socket.on('blackmail:send', ({ to, text } = {}) => {
    const u = me();
    if (!u) return;
    if (silenced()) return socket.emit('notice', STONE_MSG);
    const err = blackmailSend(key(u.name), to, text);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('card:set', (text) => {
    const u = me();
    if (!u || !['serialkiller', 'psychopath'].includes(displayRole(u.name))) return;
    const t = typeof text === 'string' ? text.trim().slice(0, CARD_MAX) : '';
    if (t) callingCards.set(key(u.name), t);
    else callingCards.delete(key(u.name));
    socket.emit('notice', t ? '🃏 Calling card saved.' : 'Calling card removed.');
    broadcastState();
  });

  socket.on('manifesto:set', (text) => {
    const u = me();
    if (!u || isMod(socket)) return;
    if (killedNames.has(key(u.name)) || mutedNames.has(key(u.name))) return socket.emit('notice', 'You can no longer change your manifesto.');
    const t = typeof text === 'string' ? text.trim().slice(0, MANIFESTO_MAX) : '';
    if (t) manifestos.set(key(u.name), t);
    else manifestos.delete(key(u.name));
    socket.emit('notice', t ? '📜 Manifesto saved.' : 'Manifesto removed.');
    broadcastState();
  });

  // The moderator marks a player dead (or brings them back). Dead players can only talk to the moderator.
  socket.on('mod:kill', (name) => {
    if (!isMod(socket)) return;
    const target = userByName(String(name || ''));
    if (!target || target.id === moderatorId) return;
    const k = key(target.name);
    if (killedNames.has(k)) {
      killedNames.delete(k);
      mutedNames.delete(k);
      deathAt.delete(k);
      prophetRise.delete(k);
      pendingReveals = pendingReveals.filter((r) => key(r.victim) !== k);
      systemLobby(`✨ ${target.name} is back among the living.`);
      return broadcastState();
    }
    killedNames.add(k);
    mutedNames.add(k);
    deathAt.set(k, now());
    nightActions.delete(k);
    prophetDied(k, 'kill', dayNumber());
    const reveal = { victim: target.name, card: callingCardFor(target.name) };
    if (phase === 'night') {
      pendingReveals.push(reveal); // discovered at sunrise
      socket.emit('notice', `${target.name} is dead. It will be revealed when day starts.`);
    } else {
      // A daytime death gets its own pop-up for everyone.
      io.emit('death:shown', { victim: target.name, wolf: isWerewolf(target.name) && !hardMode() });
      revealDeath(reveal);
    }
    broadcastState();
  });

  socket.on('arrest:choose', (target) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = makeArrest(u.name, String(target || ''));
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('night:choose', (target) => {
    const u = me();
    if (!u || isMod(socket)) return;
    // Relics: whoever went exploring tonight has no time left for their ability.
    if (gameMode === 'relics' && explore.has(key(u.name))) return socket.emit('notice', 'You went exploring tonight, so you cannot use your ability.');
    const err = setNightAction(u.name, target ? String(target) : null);
    if (err) return socket.emit('notice', err);
    if (actionKindFor(u.name) === 'kill' && target) {
      for (const b of bots()) if (actionKindFor(b.name) === 'kill' && livingWolves().includes(key(b.name))) setNightAction(b.name, String(target));
    }
    broadcastState();
  });

  socket.on('protect:toggle', (name) => {
    if (!isMod(socket)) return;
    const k = key(String(name || ''));
    if (!userByName(k) && !roles.has(k)) return;
    if (protectedNames.has(k)) protectedNames.delete(k);
    else protectedNames.add(k);
    broadcastState();
  });

  // ---- Wolf den ----
  socket.on('wolf:send', (text) => {
    const u = me();
    const t = cleanText(text);
    const mob = hasMafiaAccess(seatId(socket.id));
    if (!u || !t || (!mob && !hasWolfAccess(seatId(socket.id)))) return;
    if (!isMod(socket)) {
      if (phase !== 'night') return socket.emit('notice', mob ? 'The Mafia only meets at night.' : dk() ? 'Amusement Mile only opens at night.' : 'The wolf den only opens at night.');
      if (mutedNames.has(key(u.name))) return socket.emit('notice', 'You are muted. You can only talk to the moderator.');
    }
    if (mob) pushMafia(msg(u.name, t));
    else pushWolf(msg(u.name, t, { moderator: isMod(socket) }));
  });

  // ---- Phase ----
  socket.on('phase:set', (p) => {
    if (!isMod(socket) || (p !== 'day' && p !== 'night')) return;
    if (gameState !== 'running') return socket.emit('notice', 'Start a new game first.');
    setPhaseServer(p);
  });

  // ---- Trial ----
  socket.on('trial:start', (name) => {
    if (!isMod(socket)) return;
    if (gameState !== 'running') return socket.emit('notice', 'Start a new game first.');
    const target = userByName(String(name || ''));
    if (!target) return socket.emit('notice', 'That player is not online.');
    if (target.id === moderatorId) return socket.emit('notice', 'The moderator cannot be put on trial.');
    if (trial && trial.open) return socket.emit('notice', 'A trial is already running.');
    trial = { accusedName: target.name, votes: new Map(), open: true, result: null, startedAt: now() };
    io.emit('trial:started', { accused: target.name });
    scheduleBotVotes();
    systemLobby(`${target.name} is on trial! Vote guilty or innocent.`);
    broadcastState();
  });

  socket.on('trial:vote', (vote) => {
    const u = me();
    if (!u || !trial || !trial.open || (vote !== 'guilty' && vote !== 'innocent')) return;
    if (!eligibleVoters().some((v) => v.id === u.id)) return socket.emit('notice', 'You cannot vote in this trial.');
    trial.votes.set(u.name, vote);
    maybeAutoFinishTrial();
    broadcastState();
  });

  socket.on('trial:end', () => {
    if (!isMod(socket)) return;
    finishTrial();
    broadcastState();
  });

  socket.on('trial:cancel', () => {
    if (!isMod(socket) || !trial) return;
    const wasOpen = trial.open;
    const name = trial.accusedName;
    trial = null;
    io.emit('trial:cleared');
    if (wasOpen) systemLobby(`The trial of ${name} was cancelled.`);
    broadcastState();
  });

  // ---- Wipe votes ----
  socket.on('wipe:vote', () => {
    if (!me()) return;
    if (isMod(socket)) {
      // The moderator doesn't vote, but can wipe straight away when there are no players to ask.
      if (wipeVoters().length === 0) wipeEverything('The moderator started over.');
      else socket.emit('notice', 'The players vote to wipe. You don\'t need to.');
    } else if (wipeVotes.has(seatId(socket.id))) wipeVotes.delete(seatId(socket.id));
    else wipeVotes.add(seatId(socket.id));
    checkWipe();
    broadcastState();
  });

  // ---- Relics: the merchant ----
  socket.on('merchant:buy', (id) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = merchantBuy(key(u.name), String(id || ''));
    socket.emit('notice', err || `🛒 Bought: ${RELIC_ITEMS[id].icon} ${RELIC_ITEMS[id].name}.`);
    broadcastState();
  });
  socket.on('merchant:bid', (amount) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = merchantBid(key(u.name), amount);
    socket.emit('notice', err || '🛒 Your bid is in. You only pay if you win.');
    broadcastState();
  });

  // ---- Relics: go exploring tonight ----
  socket.on('relic:explore', (loc) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = relicExplore(u.name, loc ? String(loc) : null, u.id === TEST_ID || godMode.has(key(u.name)));
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  // Picking up a note in the place you are exploring tonight.
  socket.on('relic:note', (id) => {
    const u = me();
    if (!u || isMod(socket) || gameMode !== 'relics' || gameState !== 'running') return;
    const k = key(u.name);
    const loc = RELIC_NOTES[String(id)];
    if (!loc || isDeadKey(k) || explore.get(k) !== loc) return;
    if (!notesFound.has(k)) notesFound.set(k, new Set());
    notesFound.get(k).add(String(id));
    broadcastState();
  });

  // The moderator hands a player an item (or coins), to test things or steer the game.
  // God mode: the moderator frees a player of every limit on exploring (no key, no rest, as often as they like).
  socket.on('mod:god', (d) => {
    if (socket.id !== moderatorId || gameMode !== 'relics' || gameState !== 'running') return;
    const k = key(String(d?.to || ''));
    const to = userByName(k);
    if (!roles.has(k) || (to && to.id === moderatorId)) return socket.emit('notice', 'Pick a player.');
    const on = d?.on === undefined ? !godMode.has(k) : !!d.on;
    if (on) godMode.add(k);
    else godMode.delete(k);
    if (to && !to.bot) io.to(to.id).emit('notice', on ? '⚡ The moderator gave you god mode: explore anywhere, as often as you like.' : 'God mode is off again.');
    socket.emit('notice', `God mode ${on ? 'on' : 'off'} for ${to?.name || k}.`);
    broadcastState();
  });
  // (the moderator can do this while playing the test seat too)
  socket.on('mod:giveItem', (d) => {
    if (socket.id !== moderatorId || gameMode !== 'relics' || gameState !== 'running') return;
    const k = key(String(d?.to || ''));
    const to = userByName(k);
    if (!roles.has(k) || (to && to.id === moderatorId)) return socket.emit('notice', 'Pick a player.');
    const id = String(d?.item || '');
    const who = to?.name || k;
    if (id === 'coins') {
      coins.set(k, (coins.get(k) || 0) + 500);
      if (to && !to.bot) io.to(to.id).emit('notice', '🪙 The moderator gave you 500 coins.');
      socket.emit('notice', `Gave ${who} 500 coins.`);
    } else {
      if (!RELIC_ITEMS[id]) return socket.emit('notice', 'Unknown item.');
      giveItem(k, id);
      if (to && !to.bot) io.to(to.id).emit('notice', `🎁 The moderator gave you: ${RELIC_ITEMS[id].name}.`);
      socket.emit('notice', `Gave ${who}: ${RELIC_ITEMS[id].name}.`);
    }
    broadcastState();
  });

  socket.on('book:ask', (d) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = bookAsk(u.name, String(d?.to || ''), d?.q);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  socket.on('book:reveal', (d) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = bookReveal(u.name, String(d?.to || ''));
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  socket.on('book:answer', (d) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = bookAnswer(u.name, d?.id, d?.a);
    if (err) return socket.emit('notice', err);
    socket.emit('notice', '📕 Your answer was carried back to the living.');
    broadcastState();
  });

  socket.on('coffee:use', () => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = coffeeUse(u.name);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('forbidden:use', () => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = forbiddenUse(u.name);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  socket.on('flute:use', () => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = fluteUse(u.name);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  socket.on('stone:use', () => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = stoneUse(u.name);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('grimoire:use', (d) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = grimoireUse(u.name, String(d?.to || ''), String(d?.look || ''));
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('paw:wish', (d) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = pawWish(u.name, String(d?.wish || ''), d?.target ? String(d.target) : null);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  // The test seat can hand itself any item, or coins.
  socket.on('test:give', (item) => {
    const u = me();
    if (!u || u.id !== TEST_ID || gameMode !== 'relics' || gameState !== 'running') return;
    const k = key(u.name);
    const id = String(item || '');
    if (id === 'coins') coins.set(k, (coins.get(k) || 0) + 500);
    else if (RELIC_ITEMS[id]) giveItem(k, id);
    else return;
    socket.emit('notice', id === 'coins' ? '🪙 You gave yourself 500 coins.' : `🎁 You gave yourself: ${RELIC_ITEMS[id].name}.`);
    broadcastState();
  });

  // The manor's secret: a symbol found on the cameras, and the box in the red room.
  socket.on('relic:symbol', (n) => {
    const u = me();
    if (!u || isMod(socket)) return;
    manorSymbol(u.name, Number(n));
    broadcastState();
  });
  socket.on('relic:tape', () => {
    const u = me();
    if (!u || isMod(socket) || gameMode !== 'relics' || gameState !== 'running') return;
    tapeSeen.add(key(u.name));
    broadcastState();
  });
  socket.on('relic:scared', () => {
    const u = me();
    if (!u || isMod(socket)) return;
    if (manorDone && inManorTonight(key(u.name))) manorScared = true;
    broadcastState();
  });
  socket.on('relic:vase', (take) => {
    const u = me();
    if (!u || isMod(socket)) return;
    hutVase(u.name, !!take);
    broadcastState();
  });
  socket.on('relic:eye', () => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = manorTakeEye(u.name);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('relic:give', (d) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = relicGive(u.name, String(d?.item || ''), String(d?.to || ''));
    if (err) return socket.emit('notice', err);
    socket.emit('notice', `🎁 You gave it to ${userByName(key(String(d.to)))?.name || d.to}.`);
    broadcastState();
  });

  socket.on('relic:plan', (choice) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const err = wolfPlanVote(u.name, String(choice));
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  // ---- The Alien turns a player ----
  socket.on('bagman:pick', (names) => {
    const u = me();
    if (!u || isMod(socket)) return;
    if (silenced()) return socket.emit('notice', STONE_MSG);
    const err = bagChoose(key(u.name), names);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });
  socket.on('mossad:cover', (on) => {
    const u = me();
    if (!u || isMod(socket)) return;
    if (on && silenced()) return socket.emit('notice', STONE_MSG);
    const err = coverSet(key(u.name), !!on);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  socket.on('alien:infect', (name) => {
    const u = me();
    if (!u || isMod(socket)) return;
    if (name && silenced()) return socket.emit('notice', STONE_MSG);
    const err = alienChoose(key(u.name), name ? String(name) : null);
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  // ---- The Crooked Cop's forged manifesto ----
  socket.on('forge:set', ({ target, text } = {}) => {
    const u = me();
    if (!u || isMod(socket)) return;
    const k = key(u.name);
    if (roles.get(k) !== 'crookedcop' || gameState !== 'running') return;
    if (isDeadKey(k)) return socket.emit('notice', 'You are dead and can no longer change the forgery.');
    if (forged?.used) return socket.emit('notice', 'The forged manifesto has already been found. It can no longer be changed.');
    const t = typeof text === 'string' ? text.trim().slice(0, MANIFESTO_MAX) : '';
    if (!forged) {
      const pick = mayorCandidates().find((n) => key(n) === key(String(target || '')) && key(n) !== k);
      if (!pick) return socket.emit('notice', 'Pick a living player to forge a manifesto for.');
      forged = { by: k, target: key(pick), text: t };
      if (moderatorId) io.to(moderatorId).emit('notice', `🕴️ The Crooked Cop forged a manifesto for ${pick}.`);
      socket.emit('notice', `🕴️ You forged a manifesto for ${pick}. You can rewrite it until they die.`);
    } else {
      forged.text = t;
      socket.emit('notice', '🕴️ Forged manifesto saved.');
    }
    broadcastState();
  });

  // ---- Cupid ----
  socket.on('cupid:link', ({ a, b } = {}) => {
    const u = me();
    if (!u) return;
    if (silenced()) return socket.emit('notice', STONE_MSG);
    const err = cupidLink(u.name, String(a || ''), String(b || ''));
    if (err) return socket.emit('notice', err);
    broadcastState();
  });

  // ---- Mayor vote (Civilians) ----
  socket.on('mayor:vote', (name) => {
    const u = me();
    if (!u || mayor || gameState !== 'running') return;
    const k = key(u.name);
    if (!isCivilianVoter(k)) return socket.emit('notice', 'Only living Civilians can vote for the mayor.');
    if (name === null) mayorVotes.delete(k);
    else {
      const c = mayorCandidates().find((n) => key(n) === key(String(name || '')));
      if (!c) return;
      mayorVotes.set(k, c);
      scheduleBotMayorVotes();
    }
    checkMayor();
    broadcastState();
  });

  // ---- "Seen by" ----
  // A player's screen says which message they have read up to, in the lobby or their moderator chat.
  socket.on('seen', ({ channel, thread, id } = {}) => {
    const u = me();
    if (!u || !Number.isInteger(id) || id < 1 || id >= nextMsgId) return;
    if (channel === 'lobby') {
      if ((seenLobby.get(u.name) || 0) >= id) return;
      seenLobby.set(u.name, id);
      io.emit('seen', { channel: 'lobby', name: u.name, id });
    } else if (channel === 'mod') {
      const k = isMod(socket) ? key(String(thread || '')) : key(u.name);
      if (!modThreads.has(k)) return;
      if (!seenMod.has(k)) seenMod.set(k, new Map());
      if ((seenMod.get(k).get(u.name) || 0) >= id) return;
      seenMod.get(k).set(u.name, id);
      const payload = { channel: 'mod', thread: k, name: u.name, id };
      const member = userByName(k);
      if (member) io.to(member.id).emit('seen', payload);
      if (moderatorId && moderatorId !== member?.id) io.to(moderatorId).emit('seen', payload);
    }
  });

  // ---- Look for everyone (moderator) ----
  socket.on('display:set', (patch = {}) => {
    if (!isMod(socket)) return;
    if (['pixel', 'video'].includes(patch.background)) display.background = patch.background;
    if (typeof patch.filters === 'boolean') display.filters = patch.filters;
    if (typeof patch.batman === 'boolean') display.batman = patch.batman;
    broadcastState();
  });

  // ---- Game mode (only between games) ----
  socket.on('mode:set', (mode) => {
    if (!isMod(socket) || !['classic', 'darkknight', 'trials', 'relics', 'sicko'].includes(mode) || mode === gameMode) return;
    if (gameState !== 'waiting') return socket.emit('notice', 'End the game before changing the game mode.');
    gameMode = mode;
    tgStop();
    relicReset();
    // Roles from the other mode don't carry over.
    const before = displayRoleMap();
    roles = new Map();
    disguises = new Map();
    announceRoleChanges(before);
    systemLobby(dk() ? '🦇 Game mode: The Dark Knight. Gotham needs you.' : gameMode === 'trials' ? '🕯️ Game mode: The Trials. Take your seat at the table.' : gameMode === 'relics' ? '🧭 Game mode: Relics. The night hides more than wolves.' : gameMode === 'sicko' ? '🌀 Game mode: Sicko. One of you is not well.' : '🏡 Game mode: Original.');
    broadcastState();
  });
  // Clayface picks which role The Batman sees when investigating him.
  socket.on('clayface:disguise', (role) => {
    const u = me();
    if (!u || roles.get(key(u.name)) !== 'clayface' || !CLAY_OPTIONS.includes(role)) return;
    if (isDeadKey(key(u.name))) return socket.emit('notice', 'You can no longer change your disguise.');
    disguises.set(key(u.name), role);
    socket.emit('notice', `🥸 Disguise set: The Batman will see you as ${DK_LABEL[role]}.`);
    broadcastState();
  });

  // ---- AI helper ----
  socket.on('ai:ask', (text) => {
    const u = me();
    if (!u || u.bot) return;
    try {
      aiAsk(u, text);
    } catch (e) {
      console.error('AI question failed:', e);
      socket.emit('notice', 'Something went wrong with the AI. Try again.');
    }
  });
  // The My role button: the fixed explanation, instant and free.
  socket.on('ai:myrole', () => {
    const u = me();
    if (!u) return;
    const view = ai.playerView(aiGame(), u.name);
    aiPush(u.name, { id: nextAiId++, role: 'assistant', text: ai.myRoleAnswer(view), ts: now(), game: aiGameNo, fixed: true });
  });

  socket.on('disconnect', () => {
    if (moderatorId === socket.id) removeTestSeat();
    const u = me();
    if (!u) return;
    users.delete(socket.id);
    wipeVotes.delete(socket.id);
    if (moderatorId === socket.id) {
      moderatorId = null;
      systemLobby(`${u.name} (moderator) left. Someone can take over as moderator.`);
    } else {
      systemLobby(`${u.name} left.`);
    }
    // When the last real person leaves, clear out the test bots too.
    if (humans().length === 0) removeBots();
    // Someone leaving can complete a vote.
    checkWipe();
    maybeAutoFinishTrial();
    broadcastState();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Chatroom running at http://localhost:${PORT}`));
