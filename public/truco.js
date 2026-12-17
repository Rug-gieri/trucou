(() => {
  const { RANKS, SUITS, BET_STEPS, BET_NAMES, buildDeck, getCardPower: sharedGetCardPower } = window.TrucoRules;

  const state = {
    mode: 'bot', // 'bot' | 'online'
    oppCardCount: 3,
    scoreUs: 0,
    scoreThem: 0,
    quedasUs: 0,
    quedasThem: 0,
    dealer: 'them', // alternates each hand
    turn: 'us',
    handValue: 1,
    pendingBet: null, // { value, by: 'us' | 'them' }
    lastBettor: null,
    vira: null,
    manilhaRank: null,
    playerHand: [],
    botHand: [],
    roundIndex: 0,
    roundResults: [], // 'us' | 'them' | 'tie'
    playedUs: null,
    playedThem: null,
    coverNext: false,
    selectedCardIndex: null,
    isMaoDeOnze: false,
    isMaoDeFerro: false,
    locked: false,
  };

  // DOM Elements
  const elScoreUs = document.getElementById('score-us');
  const elScoreThem = document.getElementById('score-them');
  const elMobileScoreUs = document.getElementById('mobile-score-us');
  const elMobileScoreThem = document.getElementById('mobile-score-them');
  const elMobileQuedasUs = document.getElementById('mobile-quedas-us');
  const elMobileQuedasThem = document.getElementById('mobile-quedas-them');
  const elMobileHandValue = document.getElementById('mobile-hand-value');
  const elMobileRoundDots = document.querySelectorAll('#mobile-round-dots .dot');
  const elMobileOppName = document.getElementById('mobile-opp-name');
  const elQuedasUs = document.getElementById('quedas-us');
  const elQuedasThem = document.getElementById('quedas-them');
  const elHandValue = document.getElementById('hand-value');
  const elRoundDots = document.querySelectorAll('#round-dots .dot');
  const elOppHand = document.getElementById('opponent-hand');
  const elPlayerHand = document.getElementById('player-hand');
  const elVira = document.getElementById('vira-card');
  const elManilhaHint = document.getElementById('manilha-hint');
  const elPlayedUs = document.getElementById('played-us');
  const elPlayedThem = document.getElementById('played-them');
  const elBanner = document.getElementById('table-banner');
  const elLog = document.getElementById('game-log');
  const elOppStatus = document.getElementById('opp-status');
  const toggleMute = document.getElementById('toggle-mute');

  // Web Audio API Sound Effects
  let audioCtx = null;
  let isMuted = localStorage.getItem('truco-mute') === '1';
  if (toggleMute) {
    toggleMute.checked = isMuted;
    toggleMute.addEventListener('change', () => {
      isMuted = toggleMute.checked;
      localStorage.setItem('truco-mute', isMuted ? '1' : '0');
    });
  }

  function playSound(type) {
    if (isMuted) return;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'card') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(90, now + 0.08);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.09);
      } else if (type === 'truco') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.18);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.23);
      } else if (type === 'win') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.1);
        osc.frequency.setValueAtTime(783.99, now + 0.2);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.start(now);
        osc.stop(now + 0.4);
      } else if (type === 'lose') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(330, now);
        osc.frequency.exponentialRampToValueAtTime(196, now + 0.28);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.start(now);
        osc.stop(now + 0.32);
      }
    } catch {
      // Ignore audio errors
    }
  }

  let botTurnTimer = null;
  let roundResolveTimer = null;
  let newHandTimer = null;
  let botBetTimer = null;
  let homeOpen = false;
  let opponentReconnectInterval = null;

  function clearOpponentReconnectCountdown() {
    if (opponentReconnectInterval) {
      clearInterval(opponentReconnectInterval);
      opponentReconnectInterval = null;
    }
  }

  function clearPendingTimers() {
    clearTimeout(botTurnTimer);
    clearTimeout(roundResolveTimer);
    clearTimeout(newHandTimer);
    clearTimeout(botBetTimer);
    botTurnTimer = null;
    roundResolveTimer = null;
    newHandTimer = null;
    botBetTimer = null;
  }
  const elThemLabel = document.getElementById('them-label');
  const elOppName = document.getElementById('opp-name');
  const elOppTag = document.getElementById('opp-tag');
  const elOppArea = document.querySelector('.opponent-area');
  const elUserArea = document.querySelector('.user-area');
  const elTurnIndicator = document.getElementById('turn-indicator');
  const elTurnIndicatorText = document.getElementById('turn-indicator-text');
  const elSlotLabelThem = document.getElementById('slot-label-them');
  const elSlotLabelUs = document.getElementById('slot-label-us');
  const elPlayedSlotUs = elPlayedUs ? elPlayedUs.closest('.played-slot') : null;
  const elPlayedSlotThem = elPlayedThem ? elPlayedThem.closest('.played-slot') : null;

  const elActionButtons = document.getElementById('action-buttons');
  const elResponseButtons = document.getElementById('response-buttons');
  const btnCover = document.getElementById('btn-cover');
  const elCoverState = document.getElementById('cover-state');
  const btnRunHand = document.getElementById('btn-run-hand');
  const btnTruco = document.getElementById('btn-truco');
  const btnAccept = document.getElementById('btn-accept');
  const btnRaise = document.getElementById('btn-raise');
  const btnFold = document.getElementById('btn-fold');
  const btnNewGame = document.getElementById('btn-new-game');
  const toggleDarkMode = document.getElementById('toggle-dark-mode');
  const selectTheme = document.getElementById('select-theme');
  const selectCardBack = document.getElementById('select-card-back');
  const btnLobby = document.getElementById('btn-lobby');
  const btnTopbarExit = document.getElementById('btn-topbar-exit');
  const btnMenu = document.getElementById('btn-menu');
  const elTopbarActions = document.getElementById('topbar-actions');
  const btnReact = document.getElementById('btn-react');
  const btnQuickRules = document.getElementById('btn-quick-rules');
  const elQuickRulesPopover = document.getElementById('quick-rules-popover');
  const btnCloseQuickRules = document.getElementById('btn-close-quick-rules');
  const btnCloseRulesSidebar = document.getElementById('btn-close-rules-sidebar');
  const elRulesSidebar = document.querySelector('.rules-sidebar');
  const btnHistory = document.getElementById('btn-history');
  const btnMenuHistory = document.getElementById('btn-menu-history');
  const btnCloseHistory = document.getElementById('btn-close-history');
  const elLogSidebar = document.querySelector('.log-sidebar');
  const elReactionPicker = document.getElementById('reaction-picker');
  const elReactionGrid = document.getElementById('reaction-grid');
  const btnCloseReactions = document.getElementById('btn-close-reactions');
  const elReactionUs = document.getElementById('reaction-us');
  const elReactionThem = document.getElementById('reaction-them');
  const btnRules = document.getElementById('btn-rules');
  const btnCloseRules = document.getElementById('btn-close-rules');
  const elRulesModal = document.getElementById('rules-modal');
  const elVictoryModal = document.getElementById('victory-modal');
  const elVictoryWinnerLabel = document.getElementById('victory-winner-label');
  const elVictoryLoserLabel = document.getElementById('victory-loser-label');
  const btnPlayAgain = document.getElementById('btn-play-again');

  // Home / Lobby DOM
  const elHomeScreen = document.getElementById('home-screen');
  const btnPlayBot = document.getElementById('btn-play-bot');
  const btnCreateRoom = document.getElementById('btn-create-room');
  const btnJoinRoom = document.getElementById('btn-join-room');
  const btnCancelWaiting = document.getElementById('btn-cancel-waiting');
  const btnHomeRules = document.getElementById('btn-home-rules');
  const btnVictoryHome = document.getElementById('btn-victory-home');
  const inputRoomCode = document.getElementById('input-room-code');
  const inputPlayerName = document.getElementById('input-player-name');
  const elLobbyInviteBanner = document.getElementById('lobby-invite-banner');
  const elLobbyWaiting = document.getElementById('lobby-waiting');
  const inputInviteLink = document.getElementById('invite-link');
  const btnCopyInvite = document.getElementById('btn-copy-invite');
  const elLobbyError = document.getElementById('lobby-error');

  const socket = typeof io === 'function' ? io() : null;

  function log(msg, type = 'info') {
    if (!elLog || !msg) return;
    const text = typeof msg === 'object' ? msg.text : String(msg);
    const rawType = typeof msg === 'object' ? msg.type || type : type;
    const safeType = /^[a-z0-9-]+$/i.test(rawType) ? rawType : 'info';
    if (!text) return;

    elLog.querySelectorAll('[data-placeholder]').forEach((el) => el.remove());

    const entry = document.createElement('div');
    entry.className = `log-entry log-${safeType}`;
    entry.textContent = text;
    elLog.prepend(entry);
    elLog.scrollTop = 0;
    while (elLog.children.length > 40) {
      elLog.lastChild.remove();
    }
  }

  function launchConfetti(count = 70) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:100;';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#f5c542', '#3b82f6', '#22c55e', '#ef4444', '#a855f7', '#ec4899'];
    const pieces = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 120,
      w: 6 + Math.random() * 6,
      h: 8 + Math.random() * 8,
      vx: (Math.random() - 0.5) * 4,
      vy: 3 + Math.random() * 4,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    let frame = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vRot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      frame += 1;
      if (frame < 130) {
        requestAnimationFrame(tick);
      } else {
        canvas.remove();
      }
    }
    requestAnimationFrame(tick);
  }

  function launchVictoryImages() {
    const imgs = ['yeiy.jpg', 'yaaaaaaaaaaa.jpg', 'hehe.jpg', 'hihhi.jpg', 'nicemf.jpg', 'lub_lub.jpg'];
    imgs.forEach((file, i) => {
      setTimeout(() => {
        const img = document.createElement('img');
        img.src = `react%20trucou/${encodeURIComponent(file)}`;
        img.className = 'victory-img';
        img.style.left = `${10 + Math.random() * 75}vw`;
        document.body.appendChild(img);
        setTimeout(() => img.remove(), 2300);
      }, i * 140);
    });
  }

  function showVictoryModal(winner) {
    const oppLabel = state.mode === 'online' ? 'Oponente' : 'Botão';
    if (winner === 'us') {
      elVictoryWinnerLabel.textContent = 'Você venceu!';
      elVictoryLoserLabel.textContent = `${oppLabel} ficou no pato!`;
    } else {
      elVictoryWinnerLabel.textContent = `${oppLabel} venceu!`;
      elVictoryLoserLabel.textContent = 'Você ficou no pato!';
    }
    elVictoryModal.classList.remove('hidden');
  }

  function closeHome() {
    homeOpen = false;
    if (elHomeScreen) elHomeScreen.classList.add('hidden');
    elLobbyWaiting.classList.add('hidden');
    elLobbyError.classList.add('hidden');
  }

  function openHome() {
    clearPendingTimers();
    clearOpponentReconnectCountdown();
    if (socket) socket.emit('leave_room');
    sessionStorage.removeItem('truco-session-id');
    sessionStorage.removeItem('truco-room-code');
    state.mode = 'bot';
    state.locked = true;
    clearTimeout(reactionTimers.us);
    clearTimeout(reactionTimers.them);
    elReactionUs.classList.add('hidden');
    elReactionThem.classList.add('hidden');
    setReactionPickerOpen(false);
    setQuickRulesOpen(false);
    elTopbarActions.classList.remove('open');
    if (elLogSidebar) elLogSidebar.classList.remove('open');
    elVictoryModal.classList.add('hidden');
    elLobbyWaiting.classList.add('hidden');
    elLobbyError.classList.add('hidden');
    elLobbyInviteBanner.classList.add('hidden');
    inputRoomCode.value = '';
    if (elHomeScreen) elHomeScreen.classList.remove('hidden');
    homeOpen = true;
  }

  btnPlayAgain.addEventListener('click', () => {
    elVictoryModal.classList.add('hidden');
    if (state.mode === 'online' && socket) {
      socket.emit('rematch');
    } else {
      startNewMatch();
    }
  });

  if (btnVictoryHome) {
    btnVictoryHome.addEventListener('click', () => {
      openHome();
    });
  }
  let bannerTimer = null;
  function showBanner(text, duration = 1400) {
    elBanner.textContent = text;
    elBanner.classList.remove('hidden');
    clearTimeout(bannerTimer);
    if (duration > 0) {
      bannerTimer = setTimeout(() => elBanner.classList.add('hidden'), duration);
    }
  }

  function getCardPower(card) {
    return sharedGetCardPower(card, state.manilhaRank);
  }

  function syncSelectedCardUI() {
    const canPlay = !state.locked && state.turn === 'us' && !state.pendingBet;
    if (!canPlay || state.selectedCardIndex === null || state.selectedCardIndex >= state.playerHand.length) {
      state.selectedCardIndex = null;
    }
    Array.from(elPlayerHand.children).forEach((cardEl, idx) => {
      cardEl.classList.toggle('selected', canPlay && state.selectedCardIndex === idx);
    });
    if (elTurnIndicatorText && canPlay) {
      elTurnIndicatorText.textContent =
        state.selectedCardIndex !== null ? 'CONFIRME A CARTA PARA JOGAR' : 'SUA VEZ DE JOGAR';
    }
  }

  function handleCardSelectOrPlay(index, cardEl) {
    if (state.locked || state.turn !== 'us' || state.pendingBet) return;
    if (state.selectedCardIndex !== index) {
      state.selectedCardIndex = index;
      syncSelectedCardUI();
      return;
    }
    state.selectedCardIndex = null;
    if (cardEl) cardEl.classList.remove('selected');
    handlePlayerCardClick(index, cardEl);
  }

  function createCardElement(card, { playable = false, faceDown = false, index = -1 } = {}) {
    const div = document.createElement('div');
    const isSelected = playable && state.selectedCardIndex === index;
    if (faceDown || card.hidden) {
      div.className = `card back${playable ? ' playable' : ''}${isSelected ? ' selected' : ''}`;
      div.innerHTML = '<div class="card-back-pattern"></div>';
    } else {
      const isManilha = card.rank === state.manilhaRank;
      div.className = `card${card.suit.red ? ' red' : ''}${isManilha ? ' manilha' : ''}${playable ? ' playable' : ''}${isSelected ? ' selected' : ''}`;
      div.innerHTML = `
      <div class="card-corner">
        <span>${card.rank}</span>
      </div>
      <div class="card-center">${card.suit.symbol}</div>
      <div class="card-corner bottom">
        <span>${card.rank}</span>
      </div>
    `;
    }

    if (playable) {
      div.addEventListener('click', (e) => {
        e.stopPropagation();
        handleCardSelectOrPlay(index, div);
      });
    }
    return div;
  }

  let lastDealtHandKey = '';

  function animateDealCards() {
    const deckEl = document.querySelector('.deck-stack') || elVira;
    if (!deckEl) return;
    const deckRect = deckEl.getBoundingClientRect();
    const playerCards = Array.from(elPlayerHand.children);
    const oppCards = Array.from(elOppHand.children);
    const sequence = [];
    const maxLen = Math.max(playerCards.length, oppCards.length);
    for (let i = 0; i < maxLen; i++) {
      if (playerCards[i]) sequence.push(playerCards[i]);
      if (oppCards[i]) sequence.push(oppCards[i]);
    }

    sequence.forEach((cardEl, step) => {
      const cardRect = cardEl.getBoundingClientRect();
      const dx = deckRect.left + deckRect.width / 2 - (cardRect.left + cardRect.width / 2);
      const dy = deckRect.top + deckRect.height / 2 - (cardRect.top + cardRect.height / 2);
      const delay = step * 75;

      cardEl.style.transition = 'none';
      cardEl.style.transform = `translate(${dx}px, ${dy}px) scale(0.7) rotate(-8deg)`;
      cardEl.style.opacity = '0';
      cardEl.offsetHeight;

      cardEl.style.transition = `transform 0.36s cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, opacity 0.18s ease-out ${delay}ms`;
      cardEl.style.transform = '';
      cardEl.style.opacity = '1';

      setTimeout(() => {
        cardEl.style.transition = '';
        cardEl.style.transform = '';
        cardEl.style.opacity = '';
      }, delay + 380);
    });
  }

  function setBtnLabel(btn, text) {
    const label = btn.querySelector('.btn-label');
    if (label) {
      label.textContent = text;
    } else {
      btn.textContent = text;
    }
  }

  function render() {
    elScoreUs.textContent = state.scoreUs;
    elScoreThem.textContent = state.scoreThem;
    if (elMobileScoreUs) elMobileScoreUs.textContent = state.scoreUs;
    if (elMobileScoreThem) elMobileScoreThem.textContent = state.scoreThem;
    if (elMobileQuedasUs) elMobileQuedasUs.textContent = state.quedasUs;
    if (elMobileQuedasThem) elMobileQuedasThem.textContent = state.quedasThem;
    if (elMobileHandValue) elMobileHandValue.textContent = state.handValue;
    elQuedasUs.textContent = state.quedasUs;
    elQuedasThem.textContent = state.quedasThem;
    elHandValue.textContent = state.handValue;

    elRoundDots.forEach((dot, idx) => {
      dot.className = 'dot';
      if (state.roundResults[idx]) {
        dot.classList.add(state.roundResults[idx]);
      }
    });
    elMobileRoundDots.forEach((dot, idx) => {
      dot.className = 'dot';
      if (state.roundResults[idx]) {
        dot.classList.add(state.roundResults[idx]);
      }
    });

    // Vira & Manilha
    elVira.innerHTML = '';
    if (state.vira) {
      elVira.appendChild(createCardElement(state.vira));
      elManilhaHint.textContent = `Manilha: ${state.manilhaRank}`;
    }

    // Opponent Hand
    elOppHand.innerHTML = '';
    const oppCount = state.mode === 'online' ? state.oppCardCount : state.botHand.length;
    for (let i = 0; i < oppCount; i++) {
      elOppHand.appendChild(createCardElement({}, { faceDown: true }));
    }

    // Player Hand & Turn Highlight
    elPlayerHand.innerHTML = '';
    const canPlay = !state.locked && state.turn === 'us' && !state.pendingBet;
    if (!canPlay || (state.selectedCardIndex !== null && state.selectedCardIndex >= state.playerHand.length)) {
      state.selectedCardIndex = null;
    }
    const isOurBetResponse = Boolean(state.pendingBet && state.pendingBet.by === 'them');
    const isWaitingOppBet = Boolean(state.pendingBet && state.pendingBet.by === 'us');
    const isOppTurn = !state.locked && ((state.turn === 'them' && !state.pendingBet) || isWaitingOppBet);
    const isOurTurn = canPlay || isOurBetResponse;

    elPlayerHand.classList.toggle('your-turn', canPlay);
    if (elUserArea) elUserArea.classList.toggle('active-turn', isOurTurn);
    if (elOppArea) elOppArea.classList.toggle('active-turn', isOppTurn);
    if (elOppTag) elOppTag.classList.toggle('active-turn', isOppTurn);
    if (elPlayedSlotUs) elPlayedSlotUs.classList.toggle('slot-active', canPlay);
    if (elPlayedSlotThem) {
      elPlayedSlotThem.classList.toggle('slot-active', !state.locked && state.turn === 'them' && !state.pendingBet);
    }

    state.playerHand.forEach((card, idx) => {
      elPlayerHand.appendChild(
        createCardElement(card, {
          playable: canPlay,
          faceDown: state.isMaoDeFerro,
          index: idx,
        })
      );
    });

    const isFullHand =
      state.roundIndex === 0 &&
      !state.playedUs &&
      !state.playedThem &&
      state.playerHand.length === 3 &&
      oppCount === 3;
    const handKey =
      isFullHand && state.vira
        ? `${state.vira.rank}${state.vira.suit.symbol}-${state.playerHand.map((c) => c.rank + c.suit.symbol).join(',')}`
        : '';
    if (isFullHand && handKey && handKey !== lastDealtHandKey) {
      lastDealtHandKey = handKey;
      animateDealCards();
    }

    // Played Cards
    elPlayedUs.innerHTML = '';
    if (state.playedUs) {
      elPlayedUs.appendChild(createCardElement(state.playedUs));
    }
    elPlayedThem.innerHTML = '';
    if (state.playedThem) {
      elPlayedThem.appendChild(createCardElement(state.playedThem));
    }

    // Status pills & opponent labels
    const isOnline = state.mode === 'online';
    const isUsMao = state.dealer === 'them';
    const oppShortName = isOnline ? state.oppName || 'Oponente' : 'Bot';
    elThemLabel.textContent = isOnline ? (state.oppName || 'OPONENTE').toUpperCase() : 'BOT';
    if (elMobileOppName) elMobileOppName.textContent = oppShortName;
    elOppName.textContent = isOnline ? state.oppName || 'Oponente' : 'Botão (Oponente)';
    elSlotLabelThem.textContent = (isOnline ? state.oppName || 'Oponente' : 'Oponente') + (!isUsMao ? ' (Mão)' : '');
    elSlotLabelUs.textContent = (isOnline ? state.myName || 'Você' : 'Você') + (isUsMao ? ' (Mão)' : '');

    if (isWaitingOppBet) {
      elOppStatus.textContent = 'Respondendo...';
    } else if (!state.locked && state.turn === 'them' && !state.pendingBet) {
      elOppStatus.textContent = isOnline ? 'Vez do oponente' : 'Vez do Bot';
    } else {
      elOppStatus.textContent = '';
    }

    if (elTurnIndicator && elTurnIndicatorText) {
      if (isOurBetResponse) {
        elTurnIndicator.className = 'turn-indicator is-bet';
        elTurnIndicatorText.textContent = `SUA VEZ — RESPONDA AO ${BET_NAMES[state.pendingBet.value]}!`;
      } else if (canPlay) {
        elTurnIndicator.className = 'turn-indicator is-us';
        elTurnIndicatorText.textContent =
          state.selectedCardIndex !== null ? 'CONFIRME A CARTA PARA JOGAR' : 'SUA VEZ DE JOGAR';
      } else if (isOppTurn) {
        elTurnIndicator.className = 'turn-indicator is-them';
        elTurnIndicatorText.textContent = isWaitingOppBet
          ? `AGUARDANDO ${oppShortName.toUpperCase()}...`
          : `VEZ DE ${oppShortName.toUpperCase()}`;
      } else {
        elTurnIndicator.className = 'turn-indicator is-locked';
        elTurnIndicatorText.textContent = 'AGUARDE...';
      }
    }

    // Cover & Run Hand buttons
    btnCover.disabled = !canPlay || state.roundIndex === 0;
    btnCover.classList.toggle('active', state.coverNext);
    elCoverState.textContent = state.coverNext ? 'ON' : 'OFF';
    if (state.isMaoDeOnze) {
      btnRunHand.disabled =
        state.locked || !!state.pendingBet || state.roundIndex !== 0 || !!state.playedUs || state.scoreUs !== 11;
    } else {
      btnRunHand.disabled = !canPlay || state.roundIndex !== 0 || !!state.playedUs;
    }

    // Truco / Response buttons
    if (state.pendingBet && state.pendingBet.by === 'them') {
      elActionButtons.classList.add('hidden');
      elResponseButtons.classList.remove('hidden');
      const nextIdx = BET_STEPS.indexOf(state.pendingBet.value) + 1;
      if (nextIdx < BET_STEPS.length) {
        const nextVal = BET_STEPS[nextIdx];
        btnRaise.classList.remove('hidden');
        setBtnLabel(btnRaise, `Pedir ${BET_NAMES[nextVal]} (${nextVal})!`);
      } else {
        btnRaise.classList.add('hidden');
      }
    } else {
      elActionButtons.classList.remove('hidden');
      elResponseButtons.classList.add('hidden');
      const nextIdx = BET_STEPS.indexOf(state.handValue) + 1;
      const canBet =
        canPlay &&
        !state.isMaoDeOnze &&
        !state.isMaoDeFerro &&
        state.lastBettor !== 'us' &&
        nextIdx < BET_STEPS.length;
      btnTruco.disabled = !canBet;
      if (nextIdx < BET_STEPS.length) {
        const nextVal = BET_STEPS[nextIdx];
        setBtnLabel(btnTruco, `${BET_NAMES[nextVal]}! (${nextVal})`);
      } else {
        setBtnLabel(btnTruco, 'DOZE!');
      }
    }
  }

  function startNewMatch() {
    clearPendingTimers();
    if (elLog) elLog.innerHTML = '';
    state.scoreUs = 0;
    state.scoreThem = 0;
    state.dealer = 'them';
    startNewHand();
  }

  function startNewHand() {
    if (state.scoreUs >= 12 || state.scoreThem >= 12) {
      if (state.scoreUs >= 12) {
        state.quedasUs += 1;
        playSound('win');
        showBanner('VOCÊ VENCEU A QUEDA!', 2400);
        log(`Fim de queda! Você venceu (${state.scoreUs}x${state.scoreThem})!`, 'match-win');
        launchConfetti(90);
        launchVictoryImages();
        showVictoryModal('us');
      } else {
        state.quedasThem += 1;
        playSound('lose');
        showBanner('O BOT VENCEU A QUEDA!', 2400);
        log(`Fim de queda! Bot venceu (${state.scoreThem}x${state.scoreUs})!`, 'match-lose');
        showVictoryModal('them');
      }
      state.locked = true;
      render();
      return;
    }

    const deck = buildDeck();
    state.playerHand = deck.splice(0, 3);
    state.botHand = deck.splice(0, 3);
    state.vira = deck.shift();
    const viraIdx = RANKS.indexOf(state.vira.rank);
    state.manilhaRank = RANKS[(viraIdx + 1) % RANKS.length];

    state.dealer = state.dealer === 'us' ? 'them' : 'us';
    state.turn = state.dealer === 'us' ? 'them' : 'us';
    state.roundIndex = 0;
    state.roundResults = [];
    state.playedUs = null;
    state.playedThem = null;
    state.pendingBet = null;
    state.lastBettor = null;
    state.coverNext = false;
    state.selectedCardIndex = null;
    state.locked = false;

    state.isMaoDeFerro = state.scoreUs === 11 && state.scoreThem === 11;
    state.isMaoDeOnze = !state.isMaoDeFerro && (state.scoreUs === 11 || state.scoreThem === 11);
    state.handValue = state.isMaoDeOnze || state.isMaoDeFerro ? 3 : 1;

    const viraLabel = `${state.vira.rank}${state.vira.suit.symbol} (Manilha: ${state.manilhaRank})`;
    const isUsMao = state.dealer === 'them';

    if (state.isMaoDeFerro) {
      showBanner('MÃO DE FERRO! Cartas cobertas!', 2000);
      log(`Mão de Ferro (11x11)! Vira ${viraLabel} — ninguém vê as cartas.`, 'hand');
    } else if (state.isMaoDeOnze) {
      showBanner('MÃO DE 11! Vale 3 pontos!', 1800);
      log(`Mão de 11! Vale 3 pts. Vira ${viraLabel}.`, 'hand');
    } else {
      log(`Nova mão — Vira ${viraLabel}. ${isUsMao ? 'Você é o mão.' : 'Bot é o mão.'}`, 'hand');
    }

    render();
    if (state.turn === 'them') {
      scheduleBotTurn();
    }
  }

  function handlePlayerCardClick(index, cardEl) {
    if (state.locked || state.turn !== 'us' || state.pendingBet) return;
    state.selectedCardIndex = null;
    state.locked = true;
    if (cardEl && elPlayedUs) {
      const start = cardEl.getBoundingClientRect();
      const dest = elPlayedUs.getBoundingClientRect();
      const dx = dest.left - start.left;
      const dy = dest.top - start.top;
      cardEl.style.zIndex = '50';
      cardEl.style.pointerEvents = 'none';
      cardEl.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
      cardEl.style.transform = `translate(${dx}px, ${dy}px)`;
    }
    playSound('card');
    setTimeout(() => {
      if (state.mode === 'online') {
        socket.emit('play_card', { index, cover: state.coverNext });
        state.coverNext = false;
        setTimeout(() => {
          if (state.mode === 'online' && state.locked && !state.playedUs) {
            state.locked = false;
            render();
          }
        }, 2500);
        return;
      }
      const card = state.playerHand.splice(index, 1)[0];
      if (state.coverNext && state.roundIndex > 0) {
        card.hidden = true;
      }
      state.coverNext = false;
      state.playedUs = card;
      state.locked = false;
      log(`Você jogou ${card.hidden ? 'uma carta coberta' : `${card.rank}${card.suit.symbol}`}.`, 'play');
      advanceTurn();
    }, 420);
  }

  function scheduleBotTurn() {
    clearTimeout(botTurnTimer);
    botTurnTimer = setTimeout(() => {
      if (state.locked || state.turn !== 'them') return;
      botDecideAndPlay();
    }, 750);
  }

  function botMaybeReact(files) {
    if (Math.random() < 0.35 && typeof showReaction === 'function') {
      const file = files[Math.floor(Math.random() * files.length)];
      showReaction('them', file);
    }
  }

  function botDecideAndPlay() {
    // Consider calling Truco
    const nextIdx = BET_STEPS.indexOf(state.handValue) + 1;
    const canBotBet =
      !state.isMaoDeOnze &&
      !state.isMaoDeFerro &&
      state.lastBettor !== 'them' &&
      nextIdx < BET_STEPS.length;

    const maxPower = Math.max(...state.botHand.map(getCardPower));
    const behindFirst = state.roundResults[0] === 'us';
    const aheadFirst = state.roundResults[0] === 'them';
    const betChance = aheadFirst ? 0.55 : behindFirst ? 0.25 : 0.4;
    if (canBotBet && !state.playedThem && ((maxPower >= 100 && Math.random() < betChance) || Math.random() < 0.1)) {
      const betVal = BET_STEPS[nextIdx];
      state.pendingBet = { value: betVal, by: 'them' };
      state.lastBettor = 'them';
      playSound('truco');
      showBanner(`BOT PEDIU ${BET_NAMES[betVal]}!`, 1500);
      log(`Bot pediu ${BET_NAMES[betVal]} (${betVal} pts)!`, 'bet');
      botMaybeReact(['hehe.jpg', 'hmmm.jpg']);
      render();
      return;
    }

    // Pick card to play
    let chosenIdx = 0;
    if (state.playedUs && !state.playedUs.hidden) {
      const targetPower = getCardPower(state.playedUs);
      let bestWinIdx = -1;
      let bestWinPower = Infinity;
      let weakestIdx = 0;
      state.botHand.forEach((c, idx) => {
        const p = getCardPower(c);
        if (p > targetPower && p < bestWinPower) {
          bestWinPower = p;
          bestWinIdx = idx;
        }
        if (p < getCardPower(state.botHand[weakestIdx])) {
          weakestIdx = idx;
        }
      });
      chosenIdx = bestWinIdx !== -1 ? bestWinIdx : weakestIdx;
    } else {
      // Lead: don't waste Zap (103) on 1st round lead if we have another card
      const isFirstLead = state.roundIndex === 0;
      chosenIdx = state.botHand.reduce((best, c, idx, arr) => {
        const p = getCardPower(c);
        const bestP = getCardPower(arr[best]);
        if (isFirstLead && p === 103 && arr.length > 1) return best;
        if (isFirstLead && bestP === 103 && arr.length > 1) return idx;
        return p > bestP ? idx : best;
      }, 0);
    }

    const card = state.botHand.splice(chosenIdx, 1)[0];
    const oppCardEl = elOppHand.children[0];
    playSound('card');
    if (oppCardEl && elPlayedThem) {
      const start = oppCardEl.getBoundingClientRect();
      const dest = elPlayedThem.getBoundingClientRect();
      const dx = dest.left - start.left;
      const dy = dest.top - start.top;
      oppCardEl.style.zIndex = '50';
      oppCardEl.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
      oppCardEl.style.transform = `translate(${dx}px, ${dy}px)`;
      state.locked = true;
      setTimeout(() => {
        state.locked = false;
        state.playedThem = card;
        log(`Bot jogou ${card.rank}${card.suit.symbol}.`, 'play');
        advanceTurn();
      }, 420);
    } else {
      state.playedThem = card;
      log(`Bot jogou ${card.rank}${card.suit.symbol}.`, 'play');
      advanceTurn();
    }
  }

  function advanceTurn() {
    if (state.playedUs && state.playedThem) {
      state.locked = true;
      render();
      clearTimeout(roundResolveTimer);
      roundResolveTimer = setTimeout(resolveRound, 900);
    } else {
      state.turn = state.turn === 'us' ? 'them' : 'us';
      render();
      if (state.turn === 'them') {
        scheduleBotTurn();
      }
    }
  }

  function resolveRound() {
    const pUs = getCardPower(state.playedUs);
    const pThem = getCardPower(state.playedThem);

    let winner = 'tie';
    if (pUs > pThem) winner = 'us';
    else if (pThem > pUs) winner = 'them';

    // Highlight round winner before clearing table
    if (winner === 'us') {
      elPlayedUs.classList.add('round-winner');
      elPlayedThem.classList.add('round-loser');
    } else if (winner === 'them') {
      elPlayedThem.classList.add('round-winner');
      elPlayedUs.classList.add('round-loser');
    }

    roundResolveTimer = setTimeout(() => {
      elPlayedUs.classList.remove('round-winner', 'round-loser');
      elPlayedThem.classList.remove('round-winner', 'round-loser');

      state.roundResults.push(winner);
      state.playedUs = null;
      state.playedThem = null;

      const roundNum = state.roundResults.length;
      if (winner === 'us') log(`Você venceu a ${roundNum}ª rodada!`, 'round-win');
      else if (winner === 'them') log(`Bot venceu a ${roundNum}ª rodada!`, 'round-lose');
      else log(`${roundNum}ª rodada empatada (cangou)!`, 'tie');

      const handWinner = checkHandWinner();
      if (handWinner) {
        finishHand(handWinner);
        return;
      }

      state.roundIndex += 1;
      if (winner !== 'tie') {
        state.turn = winner;
      } else {
        state.turn = state.dealer === 'us' ? 'them' : 'us';
      }
      state.locked = false;
      render();
      if (state.turn === 'them') {
        scheduleBotTurn();
      }
    }, 650);
  }

  function checkHandWinner() {
    const r = state.roundResults;
    const usWins = r.filter((x) => x === 'us').length;
    const themWins = r.filter((x) => x === 'them').length;

    if (usWins === 2) return 'us';
    if (themWins === 2) return 'them';

    // Tie rules in Truco Paulista
    if (r.length === 2) {
      if (r[0] === 'tie' && r[1] !== 'tie') return r[1];
      if (r[0] !== 'tie' && r[1] === 'tie') return r[0];
    }
    if (r.length === 3) {
      if (r[2] !== 'tie') return r[2];
      if (r[0] !== 'tie') return r[0];
      return state.dealer === 'us' ? 'them' : 'us';
    }
    return null;
  }

  function finishHand(winner) {
    state.locked = true;
    const ptsLabel = `${state.handValue} pt${state.handValue > 1 ? 's' : ''}`;
    if (winner === 'us') {
      state.scoreUs += state.handValue;
      playSound('win');
      showBanner(`VOCÊ GANHOU +${state.handValue}!`, 1600);
      log(`Você ganhou a mão (+${ptsLabel})!`, 'hand-win');
      botMaybeReact(['whyyyy.jpg', 'what.jpg']);
    } else {
      state.scoreThem += state.handValue;
      playSound('lose');
      showBanner(`BOT GANHOU +${state.handValue}!`, 1600);
      log(`Bot ganhou a mão (+${ptsLabel})!`, 'hand-lose');
      botMaybeReact(['yaaaaaaaaaaa.jpg', 'nicemf.jpg']);
    }
    render();
    clearTimeout(newHandTimer);
    newHandTimer = setTimeout(startNewHand, 1800);
  }

  // Betting Handlers
  btnTruco.addEventListener('click', () => {
    if (state.mode === 'online') {
      socket.emit('call_truco');
      return;
    }
    const nextIdx = BET_STEPS.indexOf(state.handValue) + 1;
    if (nextIdx >= BET_STEPS.length) return;
    const betVal = BET_STEPS[nextIdx];
    state.pendingBet = { value: betVal, by: 'us' };
    state.lastBettor = 'us';
    playSound('truco');
    showBanner(`VOCÊ PEDIU ${BET_NAMES[betVal]}!`, 1200);
    log(`Você pediu ${BET_NAMES[betVal]} (${betVal} pts)!`, 'bet');
    render();

    clearTimeout(botBetTimer);
    botBetTimer = setTimeout(() => {
      const avgPower =
        state.botHand.reduce((sum, c) => sum + getCardPower(c), 0) / Math.max(1, state.botHand.length);
      const maxPower = Math.max(...state.botHand.map(getCardPower));
      const raiseIdx = BET_STEPS.indexOf(betVal) + 1;
      const canRaise = raiseIdx < BET_STEPS.length && (maxPower >= 101 || avgPower >= 10.5) && Math.random() < 0.4;
      if (canRaise) {
        const raiseVal = BET_STEPS[raiseIdx];
        state.handValue = betVal;
        state.pendingBet = { value: raiseVal, by: 'them' };
        state.lastBettor = 'them';
        playSound('truco');
        showBanner(`BOT PEDIU ${BET_NAMES[raiseVal]}!`, 1500);
        log(`Bot aceitou e pediu ${BET_NAMES[raiseVal]} (${raiseVal} pts)!`, 'bet');
        botMaybeReact(['hehe.jpg', 'hmmm.jpg']);
        render();
        return;
      }
      const accepts = avgPower >= 7 || Math.random() < 0.45;
      if (accepts) {
        state.handValue = betVal;
        state.pendingBet = null;
        showBanner('BOT ACEITOU!', 1200);
        log(`Bot aceitou! Mão vale ${state.handValue} pts.`, 'bet');
        render();
      } else {
        state.pendingBet = null;
        showBanner('BOT CORREU!', 1400);
        log('Bot correu!', 'bet');
        finishHand('us');
      }
    }, 900);
  });

  btnAccept.addEventListener('click', () => {
    if (state.mode === 'online') {
      socket.emit('respond_truco', { action: 'accept' });
      return;
    }
    if (!state.pendingBet) return;
    state.handValue = state.pendingBet.value;
    state.pendingBet = null;
    log(`Você aceitou! Mão vale ${state.handValue} pts.`, 'bet');
    render();
    if (state.turn === 'them') {
      scheduleBotTurn();
    }
  });

  btnRaise.addEventListener('click', () => {
    if (state.mode === 'online') {
      socket.emit('respond_truco', { action: 'raise' });
      return;
    }
    if (!state.pendingBet) return;
    const nextIdx = BET_STEPS.indexOf(state.pendingBet.value) + 1;
    if (nextIdx >= BET_STEPS.length) return;
    const raiseVal = BET_STEPS[nextIdx];
    state.handValue = state.pendingBet.value;
    state.pendingBet = { value: raiseVal, by: 'us' };
    state.lastBettor = 'us';
    playSound('truco');
    showBanner(`VOCÊ PEDIU ${BET_NAMES[raiseVal]}!`, 1200);
    log(`Você aceitou e pediu ${BET_NAMES[raiseVal]} (${raiseVal} pts)!`, 'bet');
    render();

    clearTimeout(botBetTimer);
    botBetTimer = setTimeout(() => {
      const hasManilha = state.botHand.some((c) => getCardPower(c) >= 100);
      if (hasManilha || Math.random() < 0.3) {
        state.handValue = raiseVal;
        state.pendingBet = null;
        showBanner('BOT ACEITOU!', 1200);
        log(`Bot aceitou! Mão vale ${state.handValue} pts.`, 'bet');
        render();
        if (state.turn === 'them') scheduleBotTurn();
      } else {
        state.pendingBet = null;
        showBanner('BOT CORREU!', 1400);
        log('Bot correu!', 'bet');
        finishHand('us');
      }
    }, 900);
  });

  btnFold.addEventListener('click', () => {
    if (state.mode === 'online') {
      socket.emit('respond_truco', { action: 'fold' });
      return;
    }
    if (!state.pendingBet) return;
    state.pendingBet = null;
    showBanner('VOCÊ CORREU!', 1200);
    log('Você correu!', 'bet');
    finishHand('them');
  });

  btnRunHand.addEventListener('click', () => {
    if (state.locked || state.pendingBet || state.roundIndex !== 0 || state.playedUs) return;
    if (state.isMaoDeOnze) {
      if (state.scoreUs !== 11) return;
    } else if (state.turn !== 'us') {
      return;
    }
    if (state.mode === 'online') {
      socket.emit('run_hand');
      return;
    }
    if (state.isMaoDeOnze) {
      state.handValue = 1;
    }
    showBanner('VOCÊ FUGIU!', 1200);
    log('Você fugiu da mão!', 'bet');
    finishHand('them');
  });

  btnCover.addEventListener('click', () => {
    state.coverNext = !state.coverNext;
    render();
  });

  btnNewGame.addEventListener('click', () => {
    elTopbarActions.classList.remove('open');
    if (state.mode === 'online') {
      openHome();
      return;
    }
    startNewMatch();
  });
  // Dark Mode switch (default ON)
  const isSavedDark = localStorage.getItem('truco-dark-mode') !== '0';
  if (isSavedDark) {
    document.body.classList.add('dark-mode');
    toggleDarkMode.checked = true;
  }
  toggleDarkMode.addEventListener('change', () => {
    const isDark = toggleDarkMode.checked;
    document.body.classList.toggle('dark-mode', isDark);
    localStorage.setItem('truco-dark-mode', isDark ? '1' : '0');
  });

  // Color Themes selector (independent)
  function applyTheme(themeId) {
    if (themeId === 'default') {
      document.body.removeAttribute('data-theme');
    } else {
      document.body.setAttribute('data-theme', themeId);
    }
    selectTheme.value = themeId;
    localStorage.setItem('truco-theme', themeId);
  }

  const savedTheme = localStorage.getItem('truco-theme') || 'default';
  applyTheme(savedTheme);

  selectTheme.addEventListener('change', () => {
    applyTheme(selectTheme.value);
  });

  // Card Back selector
  function applyCardBack(backId) {
    if (backId === 'azul') {
      document.body.removeAttribute('data-card-back');
    } else {
      document.body.setAttribute('data-card-back', backId);
    }
    selectCardBack.value = backId;
    localStorage.setItem('truco-card-back', backId);
  }
  applyCardBack(localStorage.getItem('truco-card-back') || 'azul');
  selectCardBack.addEventListener('change', () => applyCardBack(selectCardBack.value));

  btnMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    elTopbarActions.classList.toggle('open');
  });

  document.addEventListener('click', (e) => {
    if (!elTopbarActions.contains(e.target) && !btnMenu.contains(e.target)) {
      elTopbarActions.classList.remove('open');
    }
  });

  btnLobby.addEventListener('click', () => {
    elTopbarActions.classList.remove('open');
    openHome();
  });
  if (btnTopbarExit) {
    btnTopbarExit.addEventListener('click', () => {
      elTopbarActions.classList.remove('open');
      openHome();
    });
  }
  if (btnHomeRules) {
    btnHomeRules.addEventListener('click', () => {
      elRulesModal.classList.remove('hidden');
    });
  }
  btnRules.addEventListener('click', () => {
    elTopbarActions.classList.remove('open');
    elRulesModal.classList.remove('hidden');
  });
  btnCloseRules.addEventListener('click', () => elRulesModal.classList.add('hidden'));
  elRulesModal.addEventListener('click', (e) => {
    if (e.target === elRulesModal) elRulesModal.classList.add('hidden');
  });

  // Reactions
  const REACTION_FILES = [
    'actualy.jpg',
    'dontdothat.png',
    'dontsaythat.jpg',
    'eeew.jpg',
    'goodbye.jpg',
    'hehe.jpg',
    'hihhi.jpg',
    'hmmm.jpg',
    'how.jpg',
    'lastmoove.jpg',
    'lub_lub.jpg',
    'me.jpg',
    'nah.jpg',
    'nicemf.jpg',
    'nothing.jpg',
    'shhh.jpg',
    'sorry.jpg',
    'what.jpg',
    'whyyyy.jpg',
    'yaaaaaaaaaaa.jpg',
    'yeiy.jpg',
  ];

  const reactionTimers = { us: null, them: null };
  function showReaction(who, file) {
    const el = who === 'us' ? elReactionUs : elReactionThem;
    el.innerHTML = `<img src="react%20trucou/${encodeURIComponent(file)}" alt="Reação" />`;
    el.classList.remove('hidden');
    clearTimeout(reactionTimers[who]);
    reactionTimers[who] = setTimeout(() => el.classList.add('hidden'), 2500);
  }

  function setReactionPickerOpen(open) {
    elReactionPicker.classList.toggle('hidden', !open);
    btnReact.classList.toggle('active', open);
  }

  function setQuickRulesOpen(open) {
    elQuickRulesPopover.classList.toggle('hidden', !open);
    btnQuickRules.classList.toggle('active', open);
  }

  REACTION_FILES.forEach((file) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'reaction-item';
    btn.innerHTML = `<img src="react%20trucou/${encodeURIComponent(file)}" alt="${file}" />`;
    btn.addEventListener('click', () => {
      setReactionPickerOpen(false);
      if (state.mode === 'online' && socket) {
        socket.emit('send_reaction', { file });
      } else {
        showReaction('us', file);
        if (Math.random() < 0.6) {
          const reply = REACTION_FILES[Math.floor(Math.random() * REACTION_FILES.length)];
          setTimeout(() => showReaction('them', reply), 700);
        }
      }
    });
    elReactionGrid.appendChild(btn);
  });

  btnReact.addEventListener('click', (e) => {
    e.stopPropagation();
    setQuickRulesOpen(false);
    setReactionPickerOpen(elReactionPicker.classList.contains('hidden'));
  });

  btnQuickRules.addEventListener('click', (e) => {
    e.stopPropagation();
    setReactionPickerOpen(false);
    if (window.innerWidth > 1024 && elRulesSidebar) {
      elRulesSidebar.classList.remove('closed');
      btnQuickRules.classList.remove('show-desktop');
      setQuickRulesOpen(false);
    } else {
      setQuickRulesOpen(elQuickRulesPopover.classList.contains('hidden'));
    }
  });

  if (btnCloseRulesSidebar && elRulesSidebar) {
    btnCloseRulesSidebar.addEventListener('click', (e) => {
      e.stopPropagation();
      elRulesSidebar.classList.add('closed');
      btnQuickRules.classList.add('show-desktop');
    });
  }

  btnCloseQuickRules.addEventListener('click', () => {
    setQuickRulesOpen(false);
  });

  btnCloseReactions.addEventListener('click', () => {
    setReactionPickerOpen(false);
  });

  btnHistory.addEventListener('click', (e) => {
    e.stopPropagation();
    if (window.innerWidth <= 1024) {
      elLogSidebar.classList.toggle('open');
    } else {
      elLogSidebar.classList.remove('closed');
      btnHistory.classList.remove('show-desktop');
    }
  });

  if (btnMenuHistory) {
    btnMenuHistory.addEventListener('click', (e) => {
      e.stopPropagation();
      elTopbarActions.classList.remove('open');
      if (window.innerWidth <= 1024) {
        elLogSidebar.classList.toggle('open');
      } else {
        elLogSidebar.classList.remove('closed');
        btnHistory.classList.remove('show-desktop');
      }
    });
  }

  btnCloseHistory.addEventListener('click', (e) => {
    e.stopPropagation();
    if (window.innerWidth <= 1024) {
      elLogSidebar.classList.remove('open');
    } else {
      elLogSidebar.classList.add('closed');
      btnHistory.classList.add('show-desktop');
    }
  });

  document.addEventListener('click', (e) => {
    if (!elReactionPicker.contains(e.target) && !btnReact.contains(e.target)) {
      setReactionPickerOpen(false);
    }
    if (!elQuickRulesPopover.contains(e.target) && !btnQuickRules.contains(e.target)) {
      setQuickRulesOpen(false);
    }
    if (
      elLogSidebar &&
      !elLogSidebar.contains(e.target) &&
      !btnHistory.contains(e.target) &&
      (!btnMenuHistory || !btnMenuHistory.contains(e.target))
    ) {
      elLogSidebar.classList.remove('open');
    }
    if (
      state.selectedCardIndex !== null &&
      !elPlayerHand.contains(e.target) &&
      !btnCover.contains(e.target)
    ) {
      state.selectedCardIndex = null;
      syncSelectedCardUI();
    }
  });

  // Lobby & Socket.io Events
  btnPlayBot.addEventListener('click', () => {
    if (socket) socket.emit('leave_room');
    sessionStorage.removeItem('truco-session-id');
    sessionStorage.removeItem('truco-room-code');
    state.mode = 'bot';
    closeHome();
    startNewMatch();
  });

  if (socket) {
    const savedName = localStorage.getItem('truco-player-name') || '';
    if (savedName) inputPlayerName.value = savedName;

    function getPlayerName() {
      const name = inputPlayerName.value.trim().slice(0, 18);
      if (name) localStorage.setItem('truco-player-name', name);
      return name;
    }

    btnCreateRoom.addEventListener('click', () => {
      elLobbyError.classList.add('hidden');
      elLobbyWaiting.classList.add('hidden');
      socket.emit('create_room', { name: getPlayerName() });
    });

    btnJoinRoom.addEventListener('click', () => {
      elLobbyError.classList.add('hidden');
      const code = inputRoomCode.value.trim();
      if (!code) return;
      socket.emit('join_room', { code, name: getPlayerName() });
    });

    inputRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') btnJoinRoom.click();
    });
    inputPlayerName.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (inputRoomCode.value.trim()) btnJoinRoom.click();
      else btnCreateRoom.click();
    });

    if (btnCancelWaiting) {
      btnCancelWaiting.addEventListener('click', () => {
        socket.emit('leave_room');
        sessionStorage.removeItem('truco-session-id');
        sessionStorage.removeItem('truco-room-code');
        elLobbyWaiting.classList.add('hidden');
      });
    }

    btnCopyInvite.addEventListener('click', async () => {
      const url = inputInviteLink.value;
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Trucou - Convite', text: 'Vem jogar Truco Paulista comigo!', url });
          return;
        } catch {
          // Fallback to clipboard if user cancels or share fails
        }
      }
      navigator.clipboard?.writeText(url);
      btnCopyInvite.textContent = 'Copiado!';
      setTimeout(() => (btnCopyInvite.textContent = 'Copiar'), 1500);
    });

    socket.on('room_created', ({ code, sessionId }) => {
      if (sessionId) sessionStorage.setItem('truco-session-id', sessionId);
      sessionStorage.setItem('truco-room-code', code);
      const url = `${window.location.origin}?sala=${code}`;
      inputInviteLink.value = url;
      elLobbyError.classList.add('hidden');
      elLobbyWaiting.classList.remove('hidden');
    });

    socket.on('room_error', ({ message }) => {
      sessionStorage.removeItem('truco-session-id');
      sessionStorage.removeItem('truco-room-code');
      elLobbyWaiting.classList.add('hidden');
      elLobbyError.textContent = message;
      elLobbyError.classList.remove('hidden');
    });

    socket.on('room_ready', ({ code, sessionId } = {}) => {
      if (sessionId) sessionStorage.setItem('truco-session-id', sessionId);
      if (code) sessionStorage.setItem('truco-room-code', code);
      state.mode = 'online';
      if (elLog) elLog.innerHTML = '';
      closeHome();
      showBanner('OPONENTE CONECTADO!', 1400);
    });

    socket.on('room_rejoined', ({ code, sessionId }) => {
      if (sessionId) sessionStorage.setItem('truco-session-id', sessionId);
      if (code) sessionStorage.setItem('truco-room-code', code);
      state.mode = 'online';
      closeHome();
      showBanner('RECONECTADO À SALA!', 1400);
    });

    socket.on('connect', () => {
      const savedSession = sessionStorage.getItem('truco-session-id');
      const savedRoom = sessionStorage.getItem('truco-room-code');
      if (savedSession && savedRoom) {
        socket.emit('rejoin_room', { code: savedRoom, sessionId: savedSession });
      }
    });

    socket.on('disconnect', (reason) => {
      if (state.mode === 'online' && reason !== 'io client disconnect') {
        showBanner('Conexão perdida. Reconectando...', 5000);
        log('Conexão com o servidor perdida. Tentando reconectar...');
      }
    });

    socket.io.on('reconnect_attempt', (attempt) => {
      if (state.mode === 'online') {
        showBanner(`Reconectando... (tentativa ${attempt})`, 3000);
      }
    });

    socket.io.on('reconnect_failed', () => {
      if (state.mode === 'online') {
        showBanner('Falha ao reconectar. Recarregue a página.', 6000);
        log('Não foi possível reconectar ao servidor.');
      }
    });

    socket.on('opponent_reconnecting', ({ graceMs } = {}) => {
      clearOpponentReconnectCountdown();
      let remainingSec = Math.ceil((graceMs || 45000) / 1000);
      showBanner(`Oponente reconectando... (${remainingSec}s)`, 2500);
      log(`Oponente perdeu a conexão. Aguardando reconexão (${remainingSec}s)...`);
      opponentReconnectInterval = setInterval(() => {
        remainingSec -= 1;
        if (remainingSec <= 0) {
          clearOpponentReconnectCountdown();
          return;
        }
        showBanner(`Oponente reconectando... (${remainingSec}s)`, 1200);
      }, 1000);
    });

    socket.on('opponent_reconnected', () => {
      clearOpponentReconnectCountdown();
      showBanner('Oponente reconectou!', 1400);
      log('Oponente reconectou à partida.');
    });

    socket.on('rematch_requested', () => {
      showBanner('Oponente pediu revanche!', 2000);
      log('O oponente quer jogar novamente!');
    });

    socket.on('game_state', (s) => {
      if (homeOpen) return;
      state.mode = 'online';
      const { log: logEntry, logs, ...nextState } = s;
      Object.assign(state, nextState);
      if (nextState.locked === undefined) state.locked = false;
      if (Array.isArray(logs)) {
        logs.forEach((entry) => log(entry));
      } else if (logEntry) {
        log(logEntry);
      }
      render();
    });

    socket.on('banner', ({ text, duration }) => {
      if (homeOpen) return;
      showBanner(text, duration);
    });

    socket.on('match_over', ({ winner }) => {
      if (homeOpen) return;
      if (winner === 'us') {
        playSound('win');
        launchConfetti(90);
        launchVictoryImages();
      } else {
        playSound('lose');
      }
      showVictoryModal(winner);
    });

    socket.on('reaction', ({ from, file }) => {
      if (homeOpen) return;
      showReaction(from, file);
    });

    socket.on('opponent_left', () => {
      clearOpponentReconnectCountdown();
      sessionStorage.removeItem('truco-session-id');
      sessionStorage.removeItem('truco-room-code');
      if (homeOpen) return;
      showBanner('Oponente saiu da sala.', 3000);
      log('O oponente desconectou. Abra "Início / Modo" para criar outra partida.');
    });

    const params = new URLSearchParams(window.location.search);
    const salaParam = params.get('sala');
    if (salaParam) {
      inputRoomCode.value = salaParam.toUpperCase();
      elLobbyInviteBanner.textContent = `Você foi convidado para a sala ${salaParam.toUpperCase()}`;
      elLobbyInviteBanner.classList.remove('hidden');
      inputPlayerName.focus();
    }
  } else {
    btnCreateRoom.disabled = true;
    btnJoinRoom.disabled = true;
  }

  const hasSalaParam = new URLSearchParams(window.location.search).has('sala');
  const elSplash = document.getElementById('splash-screen');
  if (elSplash) {
    if (hasSalaParam) {
      elSplash.classList.add('fade-out');
    } else {
      window.addEventListener('load', () => {
        setTimeout(() => elSplash.classList.add('fade-out'), 1800);
      });
    }
  }

  // Keyboard shortcuts: Esc to close modals/menus, 1/2/3 to play cards
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (elRulesModal && !elRulesModal.classList.contains('hidden')) {
        elRulesModal.classList.add('hidden');
      }
      if (elTopbarActions) elTopbarActions.classList.remove('open');
      if (elLogSidebar) elLogSidebar.classList.remove('open');
      if (state.selectedCardIndex !== null) {
        state.selectedCardIndex = null;
        syncSelectedCardUI();
      }
      return;
    }

    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
      return;
    }
    const modalOpen =
      homeOpen ||
      (elRulesModal && !elRulesModal.classList.contains('hidden')) ||
      (elVictoryModal && !elVictoryModal.classList.contains('hidden'));
    if (modalOpen) return;

    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const idx = Number(e.key) - 1;
      if (state.turn === 'us' && !state.locked && !state.pendingBet && idx < state.playerHand.length) {
        handleCardSelectOrPlay(idx, elPlayerHand.children[idx]);
      }
    }
  });

  homeOpen = true;
  state.locked = true;
})();
