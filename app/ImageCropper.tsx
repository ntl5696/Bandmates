"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { OUTPUT_SIZES, encodeCanvas, loadImage, type ImageKind } from "../lib/profile-images";
import { useModal } from "../lib/useModal";

type ImageCropperProps = {
  kind: ImageKind;
  /** An object URL for a new file, or the stored original when repositioning. */
  src: string;
  onCancel: () => void;
  /** Gets the positioned picture and the loaded source image. */
  onApply: (crop: Blob, source: HTMLImageElement) => void | Promise<void>;
};

const MAX_ZOOM = 4;
const KEY_STEP = 12;

export default function ImageCropper({ kind, src, onCancel, onApply }: ImageCropperProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [applying, setApplying] = useState(false);

  // The frame on screen has the same shape as the final picture.
  const [frame] = useState(() => {
    const width = Math.min(typeof window === "undefined" ? 480 : window.innerWidth - 72, kind === "avatar" ? 320 : 560);
    return { width, height: kind === "avatar" ? width : Math.round(width / 3) };
  });

  useModal(dialogRef);

  useEffect(() => {
    let stale = false;
    loadImage(src).then(loaded => { if (!stale) setImage(loaded); }, error => { if (!stale) setLoadError(error.message); });
    return () => { stale = true; };
  }, [src]);

  // At zoom 1 the photo just covers the frame; zooming makes it bigger.
  const baseScale = image ? Math.max(frame.width / image.naturalWidth, frame.height / image.naturalHeight) : 1;
  const shown = image ? { width: image.naturalWidth * baseScale * zoom, height: image.naturalHeight * baseScale * zoom } : { width: 0, height: 0 };

  // Never let the photo be moved so far that an empty edge shows inside the frame.
  function clamp(next: { x: number; y: number }, size = shown) {
    const maxX = Math.max(0, (size.width - frame.width) / 2);
    const maxY = Math.max(0, (size.height - frame.height) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  }

  function changeZoom(next: number) {
    if (!image) return;
    const value = Math.min(MAX_ZOOM, Math.max(1, next));
    const ratio = value / zoom;
    const size = { width: image.naturalWidth * baseScale * value, height: image.naturalHeight * baseScale * value };
    setZoom(value);
    // Zoom around the middle of the frame.
    setOffset(current => clamp({ x: current.x * ratio, y: current.y * ratio }, size));
  }

  // The mouse wheel zooms. It has to be a non-passive listener to stop the page scrolling.
  const zoomRef = useRef(changeZoom);
  useEffect(() => { zoomRef.current = changeZoom; });
  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomRef.current(zoom * (event.deltaY < 0 ? 1.08 : 1 / 1.08));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoom]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerX: event.clientX, pointerY: event.clientY, startX: offset.x, startY: offset.y };
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    setOffset(clamp({ x: drag.current.startX + event.clientX - drag.current.pointerX, y: drag.current.startY + event.clientY - drag.current.pointerY }));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, [number, number]> = { ArrowLeft: [KEY_STEP, 0], ArrowRight: [-KEY_STEP, 0], ArrowUp: [0, KEY_STEP], ArrowDown: [0, -KEY_STEP] };
    if (moves[event.key]) {
      event.preventDefault();
      const [dx, dy] = moves[event.key];
      setOffset(current => clamp({ x: current.x + dx, y: current.y + dy }));
    } else if (event.key === "+" || event.key === "=") {
      changeZoom(zoom + 0.1);
    } else if (event.key === "-") {
      changeZoom(zoom - 0.1);
    }
  }

  async function apply() {
    if (!image) return;
    setApplying(true);
    try {
      // Work out which part of the photo is inside the frame, in the photo's own pixels.
      const scale = baseScale * zoom;
      const left = (frame.width - shown.width) / 2 + offset.x;
      const top = (frame.height - shown.height) / 2 + offset.y;
      const output = OUTPUT_SIZES[kind];
      const canvas = document.createElement("canvas");
      canvas.width = output.width;
      canvas.height = output.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser couldn't process that image.");
      context.imageSmoothingQuality = "high";
      context.drawImage(image, -left / scale, -top / scale, frame.width / scale, frame.height / scale, 0, 0, output.width, output.height);
      await onApply(await encodeCanvas(canvas), image);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Something went wrong. Please try again.");
      setApplying(false);
    }
  }

  const title = kind === "avatar" ? "Adjust profile picture" : "Adjust banner";

  return (
    <dialog ref={dialogRef} className="cropper" aria-labelledby="cropper-title" onCancel={event => { event.preventDefault(); if (!applying) onCancel(); }}>
      <div className="cropper-head">
        <h2 id="cropper-title">{title}</h2>
        <button type="button" className="icon-button" onClick={onCancel} disabled={applying} aria-label="Close" title="Close"><Icon name="x" /></button>
      </div>
      <p className="cropper-help">Drag to reposition. Zoom with the slider or your mouse wheel.</p>
      <div
        ref={frameRef}
        className={`crop-frame crop-frame-${kind}`}
        style={{ width: frame.width, height: frame.height }}
        tabIndex={0}
        role="img"
        aria-label={`${title}. Use arrow keys to move the picture, plus and minus to zoom.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={onKeyDown}
      >
        {image && (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview being positioned, not a page image
          <img
            src={image.src}
            alt=""
            draggable={false}
            style={{ width: shown.width, height: shown.height, transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))` }}
          />
        )}
        {!image && !loadError && <span className="crop-loading">Loading...</span>}
      </div>
      <label className="crop-zoom">
        <Icon name="search" size={16} />
        <span className="visually-hidden">Zoom</span>
        <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} disabled={!image} onChange={event => changeZoom(Number(event.target.value))} />
      </label>
      {loadError && <p className="field-error" role="alert">{loadError}</p>}
      <div className="cropper-actions">
        <button type="button" className="button button-ghost" onClick={onCancel} disabled={applying}>Cancel</button>
        <button type="button" className="button button-primary" onClick={apply} disabled={!image || applying}>{applying ? "Checking picture..." : "Save position"} <Icon name="check" /></button>
      </div>
    </dialog>
  );
}
