// Online battles: this runs on Builda's server and decides everything. Players only send what they want to do.
// The rules are the game's own engine.js, copied to engine.ts by ../build.sh.
import { Client, LogicTarget, Room, decodeJson, defineRoom, isRetryableLogicError, logicOf, type JsonValue, type LogicCallResult, type RoomContext } from "@cysj/room";
import E from "./engine.ts";

const HELLO = "1", ACT = "2", GIVE_UP = "3", SYNC = "4";
const START = "101", PLAY = "102", FULL = "103", PEER = "104", PAID = "105";
const TURN_MS = 75_000; // the player sees 60 s; the rest covers animations and the network
const HELLO_MS = 20_000, FRIEND_MS = 600_000, CLOSE_MS = 30_000, MISSED = 2;

type Player = { team: string[] | null; face: string; on: boolean; missed: number };
type Pay = { id: string; win: boolean; tries: number; wait: number; busy: boolean };
type State = { phase: string; order: string[]; players: Record<string, Player>; game: JsonValue; n: number; clock: number; pays: Pay[] };

class Duel extends Room<State> {
  constructor() {
    super();
    this.onMessage(HELLO, (c, raw) => this.hello(c.userId, read(raw)));
    this.onMessage(ACT, (c, raw) => this.act(c.userId, read(raw)));
    this.onMessage(GIVE_UP, c => this.finish(1 - this.seat(c.userId), "gone"));
    this.onMessage(SYNC, c => this.full(c.userId));
  }

  // `state` is never broadcast: it holds both hands. Players get view() instead.
  onCreate(context: RoomContext): void {
    this.context = context;
    this.state = { phase: "wait", order: [], players: {}, game: null, n: 0, clock: FRIEND_MS, pays: [] };
  }
  onJoin(c: Client): void {
    const s = this.state, id = c.userId;
    if (s.players[id]) return this.back(id);
    if (s.order.length > 1 || s.phase !== "wait") return;
    s.order.push(id); s.players[id] = { team: null, face: "", on: true, missed: 0 };
    if (s.order.length === 2) s.clock = HELLO_MS;
  }
  onDisconnect(c: Client): void { this.seen(c.userId, false); }
  onReconnect(c: Client): void { this.back(c.userId); }
  onLeave(c: Client): void {
    const s = this.state, i = this.seat(c.userId); if (i < 0) return;
    if (s.phase === "play") this.finish(1 - i, "gone");
    else if (s.phase === "wait") { s.order.splice(i, 1); delete s.players[c.userId]; s.clock = FRIEND_MS; }
    // The last chance to pay someone who is on the way out.
    for (const p of [...s.pays]) if (p.id === c.userId && !p.busy) this.pay(p);
  }

  onTick(ms: number): void {
    const s = this.state;
    for (const p of [...s.pays]) if (!p.busy && (p.wait -= ms) <= 0) this.pay(p);
    if ((s.clock -= ms) > 0) return;
    if (s.phase !== "play") { s.clock = CLOSE_MS; return this.disconnect("game_completed"); }
    const g = s.game as any, late = g.cur, p = s.players[s.order[late]];
    if (++p.missed >= MISSED) return this.finish(1 - late, "away");
    this.push(E.endTurn(g)); s.clock = TURN_MS;
  }

  private seat(id: string): number { return this.state.order.indexOf(id); }
  private seen(id: string, on: boolean): void {
    const p = this.state.players[id]; if (!p) return; p.on = on;
    for (const o of this.state.order) if (o !== id) this.sendToUserJson(o, PEER, { on });
  }
  private back(id: string): void { this.seen(id, true); this.full(id); }

  private hello(id: string, m: any): void {
    const s = this.state, p = s.players[id], team = m && m.team; if (!p || p.team || s.phase !== "wait") return;
    if (!Array.isArray(team) || team.length !== 8 || new Set(team).size !== 8 || !team.every(k => E.CARDS.includes(k))) return;
    p.team = team.slice(); p.face = team.includes(m.face) ? m.face : team[0];
    if (s.order.length < 2 || !s.order.every(o => s.players[o].team)) return;
    // Everyone fights at level 1 here, so a newcomer has the same chance.
    const maps = Object.keys(E.MAPS);
    s.game = E.create({ map: maps[this.randomInt(0, maps.length)], rnd: () => this.random(), players: s.order.map((o, i) => ({ name: i ? "Orange" : "Blue", face: s.players[o].face, team: s.players[o].team })) });
    s.phase = "play"; s.clock = TURN_MS + 6_000; // the opening scene
    for (const o of s.order) this.sendToUserJson(o, START, this.view(o));
    this.log("info", `start map=${(s.game as any).map}`);
  }

  // One tap can be a walk and a hit, so a request holds up to two steps.
  private act(id: string, m: any): void {
    const s = this.state, g = s.game as any, i = this.seat(id); if (s.phase !== "play") return;
    const steps = m && Array.isArray(m.do) ? m.do.slice(0, 2) : [];
    if (i !== g.cur || !steps.length) return this.full(id);
    let evs: any[] = [], ended = false;
    for (const a of steps) {
      if (!a || g.over || ended) break;
      const n = (v: any) => (Number.isInteger(v) ? v : -1);
      const e = a.t === "move" ? E.move(g, n(a.id), n(a.to)) : a.t === "hit" ? E.attack(g, n(a.id), n(a.to), a.plain === true) : a.t === "summon" ? E.summon(g, n(a.h), n(a.to)) : a.t === "end" ? E.endTurn(g) : null;
      if (!e) break;
      evs = evs.concat(e); ended = a.t === "end";
    }
    if (!evs.length) return this.full(id);
    s.players[id].missed = 0; if (ended) s.clock = TURN_MS;
    this.push(evs); if (g.over) this.settle();
  }

  private push(evs: any[]): void {
    this.state.n++;
    for (const o of this.state.order) this.sendToUserJson(o, PLAY, { ...this.view(o), evs });
    if ((this.state.game as any).over) this.settle();
  }
  private full(id: string): void { if (this.state.game && this.seat(id) >= 0) this.sendToUserJson(id, FULL, this.view(id)); }

  // What one player may know: the other hand and draw pile stay hidden, only their size shows. Your own pile comes sorted, so its order stays a secret.
  private view(id: string): any {
    const g = this.state.game as any, me = this.seat(id);
    return { n: this.state.n, me, ids: this.state.order, s: { ...g, P: g.P.map((p: any, i: number) => ({ ...p, hand: i === me ? p.hand : p.hand.map(() => ""), deck: i === me ? p.deck.slice().sort() : p.deck.map(() => "") })) } };
  }

  private finish(win: number, why: string): void {
    const g = this.state.game as any; if (this.state.phase !== "play" || g.over || win > 1) return;
    g.over = { win, why }; this.push([]);
  }
  private settle(): void {
    const s = this.state, g = s.game as any; if (s.phase !== "play") return;
    s.phase = "over"; s.clock = CLOSE_MS;
    for (const id of s.order) { const p = { id, win: g.over.win === this.seat(id), tries: 0, wait: 0, busy: false }; s.pays.push(p); this.pay(p); }
    this.log("info", `over win=${g.over.win} why=${g.over.why} turn=${g.turn}`);
  }
  // The save service decides the amount and pays each match once, however often this asks.
  private pay(p: Pay): void {
    p.tries++; const r = logicOf(this).call(LogicTarget.player(p.id), "duel_done", { match: this.context.matchId || this.context.roomId, win: p.win }, { idempotencyKey: `pay:${p.id}` });
    p.busy = r.ok; if (!r.ok) this.again(p, isRetryableLogicError(r.error), r.error.code);
  }
  private again(p: Pay, can: boolean, code: string): void {
    p.busy = false; p.wait = 1000 * 2 ** p.tries; if (can && p.tries < 4) return;
    this.state.pays = this.state.pays.filter(x => x !== p); this.log("warn", `unpaid code=${code}`); this.sendToUserJson(p.id, PAID, { gain: 0 });
  }
  onLogicResult(result: LogicCallResult): void {
    const p = this.state.pays.find(x => `pay:${x.id}` === result.callId); if (!p) return;
    const r = result.json<{ gain: number }>(); if (!r.ok) return this.again(p, isRetryableLogicError(r.error), r.error.code);
    this.state.pays = this.state.pays.filter(x => x !== p); this.sendToUserJson(p.id, PAID, { gain: r.value.gain });
  }
  onActivated(): void { for (const p of this.state.pays) { p.busy = false; p.wait = 0; } }
}

function read(raw: Uint8Array): any { try { return raw.length < 2048 ? decodeJson<any>(raw) : null; } catch { return null; } }

export default defineRoom(Duel);
