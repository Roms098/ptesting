import { ONLINE_SDK_VERSION } from './sdk-meta.js'
import type { RoomNetworkStatus } from './types.js'

type GatewayResult = 'ok' | 'failed' | 'timeout' | 'disconnected' | 'recovered' | 'recovery_failed' | 'ping'
type RoomResult = 'joined' | 'sample' | 'disconnected' | 'recovered' | 'recovery_failed' | 'closed' | 'migrating' | 'migrated'
export interface NetworkSample {
  schema: 1
  stage: 'gateway' | 'room'
  result: GatewayResult | RoomResult
  transport: 'websocket' | 'webrtc'
  sdk_version: string
  auth_ms?: number
  rtt_ms?: number
  jitter_ms?: number
  timeout_rate?: number
  region?: string
  cluster_id?: string
}

type Receiver = (sample: NetworkSample) => void

/** Older hosts and games without a receiver pay no sampling or timer cost. */
export function networkSampler(callback?: Receiver): NetworkSampler | undefined {
  try {
    const host = globalThis as { __cysjHost?: { onOnlineNetworkSample?: Receiver } }
    const receive = callback ?? host.__cysjHost?.onOnlineNetworkSample
    if (typeof receive === 'function') return new NetworkSampler(receive)
  } catch { /* A host may not expose its bridge. */ }
}

/** Consume existing measurements only. Room IDs stay local, including across reconnects. */
export class NetworkSampler {
  private readonly rooms = new Map<string, {
    transport: NetworkSample['transport']; next: number; count: number; migrating: boolean
  }>()
  private nextPing = 0
  private sent = 0
  private gatewayDisconnectedReported = false
  private gatewayRecoveryFailedReported = false
  constructor(private readonly receive: Receiver, private readonly now = () => performance.now()) {}

  private send(value: Omit<NetworkSample, 'schema' | 'sdk_version'>): void {
    if (this.sent >= 120) return
    this.sent++
    // Do not run host code inside a connection transition or wait for a bridge reply.
    void Promise.resolve().then(() => this.receive({ schema: 1, sdk_version: ONLINE_SDK_VERSION, ...value }))
      .catch(() => {})
  }

  gateway(result: GatewayResult, ms?: number): void {
    // A connection can produce several close/recovery callbacks while one outage is still in progress.
    // Keep one observation of each outage result and release both guards only after a successful
    // authentication or recovery, so suppressed observations never consume the shared quota.
    if (result === 'disconnected') {
      if (this.gatewayDisconnectedReported) return
      this.gatewayDisconnectedReported = true
    } else if (result === 'recovery_failed') {
      // A listener may throw after the successful recovery callback. The connection is
      // healthy, so that exception must not be sampled as a failed recovery.
      if (this.gatewayRecoveryFailedReported) return
      this.gatewayRecoveryFailedReported = true
    } else if (result === 'recovered') {
      this.gatewayDisconnectedReported = false
      this.gatewayRecoveryFailedReported = false
    } else if (result === 'ok') {
      this.gatewayDisconnectedReported = false
      this.gatewayRecoveryFailedReported = false
    }
    if (result === 'ping') {
      if (this.now() < this.nextPing) return
      this.nextPing = this.now() + 60_000
    }
    this.send({ stage: 'gateway', transport: 'websocket', result,
      ...(ms === undefined ? {} : result === 'ping' ? { rtt_ms: ms } : { auth_ms: ms }) })
  }

  joined(status: RoomNetworkStatus, transport: NetworkSample['transport']): void {
    const previous = this.rooms.get(status.roomId)
    this.rooms.set(status.roomId, { transport, count: previous?.count ?? 0, next: this.now() + 60_000, migrating: false })
    this.room(status, !previous ? 'joined' : previous.migrating ? 'migrated' : 'recovered')
  }

  room(status: RoomNetworkStatus, result: RoomResult): void {
    const state = this.rooms.get(status.roomId)
    if (!state) return
    const terminal = result === 'closed' || result === 'recovery_failed'
    if (terminal) this.rooms.delete(status.roomId)
    if (state.count >= (terminal ? 40 : 39)) return
    if (result === 'sample') {
      if (this.now() < state.next || status.status === 'reconnecting') return
      state.next = this.now() + 60_000
    }
    if (result === 'migrating') state.migrating = true
    state.count++
    this.send({ stage: 'room', result, transport: state.transport,
      ...(status.region === null ? {} : { region: status.region }),
      ...(status.clusterId === null ? {} : { cluster_id: status.clusterId }),
      ...(status.rttMs === null ? {} : { rtt_ms: status.rttMs }),
      ...(status.jitterMs === null ? {} : { jitter_ms: status.jitterMs }),
      ...(status.probeTimeoutRate === null ? {} : { timeout_rate: status.probeTimeoutRate }) })
  }
}
