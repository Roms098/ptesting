// Pillow Post: battles by letter. The server only stores the boards, and another player's game wrote them,
// so nothing in a letter is used before it has been checked here.
(function (root) {
  'use strict';
  const E = root.Engine || require('./engine.js'), own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), known = k => typeof k === 'string' && own(E.CREATURES, k);
  const whole = (n, a, b) => Number.isInteger(n) && n >= a && n <= b, WORD = /^[\w-]{0,16}$/;
  // Plain words, real numbers, no odd keys, and every creature one this game knows.
  function plain(v, deep = 0) {
    if (v === null || typeof v === 'boolean') return true; if (typeof v === 'number') return Number.isFinite(v); if (typeof v === 'string') return WORD.test(v);
    if (deep > 7) return false; if (Array.isArray(v)) return v.length <= 600 && v.every(x => plain(x, deep + 1));
    return Object.keys(v).every(k => WORD.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k) && (k !== 'k' || known(v[k])) && plain(v[k], deep + 1));
  }
  const parse = t => { try { return JSON.parse(t); } catch { return null; } }, cards = l => Array.isArray(l) && l.length <= 8 && l.every(k => k === null || known(k));
  function board(text) {
    const s = parse(text); if (!s || !plain(s) || s.v !== 1 || !own(E.MAPS, s.map) || !whole(s.cur, 0, 1) || !whole(s.turn, 1, 9999) || !Array.isArray(s.P) || s.P.length !== 2 || !Array.isArray(s.units) || s.units.length > 40 || !s.locks || typeof s.locks !== 'object') return null;
    const seat = p => p && cards(p.hand) && cards(p.deck) && known(p.face) && p.lv && typeof p.lv === 'object' && ['keys', 'reserve', 'heart'].every(k => typeof p[k] === 'number');
    const unit = u => u && known(u.k) && whole(u.p, 0, 1) && whole(u.at, 0, E.W * E.H - 1) && typeof u.id === 'number' && typeof u.hp === 'number' && typeof u.atk === 'number';
    if (!s.P.every(seat) || !s.units.every(unit) || new Set(s.units.map(u => u.id)).size !== s.units.length || s.over && !whole(s.over.win, -1, 1)) return null;
    return s;
  }
  function moves(text) { const l = parse(text); return Array.isArray(l) && l.length <= 600 && l.every(e => e && typeof e.t === 'string') && plain(l) ? l : null; }
  // Names stay out of a letter: each game asks Builda for the rival's.
  const pack = s => JSON.stringify({ ...s, P: s.P.map(p => ({ ...p, name: '' })) });
  // Both games pick the same board from the letter's id.
  const map = id => { const l = Object.keys(E.MAPS); let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return l[h % l.length]; };
  const api = { board, moves, pack, map }; if (typeof module !== 'undefined') module.exports = api; else root.Mail = api;
})(typeof window === 'undefined' ? globalThis : window);
