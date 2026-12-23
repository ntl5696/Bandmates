// Quick in-browser check for explicit pictures, so people get an answer right away.
// This is only a first pass: the server check (supabase/functions/moderate-image) is what actually decides.
import type { NSFWJS } from "nsfwjs/core";

// The model (~3.5 MB) is only downloaded the first time someone picks a picture.
let modelPromise: Promise<NSFWJS> | null = null;

function loadModel() {
  modelPromise ??= (async () => {
    const [{ load }, { MobileNetV2Model }] = await Promise.all([import("nsfwjs/core"), import("nsfwjs/models/mobilenet_v2")]);
    return load("MobileNetV2", { modelDefinitions: [MobileNetV2Model] });
  })();
  // If loading fails, try again next time instead of keeping the failure.
  modelPromise.catch(() => { modelPromise = null; });
  return modelPromise;
}

const LIMITS = { Porn: 0.5, Hentai: 0.5, Sexy: 0.85 } as const;

/**
 * Returns a reason when the picture is clearly explicit, or null when it looks fine.
 * Returns null if the check itself can't run: the server check still happens.
 */
export async function precheckImage(image: HTMLImageElement): Promise<string | null> {
  try {
    const model = await loadModel();
    const predictions = await model.classify(image);
    const score = (name: keyof typeof LIMITS) => predictions.find(prediction => prediction.className === name)?.probability ?? 0;
    const flagged = (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).some(name => score(name) >= LIMITS[name]);
    return flagged ? "This picture looks like it contains nudity or sexual content, which isn't allowed on Bandmates. Please choose a different one." : null;
  } catch (error) {
    console.error("In-browser picture check couldn't run:", error);
    return null;
  }
}
