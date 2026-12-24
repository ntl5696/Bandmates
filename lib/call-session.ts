import type { RealtimeChannel } from "@supabase/supabase-js";
import { callErrorMessage, callHasEnded, callHeartbeat, callPeople, iceServers, joinCall, leaveCall, RING_MS, startCall, type CallKind } from "./calls";
import { supabase } from "./supabase";

export type PeerView = {
  session: string;
  userId: string;
  stream: MediaStream;
  mic: boolean;
  camera: boolean;
  status: "connecting" | "connected" | "reconnecting" | "failed";
};

export type CallView = {
  phase: "starting" | "ringing" | "talking";
  peers: PeerView[];
  localStream: MediaStream;
  mic: boolean;
  camera: boolean;
  /** Whether the picture is from the camera facing you, which is shown mirrored. */
  mirrored: boolean;
  note: string;
};

type Signal = { id: number; from_user: string; from_session: string; payload: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } };

type Peer = {
  view: PeerView;
  pc: RTCPeerConnection;
  status: RTCDataChannel;
  video?: RTCRtpSender;
  /** Gives way when both sides try to change the connection at the same time. */
  polite: boolean;
  makingOffer: boolean;
  ignoringOffer: boolean;
  /** Candidates that arrived before the description they belong to. */
  early: RTCIceCandidateInit[];
  giveUp?: ReturnType<typeof setTimeout>;
  work: Promise<void>;
};

type Options = {
  conversationId: string;
  isGroup: boolean;
  kind: CallKind;
  /** The call to join. Left out when starting one. */
  callId?: string;
  onChange: (view: CallView) => void;
  onEnd: (reason: string) => void;
};

const CONNECT_MS = 25_000;
const POLL_MS = 2_500;
const HEARTBEAT_MS = 20_000;

function mediaMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Bandmates needs your microphone for calls. Allow it in your browser's site settings, then try again.";
  if (name === "NotFoundError") return "We couldn't find a microphone. Plug one in and try again.";
  if (name === "NotReadableError") return "Your microphone is being used by another app. Close it and try again.";
  return "We couldn't use your microphone. Please try again.";
}

/**
 * One call, from your side: your microphone and camera, and a direct connection to each other
 * person. The database passes the connection details along (calls.sql); sound and picture don't
 * go through it.
 */
export class CallSession {
  private readonly session = crypto.randomUUID();
  private readonly peers = new Map<string, Peer>();
  private readonly local = new MediaStream();
  private readonly seenSignals = new Set<number>();
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private channel: RealtimeChannel | null = null;
  private callId = "";
  private token = "";
  private closed = false;
  private phase: CallView["phase"] = "starting";
  private everConnected = false;
  private started = false;
  private camera = false;
  private cameraBusy = false;
  private facing: "user" | "environment" = "user";
  private note = "";
  private outbox: Record<string, unknown>[] = [];
  private sending = false;
  private syncing = false;
  private syncAgain = false;

  constructor(private readonly options: Options) {}

  /** Throws with a message to show when the call can't start. */
  async begin() {
    const { conversationId, kind, callId } = this.options;
    try {
      this.emit();
      await this.openMedia(kind === "video");
      if (this.closed) return;
      const { data } = await supabase.auth.getSession();
      this.token = data.session?.access_token ?? "";
      let id = callId;
      if (id) await joinCall(id, this.session);
      else id = await startCall(conversationId, kind, this.session);
      this.callId = id;
      if (this.closed) { this.leave(); return; }
    } catch (error) {
      this.shutDown();
      throw error;
    }
    window.addEventListener("pagehide", this.onPageHide);
    this.phase = "ringing";
    this.emit();
    this.listen();
    await this.sync();
    this.timers.push(
      // Live updates are quicker, but checking as well means a missed one can't leave you stuck.
      setInterval(() => { if (this.phase !== "talking" || [...this.peers.values()].some(peer => peer.view.status !== "connected")) void this.sync(); }, POLL_MS),
      setInterval(() => void this.heartbeat(), HEARTBEAT_MS),
    );
    setTimeout(() => { if (!this.closed && !this.everConnected && this.peers.size === 0) this.end("No answer."); }, RING_MS);
  }

  /** Hangs up. */
  hangUp() {
    this.end("");
  }

  toggleMic() {
    for (const track of this.local.getAudioTracks()) track.enabled = !track.enabled;
    this.tellPeers();
    this.emit();
  }

  async toggleCamera() {
    if (this.cameraBusy) return;
    this.cameraBusy = true;
    this.note = "";
    try {
      if (this.camera) await this.dropCamera();
      else await this.useCamera();
    } catch {
      this.note = "We couldn't use your camera. Check that it's allowed in your browser and not used by another app.";
    } finally {
      this.cameraBusy = false;
      this.tellPeers();
      this.emit();
    }
  }

  /** Switches between the front and back cameras on phones. */
  async flipCamera() {
    if (this.cameraBusy || !this.camera) return;
    this.cameraBusy = true;
    this.note = "";
    const before = this.facing;
    try {
      // Phones only allow one camera at a time, so the current one has to stop first.
      await this.dropCamera();
      this.facing = before === "user" ? "environment" : "user";
      await this.useCamera();
    } catch {
      this.facing = before;
      await this.useCamera().catch(() => {});
      this.note = "We couldn't switch cameras.";
    } finally {
      this.cameraBusy = false;
      this.tellPeers();
      this.emit();
    }
  }

  // ---------- Microphone and camera ----------

  private videoWanted(): MediaTrackConstraints {
    // Everyone sends to everyone, so groups use a smaller picture.
    const size = this.options.isGroup ? { width: { ideal: 640 }, height: { ideal: 360 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
    return { ...size, frameRate: { ideal: 30, max: 30 }, facingMode: this.facing };
  }

  private async openMedia(withCamera: boolean) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Calls need a secure (https) page and an up-to-date browser.");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: withCamera && this.videoWanted() });
    } catch (error) {
      if (!withCamera) throw new Error(mediaMessage(error));
      // No camera, or it's blocked: carry on with sound only.
      stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(problem => { throw new Error(mediaMessage(problem)); });
      this.note = "We couldn't use your camera, so you're on the call with sound only.";
    }
    if (this.closed) { for (const track of stream.getTracks()) track.stop(); return; }
    for (const track of stream.getTracks()) this.local.addTrack(track);
    this.camera = stream.getVideoTracks().length > 0;
    this.watchCamera(stream.getVideoTracks()[0]);
    this.emit();
  }

  private watchCamera(track: MediaStreamTrack | undefined) {
    // Unplugged, or stopped by the browser.
    track?.addEventListener("ended", () => { if (!this.closed && this.local.getTracks().includes(track)) void this.dropCamera().then(() => { this.tellPeers(); this.emit(); }); });
  }

  private async useCamera() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: this.videoWanted() });
    const [track] = stream.getVideoTracks();
    if (this.closed) { track.stop(); return; }
    this.watchCamera(track);
    this.local.addTrack(track);
    this.camera = true;
    for (const peer of this.peers.values()) {
      if (peer.video) await peer.video.replaceTrack(track);
      else peer.video = peer.pc.addTrack(track, this.local);
    }
  }

  private async dropCamera() {
    this.camera = false;
    for (const track of this.local.getVideoTracks()) {
      this.local.removeTrack(track);
      // Really stops it, so the camera light goes off.
      track.stop();
    }
    await Promise.all([...this.peers.values()].map(peer => peer.video?.replaceTrack(null)));
  }

  private micOn() {
    return this.local.getAudioTracks().some(track => track.enabled);
  }

  private tellPeers(only?: Peer) {
    const text = JSON.stringify({ mic: this.micOn(), camera: this.camera });
    for (const peer of only ? [only] : this.peers.values()) if (peer.status.readyState === "open") peer.status.send(text);
  }

  // ---------- Staying in step with the database ----------

  private listen() {
    const check = () => void this.sync();
    this.channel = supabase.channel(`call:${this.session}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_signals", filter: `to_session=eq.${this.session}` }, payload => this.receive(payload.new as Signal))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "calls", filter: `id=eq.${this.callId}` }, check)
      .on("postgres_changes", { event: "*", schema: "public", table: "call_participants", filter: `call_id=eq.${this.callId}` }, payload => {
        // Heartbeats change nothing worth checking.
        const row = payload.new as { session_id?: string; state?: string };
        if (row.state === "joined" && row.session_id && (row.session_id === this.session || this.peers.has(row.session_id))) return;
        check();
      })
      // Anything that happened before the live connection was ready.
      .subscribe(status => { if (status === "SUBSCRIBED") check(); });
  }

  /** Catches up on who's here and what they've sent. */
  private async sync() {
    if (this.closed) return;
    if (this.syncing) { this.syncAgain = true; return; }
    this.syncing = true;
    // People who turn up while we're asking may be missing from the answer, so only these can have left.
    const before = [...this.peers.values()];
    try {
      const [ended, people, signals] = await Promise.all([
        callHasEnded(this.callId),
        callPeople(this.callId),
        supabase.from("call_signals").select("id, from_user, from_session, payload").eq("to_session", this.session).order("id"),
      ]);
      if (this.closed) return;
      if (ended) { this.end(this.everConnected || this.options.callId ? "Call ended." : "They can't talk right now."); return; }
      const here = new Set(people.map(person => person.session_id));
      // Not on the list anymore: you joined from another device, or were removed.
      if (!here.has(this.session)) { this.end("This call is no longer on this device."); return; }
      for (const peer of before) if (!here.has(peer.view.session)) this.drop(peer);
      // Whoever joins calls everyone already here. The first look decides who that is;
      // people who come later call us.
      if (!this.started) {
        this.started = true;
        for (const person of people) if (person.session_id !== this.session && !this.peers.has(person.session_id)) this.connect(person.session_id, person.user_id);
      }
      if (signals.error) throw new Error(callErrorMessage(signals.error));
      for (const signal of signals.data as Signal[]) this.receive(signal);
      this.emit();
    } catch (error) {
      console.error("Could not check on the call:", error);
    } finally {
      this.syncing = false;
      if (this.syncAgain) { this.syncAgain = false; void this.sync(); }
    }
  }

  private async heartbeat() {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) this.token = data.session.access_token;
      await callHeartbeat(this.callId, this.session);
      await this.sync();
    } catch (error) {
      console.error("Could not keep the call fresh:", error);
    }
  }

  /** Sends connection details in order, a few at a time. */
  private async send(peer: Peer, payload: Signal["payload"]) {
    this.outbox.push({ call_id: this.callId, from_session: this.session, to_user: peer.view.userId, to_session: peer.view.session, payload });
    if (this.sending) return;
    this.sending = true;
    while (this.outbox.length && !this.closed) {
      const batch = this.outbox.splice(0);
      const { error } = await supabase.from("call_signals").insert(batch);
      // Refused when someone in the batch has just left; the rest still need theirs.
      if (error && batch.length > 1) for (const row of batch) await supabase.from("call_signals").insert(row);
      else if (error) {
        // Usually because they've just hung up, which checking will show.
        console.warn("Could not send connection details:", error.message);
        void this.sync();
      }
    }
    this.sending = false;
  }

  private receive(signal: Signal) {
    if (this.closed || this.seenSignals.has(signal.id)) return;
    this.seenSignals.add(signal.id);
    const peer = this.peers.get(signal.from_session) ?? this.connect(signal.from_session, signal.from_user);
    peer.work = peer.work.then(() => this.apply(peer, signal.payload)).catch(error => { if (!this.closed) console.error("Could not use connection details:", error); });
  }

  // ---------- Connections ----------

  private connect(session: string, userId: string) {
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const peer: Peer = {
      view: { session, userId, stream: new MediaStream(), mic: true, camera: false, status: "connecting" },
      pc,
      // Both sides open the same channel, to say when the microphone or camera is off.
      status: pc.createDataChannel("status", { negotiated: true, id: 0 }),
      polite: this.session > session,
      makingOffer: false,
      ignoringOffer: false,
      early: [],
      work: Promise.resolve(),
    };
    this.peers.set(session, peer);

    const set = (changes: Partial<PeerView>) => { peer.view = { ...peer.view, ...changes }; this.emit(); };
    const alive = () => !this.closed && this.peers.get(session) === peer;

    peer.status.onopen = () => this.tellPeers(peer);
    peer.status.onmessage = event => {
      try {
        const { mic, camera } = JSON.parse(event.data);
        set({ mic: Boolean(mic), camera: Boolean(camera) });
      } catch { /* Not one of ours. */ }
    };
    pc.ontrack = ({ track }) => { peer.view.stream.addTrack(track); set({}); };
    pc.onicecandidate = ({ candidate }) => { if (candidate && alive()) void this.send(peer, { candidate: candidate.toJSON() }); };
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (alive() && pc.localDescription) void this.send(peer, { description: pc.localDescription.toJSON() });
      } catch (error) {
        if (alive()) console.error("Could not set up the connection:", error);
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      if (!alive()) return;
      if (pc.connectionState === "connected") {
        clearTimeout(peer.giveUp);
        peer.giveUp = undefined;
        this.everConnected = true;
        this.phase = "talking";
        set({ status: "connected" });
        void this.limitVideo();
      } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        if (pc.connectionState === "failed") pc.restartIce();
        set({ status: "reconnecting" });
        this.giveUpLater(peer);
      }
    };

    for (const track of this.local.getTracks()) {
      const sender = pc.addTrack(track, this.local);
      if (track.kind === "video") peer.video = sender;
    }
    this.giveUpLater(peer);
    this.emit();
    return peer;
  }

  private giveUpLater(peer: Peer) {
    peer.giveUp ??= setTimeout(() => {
      if (this.closed) return;
      if (!this.options.isGroup) { this.end("We couldn't connect the call. One of your networks may be blocking it; try another Wi-Fi or mobile data."); return; }
      peer.view = { ...peer.view, status: "failed" };
      this.emit();
    }, CONNECT_MS);
  }

  private async apply(peer: Peer, { description, candidate }: Signal["payload"]) {
    const { pc } = peer;
    if (pc.signalingState === "closed") return;
    if (description) {
      const collision = description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
      peer.ignoringOffer = !peer.polite && collision;
      if (peer.ignoringOffer) return;
      await pc.setRemoteDescription(description);
      for (const early of peer.early.splice(0)) await pc.addIceCandidate(early).catch(() => {});
      if (description.type === "offer") {
        await pc.setLocalDescription();
        if (pc.localDescription) void this.send(peer, { description: pc.localDescription.toJSON() });
      }
    } else if (candidate) {
      if (!pc.remoteDescription) { peer.early.push(candidate); return; }
      try {
        await pc.addIceCandidate(candidate);
      } catch (error) {
        if (!peer.ignoringOffer) throw error;
      }
    }
  }

  /** Keeps uploads reasonable: the more people, the less each one gets. */
  private async limitVideo() {
    const maxBitrate = this.peers.size > 1 ? 400_000 : 1_500_000;
    for (const { video } of this.peers.values()) {
      const parameters = video?.getParameters();
      if (!video || !parameters?.encodings?.length) continue;
      parameters.encodings[0].maxBitrate = maxBitrate;
      await video.setParameters(parameters).catch(() => {});
    }
  }

  private drop(peer: Peer) {
    clearTimeout(peer.giveUp);
    this.peers.delete(peer.view.session);
    peer.pc.close();
  }

  // ---------- Ending ----------

  private readonly onPageHide = () => this.end("");

  private end(reason: string) {
    if (this.closed) return;
    this.leave();
    this.shutDown();
    this.options.onEnd(reason);
  }

  private leave() {
    if (this.callId) leaveCall(this.callId, this.session, this.token).catch(error => console.error("Could not hang up:", error));
  }

  private shutDown() {
    this.closed = true;
    window.removeEventListener("pagehide", this.onPageHide);
    for (const timer of this.timers) clearInterval(timer);
    for (const peer of [...this.peers.values()]) this.drop(peer);
    for (const track of this.local.getTracks()) track.stop();
    if (this.channel) void supabase.removeChannel(this.channel);
  }

  private emit() {
    if (this.closed) return;
    this.options.onChange({
      phase: this.phase,
      peers: [...this.peers.values()].map(peer => peer.view),
      localStream: this.local,
      mic: this.micOn(),
      camera: this.camera,
      mirrored: this.facing === "user",
      note: this.note,
    });
  }
}
