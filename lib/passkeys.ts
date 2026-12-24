/** Passkeys are in beta in Supabase and need setting up there first, so they're off unless asked for. */
export const PASSKEYS_ON = process.env.NEXT_PUBLIC_PASSKEYS === "on";

/** Closing the browser's passkey window isn't worth an error message. */
export function passkeyErrorMessage(error: { name?: string; message: string }) {
  if (/NotAllowed|abort|cancel/i.test(`${error.name} ${error.message}`)) return "";
  if (/not support/i.test(error.message)) return "This browser can't use passkeys.";
  return error.message;
}
