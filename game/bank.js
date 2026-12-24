// Where progress is kept. In the published Builda game that is Builda's server; anywhere else
// (a Builda draft, a plain web page) it is this device. Both answer the same calls.
(function (root) {
  'use strict';
  const R = root.Rules, KEY = 'dreadlings';
  const put = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: play on without saving */ } };
  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const copy = v => JSON.parse(JSON.stringify(v));

  function device() {
    let me = R.fresh(); const s = get(KEY);
    if (s && s.v === 1 && Array.isArray(s.team) && s.team.length === R.NUM.team && s.team.every(k => s.own.includes(k))) for (const k in me) me[k] = s[k] ?? me[k];
    const act = f => { const next = copy(me), out = f(next); me = next; put(KEY, me); return { ...out, me: copy(me) }; };
    return {
      where: 'device', load: async () => ({ me: copy(me) }),
      levelUp: async (k, to) => act(m => R.levelUp(m, k, to)), setTeam: async team => act(m => R.setTeam(m, team)),
      buyPack: async i => act(m => ({ got: R.buyPack(m, i) })), startMatch: async () => 'device', finishMatch: async (id, n, win) => act(m => R.finish(m, n, win))
    };
  }

  async function server(onReset) {
    const token = await Builda.requestToken();
    if (!token.ok) throw Object.assign(new Error('requestToken'), { code: token.error && token.error.code });
    const [{ BuildaLogic }, { LOGIC_ENDPOINT }] = await Promise.all([import('./vendor/cysj-logic/index.js'), import('./vendor/cysj-logic/logic-endpoint.js')]);
    const logic = await BuildaLogic.connect(token, { endpoint: Builda.logicEndpoint ?? LOGIC_ENDPOINT, connectTimeoutMs: 12000 });
    logic.on('reset', onReset);
    const read = s => ({ v: 1, candy: s.candy, won: s.won, team: s.team, own: Object.keys(s.lv), lv: s.lv }), call = async (n, p) => { const r = await logic.call(n, p); return r.me ? { ...r, me: read(r.me) } : { me: read(r) }; };
    return {
      where: 'server', close: () => logic.close(), load: async () => { const s = await logic.call('load', null); return { me: read(s), run: s.run }; },
      levelUp: (k, to) => call('level_up', { k, to }), setTeam: team => call('set_team', team),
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
    remote, onReset: () => {}, put, get,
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
