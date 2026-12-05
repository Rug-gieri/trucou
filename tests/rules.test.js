const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  RANKS,
  SUITS,
  buildDeck,
  getCardPower,
  checkHandWinner,
} = require('../shared/rules');

describe('buildDeck', () => {
  it('builds a 40-card deck with unique rank+suit combinations', () => {
    const deck = buildDeck();
    assert.equal(deck.length, 40);
    const seen = new Set(deck.map((c) => `${c.rank}:${c.suit.name}`));
    assert.equal(seen.size, 40);
  });
});

describe('getCardPower & manilhas', () => {
  it('assigns manilha power above normal cards and orders by suit', () => {
    const vira = { rank: '3', suit: SUITS[0] };
    const manilhaRank = RANKS[(RANKS.indexOf(vira.rank) + 1) % RANKS.length];
    assert.equal(manilhaRank, '4');

    const threePaus = { rank: '3', suit: SUITS[3] };
    const fourOuros = { rank: '4', suit: SUITS[0] };
    const fourEspadas = { rank: '4', suit: SUITS[1] };
    const fourCopas = { rank: '4', suit: SUITS[2] };
    const fourPaus = { rank: '4', suit: SUITS[3] };

    assert.ok(getCardPower(fourOuros, manilhaRank) > getCardPower(threePaus, manilhaRank));
    assert.ok(getCardPower(fourEspadas, manilhaRank) > getCardPower(fourOuros, manilhaRank));
    assert.ok(getCardPower(fourCopas, manilhaRank) > getCardPower(fourEspadas, manilhaRank));
    assert.ok(getCardPower(fourPaus, manilhaRank) > getCardPower(fourCopas, manilhaRank));
  });

  it('returns -1 for hidden or missing cards', () => {
    assert.equal(getCardPower(null, '4'), -1);
    assert.equal(getCardPower({ rank: '3', suit: SUITS[3], hidden: true }, '4'), -1);
  });
});

describe('checkHandWinner', () => {
  it('returns winner when a player wins 2 rounds', () => {
    assert.equal(checkHandWinner([0, 0], 1), 0);
    assert.equal(checkHandWinner([1, 0, 1], 0), 1);
  });

  it('resolves 1st round tie in favor of 2nd round winner', () => {
    assert.equal(checkHandWinner(['tie', 0], 1), 0);
    assert.equal(checkHandWinner(['tie', 1], 0), 1);
  });

  it('resolves 2nd round tie in favor of 1st round winner', () => {
    assert.equal(checkHandWinner([0, 'tie'], 1), 0);
    assert.equal(checkHandWinner([1, 'tie'], 0), 1);
  });

  it('resolves 3rd round tie in favor of 1st round winner', () => {
    assert.equal(checkHandWinner([0, 1, 'tie'], 1), 0);
    assert.equal(checkHandWinner([1, 0, 'tie'], 0), 1);
  });

  it('resolves all-ties in favor of the hand (non-dealer)', () => {
    assert.equal(checkHandWinner(['tie', 'tie', 'tie'], 0), 1);
    assert.equal(checkHandWinner(['tie', 'tie', 'tie'], 1), 0);
  });

  it('returns null when hand is still in progress', () => {
    assert.equal(checkHandWinner([0], 1), null);
    assert.equal(checkHandWinner(['tie'], 1), null);
    assert.equal(checkHandWinner([0, 1], 1), null);
  });
});
