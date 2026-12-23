import { PROFILE_IMAGE_BUCKET as PUBLIC_BUCKET, isProfileImageUrl, profileImagePrefix as publicPrefix } from "./profile-image-url";
import { supabase } from "./supabase";

export type ImageKind = "avatar" | "banner";

/** Size of the picture people see. */
export const OUTPUT_SIZES: Record<ImageKind, { width: number; height: number }> = {
  avatar: { width: 512, height: 512 },
  banner: { width: 1500, height: 500 },
};
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ORIGINAL_EDGE = 2400;

/*
 * Where pictures live:
 *   profile-uploads (private, only the owner can see it)
 *     <user>/<kind>-<photo id>-original.webp         the whole photo, for "Adjust"
 *     <user>/pending/<kind>-<photo id>-<crop id>.webp waiting for the moderate-image check
 *   profile-images (public, only the check can add files)
 *     <user>/<kind>-<photo id>-<crop id>.webp         the approved picture people see
 * Repositioning makes a new crop from the same original.
 */
const PRIVATE_BUCKET = "profile-uploads";
const FILE_NAME = /\/(avatar|banner)-([0-9a-f-]{36})-[0-9a-f-]{36}\.(webp|jpg)$/;

function photoParts(url: string | null | undefined) {
  if (!isProfileImageUrl(url)) return null;
  const match = url.match(FILE_NAME);
  return match ? { kind: match[1] as ImageKind, photoId: match[2], extension: match[3] } : null;
}

function originalPath(userId: string, kind: ImageKind, photoId: string, extension: string) {
  return `${userId}/${kind}-${photoId}-original.${extension}`;
}

export function photoIdOf(url: string | null | undefined) {
  return photoParts(url)?.photoId ?? null;
}

/**
 * A short-lived link to the whole photo behind a picture, for repositioning.
 * Falls back to the picture itself when there's no original (older uploads).
 */
export async function sourceUrlFor(userId: string, url: string) {
  const parts = photoParts(url);
  if (!parts) return url;
  const { data, error } = await supabase.storage.from(PRIVATE_BUCKET).createSignedUrl(originalPath(userId, parts.kind, parts.photoId, parts.extension), 600);
  return error || !data ? url : data.signedUrl;
}

/** Throws a friendly message when the file can't be used. */
export function checkImageFile(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Please choose an image file (JPG, PNG, WebP, or similar).");
  if (file.size > MAX_FILE_BYTES) throw new Error("That image is over 20 MB. Please choose a smaller one.");
}

/** WebP where the browser supports making it, JPEG otherwise. */
export async function encodeCanvas(canvas: HTMLCanvasElement, quality = 0.85): Promise<Blob> {
  const encode = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
  // Browsers that can't make WebP quietly return PNG, so check the type.
  const webp = await encode("image/webp");
  if (webp?.type === "image/webp") return webp;
  const jpeg = await encode("image/jpeg");
  if (!jpeg) throw new Error("Your browser couldn't process that image.");
  return jpeg;
}

/** Loads an image so it can be drawn on a canvas (remote images need CORS). */
export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("We couldn't load that picture. Try a JPG or PNG instead."));
    image.src = src;
  });
}

/** Shrinks very large photos before storing the original. */
async function shrinkOriginal(image: HTMLImageElement): Promise<Blob> {
  const scale = Math.min(1, MAX_ORIGINAL_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser couldn't process that image.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return encodeCanvas(canvas, 0.9);
}

const setupHint = "Photo storage isn't set up yet. Run supabase/profile-images.sql and supabase/image-moderation.sql in the Supabase SQL Editor.";

async function uploadPrivate(path: string, blob: Blob) {
  const { error } = await supabase.storage.from(PRIVATE_BUCKET).upload(path, blob, { contentType: blob.type });
  if (error) throw new Error(/bucket not found/i.test(error.message) ? setupHint : `Upload failed: ${error.message}`);
}

/** Sends a pending upload to the moderate-image function. Returns the approved public URL. */
async function moderate(path: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ status: string; url?: string; message?: string }>("moderate-image", { body: { path } });
  if (error || !data) {
    // A missing function shows up as a failed request.
    console.error("moderate-image failed:", error);
    throw new Error("We couldn't check your picture. If you run this site, deploy the moderate-image function (see README). Otherwise, try again in a moment.");
  }
  if (data.status !== "approved" || !data.url) throw new Error(data.message ?? "That picture couldn't be added.");
  return data.url;
}

/**
 * Checks and stores a positioned picture, and returns its public URL.
 * Pass `photoId` when repositioning an existing photo, or `source` for a new one.
 * Throws with a message to show when the picture is refused.
 */
export async function saveProfileImage(userId: string, kind: ImageKind, crop: Blob, from: { photoId: string } | { source: HTMLImageElement }) {
  const extension = crop.type === "image/webp" ? "webp" : "jpg";
  const isNew = !("photoId" in from);
  const photoId = "photoId" in from ? from.photoId : crypto.randomUUID();
  const original = originalPath(userId, kind, photoId, extension);
  // The same browser encodes both, so the original has the same file type as the crop.
  if (!("photoId" in from)) await uploadPrivate(original, await shrinkOriginal(from.source));
  const pending = `${userId}/pending/${kind}-${photoId}-${crypto.randomUUID()}.${extension}`;
  await uploadPrivate(pending, crop);
  try {
    return await moderate(pending);
  } catch (error) {
    // A refused new photo shouldn't be kept, even privately.
    if (isNew) await supabase.storage.from(PRIVATE_BUCKET).remove([original]);
    throw error;
  }
}

/**
 * Checks and stores a post picture (or a song's cover), and returns its public URL.
 * Large photos are scaled down so the longest side is at most `maxEdge`. With `square`,
 * the middle of the picture is cropped to a square, as album covers are.
 */
export async function savePostImage(userId: string, image: HTMLImageElement, { maxEdge = 1440, square = false } = {}) {
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const source = square
    ? { x: (image.naturalWidth - side) / 2, y: (image.naturalHeight - side) / 2, width: side, height: side }
    : { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
  const scale = Math.min(1, maxEdge / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser couldn't process that image.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, canvas.width, canvas.height);
  const blob = await encodeCanvas(canvas, 0.85);
  const pending = `${userId}/pending/post-${crypto.randomUUID()}.${blob.type === "image/webp" ? "webp" : "jpg"}`;
  await uploadPrivate(pending, blob);
  return moderate(pending);
}

/** Deletes a post picture that's no longer needed. Failures are only logged. */
export async function deletePostImage(url: string | null | undefined) {
  if (!isProfileImageUrl(url)) return;
  const { error } = await supabase.storage.from(PUBLIC_BUCKET).remove([publicPathOf(url)]);
  if (error) console.error("Could not delete post picture:", error.message);
}

function publicPathOf(url: string) {
  return decodeURIComponent(url.slice(publicPrefix.length));
}

/**
 * Deletes a picture that's no longer used, plus its private original unless one of
 * `keep` still comes from the same photo. Failures are only logged: a leftover file is harmless.
 */
export async function deleteUnusedImage(url: string | null | undefined, keep: (string | null | undefined)[]) {
  if (!isProfileImageUrl(url) || keep.includes(url)) return;
  const { error } = await supabase.storage.from(PUBLIC_BUCKET).remove([publicPathOf(url)]);
  if (error) console.error("Could not delete old profile image:", error.message);

  const parts = photoParts(url);
  if (!parts || keep.some(other => photoIdOf(other) === parts.photoId)) return;
  const userId = publicPathOf(url).split("/")[0];
  const { error: originalError } = await supabase.storage.from(PRIVATE_BUCKET).remove([originalPath(userId, parts.kind, parts.photoId, parts.extension)]);
  if (originalError) console.error("Could not delete old original photo:", originalError.message);
}
