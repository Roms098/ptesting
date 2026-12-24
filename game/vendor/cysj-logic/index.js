// Builda Logic client SDK (H5 / Node). Protocol `builda-logic.2`: JSON text frames
// `{type, request_id, payload}` over one WebSocket per (player, game).
//
// Delivery contract (v2): player events are numbered per session (`seq`) and kept by the
// platform until this client acknowledges them. The SDK acknowledges cumulatively, resumes
// with {sessionId, streamEpoch, lastAck} on any reconnect and drops duplicates, so the app
// sees every event exactly once and in order. When continuity cannot be restored the
// platform says so explicitly (`session_reset` / `topic_reset`); the SDK surfaces that as a
// `reset` / `topicReset` event and the app re-reads state (a read command or `view()`).
export const SDK_NAME = "@cysj/logic";
export const SDK_VERSION = "0.3.8";
export const SUBPROTOCOL = "builda-logic.2";
/** The shared client error table (code -> retryable). */
export const ERROR_TABLE = Object.freeze({
    rejected: { retryable: false },
    failed: { retryable: false },
    busy: { retryable: true },
    unavailable: { retryable: true },
    fenced: { retryable: true },
    timeout: { retryable: true },
    expired: { retryable: false },
    unknown_command: { retryable: false },
    forbidden_caller: { retryable: false },
    invalid_request: { retryable: false },
    capacity_exceeded: { retryable: false },
    // Payment delivery outcomes mirror Room doOrder.
    order_rejected: { retryable: true },
    order_already_delivered: { retryable: false },
    order_manual_review: { retryable: false },
    stale_sequence: { retryable: false },
    // The server sent a frame that breaks the builda-logic.2 contract (e.g. subscribe answered without `subscribed{mode}`).
    protocol_error: { retryable: false },
    // A call resent with the same seq was already processed, but the platform no longer keeps its result (for
    // example after a long reconnect): the call took effect once; re-read state instead of calling again.
    result_unavailable: { retryable: false },
    auth_expired: { retryable: false, connection: true },
    auth_invalid: { retryable: false, connection: true },
    session_resume_failed: { retryable: false, connection: true },
    session_replaced: { retryable: false, connection: true },
    version_unsupported: { retryable: false, connection: true },
    protocol_unsupported: { retryable: false, connection: true },
    logic_not_enabled: { retryable: false, connection: true },
    rate_limited: { retryable: true },
    game_blocked: { retryable: true },
    server_busy: { retryable: true, connection: true },
    server_draining: { retryable: true, connection: true },
    closed: { retryable: false, connection: true },
});
/** Call errors the SDK retries by itself, with the same seq, inside the call's original deadline. */
const AUTO_RETRY = new Set(["unavailable", "busy", "fenced", "server_draining"]);
/** Connection errors that end the client: reconnecting cannot fix them. */
const TERMINAL = new Set(["auth_invalid", "version_unsupported", "protocol_unsupported", "protocol_error", "logic_not_enabled", "session_replaced", "closed"]);
/** WebSocket close codes used by the platform. */
const CLOSE_AUTH_FAILED = 4001;
const CLOSE_VERSION_UNSUPPORTED = 4002;
const CLOSE_REPLACED = 4005;
const CLOSE_SERVER_BUSY = 4011;
const CLOSE_PROTOCOL_ERROR = 1002;
/** The platform closed because a frame from this client broke the wire contract: resending cannot help. */
const CLOSE_PROTOCOL_VIOLATION = 4004;
/** Default payload limit of one call until auth_ok announces `limits.maxPayload`. */
const DEFAULT_MAX_PAYLOAD_BYTES = 65536;
/** The platform drops a connection whose single frame is larger than this: nothing larger is ever written. */
const MAX_FRAME_BYTES = 80 * 1024;
/** Room kept in the frame budget for fields added when the frame is written (timeoutMs, ack). */
const FRAME_HEADROOM_BYTES = 256;
export class LogicCallError extends Error {
    constructor(code, message, authorCode, retryable, hint, doc, detail, retryAfterMs) {
        super(message || (authorCode ? `${code}: ${authorCode}` : detail ? `${code}: ${detail}` : code));
        this.name = "LogicCallError";
        this.code = code;
        this.authorCode = authorCode;
        this.retryable = retryable ?? ERROR_TABLE[code]?.retryable ?? false;
        this.hint = hint;
        this.doc = doc;
        this.detail = detail;
        this.retryAfterMs = retryAfterMs;
    }
}
/** The request never reached the platform, so calling again is safe. */
function notSent(p) {
    return new LogicCallError("busy", `${p.frame.type} was not sent before its deadline`, undefined, true, undefined, undefined, "not_sent");
}
function errorFrom(e, fallback = "failed") {
    const after = Number(e?.retryAfterMs);
    return new LogicCallError(e?.code ?? fallback, e?.message, e?.authorCode, e?.retryable, e?.hint, e?.doc, e?.detail, after > 0 ? after : undefined);
}
const DEFAULT_TIMEOUT_MS = 10000;
const MAX_SERVER_TIMEOUT_MS = 15000;
/**
 * A request is first written only while at least this much of its deadline is left (at most a quarter of a short
 * deadline). Written later, the platform would still run it while the client gives up with an unknown outcome.
 */
const FIRST_SEND_MIN_MS = 1000;
const RECONNECT_BASE_MS = 250;
const RECONNECT_CAP_MS = 10000;
const RETRY_BASE_MS = 50;
const RETRY_CAP_MS = 1000;
const DEFAULT_ACK_INTERVAL_MS = 100;
const DEFAULT_ACK_EVERY = 32;
/** A hole that the in-band resume did not repair within this time forces a reconnect + resume. */
const HOLE_REPAIR_MS = 5000;
const TOPIC_FETCH_MS = 5000;
const TOPIC_FETCH_TRIES = 3;
/** After auth_ok{resumed:false} the platform sends session_reset{reason}; reset anyway if it does not. */
const RESET_ANNOUNCE_MS = 2000;
const BACKLOG_MAX = 1024;
/** Calls waiting for an answer (including those queued while reconnecting) are bounded; more are rejected with `busy`. */
const MAX_PENDING_CALLS = 1024;
/** Views waiting for an answer are bounded too; more are rejected with `busy`. */
const MAX_PENDING_VIEWS = 256;
const BACKLOG_EVENTS = new Set(["event", "reset", "topicReset"]);
/** Answers to subscribe that mean "not yet": the SDK retries with backoff (spec §8.1 rule 3). */
const SUBSCRIBE_RETRY = new Set(["unavailable", "busy", "timeout", "server_draining", "rate_limited"]);
const SUBSCRIBE_RETRY_BASE_MS = 250;
const SUBSCRIBE_RETRY_CAP_MS = 10000;
/** An unsubscribe answered "not now" is retried this many times at most (the subscription also ends with its connection). */
const UNSUBSCRIBE_TRIES = 5;
/**
 * Control frames (subscribe, unsubscribe, topic_fetch, resume, reauth) are paced per connection below the
 * platform limit (10/s, burst 40), so a reconnect with many topics is never refused for its own renewals.
 */
const CONTROL_RATE_PER_SEC = 8;
const CONTROL_BURST = 32;
const CONTROL_QUEUE_MAX = 256;
/** Answers to topic_fetch that mean "not now": asked again after the hint without spending a try (bounded). */
const FETCH_RETRY_LATER = new Set(["rate_limited", "busy", "unavailable"]);
const FETCH_DEFERRALS_MAX = 20;
/** A connection has to stay up this long before the reconnect backoff starts again from its base. */
const STABLE_CONNECTION_MS = 10000;
/**
 * A link checked after a suspected device sleep, a network change or the page becoming visible must answer
 * a ping within this time (bounded by the heartbeat), or it is dropped and resumed at once.
 */
const PROBE_MS = 3000;
/** Upper bound accepted for the platform's advertised maxInFlight. */
const MAX_IN_FLIGHT_LIMIT = 1024;
/** Internal audience topics (`notify-online`): the platform registers them; clients never subscribe. */
const AUDIENCE_PREFIX = "aud:";
/**
 * The platform keeps the results of the last 64 Player Actor call seqs per session; a seq further behind the
 * newest one it saw is refused with `stale_sequence`. A Player call is written only while it is within this
 * many seqs of the oldest unanswered one, so a retry is never pushed out of the window by newer calls.
 */
const PLAYER_SEQ_WINDOW = 64;
/** Platform limits on names in a frame (UTF-8 bytes): entity id, order id and topic. */
const MAX_NAME_BYTES = 128;
/** In-band ticket renewal: backoff when a renewal cannot extend the ticket (base, cap, tries per episode). */
const REAUTH_BASE_MS = 1000;
const REAUTH_CAP_MS = 30000;
const REAUTH_TRIES = 8;
/**
 * A renewal backoff never sleeps through the ticket's expiry: each wait is at most a quarter of the remaining
 * lifetime, and one attempt is made this long before it (the runtime hands out a new token only shortly before
 * the old one expires), so a renewable ticket is renewed in-band instead of the connection being closed.
 */
const REAUTH_LAST_TRY_MS = 10000;
/** Shortest wait between two renewal attempts, also right before the expiry (never a tight loop). */
const REAUTH_MIN_MS = 500;
/** A resume refused as auth_expired again after a fresh token: asked again with this backoff (base, cap, jittered). */
const AUTH_RETRY_BASE_MS = 1000;
const AUTH_RETRY_CAP_MS = 30000;
/**
 * The Builda host runtime that has `name`: `window.Builda` (what the runtime defines), else a lowercase
 * `builda` (older embeddings and tests). Null when neither has it.
 */
function runtimeWith(name) {
    const g = globalThis;
    for (const rt of [g.Builda, g.builda]) {
        if (rt && rt[name] !== undefined && rt[name] !== null)
            return rt;
    }
    return null;
}
/** invalid_request unless `v` is a non-empty string of at most `maxBytes` UTF-8 bytes (what the platform accepts). */
function nameError(what, v, maxBytes = Infinity) {
    if (typeof v !== "string" || v === "")
        return new LogicCallError("invalid_request", `${what} must be a non-empty string`);
    if (maxBytes !== Infinity) {
        const n = utf8Bytes(v);
        if (n > maxBytes)
            return new LogicCallError("invalid_request", `${what} is ${n} bytes; the limit is ${maxBytes}`);
    }
    return null;
}
function isLoopbackEndpoint(url) {
    return /^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(\/|$)/i.test(url);
}
function localLogicNotRunningError() {
    return new LogicCallError("invalid_request", "Local Logic server is not running: standalone `builda dev` does not start Logic.", undefined, false, "Stop `builda dev` and run `builda logic dev` instead of `builda dev`.", "md_agent_logic.md#local-run");
}
function resolveEndpoint(opts, tok = "") {
    const fromRuntime = runtimeWith("logicEndpoint")?.logicEndpoint;
    const endpoint = opts.endpoint ?? fromRuntime;
    const env = runtimeWith("runtime")?.runtime?.environment?.();
    const isLocalMock = env === "local_mock" || tok.startsWith("mock_token_");
    if (!endpoint || typeof endpoint !== "string") {
        if (isLocalMock) {
            throw localLogicNotRunningError();
        }
        throw new LogicCallError("invalid_request", "no Logic endpoint: pass { endpoint: globalThis.Builda?.logicEndpoint ?? LOGIC_ENDPOINT } to connect, with LOGIC_ENDPOINT " +
            "from the logic-endpoint.js the Builda toolchain generates for your game");
    }
    if (tok.startsWith("mock_token_") && !isLoopbackEndpoint(endpoint) && !opts.WebSocketImpl) {
        throw localLogicNotRunningError();
    }
    return endpoint;
}
let monoLast = 0;
let monoOffset = 0;
/**
 * Milliseconds on a clock that never runs backward: `performance.now()` where available, otherwise
 * `Date.now()` with backward steps (NTP corrections, a player changing the device time) absorbed. Every
 * interval and deadline in the client uses it; only the platform-issued ticket expiry is wall time.
 */
function monoNow() {
    const perf = globalThis.performance;
    const raw = perf && typeof perf.now === "function" ? Number(perf.now()) + Number(perf.timeOrigin || 0) : Date.now();
    let t = raw + monoOffset;
    if (!(t >= monoLast)) {
        monoOffset += monoLast - t;
        t = monoLast;
    }
    monoLast = t;
    return t;
}
let utf8Encoder = null;
/** UTF-8 length of a string (what the platform measures). */
function utf8Bytes(text) {
    const TE = globalThis.TextEncoder;
    if (typeof TE === "function") {
        if (!utf8Encoder)
            utf8Encoder = new TE();
        return utf8Encoder.encode(text).length;
    }
    let n = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x80)
            n += 1;
        else if (c < 0x800)
            n += 2;
        else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
            n += 4;
            i += 1;
        }
        else
            n += 3;
    }
    return n;
}
/** JSON text of a value, or null when it cannot be serialized (cycles, BigInt). */
function jsonOf(v) {
    try {
        const text = JSON.stringify(v);
        return text === undefined ? "null" : text;
    }
    catch {
        return null;
    }
}
/** Auth timeouts of first-connect attempts cut short by the overall `connectTimeoutMs` deadline. */
const CUT_SHORT = new WeakSet();
/**
 * The token of a runtime token: a string as is, or `data.token` of the `Builda.requestToken()` result. "" when
 * there is none (also for a failed `{ ok: false }` result). Anything else is a programming error and rejected
 * with invalid_request, never turned into a token such as "[object Object]".
 */
function tokenOf(v) {
    if (typeof v === "string")
        return v;
    if (v === null || v === undefined)
        return "";
    if (typeof v !== "object")
        throw new LogicCallError("invalid_request", `the runtime token must be a string or the Builda.requestToken() result, not a ${typeof v}`);
    const o = v;
    if (o.ok === false)
        return "";
    const t = o.data?.token ?? o.token;
    if (t === undefined || t === null)
        return "";
    if (typeof t !== "string")
        throw new LogicCallError("invalid_request", "the runtime token must be a string");
    return t;
}
/** A failed `Builda.requestToken()` result (`{ ok: false, error }`). */
function failedToken(v) {
    return v !== null && typeof v === "object" && v.ok === false;
}
export class BuildaLogic {
    constructor(endpoint, token, opts) {
        this.ws = null;
        this.ticket = "";
        this.ticketExp = 0;
        /** The token that minted the current ticket: a reauth with it cannot extend the ticket, so it is never sent. */
        this.ticketToken = "";
        /** In-band renewal state: the outstanding reauth (request_id, token, expiry before it), its timer and backoff. */
        this.reauthId = "";
        this.reauthToken = "";
        this.reauthPrevExp = 0;
        this.reauthTimer = null;
        this.reauthStreak = 0;
        this.reauthNotBefore = 0;
        /** Monotonic time the pending renewal timer fires (0 when none). */
        this.reauthDueAt = 0;
        /** Socket whose renewal is fetching a token: a renewal belongs to its socket, a new socket starts its own. */
        this.reauthRunningWs = null;
        /**
         * Ticket expiry on the monotonic clock, from auth_refresh `beforeMs` (immune to a wrong device clock), valid
         * while `expiryFor` equals `ticketExp`; otherwise the platform-issued `ticketExp` (wall time) is used.
         */
        this.expiryAt = 0;
        this.expiryFor = -1;
        /** Consecutive resumes refused as auth_expired after a fresh token (backoff exponent). */
        this.authRetries = 0;
        /** Creation counter of requests (see Pending.order). */
        this.orderCounter = 0;
        this.sessionId = "";
        this.streamEpoch = "";
        this.seq = 0;
        /** Last player event seq delivered to the app (what we acknowledge and resume from). */
        this.delivered = 0;
        this.ackSent = 0;
        this.ackTimer = null;
        this.ackIntervalMs = DEFAULT_ACK_INTERVAL_MS;
        this.ackEvery = DEFAULT_ACK_EVERY;
        this.holeTimer = null;
        this.resetTimer = null;
        this.heartbeatMs = 15000;
        this.lastInbound = 0;
        this.liveTimer = null;
        this.reqCounter = 0;
        this.pending = new Map();
        this.listeners = new Map();
        this.closedByApp = false;
        this.reconnecting = false;
        this.forceToken = false;
        /** Protocol violations seen since the last valid reply: the first one reconnects, the next one is surfaced. */
        this.protocolStrikes = 0;
        /** retryAfterMs from the error{server_busy} frame the platform sends just before closing with 4011. */
        this.busyAfterMs = 0;
        /** Ends the jitter part of a backoff wait early (network back, page visible); never a server floor. */
        this.wake = null;
        /** Ends a backoff wait at once (close, abort). */
        this.wakeHard = null;
        /** The socket whose auth_ok was handled: nothing but `auth` is ever written to any other socket. */
        this.authedWs = null;
        /** A reconnect was requested while one was already running (e.g. goaway in the same tick as auth_ok). */
        this.reconnectAgain = false;
        this.reconnectAgainFloorMs = 0;
        /** Control-frame pacing for the current socket (token bucket + ordered, keyed queue). */
        this.ctlTokens = CONTROL_BURST;
        this.ctlRefillAt = 0;
        this.ctlQueue = new Map();
        this.ctlTimer = null;
        /** Topics with a renewal (re-subscribe) outstanding: at most one per topic. */
        this.renewing = new Map();
        /** Reconnect backoff exponent; only reset after a connection stayed up STABLE_CONNECTION_MS. */
        this.reconnectStreak = 0;
        this.authedAt = 0;
        /** A backlog flush is scheduled: listener events handled before it queue behind the backlog (order). */
        this.flushScheduled = false;
        /** Payload limit of one call, from auth_ok `limits.maxPayload`. */
        this.maxPayload = DEFAULT_MAX_PAYLOAD_BYTES;
        /** subscribe() calls in progress per topic: a second call for the same topic shares the first one. */
        this.subscribing = new Map();
        /** Bumped by unsubscribe(): a subscribe started before it can no longer change the topic's state. */
        this.subGen = new Map();
        /** Frames received on the current socket; a probe counts as answered when this moves. */
        this.inboundCount = 0;
        this.probeTimer = null;
        /** Wall time of the last liveness tick: a jump far past the tick interval means the device probably slept. */
        this.liveWallAt = 0;
        /**
         * Capabilities the platform advertised in auth_ok. Rule: a new client frame type is only ever sent when the
         * platform advertises a matching capability; an older platform closes unknown frames with 4004 (terminal).
         */
        this.serverCapabilities = new Set();
        this.maxInFlight = 8;
        this.queued = [];
        /** Events that arrived before the app attached a listener (e.g. resume replays). */
        this.backlog = [];
        /** Topics the app subscribed to: subscriptions belong to a connection, so they are renewed after every reconnect. */
        this.topics = new Map();
        /** Topics the app asked for (including subscribes still waiting for the platform). */
        this.wanted = new Set();
        /** Pending backoff sleeps, released on close. */
        this.sleeps = new Set();
        this.onWake = () => {
            this.wake?.();
            this.probe(); // the network changed under a live socket: check the link now
        };
        this.onVisibility = () => {
            if (globalThis.document?.visibilityState !== "visible")
                return;
            this.wake?.();
            this.probe(); // back in the foreground (possibly after a device sleep): check the link now
        };
        this.endpoint = endpoint;
        this.token = token;
        this.opts = opts;
        this.random = opts.random ?? Math.random;
    }
    /**
     * Connect with a runtime token: the result of `Builda.requestToken()` or its `data.token` string (kept in
     * memory only). A token that is neither rejects with `invalid_request`.
     */
    static async connect(token, opts = {}) {
        const tok = tokenOf(token);
        const client = new BuildaLogic(resolveEndpoint(opts, tok), tok, opts);
        client.watchNetwork(true);
        try {
            await client.firstConnect();
        }
        catch (e) {
            client.watchNetwork(false);
            throw e;
        }
        client.emit("connection", "connected");
        return client;
    }
    /** Call a Command on the player's own Player Actor. `command`: non-empty string, otherwise `invalid_request`. */
    call(command, payload, opts) {
        const bad = nameError("command", command);
        if (bad)
            return Promise.reject(bad);
        return this.send("call", { command, payload: payload ?? null }, opts?.timeoutMs);
    }
    /**
     * Call a Command on an Entity Actor (only if its manifest allows clients). `busy` = retry. Calls to the same
     * Entity are written one at a time, in call order (a later call waits until the earlier one is answered).
     * `type` / `id` must be non-empty strings (`id` at most 128 UTF-8 bytes), otherwise `invalid_request`.
     */
    callEntity(type, id, command, payload, opts) {
        const bad = nameError("entity type", type) ?? nameError("entity id", id, MAX_NAME_BYTES) ?? nameError("command", command);
        if (bad)
            return Promise.reject(bad);
        return this.send("call", { target: { type, id }, command, payload: payload ?? null }, opts?.timeoutMs);
    }
    /** Deliver a paid order to the player's Player Actor. Safe to repeat. `orderId`: non-empty string, at most 128 UTF-8 bytes. */
    async deliver(orderId, opts) {
        const bad = nameError("orderId", orderId, MAX_NAME_BYTES);
        if (bad)
            throw bad;
        await this.send("deliver", { orderId }, opts?.timeoutMs);
    }
    /**
     * Read another actor's Public view (seconds stale). `null` when it has none. A refused or failed read
     * (`rate_limited`, `busy`, `unavailable`, `game_blocked`, ...) rejects with a LogicCallError instead.
     */
    async view(type, id) {
        const bad = nameError("actor type", type) ?? nameError("actor id", id, MAX_NAME_BYTES);
        if (bad)
            throw bad;
        try {
            const r = await this.request("view", { type, id }, "view");
            if (!r || r.found === false || r.value === undefined || r.value === null)
                return null;
            return { value: r.value, version: Number(r.version ?? 0), ageMs: Number(r.ageMs ?? 0) };
        }
        catch (e) {
            if (e instanceof LogicCallError && e.code === "not_found")
                return null;
            throw e;
        }
    }
    /**
     * Subscribe to a topic. Kept across reconnects (the SDK subscribes again and replays what it missed).
     * While the platform answers `unavailable`/`busy` the SDK retries with backoff and emits `topicPending`.
     */
    async subscribe(topic) {
        const bad = nameError("topic", topic, MAX_NAME_BYTES);
        if (bad)
            throw bad;
        if (topic.startsWith(AUDIENCE_PREFIX)) {
            throw new LogicCallError("invalid_request", "audience topics are delivered automatically; do not subscribe");
        }
        // Already subscribed and confirmed on this connection: nothing to do. A second `subscribed` answer must
        // never move the position past events that are still to be delivered.
        const st = this.topics.get(topic);
        if (st && this.wanted.has(topic) && !st.awaiting && st.sock && st.sock === this.ws && this.canSend())
            return;
        let run = this.subscribing.get(topic);
        if (!run) {
            const started = this.subscribeOnce(topic, this.subGen.get(topic) ?? 0);
            run = started;
            this.subscribing.set(topic, started);
            const forget = () => {
                if (this.subscribing.get(topic) === started)
                    this.subscribing.delete(topic);
            };
            started.then(forget, forget);
        }
        return run;
    }
    async subscribeOnce(topic, gen) {
        // `gen` ties this run to one subscribe(): after unsubscribe() it can no longer touch the topic's state,
        // so a later subscribe() for the same topic always wins.
        const current = () => (this.subGen.get(topic) ?? 0) === gen;
        const live = () => current() && this.wanted.has(topic);
        this.wanted.add(topic);
        // The position is applied inside the `subscribed` frame handler (not after this await), so a
        // topic_event dispatched in the same tick as `subscribed` is never dropped. A topic that already has
        // state (a redundant subscribe while a renewal is outstanding) takes the answer as a renewal: the
        // position never skips undelivered events.
        try {
            await this.subscribeRetrying(topic, (r) => {
                if (live())
                    this.applySubscribed(topic, r, this.topics.has(topic));
            }, live);
        }
        catch (e) {
            // A subscription that was never established is not wanted any more (no stray renewal later).
            if (current() && !this.topics.has(topic))
                this.wanted.delete(topic);
            throw e;
        }
        if (!live())
            throw new LogicCallError("invalid_request", "unsubscribed before the subscription was confirmed");
    }
    /**
     * Stop receiving a topic. Local delivery stops at once; the platform is told with bounded retries. A
     * subscription belongs to its connection, so when that connection is gone there is nothing left to undo.
     */
    async unsubscribe(topic) {
        const bad = nameError("topic", topic, MAX_NAME_BYTES);
        if (bad)
            throw bad;
        if (topic.startsWith(AUDIENCE_PREFIX)) {
            throw new LogicCallError("invalid_request", "audience topics are delivered automatically; they cannot be unsubscribed");
        }
        this.wanted.delete(topic);
        // Any subscribe() still running for this topic is superseded: its cleanup must not touch a later one.
        this.subGen.set(topic, (this.subGen.get(topic) ?? 0) + 1);
        this.subscribing.delete(topic);
        const st = this.topics.get(topic);
        if (st)
            clearTimeout(st.fetchTimer);
        this.topics.delete(topic);
        // A subscribe (or renewal) not written on the current socket never reaches the platform: drop it now,
        // so it cannot establish a subscription nobody wants after the next reconnect. One already written is
        // undone when its answer arrives (see onFrame).
        for (const [id, p] of this.pending) {
            if (p.kind !== "control" || p.frame.type !== "subscribe" || p.frame.payload?.topic !== topic)
                continue;
            if (p.sent && this.canSend())
                continue;
            this.pending.delete(id);
            clearTimeout(p.timer);
            clearTimeout(p.retryTimer);
            this.ctlQueue.delete(`r:${id}`);
            p.reject(new LogicCallError("invalid_request", "unsubscribed before the subscription was confirmed"));
        }
        // Only a subscription confirmed on this socket exists on the platform; with the socket gone it ended.
        if (!this.canSend() || !st || !st.sock || st.sock !== this.ws)
            return;
        await this.unsubscribeOnServer(topic);
    }
    /** Tells the platform to drop a subscription of the current socket, with bounded retries for "not now". */
    async unsubscribeOnServer(topic) {
        const sock = this.ws;
        for (let attempt = 1;; attempt++) {
            try {
                await this.request("unsubscribe", { topic }, "control");
                return;
            }
            catch (e) {
                const err = e instanceof LogicCallError ? e : new LogicCallError("unavailable");
                if (this.closedByApp || this.ws !== sock || this.wanted.has(topic))
                    return;
                if (!SUBSCRIBE_RETRY.has(err.code) || attempt >= UNSUBSCRIBE_TRIES)
                    throw err;
                const cap = Math.min(SUBSCRIBE_RETRY_CAP_MS, SUBSCRIBE_RETRY_BASE_MS * 2 ** Math.min(attempt - 1, 10));
                await this.sleep(Math.max(err.retryAfterMs ?? 0, Math.floor(this.random() * cap)));
                if (this.closedByApp || this.ws !== sock || this.wanted.has(topic))
                    return;
            }
        }
    }
    on(ev, fn) {
        let set = this.listeners.get(ev);
        if (!set) {
            set = new Set();
            this.listeners.set(ev, set);
        }
        set.add(fn);
        if (BACKLOG_EVENTS.has(ev) && !this.flushScheduled && this.backlog.some(([e]) => e === ev)) {
            // Delivered after the current frame handler; frames handled before the flush queue behind the
            // backlog (emit checks flushScheduled), so listeners see everything in order.
            this.flushScheduled = true;
            queueMicrotask(() => this.flushBacklog());
        }
        return () => set.delete(fn);
    }
    /**
     * Hands held events to the listeners attached since, in their original order across event types: a
     * local reset that preceded kept events is delivered first whichever listener was attached first (in
     * the same tick). Entries whose type still has no listener stay held.
     */
    flushBacklog() {
        this.flushScheduled = false;
        const held = this.backlog;
        this.backlog = [];
        for (const entry of held) {
            if (!this.flushScheduled && this.hasListener(entry[0]))
                this.dispatch(entry[0], entry[1]);
            else
                this.backlog.push(entry);
        }
    }
    close() {
        if (this.closedByApp && !this.ws)
            return;
        this.flushAck();
        this.shutdown(new LogicCallError("closed"), 1000);
    }
    // ------------------------------------------------------------------------
    shutdown(err, code) {
        const wasClosed = this.closedByApp;
        this.closedByApp = true;
        this.watchNetwork(false);
        for (const t of [this.ackTimer, this.holeTimer, this.resetTimer, this.probeTimer, this.reauthTimer])
            clearTimeout(t);
        clearInterval(this.liveTimer);
        this.ackTimer = this.holeTimer = this.resetTimer = this.liveTimer = this.probeTimer = this.reauthTimer = null;
        this.reauthId = "";
        for (const st of this.topics.values())
            clearTimeout(st.fetchTimer);
        this.clearControlQueue();
        for (const release of this.sleeps)
            release();
        this.sleeps.clear();
        const old = this.ws;
        this.ws = null;
        this.authedWs = null;
        try {
            if (old && code !== undefined)
                old.close(code);
        }
        catch {
            /* ignore */
        }
        this.wakeHard?.();
        this.failAll(err);
        if (!wasClosed)
            this.emit("connection", "closed");
    }
    watchNetwork(on) {
        const g = globalThis;
        if (typeof g.addEventListener === "function") {
            if (on)
                g.addEventListener("online", this.onWake);
            else
                g.removeEventListener("online", this.onWake);
        }
        const doc = g.document;
        if (doc && typeof doc.addEventListener === "function") {
            if (on)
                doc.addEventListener("visibilitychange", this.onVisibility);
            else
                doc.removeEventListener("visibilitychange", this.onVisibility);
        }
    }
    hasListener(ev) {
        return (this.listeners.get(ev)?.size ?? 0) > 0;
    }
    /**
     * Makes room for one more `event` while no `event` listener is attached. Past BACKLOG_MAX the held events
     * are dropped and one local `reset{reason:"backlog_overflow", scope:"local"}` is surfaced instead: the
     * stream keeps being acknowledged (the platform never resends into a full client), and the app re-reads
     * its state when it starts listening. Apps are expected to attach an `event` listener right after connect.
     */
    makeRoomForEvent() {
        if (this.hasListener("event"))
            return;
        let held = 0;
        for (const [e] of this.backlog)
            if (e === "event")
                held += 1;
        if (held < BACKLOG_MAX)
            return;
        this.backlog = this.backlog.filter(([e]) => e !== "event");
        this.emit("reset", { reason: "backlog_overflow", scope: "local", sessionId: this.sessionId, streamEpoch: this.streamEpoch });
    }
    /** Token bucket for control frames on the current socket (continuous refill). */
    takeControlToken() {
        const now = monoNow();
        if (this.ctlRefillAt === 0)
            this.ctlRefillAt = now;
        this.ctlTokens = Math.min(CONTROL_BURST, this.ctlTokens + (Math.max(0, now - this.ctlRefillAt) * CONTROL_RATE_PER_SEC) / 1000);
        this.ctlRefillAt = now;
        if (this.ctlTokens < 1)
            return false;
        this.ctlTokens -= 1;
        return true;
    }
    /**
     * Writes a control frame now when pacing allows, otherwise queues it in order (a newer frame for the
     * same key replaces the queued one). `live` is checked before a queued frame takes a pacing token, so a
     * frame that is no longer needed (answered, timed out, superseded) never costs one. `first` puts the
     * frame at the head of the queue (resume, reauth: recovery must not wait behind renewals). False when
     * not connected or the bounded queue is full.
     */
    sendControl(key, write, live = () => true, first = false) {
        if (!this.canSend())
            return false;
        if (this.ctlQueue.size === 0 && this.takeControlToken()) {
            write();
            return true;
        }
        if (!first && !this.ctlQueue.has(key) && this.ctlQueue.size >= CONTROL_QUEUE_MAX)
            return false;
        if (first) {
            const rest = [...this.ctlQueue].filter(([k]) => k !== key);
            this.ctlQueue = new Map([[key, { write, live }], ...rest]);
        }
        else
            this.ctlQueue.set(key, { write, live });
        this.scheduleControlDrain();
        return true;
    }
    scheduleControlDrain() {
        if (this.ctlTimer || this.ctlQueue.size === 0)
            return;
        const waitMs = Math.max(1, Math.ceil(((1 - this.ctlTokens) * 1000) / CONTROL_RATE_PER_SEC));
        this.ctlTimer = setTimeout(() => {
            this.ctlTimer = null;
            this.drainControl();
        }, waitMs);
    }
    drainControl() {
        if (!this.canSend())
            return;
        for (const [key, entry] of this.ctlQueue) {
            if (!entry.live()) {
                this.ctlQueue.delete(key);
                continue;
            }
            if (!this.takeControlToken())
                break;
            this.ctlQueue.delete(key);
            entry.write();
        }
        this.scheduleControlDrain();
    }
    /** Queued control frames belong to their socket; what is still needed is re-created after the next auth_ok. */
    clearControlQueue() {
        this.ctlQueue.clear();
        clearTimeout(this.ctlTimer);
        this.ctlTimer = null;
    }
    emit(ev, arg) {
        if (BACKLOG_EVENTS.has(ev) && (!this.hasListener(ev) || this.flushScheduled)) {
            if (ev === "event") {
                // Callers make room first (makeRoomForEvent); a scheduled flush keeps the order.
                this.backlog.push([ev, arg]);
                return;
            }
            // Resets are never dropped: keep the latest one per topic (and one session reset).
            const topic = ev === "topicReset" ? arg?.topic : undefined;
            this.backlog = this.backlog.filter(([e, a]) => e !== ev || (ev === "topicReset" && a?.topic !== topic));
            this.backlog.push([ev, arg]);
            return;
        }
        this.dispatch(ev, arg);
    }
    dispatch(ev, arg) {
        for (const fn of this.listeners.get(ev) ?? []) {
            try {
                fn(arg);
            }
            catch {
                /* listener errors must not break the connection */
            }
        }
    }
    nextRequestId(prefix) {
        this.reqCounter += 1;
        return `${prefix}${this.reqCounter}`;
    }
    /** Frames other than `auth` are written only to a socket whose auth_ok has been handled. */
    canSend() {
        return !!this.ws && this.ws === this.authedWs && this.ws.readyState === 1;
    }
    rawSend(frame) {
        if (!this.canSend())
            return false;
        try {
            this.ws.send(JSON.stringify(frame));
            return true;
        }
        catch {
            return false;
        }
    }
    send(type, body, timeoutMs) {
        if (this.closedByApp)
            return Promise.reject(new LogicCallError("closed"));
        let waiting = 0;
        for (const p of this.pending.values())
            if (p.kind === "call")
                waiting += 1;
        if (waiting >= MAX_PENDING_CALLS) {
            return Promise.reject(new LogicCallError("busy", "too many calls are waiting for an answer"));
        }
        if ("payload" in body) {
            // Checked here, never on the wire: an oversized frame makes the platform drop the connection, and a
            // resend after the reconnect would be dropped again until the deadline.
            const text = jsonOf(body.payload);
            if (text === null)
                return Promise.reject(new LogicCallError("invalid_request", "payload cannot be serialized as JSON"));
            const size = utf8Bytes(text);
            if (size > this.maxPayload) {
                return Promise.reject(new LogicCallError("invalid_request", `payload is ${size} bytes; the limit is ${this.maxPayload}`));
            }
            // Snapshot: exactly what was checked (and what the platform digests per seq) is written on every
            // attempt, even if the app keeps changing the object while the call waits for a slot or a reconnect.
            body = { ...body, payload: JSON.parse(text) };
        }
        const seq = this.seq + 1;
        const frame = { type, request_id: this.nextRequestId("c"), payload: { seq, ...body } };
        const tooLarge = this.oversized(frame);
        if (tooLarge)
            return Promise.reject(tooLarge);
        this.seq = seq;
        const target = body.target;
        return this.track(frame, "call", timeoutMs, undefined, {
            seq,
            entity: target ? `${target.type}\u0000${target.id}` : undefined,
            player: type === "call" && !target,
        });
    }
    /** invalid_request when the frame cannot be serialized or would exceed the platform's frame limit. */
    oversized(frame) {
        const text = jsonOf(frame);
        if (text === null)
            return new LogicCallError("invalid_request", "request cannot be serialized as JSON");
        const size = utf8Bytes(text) + FRAME_HEADROOM_BYTES;
        if (size > MAX_FRAME_BYTES)
            return new LogicCallError("invalid_request", `request is too large (${size} bytes; the limit is ${MAX_FRAME_BYTES})`);
        return null;
    }
    request(type, payload, kind, onAnswer) {
        if (this.closedByApp)
            return Promise.reject(new LogicCallError("closed"));
        if (kind === "view") {
            let waiting = 0;
            for (const p of this.pending.values())
                if (p.kind === "view")
                    waiting += 1;
            if (waiting >= MAX_PENDING_VIEWS)
                return Promise.reject(new LogicCallError("busy", "too many views are waiting for an answer"));
        }
        // Snapshot (see send()): a view or control request is written exactly as it was checked.
        const text = jsonOf(payload);
        if (text === null)
            return Promise.reject(new LogicCallError("invalid_request", "request cannot be serialized as JSON"));
        const frame = { type, request_id: this.nextRequestId("r"), payload: JSON.parse(text) };
        const tooLarge = this.oversized(frame);
        if (tooLarge)
            return Promise.reject(tooLarge);
        return this.track(frame, kind, undefined, onAnswer);
    }
    track(frame, kind, timeoutMs, onAnswer, meta) {
        return new Promise((resolve, reject) => {
            const ms = timeoutMs ?? this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
            const timer = setTimeout(() => {
                const p = this.pending.get(frame.request_id);
                if (!p)
                    return;
                this.pending.delete(frame.request_id);
                clearTimeout(p.retryTimer);
                // Never written (queued behind an earlier call to the same Entity, a full window, or a reconnect): it did
                // not reach the platform, so calling again is safe. `timeout` stays reserved for an unknown outcome.
                if (p.attempts === 0 && p.kind !== "control")
                    reject(notSent(p));
                else
                    reject(new LogicCallError("timeout"));
                this.drainQueue();
            }, ms);
            this.orderCounter += 1;
            this.pending.set(frame.request_id, { frame, resolve, reject, timer, retryTimer: null, kind, deadlineAt: monoNow() + ms,
                firstSendBy: monoNow() + ms - Math.min(FIRST_SEND_MIN_MS, ms / 4), attempts: 0, sent: false,
                order: this.orderCounter, queued: false, onAnswer, ...meta });
            this.transmit(frame.request_id);
        });
    }
    /**
     * Calls and views written and not yet answered: the platform counts both against `maxInFlight`. A request
     * the client gave up on (timeout) leaves this window at once while the platform may still be working on
     * it; the platform tolerates a small overshoot and answers `busy` beyond it, which callers retry.
     */
    inFlight() {
        let n = 0;
        for (const p of this.pending.values())
            if (p.kind !== "control" && p.sent)
                n += 1;
        return n;
    }
    viewsInFlight() {
        let n = 0;
        for (const p of this.pending.values())
            if (p.kind === "view" && p.sent)
                n += 1;
        return n;
    }
    /**
     * Views never take the whole window when it has room: with maxInFlight >= 2 one slot stays free for calls and
     * deliveries. With maxInFlight 1 views and calls share the only slot (queued calls still go first).
     */
    viewSlots() {
        return Math.max(1, this.maxInFlight - 1);
    }
    /** Adds the cumulative ack to an outgoing frame payload when there is something to acknowledge. */
    withAck(payload) {
        if (this.delivered > this.ackSent) {
            this.ackSent = this.delivered;
            clearTimeout(this.ackTimer);
            this.ackTimer = null;
            return { ...payload, ack: this.delivered };
        }
        return payload;
    }
    transmit(requestId) {
        const p = this.pending.get(requestId);
        if (!p || p.retryTimer)
            return;
        if (!this.canSend())
            return; // sent after the next auth_ok
        if (p.kind === "control") {
            // subscribe / unsubscribe: paced below the platform's per-connection control limit, in order.
            const queued = this.sendControl(`r:${requestId}`, () => this.writeRequest(requestId), () => {
                const q = this.pending.get(requestId);
                return !!q && !q.sent && !q.retryTimer;
            });
            if (!queued)
                this.settleError(requestId, new LogicCallError("busy", "too many control frames are waiting", undefined, true));
            return;
        }
        // Calls, deliveries and views go through the ordered queue: the window, per-Entity ordering and the Player
        // dedupe window decide when each one is written (drainQueue).
        this.enqueue(requestId);
        this.drainQueue();
    }
    /** Inserts a request into `queued` by creation order (a retry goes back to its place, ahead of newer requests). */
    enqueue(requestId) {
        const p = this.pending.get(requestId);
        if (!p || p.queued)
            return;
        p.queued = true;
        let at = this.queued.length;
        while (at > 0 && (this.pending.get(this.queued[at - 1])?.order ?? 0) > p.order)
            at -= 1;
        this.queued.splice(at, 0, requestId);
    }
    writeRequest(requestId) {
        const p = this.pending.get(requestId);
        if (!p || p.retryTimer || p.sent || !this.canSend())
            return;
        let payload = p.frame.payload;
        if (p.frame.type === "call") {
            // Whole milliseconds: the platform decodes timeoutMs as an integer and refuses a fraction (monoNow() is fractional).
            payload = { ...payload, timeoutMs: Math.max(1, Math.min(MAX_SERVER_TIMEOUT_MS, Math.floor(p.deadlineAt - monoNow()))) };
        }
        if (p.kind !== "control")
            payload = this.withAck(payload);
        if (this.rawSend({ type: p.frame.type, request_id: p.frame.request_id, payload })) {
            p.sent = true;
            p.attempts += 1;
        }
    }
    /**
     * Rejects queued requests that were never written and have too little time left for an answer. Requests written
     * before (attempts > 0) keep their retries: the platform may have seen them, so their outcome is not "not sent".
     */
    rejectLateFirstSends() {
        const now = monoNow();
        for (const id of this.queued) {
            const p = this.pending.get(id);
            if (!p || p.attempts > 0 || now <= p.firstSendBy)
                continue;
            this.pending.delete(id);
            clearTimeout(p.timer);
            p.reject(notSent(p));
        }
    }
    /**
     * Writes queued requests while the window allows, lowest creation order first. Calls and deliveries go ahead of
     * views (no starvation). An Entity call waits while an earlier call to the same Entity is unanswered (written,
     * waiting for a retry or still queued), so the platform, which keeps one seq high-water mark per Entity, never
     * sees seq n after n+1; a Player call waits while it is PLAYER_SEQ_WINDOW or more seqs ahead of the oldest
     * unanswered Player call, so that one never falls out of the platform's dedupe window (`stale_sequence`).
     */
    drainQueue() {
        if (!this.canSend())
            return;
        this.rejectLateFirstSends(); // before the per-Entity order below: the next call to that Entity may go instead
        this.queued = this.queued.filter((id) => {
            const q = this.pending.get(id);
            const keep = !!q && !q.sent && !q.retryTimer;
            if (q && !keep)
                q.queued = false;
            return keep;
        });
        if (this.queued.length === 0)
            return;
        // Lowest unanswered seq per Entity and among Player calls (answered or abandoned calls have left `pending`).
        const entityLow = new Map();
        let playerLow = Infinity;
        for (const q of this.pending.values()) {
            if (q.kind !== "call" || q.seq === undefined)
                continue;
            if (q.entity !== undefined) {
                const low = entityLow.get(q.entity);
                if (low === undefined || q.seq < low)
                    entityLow.set(q.entity, q.seq);
            }
            else if (q.player && q.seq < playerLow)
                playerLow = q.seq;
        }
        const ready = (q) => {
            if (q.seq === undefined)
                return true;
            if (q.entity !== undefined)
                return entityLow.get(q.entity) === q.seq;
            return !q.player || q.seq - playerLow < PLAYER_SEQ_WINDOW;
        };
        let flying = this.inFlight();
        let viewsFlying = this.viewsInFlight();
        while (flying < this.maxInFlight && this.canSend()) {
            let at = -1;
            for (let i = 0; i < this.queued.length; i++) {
                const q = this.pending.get(this.queued[i]);
                if (q.kind !== "view" && ready(q)) {
                    at = i;
                    break;
                }
            }
            if (at < 0 && viewsFlying < this.viewSlots())
                at = this.queued.findIndex((id) => this.pending.get(id).kind === "view");
            if (at < 0)
                return;
            const [id] = this.queued.splice(at, 1);
            const p = this.pending.get(id);
            p.queued = false;
            this.writeRequest(id);
            if (!p.sent)
                return; // the write failed: the next auth_ok resends everything unanswered
            flying += 1;
            if (p.kind === "view")
                viewsFlying += 1;
        }
    }
    failAll(err, onlyCalls = false) {
        for (const [id, p] of this.pending) {
            if (onlyCalls && p.kind !== "call")
                continue;
            clearTimeout(p.timer);
            clearTimeout(p.retryTimer);
            p.reject(err);
            this.pending.delete(id);
        }
        this.queued = onlyCalls ? this.queued.filter((id) => this.pending.has(id)) : [];
    }
    /** Settles a call/request with an error, retrying auto-retryable call errors inside the deadline. */
    settleError(requestId, err) {
        const p = this.pending.get(requestId);
        if (!p)
            return;
        if (p.kind === "call" && AUTO_RETRY.has(err.code)) {
            const backoff = Math.floor(this.random() * Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** Math.min(p.attempts, 10)));
            const delay = Math.max(backoff, err.retryAfterMs ?? 0);
            if (monoNow() + delay < p.deadlineAt) {
                p.sent = false;
                p.retryTimer = setTimeout(() => {
                    p.retryTimer = null;
                    this.transmit(requestId);
                }, delay);
                this.drainQueue();
                return;
            }
        }
        this.pending.delete(requestId);
        clearTimeout(p.timer);
        clearTimeout(p.retryTimer);
        p.reject(err);
        this.drainQueue();
    }
    /**
     * A fresh runtime token, bounded by `timeoutMs`: a host that never answers fails with a retryable
     * `timeout` instead of stalling the reconnect.
     */
    async freshToken() {
        const source = this.tokenSource();
        if (!source)
            return this.token;
        const ms = this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
        let timer = null;
        let value;
        try {
            value = await Promise.race([
                Promise.resolve().then(source),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new LogicCallError("timeout", "token refresh timed out", undefined, true)), ms);
                }),
            ]);
        }
        catch (e) {
            if (e instanceof LogicCallError)
                throw e;
            throw new LogicCallError("unavailable", "token refresh failed", undefined, true);
        }
        finally {
            clearTimeout(timer);
        }
        const next = failedToken(value) ? "" : tokenOf(value);
        if (!next) {
            // Never fall back to the previous token: a resume with it is refused again and a reauth with it renews
            // nothing. A retryable error makes the reconnect (or the renewal) back off and ask again.
            const code = failedToken(value) ? String(value.error?.code ?? "") : "";
            throw new LogicCallError("unavailable", `token refresh returned no token${code ? ` (${code})` : ""}`, undefined, true);
        }
        this.token = next;
        return next;
    }
    /** Where fresh tokens come from: the `refreshToken` option, else `Builda.requestToken()`; null when neither exists. */
    tokenSource() {
        if (this.opts.refreshToken)
            return this.opts.refreshToken;
        const rt = runtimeWith("requestToken");
        return rt && typeof rt.requestToken === "function" ? () => rt.requestToken() : null;
    }
    async authPayload(resume) {
        const payload = {
            sdk: this.opts.sdk ?? { name: SDK_NAME, version: SDK_VERSION },
            // New client frame types are gated on a capability the platform advertises in auth_ok (see serverCapabilities).
            capabilities: [],
        };
        if (!resume || !this.sessionId) {
            payload.token = this.token;
            return payload;
        }
        payload.resume = { sessionId: this.sessionId, streamEpoch: this.streamEpoch, lastAck: this.delivered };
        const ticketExpired = this.ticketExp > 0 && Date.now() >= this.ticketExp * 1000; // platform-issued wall time
        if (this.ticket && !ticketExpired && !this.forceToken)
            payload.ticket = this.ticket;
        else
            payload.token = await this.freshToken();
        return payload;
    }
    /**
     * Opens one socket and authenticates it. `limit` (first connect) bounds the handshake by the overall
     * connect deadline and aborts it when the signal fires.
     */
    async open(resume, limit) {
        const WS = this.opts.WebSocketImpl ?? globalThis.WebSocket;
        if (!WS)
            throw new LogicCallError("unavailable", "WebSocket is not available");
        const auth = await this.authPayload(resume);
        if (this.closedByApp && resume)
            throw new LogicCallError("closed");
        if (limit?.signal?.aborted)
            throw new LogicCallError("closed", "connect aborted");
        return new Promise((resolve, reject) => {
            let settled = false;
            const ws = new WS(this.endpoint, SUBPROTOCOL);
            this.ws = ws;
            let busyAfter = 0;
            const onAbort = () => fail(new LogicCallError("closed", "connect aborted"));
            const detach = () => {
                clearTimeout(authTimer);
                limit?.signal?.removeEventListener?.("abort", onAbort);
            };
            const fail = (e) => {
                if (settled)
                    return;
                settled = true;
                detach();
                if (this.ws === ws)
                    this.ws = null;
                try {
                    ws.close(4000);
                }
                catch {
                    /* ignore */
                }
                reject(e);
            };
            let authMs = this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
            let cutShort = false;
            if (limit && Number.isFinite(limit.deadline)) {
                const left = limit.deadline - monoNow();
                if (left < authMs) {
                    authMs = Math.max(1, left);
                    cutShort = true;
                }
            }
            const authTimer = setTimeout(() => {
                const e = new LogicCallError("timeout", "auth timed out");
                if (cutShort)
                    CUT_SHORT.add(e);
                fail(e);
            }, authMs);
            limit?.signal?.addEventListener?.("abort", onAbort);
            ws.onopen = () => {
                try {
                    ws.send(JSON.stringify({ type: "auth", request_id: "auth", payload: auth }));
                }
                catch {
                    fail(new LogicCallError("unavailable", "auth could not be sent"));
                }
            };
            ws.onmessage = (msg) => {
                let frame;
                try {
                    frame = JSON.parse(typeof msg.data === "string" ? msg.data : String(msg.data));
                }
                catch {
                    return;
                }
                if (this.ws === ws) {
                    this.lastInbound = monoNow();
                    this.inboundCount += 1;
                }
                if (!settled) {
                    if (frame.type === "auth_ok") {
                        if (this.ws !== ws) {
                            // This socket was abandoned during the handshake (liveness, hole repair, app close): never use it.
                            fail(new LogicCallError("unavailable", "connection dropped during auth"));
                            return;
                        }
                        settled = true;
                        detach();
                        this.authedWs = ws;
                        // A token auth mints a ticket from that token; a ticket resume keeps the ticket's origin.
                        if (typeof auth.token === "string")
                            this.ticketToken = auth.token;
                        this.onAuthOk(frame.payload ?? {}, resume);
                        resolve();
                    }
                    else if (frame.type === "error") {
                        const e = errorFrom(frame.payload ?? {}, "auth_invalid");
                        if (e.code === "server_busy")
                            busyAfter = e.retryAfterMs ?? 0;
                        fail(e);
                    }
                    return;
                }
                if (this.ws === ws)
                    this.onFrame(frame);
            };
            ws.onclose = (ev) => {
                const code = Number(ev?.code ?? 0);
                if (!settled) {
                    fail(this.closeError(code, ev?.reason, busyAfter) ?? new LogicCallError("unavailable", "connection closed during auth"));
                    return;
                }
                if (this.ws === ws)
                    this.onUnexpectedClose(code, ev?.reason);
            };
            ws.onerror = () => {
                /* onclose follows */
            };
        });
    }
    /** Maps a platform close code to the error that decides what the reconnect loop does. */
    closeError(code, reason, retryAfterMs = 0) {
        // Canonical: error{server_busy, retryAfterMs} just before close 4011. Fallback: JSON close reason.
        let after = retryAfterMs;
        if (!(after > 0) && typeof reason === "string" && reason.startsWith("{")) {
            try {
                after = Number(JSON.parse(reason).retryAfterMs) || 0;
            }
            catch {
                /* plain reason */
            }
        }
        switch (code) {
            case CLOSE_REPLACED:
                return new LogicCallError("session_replaced", "a newer connection for this player replaced this one");
            case CLOSE_AUTH_FAILED:
                return new LogicCallError("auth_invalid");
            case CLOSE_VERSION_UNSUPPORTED:
                return new LogicCallError("version_unsupported");
            case CLOSE_PROTOCOL_ERROR:
                return new LogicCallError("protocol_unsupported");
            case CLOSE_PROTOCOL_VIOLATION:
                return new LogicCallError("protocol_error", "the platform closed the connection after an invalid frame");
            case CLOSE_SERVER_BUSY:
                return new LogicCallError("server_busy", undefined, undefined, true, undefined, undefined, undefined, after > 0 ? after : undefined);
            default:
                return null;
        }
    }
    onAuthOk(p, resume) {
        const prevSession = this.sessionId;
        const prevEpoch = this.streamEpoch;
        this.ticket = String(p.ticket ?? this.ticket);
        this.ticketExp = Number(p.ticketExp ?? 0);
        this.sessionId = String(p.sessionId ?? this.sessionId);
        this.streamEpoch = String(p.streamEpoch ?? "");
        this.forceToken = false;
        // Renewal state belongs to the previous socket.
        clearTimeout(this.reauthTimer);
        this.reauthTimer = null;
        this.reauthId = "";
        this.reauthStreak = 0;
        this.reauthNotBefore = 0;
        this.reauthDueAt = 0;
        this.authRetries = 0;
        const maxInFlight = Number(p.limits?.maxInFlight);
        // Only a sane positive integer replaces the default; anything else keeps it.
        if (Number.isInteger(maxInFlight) && maxInFlight >= 1 && maxInFlight <= MAX_IN_FLIGHT_LIMIT)
            this.maxInFlight = maxInFlight;
        if (Number(p.limits?.maxPayload) > 0)
            this.maxPayload = Number(p.limits.maxPayload);
        if (Number(p.ackIntervalMs) > 0)
            this.ackIntervalMs = Number(p.ackIntervalMs);
        const window = Number(p.window);
        this.ackEvery = window > 0 ? Math.max(1, Math.min(DEFAULT_ACK_EVERY, Math.floor(window / 2))) : DEFAULT_ACK_EVERY;
        if (Number(p.heartbeatMs) > 0)
            this.heartbeatMs = Number(p.heartbeatMs);
        this.serverCapabilities = new Set(Array.isArray(p.capabilities) ? p.capabilities.map((c) => String(c)) : []);
        this.lastInbound = monoNow();
        this.authedAt = monoNow();
        // A new connection starts with a full control budget on the platform side as well.
        this.clearControlQueue();
        this.ctlTokens = CONTROL_BURST;
        this.ctlRefillAt = monoNow();
        this.startLiveness();
        const continued = resume && p.resumed === true && this.sessionId === prevSession && this.streamEpoch === prevEpoch;
        if (!continued) {
            if (resume && this.sessionId !== prevSession) {
                // A new session: the platform cannot dedupe the old calls any more.
                this.failAll(new LogicCallError("session_resume_failed"), true);
            }
            this.delivered = Math.max(0, Number(p.nextSeq ?? 1) - 1);
            this.ackSent = this.delivered;
            clearTimeout(this.holeTimer);
            this.holeTimer = null;
            if (resume) {
                // The platform follows resumed:false with session_reset{reason}; reset anyway if it does not.
                clearTimeout(this.resetTimer);
                this.resetTimer = setTimeout(() => {
                    this.resetTimer = null;
                    this.applyReset({ reason: "stream_lost", sessionId: this.sessionId, streamEpoch: this.streamEpoch }, false);
                }, RESET_ANNOUNCE_MS);
            }
        }
        // (Re)send everything unanswered with its original seq: the platform returns stored results. Calls, deliveries
        // and views are queued in creation order and written as the window and the per-actor ordering allow.
        this.queued = [];
        for (const p2 of this.pending.values()) {
            p2.sent = false;
            p2.queued = false;
        }
        for (const [id, p2] of this.pending) {
            if (p2.kind === "control")
                this.transmit(id);
            else if (!p2.retryTimer)
                this.enqueue(id);
        }
        this.drainQueue();
        if (resume)
            this.renewTopics();
    }
    startLiveness() {
        clearInterval(this.liveTimer);
        // The platform pings every heartbeatMs; silence for 2.5 heartbeats means a dead (half-open) link.
        const limit = Math.floor(this.heartbeatMs * 2.5);
        this.liveWallAt = Date.now();
        this.liveTimer = setInterval(() => {
            if (!this.ws || this.closedByApp)
                return;
            const wall = Date.now();
            const wallGap = wall - this.liveWallAt;
            this.liveWallAt = wall;
            if (monoNow() - this.lastInbound > limit) {
                this.dropConnection();
                return;
            }
            // Where performance.now() pauses while the device sleeps, the monotonic silence above misses the
            // sleep. A wall-clock jump past the liveness limit between two ticks means a probable sleep: check the
            // link now instead of waiting up to 2.5 more heartbeats on a possibly dead socket.
            if (wallGap > limit)
                this.probe();
        }, Math.max(50, Math.floor(this.heartbeatMs / 2)));
    }
    /**
     * Checks the link at once: a ping the platform answers with pong. A link that delivers nothing within
     * PROBE_MS (bounded by the heartbeat) is dropped and resumed; nothing is lost (resume from lastAck).
     */
    probe() {
        if (!this.canSend() || this.probeTimer || this.closedByApp)
            return;
        const ws = this.ws;
        const seen = this.inboundCount;
        if (!this.rawSend({ type: "ping", request_id: "", payload: this.withAck({}) })) {
            this.dropConnection();
            return;
        }
        this.probeTimer = setTimeout(() => {
            // After a freeze the expiry can run before the queued pong is dispatched: look again on the next turn.
            this.probeTimer = setTimeout(() => {
                this.probeTimer = null;
                if (this.ws === ws && this.inboundCount === seen && !this.closedByApp)
                    this.dropConnection();
            }, 0);
        }, Math.min(PROBE_MS, Math.max(500, this.heartbeatMs)));
    }
    /**
     * Forgets the current socket. Everything tied to it stops (liveness, hole repair, topic fetches); the
     * next connection resumes from lastAck and renews topics, so nothing is lost.
     */
    detachSocket(closeCode) {
        const old = this.ws;
        this.ws = null;
        this.authedWs = null;
        clearInterval(this.liveTimer);
        this.liveTimer = null;
        clearTimeout(this.holeTimer);
        this.holeTimer = null;
        clearTimeout(this.probeTimer);
        this.probeTimer = null;
        clearTimeout(this.reauthTimer);
        this.reauthTimer = null;
        this.reauthId = "";
        for (const st of this.topics.values()) {
            clearTimeout(st.fetchTimer);
            st.fetchTimer = null;
            st.fetchId = "";
            st.fetchTries = 0;
            st.fetchSent = false;
            st.fetchDeferrals = 0;
        }
        this.clearControlQueue();
        if (old && closeCode !== undefined) {
            try {
                old.close(closeCode);
            }
            catch {
                /* ignore */
            }
        }
    }
    /** Abandons the current socket and resumes on a new one (no event is lost: we resume from lastAck). */
    dropConnection() {
        this.detachSocket(4000);
        if (!this.closedByApp)
            void this.reconnect(0);
    }
    /**
     * Re-subscribes every topic not yet confirmed on the current socket. At most one renewal per topic is
     * outstanding, so auth_ok{resumed:false} and the session_reset that follows it do not double up.
     */
    renewTopics() {
        for (const [topic, st] of this.topics) {
            if (topic.startsWith(AUDIENCE_PREFIX))
                continue; // the platform renews audience interest itself
            if (this.renewing.has(topic) || st.awaiting || (st.sock && st.sock === this.ws))
                continue;
            this.renewTopic(topic);
        }
    }
    renewTopic(topic) {
        // Tied to the current subscription: after unsubscribe() (and a later subscribe()) this renewal can no
        // longer change or end the topic.
        const live = this.subscriptionLive(topic);
        const run = {};
        this.renewing.set(topic, run);
        this.subscribeRetrying(topic, (r) => {
            if (live() && this.topics.has(topic))
                this.applySubscribed(topic, r, true);
        }, live)
            .catch((e) => {
            if (live())
                this.subscriptionEnded(topic, e);
        })
            .finally(() => {
            if (this.renewing.get(topic) === run)
                this.renewing.delete(topic);
        });
    }
    /** True while the subscription to `topic` that exists now has not been ended by unsubscribe(). */
    subscriptionLive(topic) {
        const gen = this.subGen.get(topic) ?? 0;
        return () => (this.subGen.get(topic) ?? 0) === gen && this.wanted.has(topic);
    }
    /**
     * A subscription the app still wants could not be (re)established with a non-retryable answer: it is
     * ended explicitly, so the app never waits for events that will not come.
     */
    subscriptionEnded(topic, e) {
        if (this.closedByApp || !this.wanted.has(topic))
            return;
        const code = e instanceof LogicCallError ? e.code : "unavailable";
        const st = this.topics.get(topic);
        if (st)
            clearTimeout(st.fetchTimer);
        this.topics.delete(topic);
        this.wanted.delete(topic);
        if (st?.pendingReset)
            this.emit("topicReset", { topic, reason: st.pendingReset });
        this.emit("topicReset", { topic, reason: "resubscribe_failed", code });
    }
    newTopicState(mode, tepoch, last, modeGuessed = false) {
        return { mode, tepoch, last, head: last, fetchTimer: null, fetchTries: 0, fetchId: "", fetchFrom: last, fetchSent: false,
            fetchDeferrals: 0, sock: this.ws, modeGuessed };
    }
    applySubscribed(topic, r, renewal) {
        const tepoch = String(r?.tepoch ?? "");
        const next = Number(r?.nextSeq ?? 1);
        const mode = String(r.mode); // validated in onFrame: `subscribed` always carries mode
        // A position before the first event of a never-published topic: its mode is the platform default.
        const guessed = mode === "must-deliver" && next <= 1;
        const prev = this.topics.get(topic);
        if (!renewal || !prev) {
            if (prev)
                clearTimeout(prev.fetchTimer);
            this.topics.set(topic, this.newTopicState(mode, tepoch, Math.max(0, next - 1), guessed));
            return;
        }
        prev.mode = mode;
        prev.modeGuessed = guessed;
        prev.sock = this.ws;
        if (prev.awaiting) {
            // A topic_reset resubscribe was still outstanding: this answer is a fresh position, not a renewal.
            prev.awaiting = false;
            clearTimeout(prev.fetchTimer);
            prev.fetchTimer = null;
            prev.fetchId = "";
            prev.fetchTries = 0;
            prev.tepoch = tepoch;
            prev.last = prev.head = Math.max(0, next - 1);
            const reason = prev.pendingReset;
            prev.pendingReset = undefined;
            // Surfaced after the position: everything published before it is covered by this reset.
            if (reason)
                this.emit("topicReset", { topic, reason });
            return;
        }
        if (prev.tepoch && tepoch && prev.tepoch !== tepoch) {
            clearTimeout(prev.fetchTimer);
            prev.fetchTimer = null;
            prev.tepoch = tepoch;
            prev.last = prev.head = Math.max(0, next - 1);
            this.emit("topicReset", { topic, reason: "epoch_changed" });
            return;
        }
        if (!prev.tepoch)
            prev.tepoch = tepoch;
        prev.head = Math.max(prev.head, next - 1);
        // latest-value: the platform sends the current value right after `subscribed`; nothing to replay.
        if (prev.head > prev.last && prev.mode !== "latest-value")
            this.requestTopicFetch(topic, prev);
    }
    /**
     * Asks for the events after `last`. The platform answers one bounded page at a time; the SDK keeps
     * asking until `last` reaches the announced head, so a long backlog is never left half delivered.
     */
    requestTopicFetch(topic, st) {
        if (st.fetchTimer || !this.canSend())
            return; // not connected: the renewal after resume fetches
        st.fetchTries += 1;
        const id = this.nextRequestId("f");
        st.fetchId = id;
        st.fetchFrom = st.last;
        st.fetchSent = false;
        const key = `f:${topic}`;
        this.sendControl(key, () => {
            st.fetchFrom = st.last;
            st.fetchSent = this.rawSend({ type: "topic_fetch", request_id: id, payload: { topic, tepoch: st.tepoch, afterSeq: st.last } });
        }, () => this.topics.get(topic) === st && st.fetchId === id);
        const sentAt = st.last;
        // Defensive timeout only: the server always ends a fetch with topic_fetch_done or topic_reset.
        const arm = () => {
            st.fetchTimer = setTimeout(() => {
                st.fetchTimer = null;
                if (this.topics.get(topic) !== st || st.fetchId !== id)
                    return;
                if (!st.fetchSent && this.ctlQueue.has(key)) {
                    arm(); // still waiting for control-frame pacing: not a failed try
                    return;
                }
                st.fetchId = "";
                if (st.last > sentAt) {
                    // Progress was made (live events filled the hole): continue only if more is announced.
                    st.fetchTries = 0;
                    if (st.head > st.last)
                        this.requestTopicFetch(topic, st);
                    return;
                }
                if (st.fetchTries < TOPIC_FETCH_TRIES)
                    this.requestTopicFetch(topic, st);
                else
                    this.topicReset(topic, "fetch_failed");
            }, TOPIC_FETCH_MS);
        };
        arm();
    }
    /**
     * error{code} answering an outstanding topic_fetch. "Not now" (rate_limited / busy / unavailable) asks
     * again after the hint without spending a try (bounded); anything else counts as a failed try.
     */
    onTopicFetchError(requestId, p) {
        let topic = "";
        let found;
        for (const [t, s] of this.topics) {
            if (s.fetchId === requestId) {
                topic = t;
                found = s;
                break;
            }
        }
        if (!found)
            return false;
        const st = found;
        clearTimeout(st.fetchTimer);
        st.fetchTimer = null;
        const code = String(p?.code ?? "");
        if (FETCH_RETRY_LATER.has(code) && st.fetchDeferrals < FETCH_DEFERRALS_MAX) {
            st.fetchDeferrals += 1;
            st.fetchTries = Math.max(0, st.fetchTries - 1);
            const hint = Math.max(0, Number(p?.retryAfterMs) || 0);
            const cap = Math.min(SUBSCRIBE_RETRY_CAP_MS, SUBSCRIBE_RETRY_BASE_MS * 2 ** Math.min(st.fetchDeferrals - 1, 10));
            const wait = Math.max(hint, Math.floor(this.random() * cap));
            st.fetchTimer = setTimeout(() => {
                st.fetchTimer = null;
                st.fetchId = "";
                if (this.topics.get(topic) === st && st.head > st.last)
                    this.requestTopicFetch(topic, st);
            }, wait);
            return true;
        }
        st.fetchId = "";
        if (st.fetchTries < TOPIC_FETCH_TRIES)
            this.requestTopicFetch(topic, st);
        else
            this.topicReset(topic, "fetch_failed");
        return true;
    }
    /** Surfaces a topic reset and subscribes again to get a fresh position. */
    topicReset(topic, reason) {
        const st = this.topics.get(topic);
        if (!st)
            return;
        clearTimeout(st.fetchTimer);
        st.fetchTimer = null;
        st.fetchTries = 0;
        st.fetchId = "";
        st.tepoch = "";
        if (topic.startsWith(AUDIENCE_PREFIX)) {
            // Audience topics are not subscribed: the next notification (or position) starts them again.
            this.topics.delete(topic);
            this.emit("topicReset", { topic, reason });
            return;
        }
        // The reset is surfaced when the new position is applied (applySubscribed), not now: an app that re-reads
        // its state on topicReset must read after the position, or events published between the read and the
        // position would be neither delivered nor covered by the reset. Events still in flight are ignored until then.
        if (!st.pendingReset)
            st.pendingReset = reason;
        st.awaiting = true;
        // A renewal still unanswered is answered after this reset, so its answer is the fresh position (and its
        // failure ends the topic explicitly). Otherwise subscribe again; a second answer is a renewal, never a jump.
        if (this.renewing.has(topic) && this.subscribeUnanswered(topic))
            return;
        const live = this.subscriptionLive(topic);
        const run = {};
        this.renewing.set(topic, run);
        this.subscribeRetrying(topic, (r) => {
            if (this.topics.get(topic) === st && live())
                this.applySubscribed(topic, r, true);
        }, live)
            .catch((e) => {
            if (this.topics.get(topic) === st && live())
                this.subscriptionEnded(topic, e);
        })
            .finally(() => {
            if (this.renewing.get(topic) === run)
                this.renewing.delete(topic);
        });
    }
    /** A subscribe for `topic` is waiting for its answer (written or still queued for this connection). */
    subscribeUnanswered(topic) {
        for (const p of this.pending.values()) {
            if (p.kind === "control" && p.frame.type === "subscribe" && p.frame.payload?.topic === topic)
                return true;
        }
        return false;
    }
    onTopicEvent(p) {
        const topic = String(p.topic ?? "");
        const tseq = Number(p.tseq);
        const tepoch = String(p.tepoch ?? "");
        if (!Number.isFinite(tseq))
            return;
        let st = this.topics.get(topic);
        if (!st) {
            if (!topic.startsWith(AUDIENCE_PREFIX))
                return;
            // Audience topics need no subscribe: the first notification (or the platform's position) starts them.
            st = this.newTopicState("must-deliver", tepoch, tseq - 1);
            this.topics.set(topic, st);
        }
        if (st.awaiting)
            return; // resubscribing after topic_reset: the new position decides what to fetch
        if (st.tepoch && tepoch && tepoch !== st.tepoch) {
            clearTimeout(st.fetchTimer);
            st.fetchTimer = null;
            st.tepoch = tepoch;
            st.last = st.head = tseq - 1;
            this.emit("topicReset", { topic, reason: "epoch_changed" });
        }
        else if (!st.tepoch)
            st.tepoch = tepoch;
        if (tseq <= st.last)
            return; // duplicate
        if (tseq > st.head)
            st.head = tseq;
        if (st.mode !== "latest-value" && tseq > st.last + 1) {
            if (st.modeGuessed && !topic.startsWith(AUDIENCE_PREFIX)) {
                // The mode was the default of a never-published topic: ask again for the real mode instead of
                // fetching (a latest-value topic answers with its current value; must-deliver then fetches).
                if (!this.renewing.has(topic)) {
                    st.modeGuessed = false;
                    this.renewTopic(topic);
                }
                return;
            }
            this.requestTopicFetch(topic, st); // keep order: wait for the missing events
            return;
        }
        this.makeRoomForEvent();
        st.last = tseq;
        st.fetchTries = 0;
        st.fetchDeferrals = 0;
        const out = { name: p.name, data: p.payload, seq: tseq, topic };
        if (topic.startsWith(AUDIENCE_PREFIX))
            out.audience = topic.slice(AUDIENCE_PREFIX.length);
        this.emit("event", out);
    }
    /**
     * topic_fetch_done{topic, tepoch, upTo}: one page of the replay is complete (`upTo` = its last event).
     * More pages are requested until `last` reaches the announced head.
     */
    onTopicFetchDone(requestId, p) {
        const topic = String(p.topic ?? "");
        const st = this.topics.get(topic);
        if (!st || !requestId || st.fetchId !== requestId)
            return;
        clearTimeout(st.fetchTimer);
        st.fetchTimer = null;
        st.fetchId = "";
        const upTo = Number(p.upTo ?? 0);
        if (Number.isFinite(upTo) && upTo > st.head)
            st.head = upTo;
        if (st.last >= st.head) {
            st.fetchTries = 0;
            return;
        }
        if (st.last >= upTo && st.last > st.fetchFrom) {
            // A full page arrived and more is announced: next page.
            st.fetchTries = 0;
            this.requestTopicFetch(topic, st);
            return;
        }
        // The page ended short of upTo (events lost in transit) or brought nothing: ask again; the try limit applies.
        if (st.fetchTries < TOPIC_FETCH_TRIES)
            this.requestTopicFetch(topic, st);
        else
            this.topicReset(topic, "fetch_failed");
    }
    /**
     * The server broke the wire contract for a pending request. First time: reconnect + resume (the
     * request is resent on the new connection). Again: reject the request with protocol_error.
     */
    protocolViolation(requestId) {
        const p = this.pending.get(requestId);
        if (!p)
            return;
        if (this.protocolStrikes === 0) {
            this.protocolStrikes = 1;
            p.sent = false;
            this.dropConnection();
            return;
        }
        this.pending.delete(requestId);
        clearTimeout(p.timer);
        clearTimeout(p.retryTimer);
        p.reject(new LogicCallError("protocol_error", `unexpected reply to ${p.frame.type}`));
        this.drainQueue();
    }
    applyReset(p, fromServer) {
        clearTimeout(this.resetTimer);
        this.resetTimer = null;
        clearTimeout(this.holeTimer);
        this.holeTimer = null;
        const newSession = p.sessionId !== undefined && String(p.sessionId) !== this.sessionId;
        if (newSession) {
            this.sessionId = String(p.sessionId);
            // Calls are deduped per session: the old ones cannot be resumed.
            this.failAll(new LogicCallError("session_resume_failed"), true);
            this.drainQueue(); // views that waited behind them may go now
        }
        if (fromServer) {
            this.streamEpoch = String(p.streamEpoch ?? this.streamEpoch);
            // The announced new stream starts at seq 1.
            this.delivered = 0;
            this.ackSent = 0;
            clearTimeout(this.ackTimer);
            this.ackTimer = null;
        }
        // Fallback (no announcement after resumed:false): auth_ok already set the position of the new
        // stream, and its first events may have been delivered; keep it so nothing is delivered twice.
        const info = { reason: String(p.reason ?? "stream_lost"), sessionId: this.sessionId, streamEpoch: this.streamEpoch };
        if (p.scope)
            info.scope = String(p.scope);
        this.emit("reset", info);
        if (fromServer)
            this.renewTopics();
    }
    onPlayerEvent(p) {
        const seq = Number(p.seq);
        if (!Number.isFinite(seq))
            return;
        if (seq <= this.delivered) {
            this.scheduleAck(); // duplicate after resume: acknowledge again so the platform trims
            return;
        }
        if (seq > this.delivered + 1) {
            // A hole: never hand it to the app. Ask for a replay from lastAck in-band (paced control frame).
            if (!this.holeTimer) {
                this.sendControl("resume", () => this.rawSend({ type: "resume", request_id: "", payload: { sessionId: this.sessionId, streamEpoch: this.streamEpoch, lastAck: this.delivered } }), () => this.holeTimer !== null, true);
                const at = this.delivered;
                this.holeTimer = setTimeout(() => {
                    this.holeTimer = null;
                    if (this.delivered === at && !this.closedByApp)
                        this.dropConnection();
                }, HOLE_REPAIR_MS);
            }
            return;
        }
        this.makeRoomForEvent();
        this.delivered = seq;
        if (this.holeTimer) {
            clearTimeout(this.holeTimer);
            this.holeTimer = null;
        }
        this.emit("event", { name: p.name, data: p.payload, seq });
        this.scheduleAck();
    }
    onFrame(frame) {
        const p = frame.payload ?? {};
        switch (frame.type) {
            case "result":
            case "view_result":
            case "subscribed": {
                if (frame.type === "subscribed" && !frame.request_id && String(p.topic ?? "").startsWith(AUDIENCE_PREFIX)) {
                    this.applyAudiencePosition(p);
                    return;
                }
                const pend = this.pending.get(frame.request_id);
                if (!pend)
                    return;
                if ((frame.type === "result" || frame.type === "view_result") && (p.ok === false || p.error)) {
                    this.settleError(frame.request_id, errorFrom(p.error ?? {}));
                    return;
                }
                // subscribe is answered only by subscribed{topic, tepoch, nextSeq, mode}; anything else breaks .2.
                const isSubscribe = pend.frame.type === "subscribe";
                if (isSubscribe !== (frame.type === "subscribed") || (isSubscribe && (typeof p.mode !== "string" || p.mode === ""))) {
                    this.protocolViolation(frame.request_id);
                    return;
                }
                this.protocolStrikes = 0;
                this.pending.delete(frame.request_id);
                clearTimeout(pend.timer);
                clearTimeout(pend.retryTimer);
                // Same-tick safety: apply dependent state now, before the next frame on this socket is handled.
                if (pend.onAnswer) {
                    try {
                        pend.onAnswer(p);
                    }
                    catch {
                        /* never let a state hook break frame dispatch */
                    }
                }
                if (frame.type === "result")
                    pend.resolve(p.value ?? null);
                else
                    pend.resolve(p);
                if (isSubscribe) {
                    const topic = String(pend.frame.payload?.topic ?? "");
                    // Unsubscribed while this subscribe was on the wire: release the platform slot it took.
                    if (topic && !this.wanted.has(topic) && !this.topics.has(topic))
                        void this.unsubscribeOnServer(topic).catch(() => { });
                }
                this.drainQueue();
                return;
            }
            case "error": {
                if (frame.request_id && this.pending.has(frame.request_id)) {
                    this.settleError(frame.request_id, errorFrom(p));
                }
                else if (frame.request_id && frame.request_id === this.reauthId) {
                    this.onReauthError(p);
                }
                else if (frame.request_id && this.onTopicFetchError(frame.request_id, p)) {
                    /* a topic_fetch answered "not now" or failed: handled per topic */
                }
                else if (p.code === "server_busy") {
                    this.busyAfterMs = Math.max(0, Number(p.retryAfterMs) || 0);
                }
                else if (p.code === "auth_expired" || p.code === "auth_invalid") {
                    // Unsolicited auth failure: resume with a fresh token once; a second failure ends the client.
                    this.forceToken = true;
                    this.dropConnection();
                }
                return;
            }
            case "event":
                this.onPlayerEvent(p);
                return;
            case "topic_event":
                this.onTopicEvent(p);
                return;
            case "topic_fetch_done":
                this.onTopicFetchDone(frame.request_id, p);
                return;
            case "topic_reset":
                this.topicReset(String(p.topic ?? ""), String(p.reason ?? "unknown"));
                return;
            case "session_reset":
                this.applyReset(p, true);
                return;
            case "auth_ok":
                // In-band reauth answer: same session, new ticket.
                if (p.ticket)
                    this.ticket = String(p.ticket);
                if (p.ticketExp !== undefined)
                    this.ticketExp = Number(p.ticketExp);
                if (frame.request_id && frame.request_id === this.reauthId) {
                    this.reauthId = "";
                    clearTimeout(this.reauthTimer);
                    this.reauthTimer = null;
                    this.ticketToken = this.reauthToken; // the new ticket was minted from it
                    if (this.ticketExp > this.reauthPrevExp) {
                        this.reauthStreak = 0;
                        this.reauthNotBefore = 0;
                    }
                    else {
                        // The expiry did not move (the token expires when the old one did): the platform announces
                        // auth_refresh again at once. Back off instead of answering it immediately.
                        this.reauthBackoff();
                    }
                }
                return;
            case "auth_refresh":
                this.onAuthRefresh(p);
                return;
            case "ping":
                this.rawSend({ type: "pong", request_id: "", payload: this.withAck({}) });
                return;
            case "pong":
                return;
            case "goaway": {
                const after = Math.max(0, Math.min(60000, Number(p.reconnectAfterMs ?? 0)));
                this.flushAck();
                this.detachSocket(1000);
                void this.reconnect(after);
                return;
            }
            default:
                return;
        }
    }
    /**
     * auth_refresh: renew the ticket in-band. One renewal per socket at a time; while a backoff is pending (an earlier
     * renewal could not extend the ticket) the announcement is answered when the backoff ends, never at once, but
     * never later than REAUTH_LAST_TRY_MS before the expiry it announces.
     */
    onAuthRefresh(p) {
        const before = Number(p?.beforeMs);
        if (Number.isFinite(before) && before > 0) {
            this.expiryAt = monoNow() + before;
            this.expiryFor = this.ticketExp;
        }
        if ((this.reauthRunningWs && this.reauthRunningWs === this.ws) || this.reauthId)
            return;
        if (this.reauthTimer) {
            // The expiry may be known only now (or be earlier than the device clock said): never wait past the last try.
            const latest = Math.max(REAUTH_MIN_MS, this.ticketLeftMs() - REAUTH_LAST_TRY_MS);
            if (this.reauthDueAt - monoNow() > latest)
                this.scheduleReauth(latest);
            return;
        }
        const wait = this.reauthNotBefore - monoNow();
        if (wait > 0) {
            this.scheduleReauth(wait);
            return;
        }
        void this.reauth();
    }
    /** Milliseconds until the current ticket expires; Infinity when unknown. */
    ticketLeftMs() {
        if (this.expiryAt > 0 && this.expiryFor === this.ticketExp)
            return this.expiryAt - monoNow();
        if (this.ticketExp > 0)
            return this.ticketExp * 1000 - Date.now(); // platform-issued wall time
        return Infinity;
    }
    scheduleReauth(wait) {
        clearTimeout(this.reauthTimer);
        this.reauthDueAt = monoNow() + wait;
        this.reauthTimer = setTimeout(() => {
            this.reauthTimer = null;
            this.reauthDueAt = 0;
            void this.reauth();
        }, wait);
    }
    async reauth() {
        const ws = this.ws;
        if (!this.canSend() || this.reauthRunningWs === ws || this.reauthId)
            return;
        this.reauthRunningWs = ws;
        let token;
        try {
            token = await this.freshToken();
        }
        catch {
            if (this.reauthRunningWs === ws)
                this.reauthRunningWs = null;
            if (this.ws === ws && this.canSend())
                this.reauthBackoff(); // the host could not give a token now
            return;
        }
        if (this.reauthRunningWs === ws)
            this.reauthRunningWs = null;
        if (this.ws !== ws || !this.canSend() || this.closedByApp)
            return;
        if (token === this.ticketToken) {
            // Still the token that minted the current ticket: a reauth with it renews nothing (the platform would answer
            // with the same expiry and announce auth_refresh again). Ask the runtime again later (at the latest shortly
            // before the expiry); if the ticket expires first, the platform closes the connection and the resume uses a
            // fresh token.
            this.reauthBackoff();
            return;
        }
        const id = this.nextRequestId("a");
        this.reauthId = id;
        this.reauthToken = token;
        this.reauthPrevExp = this.ticketExp;
        // Only a first renewal jumps the control queue; a repeated one waits behind subscribe / topic_fetch / resume.
        const queued = this.sendControl("reauth", () => this.rawSend({ type: "reauth", request_id: id, payload: { token } }), () => this.reauthId === id, this.reauthStreak === 0);
        if (!queued) {
            this.reauthId = "";
            this.reauthBackoff();
            return;
        }
        // An unanswered reauth must not block later renewals.
        clearTimeout(this.reauthTimer);
        this.reauthTimer = setTimeout(() => {
            this.reauthTimer = null;
            if (this.reauthId !== id)
                return;
            this.reauthId = "";
            this.reauthBackoff();
        }, this.opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    }
    /** error{code} answering the outstanding reauth. */
    onReauthError(p) {
        this.reauthId = "";
        clearTimeout(this.reauthTimer);
        this.reauthTimer = null;
        const code = String(p?.code ?? "");
        if (code === "auth_expired" || code === "auth_invalid") {
            // The token was refused: resume with a fresh token.
            this.forceToken = true;
            this.dropConnection();
            return;
        }
        this.reauthBackoff(Math.max(0, Number(p?.retryAfterMs) || 0));
    }
    /**
     * Waits before the next renewal attempt: at least REAUTH_BASE_MS plus jitter, doubling up to REAUTH_CAP_MS, but
     * at most a quarter of the ticket's remaining lifetime (never below REAUTH_MIN_MS) and never past the last try
     * REAUTH_LAST_TRY_MS before the expiry. Asks again by itself at most REAUTH_TRIES times per episode, plus that last
     * try; after that only a later auth_refresh or the resume after the ticket expired renews it. A server
     * `retryAfterMs` is always honoured.
     */
    reauthBackoff(floorMs = 0) {
        this.reauthStreak = Math.min(this.reauthStreak + 1, 16);
        const span = REAUTH_BASE_MS * 2 ** Math.min(this.reauthStreak - 1, 10);
        let wait = Math.min(REAUTH_CAP_MS, REAUTH_BASE_MS + Math.floor(this.random() * span));
        const left = this.ticketLeftMs();
        let lastTry = false;
        if (Number.isFinite(left)) {
            const untilLast = left - REAUTH_LAST_TRY_MS;
            wait = Math.min(wait, Math.max(REAUTH_MIN_MS, Math.floor(left / 4)));
            if (untilLast >= REAUTH_MIN_MS && (wait > untilLast || this.reauthStreak > REAUTH_TRIES)) {
                wait = untilLast;
                lastTry = this.reauthStreak > REAUTH_TRIES;
            }
        }
        wait = Math.max(floorMs, wait);
        this.reauthNotBefore = monoNow() + wait;
        clearTimeout(this.reauthTimer);
        this.reauthTimer = null;
        this.reauthDueAt = 0;
        if ((this.reauthStreak > REAUTH_TRIES && !lastTry) || !this.canSend() || left <= 0)
            return;
        this.scheduleReauth(wait);
    }
    scheduleAck() {
        if (this.delivered <= this.ackSent)
            return;
        if (this.delivered - this.ackSent >= this.ackEvery) {
            this.flushAck();
            return;
        }
        if (!this.ackTimer)
            this.ackTimer = setTimeout(() => this.flushAck(), this.ackIntervalMs);
    }
    flushAck() {
        clearTimeout(this.ackTimer);
        this.ackTimer = null;
        if (this.delivered <= this.ackSent)
            return;
        if (this.rawSend({ type: "ack", request_id: "", payload: { upTo: this.delivered } }))
            this.ackSent = this.delivered;
    }
    onUnexpectedClose(code, reason) {
        this.detachSocket();
        if (this.closedByApp)
            return;
        const err = this.closeError(code, reason, this.busyAfterMs);
        this.busyAfterMs = 0;
        if (err && TERMINAL.has(err.code)) {
            this.shutdown(err);
            return;
        }
        void this.reconnect(err?.retryAfterMs ?? 0);
    }
    /**
     * Waits `ms`. The network coming back or the page becoming visible ends the wait early, but never before
     * `floorMs` (a server-given retryAfterMs); close and abort end it at once.
     */
    backoffWait(ms, floorMs = 0) {
        return new Promise((r) => {
            const start = monoNow();
            let t;
            const done = () => {
                clearTimeout(t);
                this.wake = null;
                this.wakeHard = null;
                r();
            };
            t = setTimeout(done, ms);
            this.wake = () => {
                const left = floorMs - (monoNow() - start);
                if (left <= 0) {
                    done();
                    return;
                }
                clearTimeout(t);
                t = setTimeout(done, left);
            };
            this.wakeHard = done;
        });
    }
    /** Whether a fresh runtime token can be obtained (`refreshToken` option or the Builda runtime). */
    canRefreshToken() {
        return this.tokenSource() !== null;
    }
    /**
     * The first connect. Retryable failures (unavailable / busy / draining, server_busy, network errors,
     * closes 4000 / 4010 / 4011) are retried with the reconnect backoff until success, a terminal error,
     * the optional `connectTimeoutMs` deadline or `signal`. An auth failure is retried once with a fresh
     * token when one can be obtained; otherwise it is terminal.
     */
    async firstConnect() {
        if (!this.token && !this.canRefreshToken()) {
            // No runtime token and nowhere to get one: an auth error here, instead of a socket the platform can only reject.
            throw new LogicCallError("auth_invalid", "no runtime token: pass the result of Builda.requestToken()");
        }
        const signal = this.opts.signal;
        const limit = Number(this.opts.connectTimeoutMs);
        const deadline = limit > 0 ? monoNow() + limit : Infinity;
        const onAbort = () => this.wakeHard?.();
        signal?.addEventListener?.("abort", onAbort);
        let n = 0;
        let refreshed = false;
        /** Last failure that said something about the endpoint (not an attempt cut short by the overall deadline). */
        let lastCode = "";
        try {
            for (;;) {
                if (signal?.aborted)
                    throw new LogicCallError("closed", "connect aborted");
                let err;
                try {
                    // No runtime token yet (e.g. connect got a failed requestToken() result): ask the refresh source first. A
                    // refresh that fails is retryable (`unavailable` / `timeout`) and goes through the backoff below.
                    if (!this.token)
                        await this.freshToken();
                    await this.open(false, { deadline, signal });
                    return;
                }
                catch (e) {
                    err = e instanceof LogicCallError ? e : new LogicCallError("unavailable");
                }
                if (!CUT_SHORT.has(err))
                    lastCode = err.code;
                if (signal?.aborted)
                    throw new LogicCallError("closed", "connect aborted");
                if ((err.code === "auth_expired" || err.code === "auth_invalid") && !refreshed && this.canRefreshToken()) {
                    refreshed = true;
                    try {
                        await this.freshToken();
                        continue;
                    }
                    catch (e) {
                        // A refresh that timed out is retryable (the host may answer later); anything else ends here.
                        if (!(e instanceof LogicCallError) || !e.retryable)
                            throw err;
                        refreshed = false;
                        err = e;
                    }
                }
                if (TERMINAL.has(err.code) || ERROR_TABLE[err.code]?.retryable !== true)
                    throw err;
                const jitter = Math.floor(this.random() * Math.min(RECONNECT_CAP_MS, RECONNECT_BASE_MS * 2 ** n));
                n = Math.min(n + 1, 16);
                const wait = Math.max(err.retryAfterMs ?? 0, jitter);
                if (monoNow() + wait >= deadline) {
                    const detail = lastCode || err.code;
                    throw new LogicCallError("timeout", `connect gave up: ${detail}`, undefined, true, undefined, undefined, detail);
                }
                await this.backoffWait(wait, err.retryAfterMs ?? 0);
            }
        }
        finally {
            signal?.removeEventListener?.("abort", onAbort);
        }
    }
    /**
     * subscribe with retries: `error{unavailable|busy}` (or a timeout) is a valid answer while the topic
     * is not ready on the platform. Retries with jittered backoff (cap 10 s) and emits `topicPending` each time,
     * until it is answered by `subscribed`, a non-retryable error, the app unsubscribes or closes.
     */
    async subscribeRetrying(topic, onAnswer, live = () => this.wanted.has(topic)) {
        for (let attempt = 1;; attempt++) {
            try {
                return await this.request("subscribe", { topic }, "control", onAnswer);
            }
            catch (e) {
                const err = e instanceof LogicCallError ? e : new LogicCallError("unavailable");
                if (!SUBSCRIBE_RETRY.has(err.code) || this.closedByApp)
                    throw err;
                if (!live())
                    throw new LogicCallError("invalid_request", "unsubscribed before the subscription was confirmed");
                const cap = Math.min(SUBSCRIBE_RETRY_CAP_MS, SUBSCRIBE_RETRY_BASE_MS * 2 ** Math.min(attempt - 1, 10));
                const wait = Math.max(err.retryAfterMs ?? 0, Math.floor(this.random() * cap));
                this.emit("topicPending", { topic, code: err.code, attempt, retryInMs: wait });
                await this.sleep(wait);
                if (this.closedByApp)
                    throw new LogicCallError("closed");
                if (!live())
                    throw new LogicCallError("invalid_request", "unsubscribed before the subscription was confirmed");
            }
        }
    }
    /**
     * Unsolicited `subscribed{topic:"aud:…", tepoch, nextSeq}` after the platform (re)registered the
     * audience: the current position, so notifications missed while disconnected are fetched.
     */
    applyAudiencePosition(p) {
        const topic = String(p.topic);
        const tepoch = String(p.tepoch ?? "");
        const next = Number(p.nextSeq ?? 1);
        if (!Number.isFinite(next))
            return;
        const st = this.topics.get(topic);
        if (!st) {
            this.topics.set(topic, this.newTopicState("must-deliver", tepoch, Math.max(0, next - 1)));
            return;
        }
        if (st.tepoch && tepoch && st.tepoch !== tepoch) {
            clearTimeout(st.fetchTimer);
            st.fetchTimer = null;
            st.tepoch = tepoch;
            st.last = st.head = Math.max(0, next - 1);
            this.emit("topicReset", { topic, reason: "epoch_changed" });
            return;
        }
        if (!st.tepoch)
            st.tepoch = tepoch;
        st.head = Math.max(st.head, next - 1);
        if (st.head > st.last)
            this.requestTopicFetch(topic, st);
    }
    /** setTimeout as a promise, released early when the client closes. */
    sleep(ms) {
        return new Promise((resolve) => {
            const release = () => {
                clearTimeout(t);
                this.sleeps.delete(release);
                resolve();
            };
            const t = setTimeout(release, ms);
            this.sleeps.add(release);
        });
    }
    /**
     * Reconnects until it succeeds or the app closes: full-jitter backoff, no attempt limit. A trigger that
     * arrives while a reconnect runs (goaway or close right after auth_ok) is remembered, never dropped.
     */
    async reconnect(minDelayMs) {
        if (this.closedByApp)
            return;
        if (this.reconnecting) {
            this.reconnectAgain = true;
            this.reconnectAgainFloorMs = Math.max(this.reconnectAgainFloorMs, minDelayMs);
            return;
        }
        this.reconnecting = true;
        this.reconnectAgain = false;
        this.reconnectAgainFloorMs = 0;
        this.emit("connection", "reconnecting");
        // A connection that ended quickly (e.g. repeated goaway right after auth_ok) keeps backing off.
        if (monoNow() - this.authedAt >= STABLE_CONNECTION_MS)
            this.reconnectStreak = 0;
        let floor = minDelayMs;
        try {
            while (!this.closedByApp) {
                if (this.reconnectAgain) {
                    floor = Math.max(floor, this.reconnectAgainFloorMs);
                    this.reconnectAgain = false;
                    this.reconnectAgainFloorMs = 0;
                }
                const jitter = Math.floor(this.random() * Math.min(RECONNECT_CAP_MS, RECONNECT_BASE_MS * 2 ** this.reconnectStreak));
                this.reconnectStreak = Math.min(this.reconnectStreak + 1, 16);
                await this.backoffWait(Math.max(floor, jitter), floor);
                floor = 0;
                if (this.closedByApp)
                    return;
                try {
                    await this.open(true);
                    if (this.reconnectAgain || !this.canSend()) {
                        // The new socket was lost in the same tick as auth_ok (goaway, close): go round again,
                        // still backing off (the streak resets only after a stable connection).
                        continue;
                    }
                    this.emit("connection", "resumed");
                    return;
                }
                catch (e) {
                    const err = e instanceof LogicCallError ? e : new LogicCallError("unavailable");
                    if ((err.code === "auth_expired" || err.code === "auth_invalid") && !this.forceToken) {
                        // The ticket expired or was refused (e.g. signed with a key the platform retired): resume the
                        // same session with a fresh token.
                        this.forceToken = true;
                        this.reconnectStreak = 0;
                        continue;
                    }
                    if (err.code === "auth_expired" && this.canRefreshToken()) {
                        // A fresh token was refused as expired too (e.g. the runtime handed out one about to expire): ask for
                        // another one after a bounded, jittered backoff. Only auth_invalid (the token is wrong) ends the client.
                        const span = Math.min(AUTH_RETRY_CAP_MS, AUTH_RETRY_BASE_MS * 2 ** Math.min(this.authRetries, 10));
                        this.authRetries += 1;
                        floor = Math.floor(span / 2 + this.random() * (span / 2));
                        continue;
                    }
                    // invalid_request: the refresh source returned something that is not a token (a programming error).
                    if (TERMINAL.has(err.code) || err.code === "auth_expired" || err.code === "session_resume_failed" || err.code === "invalid_request") {
                        this.shutdown(err);
                        return;
                    }
                    if (err.retryAfterMs)
                        floor = err.retryAfterMs;
                }
            }
        }
        finally {
            this.reconnecting = false;
        }
    }
}
