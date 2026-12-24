"use client";

import { useEffect, useRef, useState } from "react";
import Avatar from "../Avatar";
import Icon, { type IconName } from "../Icon";
import { ChatAvatar } from "../messages/shared";
import type { CallView, PeerView } from "../../lib/call-session";
import { canPlaySound, playRing } from "../../lib/instrument-sounds";
import { handleOf } from "../../lib/profiles";
import { useCallChat } from "./useCallChat";

type CallWindowProps = {
  conversationId: string;
  me: string;
  view: CallView | null;
  onMic: () => void;
  onCamera: () => void;
  onFlip: () => void;
  onHangUp: () => void;
};

const NO_PEERS: PeerView[] = [];

/** The call: full screen, or a small window in the corner while you use the rest of the site. */
export default function CallWindow({ conversationId, me, view, onMic, onCamera, onFlip, onHangUp }: CallWindowProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const chat = useCallChat(conversationId, me);
  const [small, setSmall] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [canFlip, setCanFlip] = useState(false);
  const phase = view?.phase ?? "starting";
  const peers = view?.peers ?? NO_PEERS;
  const camera = view?.camera ?? false;

  // The same window either way, so the picture and sound carry on when it changes size.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (small) element.show();
    else element.showModal();
    return () => element.close();
  }, [small]);

  useEffect(() => {
    if (phase !== "talking") return;
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // The sound of waiting for an answer.
  const waiting = phase === "ringing" && peers.length === 0;
  useEffect(() => {
    if (!waiting) return;
    const ring = () => { if (canPlaySound()) playRing(false); };
    ring();
    const timer = setInterval(ring, 3000);
    return () => clearInterval(timer);
  }, [waiting]);

  // Phones have a front and a back camera to switch between.
  useEffect(() => {
    if (!camera || !window.matchMedia("(pointer: coarse)").matches) return;
    let stale = false;
    navigator.mediaDevices.enumerateDevices().then(devices => { if (!stale) setCanFlip(devices.filter(device => device.kind === "videoinput").length > 1); }, () => {});
    return () => { stale = true; };
  }, [camera]);

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const status = phase === "starting" ? "Getting ready..."
    : waiting ? "Ringing..."
    : phase === "ringing" ? "Connecting..."
    : peers.length === 0 ? "Waiting for others"
    : time;

  const control = (icon: IconName, label: string, onClick: () => void, off = false) => (
    <button type="button" className={`call-control${off ? " is-off" : ""}`} onClick={onClick} disabled={!view} aria-label={label} title={label}><Icon name={icon} size={22} /></button>
  );

  return (
    <dialog ref={dialog} className={`call-window${small ? " is-small" : ""}`} aria-label={`Call with ${chat?.title ?? "your chat"}`} onCancel={event => { event.preventDefault(); setSmall(true); }}>
      <header className="call-head">
        <div><h2>{chat?.title ?? "Call"}</h2><p role={phase === "talking" ? undefined : "status"}>{status}</p></div>
        <button type="button" className="call-control call-resize" onClick={() => setSmall(!small)} aria-label={small ? "Make the call full screen" : "Shrink the call and keep browsing"} title={small ? "Full screen" : "Shrink"}><Icon name={small ? "expand" : "shrink"} size={18} /></button>
      </header>

      <div className="call-stage" data-people={Math.min(peers.length, 6)}>
        {peers.length === 0 && (
          <div className="call-waiting">
            <ChatAvatar kind={chat?.kind ?? "direct"} memberIds={chat?.others ?? []} profiles={chat?.people ?? new Map()} />
          </div>
        )}
        {peers.map(peer => <PeerTile key={peer.session} peer={peer} name={handleOf(chat?.people.get(peer.userId), "Someone")} picture={chat?.people.get(peer.userId)?.avatar_url} />)}
        {view && camera && (
          <div className={`call-self${peers.length === 0 ? " is-alone" : ""}`}>
            <Video stream={view.localStream} mirrored={view.mirrored} label="Your camera" />
          </div>
        )}
      </div>

      {view?.note && <p className="call-note" role="alert">{view.note}</p>}
      <div className="call-controls">
        {control(view?.mic === false ? "mic-off" : "mic", view?.mic === false ? "Unmute" : "Mute", onMic, view?.mic === false)}
        {control(camera ? "video" : "video-off", camera ? "Turn camera off" : "Turn camera on", onCamera, !camera)}
        {camera && canFlip && control("flip", "Switch camera", onFlip)}
        <button type="button" className="call-control call-hangup" onClick={onHangUp} aria-label="Hang up" title="Hang up"><Icon name="phone-off" size={22} /></button>
      </div>
    </dialog>
  );
}

function Video({ stream, mirrored = false, label }: { stream: MediaStream; mirrored?: boolean; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (video.current) video.current.srcObject = stream; }, [stream]);
  // Silent: other people's sound plays separately, and you shouldn't hear yourself.
  return <video ref={video} className={mirrored ? "is-mirrored" : undefined} autoPlay playsInline muted aria-label={label} />;
}

function PeerTile({ peer, name, picture }: { peer: PeerView; name: string; picture?: string | null }) {
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (audio.current) audio.current.srcObject = peer.stream; }, [peer.stream]);
  const trouble = { connecting: "Connecting...", reconnecting: "Reconnecting...", failed: "Couldn't connect", connected: "" }[peer.status];
  return (
    <div className="call-peer">
      <audio ref={audio} autoPlay />
      {peer.camera ? <Video stream={peer.stream} label={`${name}'s camera`} /> : <Avatar name={name} seed={peer.userId} src={picture} size="xl" />}
      <span className="call-name">{!peer.mic && <><Icon name="mic-off" size={14} /><span className="visually-hidden">Muted: </span></>}{name}{trouble && ` · ${trouble}`}</span>
    </div>
  );
}
