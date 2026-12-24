// Where progress is kept. In the published Builda game that is Builda's server; anywhere else
// (a Builda draft, a plain web page) it is this device. Both answer the same calls.
(function (root) {
  'use strict';
  const R = root.Rules, KEY = 'dreadlings';
  const put = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: play on without saving */ } };
  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const copy = v => JSON.parse(JSON.stringify(v));

  function device() {
    let me = R.fresh(), s = get(KEY); if (s && Array.isArray(s.team) && Array.isArray(s.own)) s = R.inSet(s);
    if (s && s.v === 1 && Array.isArray(s.team) && s.team.length === R.NUM.team && s.team.every(k => s.own.includes(k))) for (const k in me) me[k] = k === 'q' ? { ...me.q, ...s.q } : s[k] ?? me[k];
    const act = f => { const next = copy(me), out = f(next); me = next; put(KEY, me); return { ...out, me: copy(me) }; };
    return {
      // Test drafts and plain pages only: this save never reaches the server or the ranking.
      where: 'device', gift: async () => act(m => { m.candy += 5000; }), load: async () => act(m => { R.today(m); R.welcome(m); }),
      daily: async () => act(m => ({ got: R.daily(m) })),
      claim: async i => act(m => ({ got: R.claim(m, i) })), board: async () => null, here: async () => 0, seek: async () => {}, mails: async () => null,
      levelUp: async (k, to) => act(m => R.levelUp(m, k, to)), setTeam: async team => act(m => R.setTeam(m, team)),
      buyPack: async i => act(m => ({ got: R.buyPack(m, i) })), startMatch: async () => 'device', finishMatch: async (id, n, win) => act(m => R.finish(m, n, win))
    };
  }

  async function server(onReset) {
    const token = await Builda.requestToken();
    if (!token.ok) throw Object.assign(new Error('requestToken'), { code: token.error && token.error.code });
    const [{ BuildaLogic }, { LOGIC_ENDPOINT }] = await Promise.all([import('./vendor/cysj-logic/index.js'), import('./vendor/cysj-logic/logic-endpoint.js')]);
    const logic = await BuildaLogic.connect(token, { endpoint: Builda.logicEndpoint ?? LOGIC_ENDPOINT, connectTimeoutMs: 12000 });
    logic.on('reset', onReset); const news = {}; logic.on('event', e => { if (e.name === 'seek') Bank.onSeek(e.data.n); else if (e.name === 'mail') Bank.onMail(e.data.n); else if (news[e.name]) news[e.name](e.data); }); logic.subscribe('seek').catch(e => console.warn('seek', e.code));
    const next = name => new Promise((ok, bad) => { const t = setTimeout(() => bad(Object.assign(new Error(name), { code: 'timeout' })), 8000); news[name] = d => { clearTimeout(t); ok(d); }; });
    const read = s => R.inSet({ v: 1, candy: s.candy, won: s.won, team: s.team, own: Object.keys(s.lv), lv: s.lv, firsts: s.firsts || [], copies: s.copies || {}, points: s.points, q: s.q }), call = async (n, p) => { const r = await logic.call(n, p); return r.me ? { ...r, me: read(r.me) } : { me: read(r) }; };
    return {
      where: 'server', close: () => logic.close(), load: async () => { const s = await logic.call('load', null); return { me: read(s), run: s.run, prefs: s.prefs }; },
      levelUp: (k, to) => call('level_up', { k, to }), setTeam: team => call('set_team', team), setPrefs: text => logic.call('set_prefs', text),
      daily: id => call('daily', id),
      claim: (mission, id) => call('claim', { mission, id }),
      // The best players and this player's place arrive a moment after the call.
      board: async () => { const both = Promise.all([next('board'), next('rank')]); both.catch(() => {}); await logic.call('board', null); const [b, r] = await both; return { list: b.list, rank: r.rank }; },
      here: async first => { const n = next('online'); n.catch(() => {}); await logic.call('here', first); return (await n).n; },
      seek: on => logic.call('seek', on),
      // Battles by letter. One post box pairs the players, then every battle has its own place on the server.
      mails: () => logic.call('mails', null), mailDrop: id => logic.call('mail_drop', id),
      mailJoin: who => logic.callEntity('Post', 'post-1', 'join', who), mailCancel: async id => ({ gone: await logic.callEntity('Post', 'post-1', 'cancel', id) }),
      mailRead: id => logic.callEntity('Night', id, 'read', null), mailTurn: async (id, turn) => ({ n: await logic.callEntity('Night', id, 'turn', turn) }), mailGiveUp: async id => { await logic.callEntity('Night', id, 'give_up', null); return {}; },
      buyPack: (pack, id) => call('buy_pack', { pack, id }), startMatch: n => logic.call('start_match', n), finishMatch: (id, n, win) => call('finish_match', { id, win })
    };
  }

  // Builda's own test shell has a server only when it was started with `builda logic dev`.
  function remote() {
    if (!root.Builda) return false; const env = Builda.runtime.environment();
    return env === 'local_mock' ? !!Builda.logicEndpoint : env !== 'draft';
  }
  let live = null, opening = null;
  const Bank = root.Bank = {
    remote, where: () => live && live.where, onReset: () => {}, onSeek: () => {}, onMail: () => {}, put, get,
    // Connects if needed. Drafts have no server, and old versions of the app only say so when asked for a token.
    open: () => live ? Promise.resolve(live) : (opening = opening || (async () => {
      try {
        if (remote()) try { live = await server(() => Bank.onReset()); } catch (e) { if (e.code !== 'RELEASE_ONLY' && e.code !== 'HOST_UNAVAILABLE') throw e; }
        return (live = live || device());
      } finally { opening = null; }
    })()),
    // After a lost connection: the next open() starts over.
    drop: () => { const l = live; live = null; if (l && l.close) l.close(); },
    call: async (name, ...a) => (await Bank.open())[name](...a)
  };
})(this);
