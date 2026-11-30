'use strict';
// Blackjack: 6 talii, krupier stoi na każdym 17, blackjack płaci 3:2,
// podwojenie na dwóch kartach, jednorazowy split (asy po splicie dostają po jednej karcie).
// Czysta logika – bez bazy danych. Pieniądze obsługuje warstwa wyżej
// na podstawie pól `charge` (do pobrania) i wyniku rozliczenia.

const { shuffle } = require('../rng');
const { HttpError } = require('../wallet');

const SUITS = ['S', 'H', 'D', 'C'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const DECKS = 6;

function newShoe() {
  const shoe = [];
  for (let d = 0; d < DECKS; d++) for (const s of SUITS) for (const r of RANKS) shoe.push(r + s);
  return shuffle(shoe);
}

const rankOf = (card) => card.slice(0, -1);
function cardValue(card) {
  const r = rankOf(card);
  if (r === 'A') return 11;
  if (r === 'J' || r === 'Q' || r === 'K') return 10;
  return Number(r);
}

/** Zwraca { total, soft } – soft = jest as liczony jako 11. */
function handValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    total += cardValue(c);
    if (rankOf(c) === 'A') aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

const isBlackjack = (cards) => cards.length === 2 && handValue(cards).total === 21;

function draw(state) {
  if (state.shoe.length === 0) state.shoe = newShoe();
  return state.shoe.pop();
}

/** Nowa runda. Zwraca stan gry. Stawkę pobiera wywołujący. */
function deal(betCents) {
  const state = {
    shoe: newShoe(),
    dealer: [],
    hands: [{ cards: [], bet: betCents, doubled: false, done: false, split: false }],
    active: 0,
    phase: 'player',
    created: Date.now(),
  };
  const hand = state.hands[0];
  hand.cards.push(draw(state));
  state.dealer.push(draw(state));
  hand.cards.push(draw(state));
  state.dealer.push(draw(state));

  const playerBJ = isBlackjack(hand.cards);
  const dealerBJ = isBlackjack(state.dealer);
  if (playerBJ || dealerBJ) {
    hand.done = true;
    finish(state, /* dealerPlays */ false);
  }
  return state;
}

/** Jaki koszt (dodatkowa stawka) ma dana akcja – do pobrania przed apply(). */
function actionCost(state, action) {
  const hand = state.hands[state.active];
  if (action === 'double' || action === 'split') return hand.bet;
  return 0;
}

function availableActions(state) {
  if (state.phase !== 'player') return [];
  const hand = state.hands[state.active];
  const acts = ['hit', 'stand'];
  if (hand.cards.length === 2 && !(hand.split && rankOf(hand.cards[0]) === 'A')) acts.push('double');
  if (state.hands.length === 1 && hand.cards.length === 2 && cardValue(hand.cards[0]) === cardValue(hand.cards[1])) {
    acts.push('split');
  }
  return acts;
}

function advance(state) {
  while (state.active < state.hands.length && state.hands[state.active].done) state.active++;
  if (state.active >= state.hands.length) {
    state.active = state.hands.length - 1;
    const anyAlive = state.hands.some((h) => handValue(h.cards).total <= 21);
    finish(state, anyAlive);
  }
}

function apply(state, action) {
  if (!availableActions(state).includes(action)) throw new HttpError(400, 'Ta akcja nie jest teraz dostępna');
  const hand = state.hands[state.active];

  switch (action) {
    case 'hit': {
      hand.cards.push(draw(state));
      if (handValue(hand.cards).total >= 21) hand.done = true;
      break;
    }
    case 'stand':
      hand.done = true;
      break;
    case 'double':
      hand.bet *= 2;
      hand.doubled = true;
      hand.cards.push(draw(state));
      hand.done = true;
      break;
    case 'split': {
      const second = { cards: [hand.cards.pop()], bet: hand.bet, doubled: false, done: false, split: true };
      hand.split = true;
      state.hands.push(second);
      hand.cards.push(draw(state));
      second.cards.push(draw(state));
      // Asy po splicie: po jednej karcie i koniec.
      if (rankOf(hand.cards[0]) === 'A') {
        hand.done = true;
        second.done = true;
      }
      for (const h of state.hands) if (handValue(h.cards).total === 21) h.done = true;
      break;
    }
  }
  advance(state);
  return state;
}

function finish(state, dealerPlays) {
  if (dealerPlays) {
    while (handValue(state.dealer).total < 17) state.dealer.push(draw(state));
  }
  const dealerTotal = handValue(state.dealer).total;
  const dealerBJ = isBlackjack(state.dealer);
  let payout = 0;

  for (const h of state.hands) {
    const total = handValue(h.cards).total;
    const playerBJ = !h.split && state.hands.length === 1 && isBlackjack(h.cards);
    let result;
    let win = 0;
    if (playerBJ && dealerBJ) { result = 'push'; win = h.bet; }
    else if (playerBJ) { result = 'blackjack'; win = Math.floor(h.bet * 2.5); }
    else if (dealerBJ) { result = 'lose'; }
    else if (total > 21) { result = 'bust'; }
    else if (dealerTotal > 21 || total > dealerTotal) { result = 'win'; win = h.bet * 2; }
    else if (total === dealerTotal) { result = 'push'; win = h.bet; }
    else { result = 'lose'; }
    h.result = result;
    h.payout = win;
    h.done = true;
    payout += win;
  }
  state.phase = 'done';
  state.payout = payout;
  state.totalBet = state.hands.reduce((a, h) => a + h.bet, 0);
}

/** Widok dla gracza – bez talii i z zakrytą kartą krupiera w trakcie gry. */
function publicView(state) {
  if (!state) return null;
  const hidden = state.phase === 'player';
  const dealerCards = hidden ? [state.dealer[0], '??'] : state.dealer;
  return {
    phase: state.phase,
    active: state.active,
    dealer: {
      cards: dealerCards,
      total: hidden ? handValue([state.dealer[0]]).total : handValue(state.dealer).total,
    },
    hands: state.hands.map((h) => ({
      cards: h.cards,
      total: handValue(h.cards).total,
      soft: handValue(h.cards).soft,
      bet: h.bet,
      doubled: h.doubled,
      result: h.result ?? null,
      payout: h.payout ?? 0,
    })),
    actions: availableActions(state),
    payout: state.payout ?? 0,
    totalBet: state.totalBet ?? state.hands.reduce((a, h) => a + h.bet, 0),
  };
}

module.exports = { deal, apply, actionCost, availableActions, publicView, handValue, isBlackjack };
