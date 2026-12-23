// Checks an uploaded profile picture before anyone else can see it.
//
// The browser uploads the positioned picture to the private "profile-uploads" bucket at
//   <user id>/pending/<avatar|banner>-<photo id>-<crop id>.<webp|jpg>   (profile pictures)
//   <user id>/pending/post-<picture id>.<webp|jpg>                       (post photos and song covers)
// and calls this function with that path. Post pictures are published at <user id>/posts/<picture id>.<ext>. The picture is sent to Google Cloud Vision
// SafeSearch. If it passes, it is copied to the public "profile-images" bucket and its
// public URL is returned. Either way, the pending upload is deleted.
//
// Needs one secret: GOOGLE_VISION_API_KEY (Supabase dashboard -> Edge Functions -> Secrets).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import { createClient } from "npm:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const PENDING_BUCKET = "profile-uploads";
const PUBLIC_BUCKET = "profile-images";
const MAX_BYTES = 5 * 1024 * 1024;
const PENDING_PATH = /^([0-9a-f-]{36})\/pending\/((?:avatar|banner)-[0-9a-f-]{36}-[0-9a-f-]{36}\.(?:webp|jpg)|post-[0-9a-f-]{36}\.(?:webp|jpg))$/;

// Google rates each category from VERY_UNLIKELY to VERY_LIKELY. A picture is refused when
// any category reaches its limit. "racy" covers suggestive but not explicit pictures.
const LIKELIHOOD = ["UNKNOWN", "VERY_UNLIKELY", "UNLIKELY", "POSSIBLE", "LIKELY", "VERY_LIKELY"];
const LIMITS: Record<string, { at: string; message: string }> = {
  adult: { at: "LIKELY", message: "nudity or sexual content" },
  racy: { at: "VERY_LIKELY", message: "sexually suggestive content" },
  violence: { at: "LIKELY", message: "violent or graphic content" },
  medical: { at: "VERY_LIKELY", message: "graphic medical content" },
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return reply({ status: "error", message: "Use POST." }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Who is asking? Only signed-in members, and only for their own uploads.
  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return reply({ status: "error", message: "Please sign in again." }, 401);

  let path = "";
  try {
    path = String((await request.json()).path ?? "");
  } catch {
    return reply({ status: "error", message: "Missing picture path." }, 400);
  }
  const match = path.match(PENDING_PATH);
  if (!match || match[1] !== auth.user.id) return reply({ status: "error", message: "That isn't one of your uploads." }, 403);
  const finalPath = match[2].startsWith("post-") ? `${match[1]}/posts/${match[2].slice("post-".length)}` : `${match[1]}/${match[2]}`;

  const removePending = () => admin.storage.from(PENDING_BUCKET).remove([path]);

  const { data: file, error: downloadError } = await admin.storage.from(PENDING_BUCKET).download(path);
  if (downloadError || !file) return reply({ status: "error", message: "We couldn't find that upload. Please try again." });
  if (file.size > MAX_BYTES) {
    await removePending();
    return reply({ status: "rejected", message: "That picture is too large." });
  }

  const apiKey = Deno.env.get("GOOGLE_VISION_API_KEY");
  if (!apiKey) {
    console.error("GOOGLE_VISION_API_KEY is not set.");
    await removePending();
    return reply({ status: "error", message: "Picture checking isn't set up yet, so pictures can't be added right now." });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let annotation: Record<string, string> | undefined;
  try {
    const response = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [{ image: { content: encodeBase64(bytes) }, features: [{ type: "SAFE_SEARCH_DETECTION" }] }] }),
    });
    const result = await response.json();
    if (!response.ok || result.responses?.[0]?.error) throw new Error(JSON.stringify(result.error ?? result.responses?.[0]?.error));
    annotation = result.responses?.[0]?.safeSearchAnnotation;
  } catch (error) {
    console.error("Cloud Vision request failed:", error);
  }

  // If the picture couldn't be checked, it isn't published.
  if (!annotation) {
    await removePending();
    return reply({ status: "error", message: "We couldn't check that picture right now. Please try again in a moment." });
  }

  const problems = Object.entries(LIMITS)
    .filter(([category, limit]) => LIKELIHOOD.indexOf(annotation[category] ?? "UNKNOWN") >= LIKELIHOOD.indexOf(limit.at))
    .map(([, limit]) => limit.message);
  if (problems.length) {
    await removePending();
    console.log(`Rejected ${path}: ${problems.join(", ")}`);
    return reply({ status: "rejected", message: `This picture looks like it contains ${problems.join(" or ")}, which isn't allowed on Bandmates. Please choose a different one.` });
  }

  const { error: uploadError } = await admin.storage.from(PUBLIC_BUCKET).upload(finalPath, file, {
    contentType: file.type || (finalPath.endsWith(".webp") ? "image/webp" : "image/jpeg"),
    cacheControl: "31536000",
  });
  await removePending();
  if (uploadError) {
    console.error("Publishing the approved picture failed:", uploadError.message);
    return reply({ status: "error", message: "Your picture passed the check but couldn't be saved. Please try again." });
  }
  return reply({ status: "approved", url: admin.storage.from(PUBLIC_BUCKET).getPublicUrl(finalPath).data.publicUrl });
});
