(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('crypto'));
  } else {
    root.TrucoRules = factory(null);
  }
}(typeof self !== 'undefined' ? self : this, function (crypto) {
  const RANKS = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
  const SUITS = [
    { symbol: '♦', name: 'Ouros', power: 0, red: true },
    { symbol: '♠', name: 'Espadas', power: 1, red: false },
    { symbol: '♥', name: 'Copas', power: 2, red: true },
    { symbol: '♣', name: 'Paus', power: 3, red: false },
  ];
  const BET_STEPS = [1, 3, 6, 9, 12];
  const BET_NAMES = { 3: 'TRUCO', 6: 'SEIS', 9: 'NOVE', 12: 'DOZE' };

  function randomInt(max) {
    if (crypto && typeof crypto.randomInt === 'function') {
      return crypto.randomInt(max);
    }
    return Math.floor(Math.random() * max);
  }

  function buildDeck() {
    const deck = [];
    for (const rank of RANKS) {
      for (const suit of SUITS) {
        deck.push({ rank, suit });
      }
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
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

  function checkHandWinner(roundResults, dealer = 1) {
    const r = roundResults || [];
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
      return dealer === 0 ? 1 : 0;
    }
    return null;
  }

  return {
    RANKS,
    SUITS,
    BET_STEPS,
    BET_NAMES,
    buildDeck,
    getCardPower,
    checkHandWinner,
  };
}));
