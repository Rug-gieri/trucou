const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const path = require('path');
const {
  RANKS,
  BET_STEPS,
  BET_NAMES,
  buildDeck,
  getCardPower,
  checkHandWinner,
} = require('./shared/rules');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));

app.get('/health', (req, res) => {
  res.json({ ok: true });
});

const REACTION_FILES = new Set([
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
]);

const RECONNECT_GRACE_MS = 20000;
const RATE_LIMIT_WINDOW_MS = 2000;
const RATE_LIMIT_MAX_EVENTS = 25;

const rooms = new Map();

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function isRateLimited(socket) {
  const now = Date.now();
  if (!socket.data.rateLimit) {
    socket.data.rateLimit = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
    return false;
  }
  if (now > socket.data.rateLimit.resetAt) {
    socket.data.rateLimit.count = 1;
    socket.data.rateLimit.resetAt = now + RATE_LIMIT_WINDOW_MS;
    return false;
  }
  socket.data.rateLimit.count += 1;
  return socket.data.rateLimit.count > RATE_LIMIT_MAX_EVENTS;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function createRoomState(code) {
  return {
    code,
    players: [], // [socketId0, socketId1]
    sessionIds: [null, null],
    disconnected: [false, false],
    disconnectTimers: [null, null],
    names: ['Jogador 1', 'Jogador 2'],
    scores: [0, 0],
    quedas: [0, 0],
    dealer: 1,
    turn: 0,
    handValue: 1,
    pendingBet: null, // { value, by: 0 | 1 }
    lastBettor: null,
    vira: null,
    manilhaRank: null,
    hands: [[], []],
    roundIndex: 0,
    roundResults: [], // 0 | 1 | 'tie'
    played: [null, null],
    isMaoDeOnze: false,
    isMaoDeFerro: false,
    locked: false,
    matchOver: false,
    rematchVotes: new Set(),
  };
}

function clearDisconnectTimer(room, idx) {
  if (room.disconnectTimers[idx]) {
    clearTimeout(room.disconnectTimers[idx]);
    room.disconnectTimers[idx] = null;
  }
}

function cleanupRoom(room) {
  clearDisconnectTimer(room, 0);
  clearDisconnectTimer(room, 1);
  rooms.delete(room.code);
}

function leaveCurrentRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  socket.leave(code);
  socket.data.roomCode = null;
  const room = rooms.get(code);
  if (!room) return;
  socket.to(code).emit('opponent_left');
  cleanupRoom(room);
}

function emitState(room, extra = {}) {
  room.players.forEach((socketId, idx) => {
    if (!socketId || room.disconnected[idx]) return;
    const oppIdx = idx === 0 ? 1 : 0;
    const roundResultsForPlayer = room.roundResults.map((r) => {
      if (r === 'tie') return 'tie';
      return r === idx ? 'us' : 'them';
    });

    const playerHand = room.isMaoDeFerro
      ? room.hands[idx].map(() => ({ hidden: true }))
      : room.hands[idx];

    io.to(socketId).emit('game_state', {
      scoreUs: room.scores[idx],
      scoreThem: room.scores[oppIdx],
      myName: room.names[idx],
      oppName: room.names[oppIdx],
      quedasUs: room.quedas[idx],
      quedasThem: room.quedas[oppIdx],
      handValue: room.handValue,
      vira: room.vira,
      manilhaRank: room.manilhaRank,
      playerHand,
      oppCardCount: room.hands[oppIdx].length,
      playedUs: room.played[idx],
      playedThem: room.played[oppIdx] && room.played[oppIdx].hidden ? { hidden: true } : room.played[oppIdx],
      roundIndex: room.roundIndex,
      roundResults: roundResultsForPlayer,
      turn: room.turn === idx ? 'us' : 'them',
      pendingBet: room.pendingBet
        ? { value: room.pendingBet.value, by: room.pendingBet.by === idx ? 'us' : 'them' }
        : null,
      lastBettor: room.lastBettor === null ? null : room.lastBettor === idx ? 'us' : 'them',
      isMaoDeOnze: room.isMaoDeOnze,
      isMaoDeFerro: room.isMaoDeFerro,
      locked: room.locked,
      matchOver: room.matchOver,
      ...extra,
    });
  });
}

function startNewHand(room) {
  const deck = buildDeck();
  room.hands[0] = deck.splice(0, 3);
  room.hands[1] = deck.splice(0, 3);
  room.vira = deck.shift();
  const viraIdx = RANKS.indexOf(room.vira.rank);
  room.manilhaRank = RANKS[(viraIdx + 1) % RANKS.length];

  room.dealer = room.dealer === 0 ? 1 : 0;
  room.turn = room.dealer === 0 ? 1 : 0;
  room.roundIndex = 0;
  room.roundResults = [];
  room.played = [null, null];
  room.pendingBet = null;
  room.lastBettor = null;
  room.locked = false;
  room.matchOver = false;

  room.isMaoDeFerro = room.scores[0] === 11 && room.scores[1] === 11;
  room.isMaoDeOnze = !room.isMaoDeFerro && (room.scores[0] === 11 || room.scores[1] === 11);
  room.handValue = room.isMaoDeOnze || room.isMaoDeFerro ? 3 : 1;

  let log = 'Nova mão distribuída!';
  if (room.isMaoDeFerro) log = 'Mão de Ferro (11x11): ninguém vê as cartas!';
  else if (room.isMaoDeOnze) log = 'Mão de 11: vale 3 pontos automaticamente!';

  emitState(room, { log });
}

function finishHand(room, winnerIdx, reason = '') {
  room.locked = true;
  room.scores[winnerIdx] += room.handValue;

  room.players.forEach((socketId, idx) => {
    if (!socketId || room.disconnected[idx]) return;
    const won = idx === winnerIdx;
    io.to(socketId).emit('banner', {
      text: won ? `VOCÊ GANHOU +${room.handValue}!` : `OPONENTE GANHOU +${room.handValue}!`,
      duration: 1600,
    });
  });

  if (room.scores[winnerIdx] >= 12) {
    room.quedas[winnerIdx] += 1;
    room.matchOver = true;
    room.rematchVotes = new Set();
    emitState(room, { log: reason || `Fim de queda! ${room.names[winnerIdx]} venceu!` });

    room.players.forEach((socketId, idx) => {
      if (!socketId || room.disconnected[idx]) return;
      const oppIdx = idx === 0 ? 1 : 0;
      io.to(socketId).emit('match_over', {
        winner: idx === winnerIdx ? 'us' : 'them',
        winnerName: room.names[winnerIdx],
        scoreUs: room.scores[idx],
        scoreThem: room.scores[oppIdx],
        quedasUs: room.quedas[idx],
        quedasThem: room.quedas[oppIdx],
      });
    });
    return;
  }

  emitState(room, { log: reason || `Mão encerrada (+${room.handValue} pts).` });

  setTimeout(() => {
    if (rooms.has(room.code) && room.players.length === 2 && !room.matchOver) {
      startNewHand(room);
    }
  }, 1800);
}

io.on('connection', (socket) => {
  socket.on('create_room', (payload) => {
    if (isRateLimited(socket)) return;
    leaveCurrentRoom(socket);

    const data = isPlainObject(payload) ? payload : {};
    const code = generateRoomCode();
    const room = createRoomState(code);
    const cleanName = String(data.name || '').trim().slice(0, 18);
    if (cleanName) room.names[0] = cleanName;

    const sessionId = crypto.randomUUID();
    room.players.push(socket.id);
    room.sessionIds[0] = sessionId;
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.emit('room_created', { code, sessionId });
  });

  socket.on('join_room', (payload) => {
    if (isRateLimited(socket)) return;
    if (!isPlainObject(payload)) {
      socket.emit('room_error', { message: 'Dados inválidos.' });
      return;
    }
    leaveCurrentRoom(socket);

    const cleanCode = String(payload.code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      socket.emit('room_error', { message: 'Sala não encontrada.' });
      return;
    }
    if (room.players.length >= 2) {
      socket.emit('room_error', { message: 'Esta sala já está cheia.' });
      return;
    }
    const cleanName = String(payload.name || '').trim().slice(0, 18);
    if (cleanName) room.names[1] = cleanName;

    const sessionId = crypto.randomUUID();
    room.players.push(socket.id);
    room.sessionIds[1] = sessionId;
    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;

    room.players.forEach((sid, idx) => {
      io.to(sid).emit('room_ready', { code: cleanCode, sessionId: room.sessionIds[idx] });
    });
    startNewHand(room);
  });

  socket.on('rejoin_room', (payload) => {
    if (isRateLimited(socket)) return;
    if (!isPlainObject(payload)) return;
    const cleanCode = String(payload.code || '').trim().toUpperCase();
    const sessionId = String(payload.sessionId || '');
    const room = rooms.get(cleanCode);
    if (!room || !sessionId) {
      socket.emit('room_error', { message: 'Sessão expirada ou sala não encontrada.' });
      return;
    }
    const pIdx = room.sessionIds.indexOf(sessionId);
    if (pIdx === -1) {
      socket.emit('room_error', { message: 'Sessão inválida.' });
      return;
    }

    if (socket.data.roomCode && socket.data.roomCode !== cleanCode) {
      leaveCurrentRoom(socket);
    }

    clearDisconnectTimer(room, pIdx);
    room.disconnected[pIdx] = false;
    room.players[pIdx] = socket.id;
    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;

    socket.emit('room_rejoined', { code: cleanCode, sessionId });
    socket.to(cleanCode).emit('opponent_reconnected');
    emitState(room, { log: `${room.names[pIdx]} reconectou!` });
  });

  socket.on('leave_room', () => {
    if (isRateLimited(socket)) return;
    leaveCurrentRoom(socket);
  });

  socket.on('play_card', (payload) => {
    if (isRateLimited(socket)) return;
    if (!isPlainObject(payload)) return;
    const { index, cover } = payload;
    if (!Number.isInteger(index)) return;

    const room = rooms.get(socket.data.roomCode);
    if (!room || room.locked || room.pendingBet || room.matchOver) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1 || room.turn !== pIdx) return;
    if (index < 0 || index >= room.hands[pIdx].length) return;

    const card = room.hands[pIdx].splice(index, 1)[0];
    if (cover && room.roundIndex > 0) {
      card.hidden = true;
    }
    room.played[pIdx] = card;

    if (room.played[0] && room.played[1]) {
      room.locked = true;
      emitState(room);
      setTimeout(() => {
        if (!rooms.has(room.code)) return;
        const p0 = getCardPower(room.played[0], room.manilhaRank);
        const p1 = getCardPower(room.played[1], room.manilhaRank);
        let winner = 'tie';
        if (p0 > p1) winner = 0;
        else if (p1 > p0) winner = 1;

        room.roundResults.push(winner);
        room.played = [null, null];

        const handWinner = checkHandWinner(room.roundResults, room.dealer);
        if (handWinner !== null) {
          finishHand(room, handWinner);
          return;
        }

        room.roundIndex += 1;
        room.turn = winner !== 'tie' ? winner : room.dealer === 0 ? 1 : 0;
        room.locked = false;
        emitState(room, { log: winner === 'tie' ? 'Rodada empatada!' : 'Próxima rodada!' });
      }, 900);
    } else {
      room.turn = pIdx === 0 ? 1 : 0;
      emitState(room);
    }
  });

  socket.on('call_truco', () => {
    if (isRateLimited(socket)) return;
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.locked || room.pendingBet || room.isMaoDeOnze || room.isMaoDeFerro || room.matchOver) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1 || room.turn !== pIdx || room.lastBettor === pIdx) return;

    const nextIdx = BET_STEPS.indexOf(room.handValue) + 1;
    if (nextIdx >= BET_STEPS.length) return;
    const betVal = BET_STEPS[nextIdx];

    room.pendingBet = { value: betVal, by: pIdx };
    room.lastBettor = pIdx;
    io.to(room.code).emit('banner', { text: `${BET_NAMES[betVal]}!`, duration: 1300 });
    emitState(room, { log: `Pedido de ${BET_NAMES[betVal]} (${betVal} pts)!` });
  });

  socket.on('respond_truco', (payload) => {
    if (isRateLimited(socket)) return;
    if (!isPlainObject(payload)) return;
    const { action } = payload;

    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.pendingBet || room.matchOver) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1 || room.pendingBet.by === pIdx) return;

    if (action === 'accept') {
      room.handValue = room.pendingBet.value;
      room.pendingBet = null;
      io.to(room.code).emit('banner', { text: 'ACEITO!', duration: 1100 });
      emitState(room, { log: `Truco aceito! Mão vale ${room.handValue} pts.` });
    } else if (action === 'raise') {
      const nextIdx = BET_STEPS.indexOf(room.pendingBet.value) + 1;
      if (nextIdx >= BET_STEPS.length) return;
      const raiseVal = BET_STEPS[nextIdx];
      room.handValue = room.pendingBet.value;
      room.pendingBet = { value: raiseVal, by: pIdx };
      room.lastBettor = pIdx;
      io.to(room.code).emit('banner', { text: `${BET_NAMES[raiseVal]}!`, duration: 1300 });
      emitState(room, { log: `Aumentou para ${BET_NAMES[raiseVal]} (${raiseVal} pts)!` });
    } else if (action === 'fold') {
      const winnerIdx = room.pendingBet.by;
      room.pendingBet = null;
      finishHand(room, winnerIdx, 'Oponente correu!');
    }
  });

  socket.on('run_hand', () => {
    if (isRateLimited(socket)) return;
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.locked || room.pendingBet || room.roundIndex !== 0 || room.matchOver) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1 || room.played[pIdx]) return;
    if (room.isMaoDeOnze) {
      if (room.scores[pIdx] !== 11) return;
      room.handValue = 1;
    } else if (room.turn !== pIdx) {
      return;
    }
    const oppIdx = pIdx === 0 ? 1 : 0;
    finishHand(room, oppIdx, `${room.names[pIdx]} fugiu da mão!`);
  });

  socket.on('rematch', () => {
    if (isRateLimited(socket)) return;
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchOver) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1) return;

    room.rematchVotes.add(pIdx);
    if (room.rematchVotes.size === 2) {
      room.scores = [0, 0];
      room.matchOver = false;
      room.rematchVotes.clear();
      startNewHand(room);
    } else {
      socket.to(room.code).emit('rematch_requested');
    }
  });

  socket.on('send_reaction', (payload) => {
    if (isRateLimited(socket)) return;
    if (!isPlainObject(payload)) return;
    const { file } = payload;
    if (typeof file !== 'string' || !REACTION_FILES.has(file)) return;

    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1) return;
    room.players.forEach((sid, idx) => {
      if (!sid || room.disconnected[idx]) return;
      io.to(sid).emit('reaction', { from: idx === pIdx ? 'us' : 'them', file });
    });
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1) return;

    if (room.players.length < 2) {
      cleanupRoom(room);
      return;
    }

    room.disconnected[pIdx] = true;
    socket.to(code).emit('opponent_reconnecting');

    if (socket.data.roomCode && socket.data.roomCode !== cleanCode) {
      leaveCurrentRoom(socket);
    }

    clearDisconnectTimer(room, pIdx);
    room.disconnectTimers[pIdx] = setTimeout(() => {
      if (!rooms.has(code)) return;
      io.to(code).emit('opponent_left');
      cleanupRoom(room);
    }, RECONNECT_GRACE_MS);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Truco Paulista Online rodando na porta ${PORT}`);
});
