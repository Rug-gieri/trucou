const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname)));

const RANKS = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
const SUITS = [
  { symbol: '♦', name: 'Ouros', power: 0, red: true },
  { symbol: '♠', name: 'Espadas', power: 1, red: false },
  { symbol: '♥', name: 'Copas', power: 2, red: true },
  { symbol: '♣', name: 'Paus', power: 3, red: false },
];
const BET_STEPS = [1, 3, 6, 9, 12];
const BET_NAMES = { 3: 'TRUCO', 6: 'SEIS', 9: 'NOVE', 12: 'DOZE' };

const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function buildDeck() {
  const deck = [];
  for (const rank of RANKS) {
    for (const suit of SUITS) {
      deck.push({ rank, suit });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function getCardPower(card, manilhaRank) {
  if (!card || card.hidden) return -1;
  if (card.rank === manilhaRank) {
    return 100 + card.suit.power;
  }
  return RANKS.indexOf(card.rank);
}

function createRoomState(code) {
  return {
    code,
    players: [], // [socketId0, socketId1]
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
    roundResults: [], // '0' | '1' | 'tie'
    played: [null, null],
    isMaoDeOnze: false,
    isMaoDeFerro: false,
    locked: false,
  };
}

function emitState(room, extra = {}) {
  room.players.forEach((socketId, idx) => {
    const oppIdx = idx === 0 ? 1 : 0;
    const roundResultsForPlayer = room.roundResults.map((r) => {
      if (r === 'tie') return 'tie';
      return r === idx ? 'us' : 'them';
    });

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
      playerHand: room.hands[idx],
      oppCardCount: room.hands[oppIdx].length,
      playedUs: room.played[idx],
      playedThem: room.played[oppIdx],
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
      ...extra,
    });
  });
}

function startNewHand(room) {
  if (room.scores[0] >= 12 || room.scores[1] >= 12) {
    const winner = room.scores[0] >= 12 ? 0 : 1;
    room.quedas[winner] += 1;
    room.scores = [0, 0];
  }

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

  room.isMaoDeFerro = room.scores[0] === 11 && room.scores[1] === 11;
  room.isMaoDeOnze = !room.isMaoDeFerro && (room.scores[0] === 11 || room.scores[1] === 11);
  room.handValue = room.isMaoDeOnze || room.isMaoDeFerro ? 3 : 1;

  let log = 'Nova mão distribuída!';
  if (room.isMaoDeFerro) log = 'Mão de Ferro (11x11): ninguém vê as cartas!';
  else if (room.isMaoDeOnze) log = 'Mão de 11: vale 3 pontos automaticamente!';

  emitState(room, { log });
}

function checkHandWinner(room) {
  const r = room.roundResults;
  const w0 = r.filter((x) => x === 0).length;
  const w1 = r.filter((x) => x === 1).length;
  if (w0 === 2) return 0;
  if (w1 === 2) return 1;

  if (r.length === 2) {
    if (r[0] === 'tie' && r[1] !== 'tie') return r[1];
    if (r[0] !== 'tie' && r[1] === 'tie') return r[0];
  }
  if (r.length === 3) {
    if (r[2] !== 'tie') return r[2];
    if (r[0] !== 'tie') return r[0];
    return room.dealer === 0 ? 1 : 0;
  }
  return null;
}

function finishHand(room, winnerIdx, reason = '') {
  room.locked = true;
  room.scores[winnerIdx] += room.handValue;

  room.players.forEach((socketId, idx) => {
    const won = idx === winnerIdx;
    io.to(socketId).emit('banner', {
      text: won ? `VOCÊ GANHOU +${room.handValue}!` : `OPONENTE GANHOU +${room.handValue}!`,
      duration: 1600,
    });
  });

  emitState(room, { log: reason || `Mão encerrada (+${room.handValue} pts).` });

  setTimeout(() => {
    if (rooms.has(room.code) && room.players.length === 2) {
      startNewHand(room);
    }
  }, 1800);
}

io.on('connection', (socket) => {
  socket.on('create_room', (payload = {}) => {
    const code = generateRoomCode();
    const room = createRoomState(code);
    const cleanName = String(payload.name || '').trim().slice(0, 18);
    if (cleanName) room.names[0] = cleanName;
    room.players.push(socket.id);
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.emit('room_created', { code });
  });

  socket.on('join_room', ({ code, name } = {}) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      socket.emit('room_error', { message: 'Sala não encontrada.' });
      return;
    }
    if (room.players.length >= 2) {
      socket.emit('room_error', { message: 'Esta sala já está cheia.' });
      return;
    }
    const cleanName = String(name || '').trim().slice(0, 18);
    if (cleanName) room.names[1] = cleanName;
    room.players.push(socket.id);
    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;
    io.to(cleanCode).emit('room_ready', { code: cleanCode });
    startNewHand(room);
  });

  socket.on('play_card', ({ index, cover }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.locked || room.pendingBet) return;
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

        const handWinner = checkHandWinner(room);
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
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.locked || room.pendingBet || room.isMaoDeOnze || room.isMaoDeFerro) return;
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

  socket.on('respond_truco', ({ action }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.pendingBet) return;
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
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.locked || room.pendingBet || room.roundIndex !== 0) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1 || room.turn !== pIdx || room.played[pIdx]) return;
    const oppIdx = pIdx === 0 ? 1 : 0;
    finishHand(room, oppIdx, `${room.names[pIdx]} fugiu da mão!`);
  });

  socket.on('send_reaction', ({ file }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const pIdx = room.players.indexOf(socket.id);
    if (pIdx === -1) return;
    room.players.forEach((sid, idx) => {
      io.to(sid).emit('reaction', { from: idx === pIdx ? 'us' : 'them', file });
    });
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    io.to(code).emit('opponent_left');
    rooms.delete(code);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Truco Paulista Online rodando na porta ${PORT}`);
});
