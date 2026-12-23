"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { CHORDS, playKey, pluckString, sing, snare, strum, tom } from "../lib/instrument-sounds";

// Piano keys, left to right, as MIDI notes (60 is middle C), with the computer keys that play them.
const WHITE_KEYS = [14, 32, 50, 68, 86, 104, 122, 140].map((x, index) => ({ x, midi: [60, 62, 64, 65, 67, 69, 71, 72][index], letter: "asdfghjk"[index] }));
const BLACK_KEYS = [27, 45, 81, 99, 117].map((x, index) => ({ x, midi: [61, 63, 66, 68, 70][index], letter: "wetyu"[index] }));
const KEY_FOR_LETTER = new Map([...WHITE_KEYS, ...BLACK_KEYS].map(key => [key.letter, key.midi]));

// Where the six guitar strings are across the neck, low E to high E.
const STRING_X = [113.5, 116, 118.5, 121.5, 124, 126.5];

// Where floating notes start for each instrument, in % of the illustration's width.
const ORIGINS = { keyboard: [20, 10], guitar: [54, 30], drum: [17, 52], mic: [78, 33] } as const;
type Origin = keyof typeof ORIGINS;
type Spark = { id: number; x: number; y: number; drift: number; tone: "cool" | "warm" };

/** Restarts a CSS animation on an element, even if it's already playing. */
function replay(element: Element | null, className: string) {
  if (!element) return;
  element.classList.remove(className);
  void element.getBoundingClientRect();
  element.classList.add(className);
}

function pressKey(element: Element | null) {
  if (!element) return;
  element.classList.add("is-down");
  setTimeout(() => element.classList.remove("is-down"), 160);
}

function pressedLetter(event: KeyboardEvent) {
  return event.key === "Enter" || event.key === " ";
}

export default function HeroInstruments() {
  const [sparks, setSparks] = useState<Spark[]>([]);
  const nextSpark = useRef(0);
  const keyboard = useRef<SVGSVGElement>(null);
  const guitar = useRef<SVGSVGElement>(null);
  const strings = useRef<SVGGElement>(null);
  const drum = useRef<HTMLDivElement>(null);
  const mic = useRef<HTMLDivElement>(null);
  const lastKey = useRef<Element | null>(null);
  const chord = useRef(0);
  const [chordName, setChordName] = useState(CHORDS[0].name);
  const stroke = useRef<{ zone: number | null; plucked: boolean } | null>(null);

  // A little note floats up from whatever was played.
  function spark(origin: Origin) {
    const [x, y] = ORIGINS[origin];
    const id = nextSpark.current++;
    const item: Spark = { id, x: x + (Math.random() * 8 - 4), y: y + (Math.random() * 4 - 2), drift: Math.random() * 6 - 3, tone: id % 2 ? "warm" : "cool" };
    setSparks(current => [...current.slice(-7), item]);
    setTimeout(() => setSparks(current => current.filter(other => other.id !== id)), 1200);
  }

  // ---- Keyboard: tap a key, or slide across them.
  function playPianoKey(element: Element) {
    const midi = Number((element as SVGElement).dataset.midi);
    if (!midi) return;
    playKey(midi);
    pressKey(element);
    spark("keyboard");
  }
  function onKeysDown(event: PointerEvent<SVGSVGElement>) {
    const key = (event.target as Element).closest("[data-midi]");
    if (!key) return;
    // Touch keeps sending events to the first key; let go of it so sliding plays the others.
    if (key.hasPointerCapture?.(event.pointerId)) key.releasePointerCapture(event.pointerId);
    // A finger landing on a key also counts as sliding onto it; play it only once.
    if (key === lastKey.current) return;
    lastKey.current = key;
    playPianoKey(key);
  }
  function onKeysOver(event: PointerEvent<SVGSVGElement>) {
    if (!(event.buttons & 1)) return;
    const key = (event.target as Element).closest("[data-midi]");
    if (!key || key === lastKey.current) return;
    lastKey.current = key;
    playPianoKey(key);
  }
  function onKeyboardKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const midi = pressedLetter(event) ? null : KEY_FOR_LETTER.get(event.key.toLowerCase());
    if (midi) {
      event.preventDefault();
      playPianoKey(keyboard.current!.querySelector(`[data-midi="${midi}"]`)!);
    } else if (pressedLetter(event)) {
      // A quick C major arpeggio.
      event.preventDefault();
      [60, 64, 67, 72].forEach((note, index) => setTimeout(() => playPianoKey(keyboard.current!.querySelector(`[data-midi="${note}"]`)!), index * 110));
    }
  }

  // ---- Guitar: tap to strum the chord, or drag across the strings to play them one by one.
  function stringZone(event: PointerEvent<SVGSVGElement>) {
    const matrix = guitar.current?.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (point.y < 60 || point.y > 306) return null;
    return STRING_X.filter(x => x < point.x).length;
  }
  function nextChord() {
    chord.current = (chord.current + 1) % CHORDS.length;
    setChordName(CHORDS[chord.current].name);
  }
  function strumGuitar(upward = false) {
    strum(chord.current, upward);
    replay(strings.current, "is-strummed");
    spark("guitar");
    nextChord();
  }
  function onGuitarDown(event: PointerEvent<SVGSVGElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    stroke.current = { zone: stringZone(event), plucked: false };
  }
  function onGuitarMove(event: PointerEvent<SVGSVGElement>) {
    const current = stroke.current;
    if (!current) return;
    const zone = stringZone(event);
    if (zone === null || current.zone === null) { current.zone = zone; return; }
    if (zone === current.zone) return;
    // Every string between where the finger was and where it is now gets plucked.
    const crossed = zone > current.zone
      ? Array.from({ length: zone - current.zone }, (_, index) => current.zone! + index)
      : Array.from({ length: current.zone - zone }, (_, index) => current.zone! - 1 - index);
    for (const string of crossed) pluckString(chord.current, string);
    if (!current.plucked) spark("guitar");
    current.plucked = true;
    current.zone = zone;
    replay(strings.current, "is-strummed");
  }
  function onGuitarUp() {
    const current = stroke.current;
    stroke.current = null;
    if (!current) return;
    if (current.plucked) nextChord();
    else strumGuitar();
  }

  // ---- Drum: the head is a snare, the side a deep tom.
  function hitDrum(onHead: boolean) {
    if (onHead) snare(); else tom();
    replay(drum.current, "is-hit");
    spark("drum");
  }

  // ---- Microphone: sings the next note of a little run.
  function singIntoMic() {
    sing();
    replay(mic.current, "is-hit");
    spark("mic");
  }

  return (
    <div className="hero-art" role="group" aria-label="Instruments you can play: keyboard, guitar, drum and microphone">
      <div className="orbit orbit-one" />
      <div className="orbit orbit-two" />
      <div
        className="hero-piece guitar-illustration"
        role="button"
        tabIndex={0}
        aria-label={`Guitar. Press Enter to strum ${chordName}.`}
        title="Tap to strum, or drag across the strings"
        onKeyDown={event => { if (pressedLetter(event) && !event.repeat) { event.preventDefault(); strumGuitar(); } }}
      >
        <svg
          ref={guitar}
          viewBox="0 0 240 360"
          role="presentation"
          onPointerDown={onGuitarDown}
          onPointerMove={onGuitarMove}
          onPointerUp={onGuitarUp}
          onPointerCancel={() => { stroke.current = null; }}
        >
          <path className="art-line guitar-body" d="M108 190C100 172 82 160 76 170C70 180 86 196 82 214C79 228 58 238 55 268C50 315 82 340 120 340C158 340 190 315 185 268C182 238 161 228 158 214C154 196 170 180 164 170C158 160 140 172 132 190Z" />
          <path className="guitar-shine" d="M68 286C64 262 74 244 88 232M84 178C82 186 86 194 90 200" />
          <path className="art-detail guitar-pickguard" d="M92 218C104 208 136 208 148 218C152 236 142 248 148 272C132 296 104 294 94 280C86 262 98 240 92 218Z" />
          {[[99, 224], [141, 224], [100, 276]].map(([x, y]) => <circle key={`${x}-${y}`} className="guitar-screw" cx={x} cy={y} r="1.8" />)}
          <rect className="art-line guitar-heel" x="106" y="186" width="28" height="30" rx="9" />
          {[25, 38, 50].flatMap(y => [96, 134].map(x => (
            <rect key={`peg-${x}-${y}`} className="art-detail guitar-peg" x={x} y={y - 3} width="10" height="6" rx="2" />
          )))}
          <path className="art-line guitar-neck" d="M111 60H129V200H111Z" />
          <path className="art-line guitar-headstock" d="M111 62L104 22Q103 12 113 12L132 14Q139 16 137 26L129 62Z" />
          <path className="art-detail guitar-frets" d="M111 78h18M111 94h18M111 110h18M111 126h18M111 142h18M111 158h18M111 174h18" />
          {[102, 134, 166].map(y => <circle key={y} className="guitar-marker" cx="120" cy={y} r="2.6" />)}
          <rect className="art-detail guitar-pickup" x="103" y="232" width="34" height="7" rx="3" />
          <rect className="art-detail guitar-pickup" x="103" y="260" width="34" height="7" rx="3" />
          <g className="guitar-strings" ref={strings}>
            <path className="guitar-string" d="M113.5 62V300M116 62V300M118.5 62V300M121.5 62V300M124 62V300M126.5 62V300" />
          </g>
          <rect className="guitar-bridge" x="102" y="296" width="36" height="9" rx="3" />
          {[286, 300, 314].map(y => <circle key={y} className="art-detail guitar-knob" cx="159" cy={y} r="5" />)}
          {[25, 38, 50].flatMap(y => [112, 128].map(x => (
            <circle key={`${x}-${y}`} className="art-detail guitar-tuner-dot" cx={x} cy={y} r="3" />
          )))}
        </svg>
      </div>
      <div
        className="hero-piece keyboard-illustration"
        role="button"
        tabIndex={0}
        aria-label="Keyboard. Press Enter to play a chord, or the letters A to K for notes."
        title="Tap or slide across the keys"
        onKeyDown={onKeyboardKey}
      >
        <svg
          ref={keyboard}
          viewBox="0 0 180 100"
          role="presentation"
          onPointerDown={onKeysDown}
          onPointerOver={onKeysOver}
          onPointerUp={() => { lastKey.current = null; }}
          onPointerLeave={() => { lastKey.current = null; }}
        >
          <rect className="art-line keyboard-body" x="7" y="12" width="166" height="76" rx="9" />
          <rect className="art-detail keyboard-panel" x="14" y="19" width="152" height="18" rx="4" />
          <circle className="art-detail keyboard-control" cx="27" cy="28" r="3.5" />
          <circle className="art-detail keyboard-control" cx="39" cy="28" r="3.5" />
          <rect className="art-detail keyboard-display" x="55" y="23" width="30" height="10" rx="2" />
          {[124, 136, 148].map(x => <rect key={x} className="keyboard-slider" x={x} y="23" width="6" height="10" rx="2" />)}
          {WHITE_KEYS.map(key => (
            <rect key={key.x} data-midi={key.midi} className="art-detail keyboard-white-key" x={key.x} y="42" width="18" height="38" rx="1.5" />
          ))}
          {BLACK_KEYS.map(key => (
            <rect key={key.x} data-midi={key.midi} className="keyboard-black-key" x={key.x} y="42" width="10" height="23" rx="2" />
          ))}
        </svg>
      </div>
      <div
        ref={drum}
        className="hero-piece drum-illustration"
        role="button"
        tabIndex={0}
        aria-label="Drum. Press Enter for the snare, or T for the tom."
        title="Tap the head or the side"
        onKeyDown={event => {
          if (event.repeat) return;
          if (pressedLetter(event)) { event.preventDefault(); hitDrum(true); }
          else if (event.key.toLowerCase() === "t") { event.preventDefault(); hitDrum(false); }
        }}
      >
        <svg viewBox="0 0 220 150" role="presentation" onPointerDown={event => hitDrum(Boolean((event.target as Element).closest("[data-head]")))}>
          <path className="art-line drum-leg" d="m56 117-8 26m116-26 8 26" />
          <path className="art-line drum-shell" d="M38 61c0-16 32-29 72-29s72 13 72 29v48c0 16-32 29-72 29s-72-13-72-29z" />
          <path className="art-detail drum-rod" d="M60 84V128M85 90V134M110 92V136M135 90V134M160 84V128" />
          <path className="drum-hoop" d="M38 61c0 16 32 29 72 29s72-13 72-29M38 107c0 16 32 29 72 29s72-13 72-29" />
          <g data-head="">
            <ellipse className="art-line drum-head" cx="110" cy="61" rx="72" ry="29" />
            <path className="drum-head-shine" d="M66 52c10-7 26-11 42-12" />
            <path className="drum-stick-outline" d="M64 62 146 44" />
            <path className="drum-stick" d="M64 62 146 44" />
            <circle className="art-detail drum-stick-tip" cx="146" cy="44" r="5" />
            <path className="drum-stick-outline" d="M80 78 158 56" />
            <path className="drum-stick" d="M80 78 158 56" />
            <circle className="art-detail drum-stick-tip" cx="158" cy="56" r="5" />
          </g>
        </svg>
      </div>
      <div
        ref={mic}
        className="hero-piece microphone-illustration"
        role="button"
        tabIndex={0}
        aria-label="Microphone. Press Enter to sing a note."
        title="Tap to sing"
        onKeyDown={event => { if (pressedLetter(event) && !event.repeat) { event.preventDefault(); singIntoMic(); } }}
      >
        <svg viewBox="0 0 100 180" role="presentation" onPointerDown={singIntoMic}>
          <path className="art-line microphone-stand" d="M50 82v56m0 0-24 26m24-26 24 26" />
          <path className="art-line microphone-cradle" d="M24 46v10a26 26 0 0 0 52 0V46" />
          <rect className="art-line microphone-capsule" x="31" y="6" width="38" height="76" rx="19" />
          <path className="art-detail microphone-grille" d="M36 26h28m-30 9h32m-32 9h32m-30 9h28" />
          <path className="microphone-band" d="M32 64h36" />
          <path className="microphone-shine" d="M39 14c-3 4-4 9-4 14" />
        </svg>
      </div>
      <svg className="hero-music-note note-one" viewBox="0 0 40 56" aria-hidden="true">
        <path className="art-detail note-stem" d="M25 44V8c4 6 12 9 11 20" />
        <ellipse className="art-detail note-head" cx="16" cy="45" rx="10" ry="7.5" transform="rotate(-22 16 45)" />
      </svg>
      <svg className="hero-music-note note-two" viewBox="0 0 60 56" aria-hidden="true">
        <path className="art-detail note-stem" d="M21 44V12L51 5V38" />
        <path className="note-beam" d="M21 12 51 5v8l-30 7z" />
        <ellipse className="art-detail note-head" cx="12" cy="45" rx="10" ry="7.5" transform="rotate(-22 12 45)" />
        <ellipse className="art-detail note-head" cx="42" cy="39" rx="10" ry="7.5" transform="rotate(-22 42 39)" />
      </svg>
      {sparks.map(item => (
        <svg
          key={item.id}
          className={`hero-spark hero-spark-${item.tone}`}
          style={{ left: `${item.x}cqw`, top: `${item.y}cqw`, "--drift": `${item.drift}cqw` } as CSSProperties}
          viewBox="0 0 40 56"
          aria-hidden="true"
        >
          <path className="art-detail note-stem" d="M25 44V8c4 6 12 9 11 20" />
          <ellipse className="art-detail note-head" cx="16" cy="45" rx="10" ry="7.5" transform="rotate(-22 16 45)" />
        </svg>
      ))}
      <span className="instrument-label" aria-hidden="true">TAP TO PLAY</span>
    </div>
  );
}
