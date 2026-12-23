export const PROFILE_IMAGE_BUCKET = "profile-images";

export const profileImagePrefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${PROFILE_IMAGE_BUCKET}/`;

/** Only show images stored in our own bucket, never an arbitrary link someone saved. */
export function isProfileImageUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith(profileImagePrefix);
}
