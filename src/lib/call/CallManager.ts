/**
 * WebRTC mesh call (voice, camera video and screen sharing, up to MAX_CALL people), signaled through Firestore:
 *
 * groups/{gid}/calls/live                       → { active, startedBy, startedAt }
 * groups/{gid}/calls/live/participants/{uid}    → { name, photo, session, muted, sharing, lastSeen }
 * groups/{gid}/calls/live/signals/{id}          → { from, to, fromSession, toSession, type, sdp?, candidate?, ts }
 *
 * Like Meet / Zoom clients: each connection has fixed lanes (audio, camera, screen) set up once, so turning the
 * camera or screen share on and off just swaps the picture — no renegotiation, nothing to collide. Only the peer
 * with the lower uid ever makes offers; video quality adapts to the number of people; VP9 is preferred.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  addDoc,
  type Unsubscribe,
} from 'firebase/firestore'
import { fs } from '../firebase'
import { uid as makeId } from '../utils'

export interface CallParticipant {
  uid: string
  name: string
  photo?: string | null
  muted: boolean
  sharing: boolean
  speaking: boolean
  level: number
  connection: RTCPeerConnectionState | 'self'
  stream?: MediaStream
  screen?: MediaStream
  /** camera video, when they turned it on */
  video?: MediaStream
  /** raised hand */
  hand: boolean
  /** last emoji reaction (shown for a few seconds) */
  reaction?: { emoji: string; at: number }
}

export interface CallSnapshot {
  status: 'idle' | 'joining' | 'in-call' | 'error'
  error?: string
  participants: CallParticipant[]
  muted: boolean
  sharing: boolean
  camera: boolean
  hand: boolean
  /** when this device joined (for the call timer) */
  joinedAt?: number
  activeSpeaker?: string
  /** the browser blocked call audio until the user taps */
  audioBlocked?: boolean
}

interface Peer {
  pc: RTCPeerConnection
  session: string
  /**
   * Only ONE side of each connection ever makes offers (the one with the smaller id), so two offers can never
   * cross. The other side asks for one ("please-offer") when it needs a change.
   */
  offerer: boolean
  makingOffer: boolean
  pendingCandidates: RTCIceCandidateInit[]
  audio?: HTMLAudioElement
  stream?: MediaStream
  /** fixed video lanes, set up once: camera and screen are switched by swapping the picture, never renegotiated */
  cameraTx?: RTCRtpTransceiver
  screenTx?: RTCRtpTransceiver
  cameraIn?: MediaStream
  screenIn?: MediaStream
  analyser?: AnalyserNode
  watchdog?: ReturnType<typeof setInterval>
  lastAsk?: number
  negotiate?: () => Promise<void>
}

interface RemoteInfo {
  uid: string
  name: string
  photo?: string | null
  session: string
  muted: boolean
  sharing: boolean
  camera?: boolean
  hand?: boolean
  reaction?: string | null
  reactionAt?: number
  cameraStreamId?: string | null
  screenStreamId?: string | null
  lastSeen?: number
}

const STALE_MS = 45_000
/** most people in one call: every phone sends its audio (and video) to everyone else */
export const MAX_CALL = 8

/**
 * Like Meet / Zoom: video quality adapts to how many people are in the call, so phones and slow
 * connections keep up (each extra person means one more upload in a peer-to-peer call).
 */
function videoQuality(peers: number) {
  if (peers <= 1) return { maxBitrate: 1_200_000, scaleResolutionDownBy: 1, maxFramerate: 30 }
  if (peers <= 3) return { maxBitrate: 600_000, scaleResolutionDownBy: 1.5, maxFramerate: 24 }
  return { maxBitrate: 250_000, scaleResolutionDownBy: 2.5, maxFramerate: 15 }
}

/** Prefer the modern codecs Meet uses (VP9, then VP8 / H.264) where the browser offers them. */
function preferCodecs(t: RTCRtpTransceiver) {
  try {
    const caps = RTCRtpSender.getCapabilities?.('video')?.codecs
    if (!caps || !('setCodecPreferences' in t)) return
    const rank = (m: string) => (/vp9/i.test(m) ? 0 : /vp8/i.test(m) ? 1 : /h264/i.test(m) ? 2 : 3)
    t.setCodecPreferences([...caps].sort((a, b) => rank(a.mimeType) - rank(b.mimeType)))
  } catch {
    /* older browser: keep its default */
  }
}

async function tuneVideo(sender: RTCRtpSender, peers: number) {
  try {
    const params = sender.getParameters()
    if (!params.encodings?.length) params.encodings = [{}]
    Object.assign(params.encodings[0], videoQuality(peers))
    await sender.setParameters(params)
  } catch {
    /* not negotiated yet: tuned again on the next change */
  }
}

export function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }]
  const turn = import.meta.env.VITE_TURN_URLS as string | undefined
  if (turn) {
    servers.push({
      urls: turn.split(',').map((s) => s.trim()).filter(Boolean),
      username: import.meta.env.VITE_TURN_USERNAME,
      credential: import.meta.env.VITE_TURN_CREDENTIAL,
    })
  }
  return servers
}

/**
 * Default STUN + build-time TURN, plus the TURN relay the server hands out (/api/turn). Without a relay, friends on
 * different networks (e.g. mobile data vs Wi-Fi) often connect but hear nothing.
 */
export async function loadIceServers(): Promise<RTCIceServer[]> {
  const base = iceServers()
  try {
    const apiBase = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '')
    const res = await fetch(`${apiBase}/api/turn`, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) return base
    const data = (await res.json()) as { iceServers?: RTCIceServer[] }
    return [...base, ...(data.iceServers ?? [])]
  } catch {
    return base
  }
}

export class CallManager {
  private session = makeId()
  private peers = new Map<string, Peer>()
  private remotes = new Map<string, RemoteInfo>()
  private unsubs: Unsubscribe[] = []
  private local?: MediaStream
  private screen?: MediaStream
  private audioCtx?: AudioContext
  private localAnalyser?: AnalyserNode
  private levels = new Map<string, number>()
  private heartbeat?: ReturnType<typeof setInterval>
  private meter?: ReturnType<typeof setInterval>
  private state: CallSnapshot = { status: 'idle', participants: [], muted: false, sharing: false, camera: false, hand: false }
  private myReaction?: { emoji: string; at: number }
  private camera?: MediaStream
  private ice: RTCIceServer[] = iceServers()
  private listeners = new Set<(s: CallSnapshot) => void>()

  constructor(
    public readonly gid: string,
    private me: { uid: string; name: string; photo?: string | null },
  ) {}

  subscribe(fn: (s: CallSnapshot) => void) {
    this.listeners.add(fn)
    fn(this.state)
    return () => this.listeners.delete(fn)
  }

  get snapshot() {
    return this.state
  }

  private base = () => doc(fs(), 'groups', this.gid, 'calls', 'live')
  private participantsCol = () => collection(this.base(), 'participants')
  private signalsCol = () => collection(this.base(), 'signals')

  async join() {
    this.patch({ status: 'joining' })
    try {
      this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch {
      this.patch({ status: 'error', error: 'Microphone access was blocked. Allow the mic and try again.' })
      throw new Error('mic')
    }
    this.audioCtx = new AudioContext()
    this.localAnalyser = this.analyse(this.local)
    this.ice = await loadIceServers()

    await this.cleanupMySignals()
    const inCall = (await getDocs(this.participantsCol())).docs.filter((d) => d.id !== this.me.uid && Date.now() - (d.data().lastSeen ?? 0) < STALE_MS)
    if (inCall.length >= MAX_CALL) {
      this.local.getTracks().forEach((t) => t.stop())
      this.patch({ status: 'error', error: `This call is full (max ${MAX_CALL} people).` })
      throw new Error('full')
    }
    await setDoc(this.base(), { active: true, startedBy: this.me.uid, startedAt: serverTimestamp() }, { merge: true })
    await this.writePresence()

    // Participants: create peers for new people, drop peers for people who left.
    this.unsubs.push(
      onSnapshot(this.participantsCol(), (snap) => {
        const seen = new Set<string>()
        for (const d of snap.docs) {
          const info = { uid: d.id, ...(d.data() as Omit<RemoteInfo, 'uid'>) }
          if (info.uid === this.me.uid) continue
          if (info.lastSeen && Date.now() - info.lastSeen > STALE_MS) {
            deleteDoc(d.ref).catch(() => {}) // tab crashed without cleanup
            continue
          }
          seen.add(info.uid)
          this.remotes.set(info.uid, info)
          const existing = this.peers.get(info.uid)
          if (existing && existing.session !== info.session) this.closePeer(info.uid)
          if (!this.peers.has(info.uid)) this.createPeer(info.uid, info.session)
        }
        for (const id of [...this.peers.keys()]) if (!seen.has(id)) this.closePeer(id)
        for (const id of [...this.remotes.keys()]) if (!seen.has(id)) this.remotes.delete(id)
        this.emit()
      }),
    )

    // Signals addressed to me (this session).
    this.unsubs.push(
      onSnapshot(query(this.signalsCol(), where('to', '==', this.me.uid)), (snap) => {
        const added = snap
          .docChanges()
          .filter((c) => c.type === 'added')
          .map((c) => ({ ref: c.doc.ref, ...(c.doc.data() as any) }))
          .sort((a, b) => a.ts - b.ts)
        for (const s of added) {
          deleteDoc(s.ref).catch(() => {})
          if (s.toSession !== this.session) continue
          this.handleSignal(s).catch((e) => console.warn('[call] signal error', e))
        }
      }),
    )

    this.heartbeat = setInterval(() => updateDoc(doc(this.participantsCol(), this.me.uid), { lastSeen: Date.now() }).catch(() => {}), 15_000)
    this.meter = setInterval(() => this.measure(), 150)
    this.patch({ status: 'in-call', joinedAt: Date.now() })
    window.addEventListener('beforeunload', this.onUnload)
  }

  private onUnload = () => {
    this.leave()
  }

  private async writePresence() {
    await setDoc(doc(this.participantsCol(), this.me.uid), {
      name: this.me.name,
      photo: this.me.photo ?? null,
      session: this.session,
      muted: this.state.muted,
      sharing: this.state.sharing,
      camera: this.state.camera,
      hand: this.state.hand,
      cameraStreamId: this.camera?.id ?? null,
      screenStreamId: this.screen?.id ?? null,
      lastSeen: Date.now(),
    })
  }

  private async cleanupMySignals() {
    const [from, to] = await Promise.all([
      getDocs(query(this.signalsCol(), where('from', '==', this.me.uid))),
      getDocs(query(this.signalsCol(), where('to', '==', this.me.uid))),
    ])
    const batch = writeBatch(fs())
    ;[...from.docs, ...to.docs].forEach((d) => batch.delete(d.ref))
    await batch.commit().catch(() => {})
  }

  private send(to: string, data: Record<string, unknown>) {
    const remote = this.remotes.get(to)
    if (!remote) return
    return addDoc(this.signalsCol(), {
      from: this.me.uid,
      to,
      fromSession: this.session,
      toSession: remote.session,
      ts: Date.now() + Math.random() / 1000,
      ...data,
    })
  }

  private createPeer(remoteUid: string, session: string) {
    const pc = new RTCPeerConnection({ iceServers: this.ice })
    const offerer = this.me.uid < remoteUid
    const peer: Peer = { pc, session, offerer, makingOffer: false, pendingCandidates: [] }
    this.peers.set(remoteUid, peer)

    this.local?.getTracks().forEach((t) => pc.addTrack(t, this.local!))
    // the offerer creates the two video lanes; the other side adopts them when the first offer arrives
    if (offerer) this.useLanes(peer, pc.addTransceiver('video', { direction: 'sendrecv' }), pc.addTransceiver('video', { direction: 'sendrecv' }))

    const negotiate = async () => {
      if (!peer.offerer) return this.askForOffer(remoteUid, peer)
      if (peer.makingOffer || pc.signalingState !== 'stable') return
      try {
        peer.makingOffer = true
        await pc.setLocalDescription()
        await this.send(remoteUid, { type: 'description', sdp: JSON.stringify(pc.localDescription) })
      } catch (e) {
        console.warn('[call] negotiation failed', e)
      } finally {
        peer.makingOffer = false
      }
    }
    peer.negotiate = negotiate
    pc.onnegotiationneeded = negotiate
    // safety net: if the call never got going (a lost message), ask again every few seconds
    peer.watchdog = setInterval(() => {
      if (pc.signalingState === 'stable' && !pc.remoteDescription) void negotiate()
    }, 3000)
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) this.send(remoteUid, { type: 'candidate', candidate: JSON.stringify(candidate.toJSON()) })
    }
    pc.ontrack = ({ track, streams }) => {
      if (track.kind === 'audio') {
        const stream = streams[0] ?? new MediaStream([track])
        peer.stream = stream
        if (!peer.audio) {
          peer.audio = new Audio()
          peer.audio.autoplay = true
        }
        peer.audio.srcObject = stream
        peer.audio.play().catch((e) => {
          // phones can block sound that starts without a tap — the call panel then shows "Tap to hear"
          if ((e as Error).name === 'NotAllowedError') this.patch({ audioBlocked: true })
        })
        peer.analyser = this.analyse(stream)
      } else {
        // video lanes: shown whenever pictures arrive (a muted track means nothing is being sent)
        track.onmute = () => this.emit()
        track.onunmute = () => this.emit()
      }
      this.emit()
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        if (peer.offerer) pc.restartIce()
        else this.askForOffer(remoteUid, peer, true)
      }
      this.emit()
    }
  }

  /** Take these two video transceivers as this connection's camera and screen lanes and put our current pictures in. */
  private useLanes(peer: Peer, cam: RTCRtpTransceiver, scr: RTCRtpTransceiver) {
    peer.cameraTx = cam
    peer.screenTx = scr
    cam.direction = 'sendrecv'
    scr.direction = 'sendrecv'
    preferCodecs(cam)
    peer.cameraIn = new MediaStream([cam.receiver.track])
    peer.screenIn = new MediaStream([scr.receiver.track])
    void cam.sender.replaceTrack(this.camera?.getVideoTracks()[0] ?? null).catch(() => {})
    void scr.sender.replaceTrack(this.screen?.getVideoTracks()[0] ?? null).catch(() => {})
    this.retune()
  }

  private askForOffer(remoteUid: string, peer: Peer, restartIce = false) {
    if (peer.lastAsk && Date.now() - peer.lastAsk < 2000) return
    peer.lastAsk = Date.now()
    void this.send(remoteUid, { type: 'please-offer', restartIce })
  }

  private async handleSignal(s: { from: string; fromSession: string; type: string; sdp?: string; candidate?: string; restartIce?: boolean }) {
    let peer = this.peers.get(s.from)
    if (!peer || peer.session !== s.fromSession) {
      // The participant snapshot may not have arrived yet.
      const remote = this.remotes.get(s.from)
      if (!remote || remote.session !== s.fromSession) this.remotes.set(s.from, { uid: s.from, name: remote?.name ?? 'Friend', session: s.fromSession, muted: false, sharing: false })
      if (peer) this.closePeer(s.from)
      this.createPeer(s.from, s.fromSession)
      peer = this.peers.get(s.from)!
    }
    const { pc } = peer
    if (s.type === 'please-offer') {
      if (!peer.offerer) return
      if (s.restartIce) pc.restartIce()
      await peer.negotiate?.()
    } else if (s.type === 'description' && s.sdp) {
      const description = JSON.parse(s.sdp) as RTCSessionDescriptionInit
      // only the offerer sends offers, so an offer reaching the offerer is stale: ignore it
      if (description.type === 'offer' && peer.offerer) return
      if (description.type === 'answer' && pc.signalingState !== 'have-local-offer') return
      await pc.setRemoteDescription(description)
      for (const c of peer.pendingCandidates.splice(0)) await pc.addIceCandidate(c).catch(() => {})
      if (description.type === 'offer') {
        if (!peer.cameraTx) {
          // adopt the offerer's two video lanes (in the order they were made) as ours too
          const vids = pc.getTransceivers().filter((t) => t.receiver.track.kind === 'video' && t.mid != null)
          if (vids.length >= 2) this.useLanes(peer, vids[0], vids[1])
        }
        await pc.setLocalDescription()
        await this.send(s.from, { type: 'description', sdp: JSON.stringify(pc.localDescription) })
      }
    } else if (s.type === 'candidate' && s.candidate) {
      const c = JSON.parse(s.candidate) as RTCIceCandidateInit
      if (!pc.remoteDescription) peer.pendingCandidates.push(c)
      else await pc.addIceCandidate(c).catch(() => {})
    }
  }

  private closePeer(remoteUid: string) {
    const p = this.peers.get(remoteUid)
    if (!p) return
    clearInterval(p.watchdog)
    p.pc.close()
    if (p.audio) p.audio.srcObject = null
    this.peers.delete(remoteUid)
    this.levels.delete(remoteUid)
    this.retune()
  }

  /** re-apply the video quality for the current number of people */
  private retune() {
    const n = this.peers.size
    for (const p of this.peers.values()) if (this.camera && p.cameraTx) void tuneVideo(p.cameraTx.sender, n)
  }

  async startCamera() {
    if (this.camera) return
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' } })
    } catch {
      this.patch({ error: 'Camera access was blocked. Allow the camera to turn on video.' })
      return
    }
    const track = stream.getVideoTracks()[0]
    if ('contentHint' in track) track.contentHint = 'motion'
    track.onended = () => this.stopCamera()
    this.camera = stream
    // just put the picture into each camera lane: nothing to renegotiate, so nothing can collide
    await Promise.all([...this.peers.values()].map((p) => p.cameraTx?.sender.replaceTrack(track).catch(() => {})))
    this.retune()
    this.patch({ camera: true })
    updateDoc(doc(this.participantsCol(), this.me.uid), { camera: true, cameraStreamId: stream.id }).catch(() => {})
  }

  toggleHand() {
    const hand = !this.state.hand
    this.patch({ hand })
    updateDoc(doc(this.participantsCol(), this.me.uid), { hand }).catch(() => {})
  }

  /** a quick emoji everyone sees on your tile for a few seconds */
  react(emoji: string) {
    const at = Date.now()
    this.myReaction = { emoji, at }
    this.emit()
    updateDoc(doc(this.participantsCol(), this.me.uid), { reaction: emoji, reactionAt: at }).catch(() => {})
    setTimeout(() => this.emit(), 4200)
  }

  stopCamera() {
    if (!this.camera) return
    this.camera.getTracks().forEach((t) => t.stop())
    this.camera = undefined
    for (const p of this.peers.values()) void p.cameraTx?.sender.replaceTrack(null).catch(() => {})
    this.patch({ camera: false })
    updateDoc(doc(this.participantsCol(), this.me.uid), { camera: false, cameraStreamId: null }).catch(() => {})
  }

  private analyse(stream: MediaStream) {
    if (!this.audioCtx) return undefined
    try {
      const src = this.audioCtx.createMediaStreamSource(stream)
      const an = this.audioCtx.createAnalyser()
      an.fftSize = 512
      src.connect(an)
      return an
    } catch {
      return undefined
    }
  }

  private level(an?: AnalyserNode) {
    if (!an) return 0
    const buf = new Uint8Array(an.fftSize)
    an.getByteTimeDomainData(buf)
    let sum = 0
    for (const v of buf) sum += ((v - 128) / 128) ** 2
    return Math.sqrt(sum / buf.length)
  }

  private measure() {
    if (this.audioCtx?.state === 'suspended') this.audioCtx.resume().catch(() => {})
    const smooth = (id: string, v: number) => this.levels.set(id, (this.levels.get(id) ?? 0) * 0.6 + v * 0.4)
    smooth(this.me.uid, this.state.muted ? 0 : this.level(this.localAnalyser))
    for (const [id, p] of this.peers) smooth(id, this.level(p.analyser))
    this.emit()
  }

  /** Called from a tap: start any remote audio the browser refused to autoplay. */
  async unlockAudio() {
    await this.audioCtx?.resume().catch(() => {})
    let ok = true
    for (const p of this.peers.values()) {
      if (p.audio) await p.audio.play().catch(() => (ok = false))
    }
    if (ok) this.patch({ audioBlocked: false })
  }

  toggleMute() {
    const muted = !this.state.muted
    this.local?.getAudioTracks().forEach((t) => (t.enabled = !muted))
    this.patch({ muted })
    updateDoc(doc(this.participantsCol(), this.me.uid), { muted }).catch(() => {})
  }

  async startShare() {
    if (this.screen) return
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false })
    } catch {
      return // user cancelled
    }
    this.screen = stream
    const track = stream.getVideoTracks()[0]
    if ('contentHint' in track) track.contentHint = 'detail' // sharp text over smooth motion
    track.onended = () => this.stopShare()
    await Promise.all([...this.peers.values()].map((p) => p.screenTx?.sender.replaceTrack(track).catch(() => {})))
    this.patch({ sharing: true })
    updateDoc(doc(this.participantsCol(), this.me.uid), { sharing: true, screenStreamId: stream.id }).catch(() => {})
  }

  stopShare() {
    if (!this.screen) return
    this.screen.getTracks().forEach((t) => t.stop())
    this.screen = undefined
    for (const p of this.peers.values()) void p.screenTx?.sender.replaceTrack(null).catch(() => {})
    this.patch({ sharing: false })
    updateDoc(doc(this.participantsCol(), this.me.uid), { sharing: false, screenStreamId: null }).catch(() => {})
  }

  get localScreen() {
    return this.screen
  }

  async leave() {
    window.removeEventListener('beforeunload', this.onUnload)
    clearInterval(this.heartbeat)
    clearInterval(this.meter)
    this.unsubs.forEach((u) => u())
    this.unsubs = []
    for (const id of [...this.peers.keys()]) this.closePeer(id)
    this.local?.getTracks().forEach((t) => t.stop())
    this.screen?.getTracks().forEach((t) => t.stop())
    this.screen = undefined
    this.camera?.getTracks().forEach((t) => t.stop())
    this.camera = undefined
    this.audioCtx?.close().catch(() => {})
    this.patch({ status: 'idle', participants: [], sharing: false, camera: false, hand: false, joinedAt: undefined })
    try {
      await deleteDoc(doc(this.participantsCol(), this.me.uid))
      await this.cleanupMySignals()
      const left = await getDocs(this.participantsCol())
      if (left.empty) {
        // last one out cleans up the whole call
        const sig = await getDocs(this.signalsCol())
        const batch = writeBatch(fs())
        sig.docs.forEach((d) => batch.delete(d.ref))
        batch.delete(this.base())
        await batch.commit()
      }
    } catch (e) {
      console.warn('[call] cleanup failed', e)
    }
  }

  private patch(p: Partial<CallSnapshot>) {
    this.state = { ...this.state, ...p }
    this.emit()
  }

  private emit() {
    const THRESH = 0.02
    const participants: CallParticipant[] = []
    const myLevel = this.levels.get(this.me.uid) ?? 0
    if (this.state.status === 'in-call') {
      participants.push({
        uid: this.me.uid,
        name: this.me.name,
        photo: this.me.photo,
        muted: this.state.muted,
        sharing: this.state.sharing,
        speaking: myLevel > THRESH,
        level: myLevel,
        connection: 'self',
        screen: this.screen,
        video: this.camera,
        hand: this.state.hand,
        reaction: this.myReaction && Date.now() - this.myReaction.at < 4000 ? this.myReaction : undefined,
      })
    }
    for (const [id, p] of this.peers) {
      const r = this.remotes.get(id)
      const lvl = this.levels.get(id) ?? 0
      const live = (s?: MediaStream) => (s && s.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted) ? s : undefined)
      const video = r?.camera ? live(p.cameraIn) : undefined
      const screen = r?.sharing ? live(p.screenIn) : undefined
      participants.push({
        uid: id,
        name: r?.name ?? 'Friend',
        photo: r?.photo,
        muted: r?.muted ?? false,
        sharing: !!screen,
        speaking: lvl > THRESH,
        level: lvl,
        connection: p.pc.connectionState,
        stream: p.stream,
        screen,
        video,
        hand: !!r?.hand,
        reaction: r?.reaction && r.reactionAt && Date.now() - r.reactionAt < 4000 ? { emoji: r.reaction, at: r.reactionAt } : undefined,
      })
    }
    const loudest = participants.filter((p) => p.speaking).sort((a, b) => b.level - a.level)[0]
    this.state = { ...this.state, participants, activeSpeaker: loudest?.uid }
    this.listeners.forEach((l) => l(this.state))
  }
}

/** Watch whether a call is currently running in a group (for the "Join call" button). */
export function watchCall(gid: string, cb: (count: number) => void) {
  return onSnapshot(collection(fs(), 'groups', gid, 'calls', 'live', 'participants'), (s) =>
    cb(s.docs.filter((d) => !d.data().lastSeen || Date.now() - d.data().lastSeen < STALE_MS).length),
  )
}
