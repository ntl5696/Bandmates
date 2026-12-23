import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";
import { blockedWords } from "./blocked-words";

// Real names and places that contain a blocked word but are fine on their own.
const allowed = ["dickinson", "dickens", "penistone", "scunthorpe", "shiitake", "shittake", "cockburn", "hancock"];

const dataset = englishDataset.build();
const matcher = new RegExpMatcher({
  ...dataset,
  ...englishRecommendedTransformers,
  // Keep the library's own allow list (e.g. "assassin", "bass") and add ours.
  whitelistedTerms: [...(dataset.whitelistedTerms ?? []), ...allowed],
});

// Characters people swap in to dodge filters, e.g. "sh1t", "@ss", "$lut".
const lookalikes: Record<string, string> = {
  a: "a4@", b: "b8", e: "e3", g: "g9", i: "i1!|", l: "l1|", o: "o0", s: "s5$", t: "t7+", z: "z2",
};

function termPattern(term: string) {
  return [...term.toLowerCase()].map(char => {
    if (char === " ") return "[\\s._-]*"; // "blow job", "blow-job" and "blowjob" all match
    if (/[a-z]/.test(char)) {
      const chars = (lookalikes[char] ?? char).replace(/[\\\]^-]/g, "\\$&");
      return `[${chars}]+`; // "+" also catches stretched letters, e.g. "biiitch"
    }
    return char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("") + plural(term);
}

// "-es" only where English uses it ("bitches"), so "spic" doesn't block "spices".
function plural(term: string) {
  return /(s|x|ch|sh)$/i.test(term) ? "(?:es)?" : "s?";
}

// Whole words only (plus plurals), so "tit" matches "tits" but not "title".
const listPattern = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...blockedWords].sort((a, b) => b.length - a.length).map(termPattern).join("|")})(?![\\p{L}\\p{N}])`,
  "iu",
);

// "f u c k" or "f.u.c.k" -> "fuck", so spacing letters out doesn't get around the filter.
function joinSpacedLetters(text: string) {
  return text.replace(/\b(?:[a-z0-9@$][\s.\-_*]+){2,}[a-z0-9@$]\b/gi, run => run.replace(/[\s.\-_*]+/g, ""));
}

function matches(text: string) {
  // Strip accents so "fück" is treated like "fuck".
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "");
  return matcher.hasMatch(plain) || listPattern.test(plain);
}

/** True when the text contains a curse word or slur, including common disguised spellings. */
export function containsBlockedLanguage(text: string) {
  if (!text.trim()) return false;
  return matches(text) || matches(joinSpacedLetters(text));
}

export const blockedLanguageMessage = "Please keep it friendly. That contains language we don't allow on Bandmates.";
