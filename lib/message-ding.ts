import { isMuted, loadMutes } from "./chat-mutes";
import { canPlaySound, playDing, wakeSound } from "./instrument-sounds";
import type { Message } from "./messages";

// Several messages at once make one ding, not a machine gun.
const QUIET_MS = 1500;
let lastDing = 0;

/** Browsers only allow sound after a click or key press, so get it ready on those. Returns a clean-up. */
export function readyDing() {
  window.addEventListener("click", wakeSound);
  window.addEventListener("keydown", wakeSound);
  return () => { window.removeEventListener("click", wakeSound); window.removeEventListener("keydown", wakeSound); };
}

const isReading = (conversationId: string) =>
  document.visibilityState === "visible" && document.hasFocus()
  && window.location.pathname === "/messages" && new URLSearchParams(window.location.search).get("c") === conversationId;

/**
 * Plays the new-message sound, unless it's your own message, the chat is muted, or you're
 * already looking at it. With Bandmates open in several tabs, only one of them dings.
 */
export async function dingFor(message: Message, me: string) {
  if (message.sender_id === me || message.kind !== "text") return;
  const lock = `bandmates-ding:${message.id}`;
  if (isReading(message.conversation_id)) {
    // Stops your other tabs from dinging for a message you're looking at.
    void navigator.locks?.request(lock, () => new Promise(done => setTimeout(done, 5000)));
    return;
  }
  // Asked each time, so a chat muted on your phone is quiet here too. If it can't be checked, ding.
  const [mutes] = await Promise.all([
    loadMutes().catch(() => null),
    new Promise(done => setTimeout(done, 200)),
  ]);
  if (isMuted(mutes?.get(message.conversation_id))) return;
  // A tab that can't play sound yet leaves the ding to one that can.
  if (!canPlaySound()) return;
  const ding = () => {
    // Checked right as it plays, so messages arriving together can't all get through.
    if (Date.now() - lastDing < QUIET_MS) return;
    lastDing = Date.now();
    playDing();
  };
  if (!navigator.locks) { ding(); return; }
  await navigator.locks.request(lock, { ifAvailable: true }, async held => {
    if (!held) return;
    ding();
    await new Promise(done => setTimeout(done, 5000));
  });
}
