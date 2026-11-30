'use strict';
// Losowość: kryptograficzny generator liczb losowych z Node.js (crypto.randomInt).
const crypto = require('crypto');

/** Losowa liczba całkowita z przedziału [min, max). */
function randInt(min, max) {
  return crypto.randomInt(min, max);
}

/** Tasowanie Fishera-Yatesa. */
function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

module.exports = { randInt, shuffle };
