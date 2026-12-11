// What the Relics tutorial says and points at, step by step. The recorded game it plays is in
// tutorial-relics.json; "play" names the piece of the recording shown when a step starts.
(() => {
  const seen = (e) => e && e.getClientRects().length && e.getBoundingClientRect().width > 0;
  const q = (sel, text) => () => [...document.querySelectorAll(sel)].find((e) => seen(e) && (!text || e.textContent.includes(text)));
  const tab = (name) => q('.rb-tab, .rp-tab', name);
  // Phones have their own Abilities page, with other names on the buttons.
  const phone = () => isPhone();
  const nav = (id, title) => () => (phone() ? [...document.querySelectorAll('.rp-card')].find((c) => seen(c) && c.querySelector('b')?.textContent.trim() === title) : q('#' + id)());
  const closeAll = () => {
    for (let i = 0; i < 12; i++) try { closeModal(); } catch {}
    for (const x of document.querySelectorAll('.rp-close')) if (seen(x)) x.click();
  };
  const modalOpen = () => !document.getElementById('modal').classList.contains('hidden');
  const card = q('#modal .modal-card');
  const modalBtn = q('#modal .actions .btn-primary, #modal .actions .btn');

  Tut.scripts.relics = () => [
    { title: 'Welcome to Calling Card', text: 'This is a practice round. The other villagers are scripted, nobody else can see it, and nothing you do here counts.\n\nFollow the glowing box and the arrow.', wait: 'next' },

    // ---- game one: a villager ----
    { play: 'start', target: modalBtn, title: 'Your role', text: 'Every game starts by handing you a secret role. This time you are a Civilian: no powers, but your voice and your vote. Find the killer before the village runs out of people.\n\nPress the button to close the card.', wait: 'click' },
    { before: closeAll, clear: true, target: tab('Abilities'), title: 'Abilities', text: 'Everything you can do is kept here. Press Abilities.', wait: 'click' },
    { target: nav('mayorNav', 'Mayor'), title: 'The mayor', text: () => 'Every game the village elects a mayor. Press ' + (phone() ? 'Mayor.' : 'Mayor vote.'), wait: 'click', lost: () => tab('Abilities')()?.click() },
    { target: q('.mayor-row', 'Astrid'), title: 'Vote for someone you trust', text: 'The mayor\'s vote counts twice in every trial, so give yours to somebody you believe is innocent. Astrid seems honest. Press her name.', wait: { emit: 'mayor:vote' }, lost: () => !modalOpen() && openMayorBox() },
    { play: ['voted', 'trial1'], before: closeAll, target: q('.btn-success', 'nnocent'), title: 'A trial', text: 'Your vote is in. Now Bjorn has been put on trial. Everyone alive votes guilty or innocent, and the majority decides.\n\nThere is no proof against Bjorn. Press Innocent.', wait: { emit: 'trial:vote', arg: 'innocent', delay: 600 } },
    { play: 'innocent', target: modalBtn, title: 'The verdict', text: 'Most of the village agreed with you, so Bjorn walks free. Close the verdict.', wait: 'click' },
    { play: 'mayor', before: closeAll, target: card, title: 'You are the mayor', text: 'While that went on, the others voted for you. You are now the mayor: from here on your vote in a trial counts as two.', wait: 'next', at: 'bottom' },
    { play: 'trial2', before: closeAll, target: q('.btn-danger', 'uilty'), title: 'How the village kills', text: 'Cora is on trial, and her story keeps changing. If most votes say guilty, the accused is executed. That is the only way the village can kill.\n\nPress Guilty. As mayor, your vote counts twice.', wait: { emit: 'trial:vote', arg: 'guilty', delay: 600 } },
    { play: 'guilty', target: modalBtn, title: 'Executed', text: 'Guilty. Cora is dead, and the list shows how everybody voted. Close the verdict.', wait: 'click', scroll: true },
    { play: 'trial3', before: closeAll, title: 'Now it is you', text: 'The village has turned on you. You cannot vote in your own trial: all you can do is talk your way out of it.\n\nThis time it will not be enough.', wait: 'next', at: 'bottom' },
    { play: 'dead', target: modalBtn, title: 'Guilty', text: 'The village voted you guilty. Close the verdict.', wait: 'click' },
    { before: closeAll, title: 'You are dead', text: 'The dead cannot talk to the living. Your chat is muted, and the only one you can still write to is the moderator, unless a living player has an ability that lets them reach the dead.\n\nYou can still watch the rest of the game.', wait: 'next' },

    // ---- game two: the killer ----
    { play: 'wolf', target: modalBtn, title: 'A new game', text: 'New game, new role. This time you are the killer: get rid of the village, one night at a time, without being caught.\n\nClose the card.', wait: 'click' },
    { before: closeAll, clear: true, target: tab('Abilities'), title: 'Before the first night', text: 'Press Abilities.', wait: 'click' },
    { target: nav('cardNav', 'Card'), title: 'The calling card', text: () => 'A killer leaves a calling card. Press ' + (phone() ? 'Card.' : 'Calling card.'), wait: 'click', lost: () => tab('Abilities')()?.click() },
    { target: q('#modal textarea'), title: 'Sign your work', text: 'Write a short message here. It is left beside every one of your victims for the whole village to read: taunt them, or frame somebody.', wait: { until: () => (document.querySelector('#modal textarea')?.value || '').trim().length > 1 }, lost: () => openNoteEditor('card') },
    { target: q('#modal .cc-save'), title: 'Leave it', text: 'Good. You can keep writing. When you are happy with it, press Leave Calling Card.', wait: { emit: 'card:set', swap: 'The night belongs to me.' }, lost: () => openNoteEditor('card') },
    { play: ['card', 'night1'], before: closeAll, target: q('.plan-tile.plan-red'), title: 'Night', text: 'Night has fallen. The village sleeps, and the killer chooses: stay and kill, or go out exploring.\n\nPress Kill.', wait: { emit: 'relic:plan', arg: 'kill' }, lost: () => !modalOpen() && openModal(buildPlanBox) },
    { play: 'plan1', before: closeAll, clear: true, target: tab('Abilities'), title: 'Your night action', text: 'Night actions are under Abilities too. Press it.', wait: 'click' },
    { target: nav('actionNav', 'Kill'), title: 'Kill', text: 'Press Kill to choose a victim.', wait: 'click', lost: () => tab('Abilities')()?.click() },
    { target: q('.ap-pick', 'Bjorn'), title: 'Choose your victim', text: 'Whoever you pick is attacked when the night ends. You can change your mind until then.\n\nPress Bjorn.', wait: { emit: 'night:choose', arg: 'Bjorn', delay: 700 }, lost: () => nav('actionNav', 'Kill')()?.click() || (phone() && tab('Abilities')()?.click()) },
    { play: ['kill', 'day2'], before: closeAll, target: modalBtn, title: 'Morning', text: 'Every morning starts with the news of the night. Nobody died. Close it.', wait: 'click' },
    { target: card, title: 'Nobody died', text: 'Then you are told how your own night went. Bjorn survived: a doctor can protect one player each night, and last night the doctor chose Bjorn.\n\nA kill is never certain.', wait: 'next' },

    // ---- exploring ----
    { play: 'night2', before: closeAll, target: q('.plan-tile.pic-explore'), title: 'The second night', text: 'This is what makes Relics different: instead of using your ability, you can slip out and search for coins and objects.\n\nPress Explore.', wait: { emit: 'relic:plan', arg: 'explore' }, lost: () => !modalOpen() && openModal(buildPlanBox) },
    { play: 'plan2', before: closeAll, clear: true, target: tab('Abilities'), title: 'Explore', text: 'You find exploring under Abilities. Press it.', wait: 'click' },
    { target: nav('relicNav', 'Explore'), title: 'Explore', text: 'Press Explore.', wait: 'click', lost: () => tab('Abilities')()?.click() },
    { target: q('.relic-spot[aria-label="Forest"]'), title: 'Pick a place', text: 'Each place hides different things, and some are more dangerous than others. If other players go to the same place, you will see each other.\n\nPress the Forest.', wait: 'click', lost: () => !modalOpen() && openRelicBox() },
    { target: q('.ex-spot.slot-b'), title: 'Search one spot', text: 'You only have time to search one spot per night, and you cannot turn back once you have. Press this one.', wait: { emit: 'relic:explore', delay: 300 }, scroll: false },
    { play: 'explored', target: q('#modal .modal-card'), pad: 0, title: 'What did you find?', text: 'Tap the chest to open it, then press Next until you are back in the village.', wait: { until: () => !modalOpen() }, at: 'top' },
    { target: q('.rb-coins, .coin-pill'), title: '500 coins', text: 'Your coins are shown here. Coins are for the shopkeeper.', wait: 'next' },

    // ---- the shopkeeper ----
    { play: 'day3', before: closeAll, target: modalBtn, title: 'Morning', text: 'The news of the night: nobody died. Close it.', wait: 'click' },
    { target: card, title: 'Your night', text: 'You went exploring, so you killed nobody. Exploring always costs you your night action.', wait: 'next' },
    { before: closeAll, clear: true, target: '#merchantGuy', title: 'The shopkeeper', text: 'Every third day the shopkeeper walks into the village. He sells a handful of objects and leaves again at nightfall, so spend while you can.\n\nPress him to see what he has.', wait: { until: () => !!document.querySelector('#modal:not(.hidden) .merchant-box') }, scroll: false },
    { target: q('.shop-buy'), title: 'Buy the coffee', text: 'Today he only has coffee. It costs 300 coins. Press the price to buy it.', wait: { emit: 'merchant:buy', delay: 500 }, lost: () => !modalOpen() && openModal(buildMerchantBox) },
    { play: 'bought', before: closeAll, clear: true, target: tab('Items'), title: 'Your objects', text: 'What you own is kept under Items. Press it.', wait: 'click' },
    { target: () => (phone() ? q('.rs-use')() || q('.rs-tile:not(.rs-more)', 'Coffee')() : q('#modal .give-btn', 'Use')() || (modalOpen() ? null : q('.ri-row .ri-use', 'Use')())), title: 'Use it', text: () => 'Objects do nothing until you use them. Press ' + (phone() ? 'Drink the coffee.' : 'Use.'), wait: 'click', lost: () => !modalOpen() && !q('.rp-sheet')() && tab('Items')()?.click() },
    { target: q('.coffee-box .btn-primary'), title: 'Coffee', text: 'Coffee keeps you awake for one night: in the morning you learn who came to your house. Press Drink it.', wait: { emit: 'coffee:use', delay: 500 }, lost: () => !modalOpen() && openCoffeeBox() },

    // ---- results ----
    { play: 'coffee', before: closeAll, target: modalBtn, title: 'Wide awake', text: 'The cup is empty. Tonight you will see who comes to your door. Close it.', wait: 'click' },
    { play: ['night3', 'visited'], before: closeAll, clear: true, title: 'The third night', text: 'Night again. This time you stay home, wide awake, and listen.', wait: 'next' },
    { play: 'day4', before: closeAll, target: modalBtn, title: 'Morning', text: 'Nobody died last night. Close the news to see what the coffee showed you.', wait: 'click' },
    { target: card, title: 'A visitor', text: 'Somebody came to your house in the night: Dag. The coffee does not tell you why. That part you have to work out yourself.', wait: 'next' },
    { before: closeAll, clear: true, target: tab('Abilities'), title: 'Read it again later', text: 'Missed it? Everything you learn is saved. Press Abilities.', wait: 'click' },
    ...(phone() ? [{ target: nav('', 'Results'), title: 'Results', text: 'Press Results.', wait: 'click', lost: () => tab('Abilities')()?.click() }] : []),
    { target: () => q(phone() ? '#resultsPop' : '#sideBox')(), title: 'Night actions and results', text: 'This is your log: what you did each night and what you found out, newest first. The coffee showed you that Dag came to your house. Why would he do that?', wait: 'next', lost: () => !phone() && tab('Abilities')()?.click() },

    // ---- manifestos and clues ----
    { play: 'death', before: closeAll, target: modalBtn, title: 'A death', text: 'Astrid has died during the day. Close it.', wait: 'click' },
    { target: card, title: 'A manifesto', text: 'Astrid had written a manifesto: last words that the whole village gets to read when the writer dies.', wait: 'next' },
    { before: () => { closeAll(); if (phone()) tab('Lobby')()?.click(); }, clear: true, target: q('.clue-tiles'), title: 'Public evidence', text: 'Manifestos, calling cards and other evidence that everyone has seen are collected here, under Clues. They stay for the rest of the game.', wait: 'next' },
    { target: q('.tile.manifesto'), title: 'Astrid\'s manifesto', text: 'Press it to read it again.', wait: 'click', lost: () => { const h = document.querySelector('.tiles-head'); if (h && Date.now() - (h._tut || 0) > 1200) { h._tut = Date.now(); h.click(); } } },
    { target: modalBtn, title: 'Evidence', text: 'A manifesto can be true, or a lie written by a killer. Close it.', wait: 'click' },
    { before: () => { closeAll(); document.body.classList.add('tut-noclues'); }, clear: true, target: tab('Abilities'), title: 'Write your own', text: 'One last thing. Press Abilities.', wait: 'click' },
    { target: nav('manifestoNav', 'Your will'), title: 'Manifesto', text: () => (phone() ? 'Your manifesto is called Your will here. Press it.' : 'Press Manifesto.'), wait: 'click', lost: () => tab('Abilities')()?.click() },
    { target: q('#modal textarea'), title: 'Your last words', text: 'Write what the village should know if you die: who you suspect, or a lie that protects you. Nobody sees it while you live.', wait: { until: () => (document.querySelector('#modal textarea')?.value || '').trim().length > 1 }, lost: () => openNoteEditor('manifesto') },
    { target: q('#modal .mf-save'), title: 'Save it', text: 'You can change it as often as you like while you are alive. Press Leave Manifesto.', wait: { emit: 'manifesto:set', swap: 'I am a Civilian. If I die, look at who voted against me.' }, lost: () => openNoteEditor('manifesto') },
    { play: 'manifesto', before: closeAll, title: 'That is the game', text: 'You now know how to vote, how trials and the mayor work, how the killer hunts, how to explore, shop and use objects, and where to find your results and the evidence.\n\nGood luck out there.', wait: 'next', last: true },
  ];
})();
