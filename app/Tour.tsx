"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { finishTour, START_TOUR_EVENT, tourPending } from "../lib/onboarding";
import { useModal } from "../lib/useModal";
import { useUser } from "../lib/useUser";

/** `target` matches a `data-tour` in the header. Without one, the card shows in the middle. */
const STOPS: { target?: string; title: string; text: string }[] = [
  { title: "Welcome to Bandmates!", text: "Here's a quick look around. It takes less than a minute." },
  { target: "/discover", title: "Discover", text: "Search musicians by instrument and place, as a list or on a map." },
  { target: "/feed", title: "Feed", text: "See photos, songs and videos from your friends and everyone else, and share your own." },
  { target: "/friends", title: "Friends", text: "Find musicians near you, and answer friend requests. A badge shows when one is waiting." },
  { target: "/messages", title: "Messages", text: "Chat with friends one-to-one, or start a group for your band." },
  { target: "/profile", title: "Your profile", text: "See what others see, and edit your photos, sound and introduction." },
  { target: "/settings", title: "Settings", text: "Change your privacy, password and colors. You can take this tour again from here too." },
];

const QUIET_PATHS = ["/welcome", "/login", "/update-password"];
const GAP = 14;
const EDGE = 12;

/** The guided tour: starts by itself after a new member finishes setup, or from Settings. */
export default function Tour() {
  const user = useUser();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Closed during this visit, so it doesn't come back even if saving that failed.
  const closed = useRef(false);

  useEffect(() => {
    if (!user || closed.current || QUIET_PATHS.includes(pathname)) return;
    let stale = false;
    tourPending(user).then(pending => { if (!stale && pending) setOpen(true); }, error => console.error("Could not check for the tour:", error));
    return () => { stale = true; };
  }, [user, pathname]);

  useEffect(() => {
    const start = () => setOpen(true);
    window.addEventListener(START_TOUR_EVENT, start);
    return () => window.removeEventListener(START_TOUR_EVENT, start);
  }, []);

  function close() {
    closed.current = true;
    setOpen(false);
    finishTour().catch(error => console.error("Could not save that the tour is done:", error));
  }

  return open && user ? <TourDialog onClose={close} /> : null;
}

function TourDialog({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const spotlight = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const stop = STOPS[index];
  const isLast = index === STOPS.length - 1;

  // A real modal, so the page behind can't be clicked or tabbed into, and Escape closes it.
  useModal(dialog);
  useEffect(() => { next.current?.focus(); }, []);

  // Put the highlight on the menu item and the card beside it: under the menu at the top on
  // computers, above the tab bar at the bottom on phones.
  useLayoutEffect(() => {
    function place() {
      const light = spotlight.current;
      const box = card.current;
      if (!light || !box) return;
      const target = stop.target ? document.querySelector<HTMLElement>(`[data-tour="${stop.target}"]`) : null;
      const rect = target?.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      if (!rect?.width) {
        // Nothing to point at: dim everything and centre the card.
        Object.assign(light.style, { left: `${width / 2}px`, top: `${height / 2}px`, width: "0px", height: "0px" });
        Object.assign(box.style, { left: `${(width - box.offsetWidth) / 2}px`, top: `${(height - box.offsetHeight) / 2}px` });
        return;
      }
      Object.assign(light.style, { left: `${rect.left - 4}px`, top: `${rect.top - 4}px`, width: `${rect.width + 8}px`, height: `${rect.height + 8}px` });
      const left = rect.left + rect.width / 2 - box.offsetWidth / 2;
      const top = rect.top < height / 2 ? rect.bottom + GAP : rect.top - GAP - box.offsetHeight;
      box.style.left = `${Math.max(EDGE, Math.min(left, width - box.offsetWidth - EDGE))}px`;
      box.style.top = `${Math.max(EDGE, Math.min(top, height - box.offsetHeight - EDGE))}px`;
    }
    place();
    const frame = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", place); };
  }, [stop]);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowRight" && !isLast) setIndex(index + 1);
    if (event.key === "ArrowLeft" && index > 0) setIndex(index - 1);
  }

  return (
    <dialog ref={dialog} className="tour" aria-labelledby="tour-title" onCancel={event => { event.preventDefault(); onClose(); }} onKeyDown={onKeyDown}>
      <div ref={spotlight} className="tour-spotlight" aria-hidden="true" />
      <div ref={card} className="tour-card">
        <div aria-live="polite">
          <span className="eyebrow">{index + 1} of {STOPS.length}</span>
          <h2 id="tour-title">{stop.title}</h2>
          <p>{stop.text}</p>
        </div>
        <div className="tour-actions">
          {!isLast && <button type="button" className="button button-ghost button-sm" onClick={onClose}>Skip tour</button>}
          <span className="welcome-actions-gap" />
          {index > 0 && <button type="button" className="button button-outline button-sm" onClick={() => { setIndex(index - 1); next.current?.focus(); }}>Back</button>}
          <button ref={next} type="button" className="button button-primary button-sm" onClick={() => (isLast ? onClose() : setIndex(index + 1))}>{isLast ? "Done" : index === 0 ? "Show me around" : "Next"}</button>
        </div>
      </div>
    </dialog>
  );
}
