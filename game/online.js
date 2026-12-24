// The line to Builda's battle server. The server runs online/room/room.ts and decides every move;
// this file only finds an opponent, sends what the player wants to do and hands back what happened.
(function (root) {
  'use strict';
  const GATE = 'wss://builda-online.poni.fun/ws', GAME = 'GD:50931922:4', KEY = 'duel', FRIEND = 'friend';
  const HELLO = 1, ACT = 2, GIVE_UP = 3, SYNC = 4, NEWS = { 101: 'start', 102: 'play', 103: 'full', 104: 'peer', 105: 'paid' };
  const q = new URLSearchParams(location.search), mock = q.get('builda_mock_shell') === '1';
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const DONE = ['cancelled', 'timeout', 'confirm_timeout', 'failed'];
  let cur = null;

  async function token() {
    if (mock) return 'local:' + (q.get('builda_mock_player') || 'p' + uid().slice(0, 8));
    const t = await Builda.requestToken(); if (!t.ok) throw Object.assign(new Error('token'), { code: t.error && t.error.code }); return t.data.token;
  }
  // how: { kind: 'find' } a stranger, { kind: 'host' } a private room, { kind: 'join', code } a friend's room.
  // on.code(text), on.start / play / full / peer / paid (data), on.link(ok), on.closed()
  async function open(how, me, on) {
    if (cur) await leave();
    const c = cur = { on, stop: new AbortController(), key: uid(), gone: false }, live = () => cur === c && !c.gone;
    const { OnlineClient, encodeJson, decodeJson } = await import('./vendor/builda-online/client-sdk/h5/dist/index.js'); c.enc = encodeJson;
    const client = new OnlineClient({ gatewayUrl: mock ? 'ws://127.0.0.1:7350/ws' : GATE, gameId: mock ? 'local-game' : GAME, defaultQueueName: 'default' }), t = await token();
    if (!live()) return; c.socket = client.createSocket();
    c.socket.on('roomMessage', m => { const f = NEWS[m.opCode]; if (live() && f) on[f](decodeJson(m.data)); });
    c.socket.on('roomClosed', () => { if (live()) { c.room = null; on.closed(); } });
    c.socket.on('roomReconnecting', () => live() && on.link(false)); c.socket.on('roomReconnected', () => { if (live()) { on.link(true); send(SYNC, {}); } });
    c.socket.on('error', e => console.warn('online', e.code));
    try {
      await c.socket.connect(client.restoreSession(t)); if (!live()) return;
      if (how.kind === 'host') { c.room = await c.socket.createAndConnectPrivateRoom(FRIEND, { idempotencyKey: c.key }); if (live()) on.code(c.room.roomId); }
      else {
        c.ticket = how.kind === 'join' ? await c.socket.joinRoomById(how.code, { idempotencyKey: c.key }) : await c.socket.joinPool(KEY, { idempotencyKey: c.key });
        if (live()) { c.room = await c.socket.waitAndConnectMatchedRoom(c.ticket, { signal: c.stop.signal, idempotencyKey: c.key + '-in' }); c.ticket = null; }
      }
    } catch (e) { if (!live()) return; await leave(); throw e; }
    if (live()) send(HELLO, me); else if (c.room) c.room.leave().catch(() => {}).then(() => c.socket.close());
  }
  function send(op, data) { try { if (cur && cur.room) cur.room.sendReliable(op, cur.enc(data)); } catch (e) { console.warn('online send', e.code || e); } }
  // Out of the queue or out of the room, whichever it is, and only then off the line. A seat left behind would block the next search.
  async function leave() {
    const c = cur; if (!c) return; cur = null; c.gone = true; c.stop.abort(); if (!c.socket) return;
    try {
      if (c.ticket && !c.room) { const t = await c.socket.settleMatchTicket(c.ticket); if (!DONE.includes(t.status)) c.room = await c.socket.connectMatchedRoom(t); }
      if (c.room) try { await c.room.leave(); } catch { await c.room.leave(); }
    } catch (e) { console.warn('online leave', e.code || e); }
    c.socket.close();
  }
  async function nameOf(id) { try { const r = await Builda.getRoleInfo([id], { timeoutMs: 4000 }), p = r.ok && r.data[id]; return (p && p.userName) || ''; } catch { return ''; } }
  root.Online = {
    // Only the Builda app can say who a player is, so there is nothing to connect to anywhere else.
    can: () => mock || (!!root.Builda && Builda.runtime.environment() !== 'local_mock'),
    open, leave, nameOf, act: steps => send(ACT, { do: steps }), giveUp: () => send(GIVE_UP, {}), sync: () => send(SYNC, {})
  };
})(this);
