import { isProfileImageUrl } from "../lib/profile-image-url";

const TONES = 8;

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] ?? "").join("").toUpperCase() || "?";
}

// The same person always gets the same color, so avatars and covers are recognizable.
export function toneFor(seed: string) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return `tone-${hash % TONES}`;
}

type AvatarProps = { name: string; seed: string; src?: string | null; size?: "sm" | "md" | "lg" | "xl" };

export default function Avatar({ name, seed, src, size = "md" }: AvatarProps) {
  return (
    <span className={`avatar avatar-${size} ${toneFor(seed)}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- already resized on upload; served straight from storage */}
      {isProfileImageUrl(src) ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

/** The colored banner behind a profile, or the member's own banner image. */
export function Cover({ className, src }: { className: string; src?: string | null }) {
  return (
    <div className={className} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- already resized on upload; served straight from storage */}
      {isProfileImageUrl(src) && <img className="cover-image" src={src} alt="" />}
    </div>
  );
}
