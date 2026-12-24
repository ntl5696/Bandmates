// Shorteners hide where a link really goes.
const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "rb.gy", "goo.gl", "ow.ly", "shorturl.at", "t.ly"]);
const LINK = /(?:https?:\/\/|www\.)[^\s<>"']+|(?<![\w@.-])(?:[\p{L}\p{N}-]+\.)+(?:com|net|org|io|co|app|link|xyz|top|info|site|online|shop|click|live|me|ly|gd|gy|gl|at|ru)(?:\/[^\s<>"']*)?(?![\w.-])/giu;
const ASKS_FOR_SECRET = /\b(?:send|give|tell|share|need|confirm|verify|enter|reply with)\b[^.!?\n]{0,40}\b(?:password|(?:login|sign-in|security|verification|recovery|two-step|2fa|6-digit) codes?)\b/i;

/** What to warn someone about in a message they were sent, or null if nothing looks wrong. */
export function messageWarning(text: string, ownHost = typeof window === "undefined" ? "" : window.location.hostname) {
  if (ASKS_FOR_SECRET.test(text)) return "Never share your password or a login code. Bandmates won't ask for them in a message.";
  for (const [found] of text.matchAll(LINK)) {
    let link: URL;
    try {
      link = new URL(/^https?:\/\//i.test(found) ? found : `https://${found}`);
    } catch {
      continue;
    }
    const host = link.hostname.toLowerCase().replace(/^www\./, "");
    if (host === ownHost.replace(/^www\./, "")) continue;
    // Lookalike letters ("xn--"), a bare IP address, or "real-site.com@bad-site.com".
    if (host.includes("xn--") || /^[\d.]+$/.test(host) || host.startsWith("[") || link.username || link.password) {
      return "This link may be disguising where it goes. Don't open it unless you're sure.";
    }
    if (/b[a4]ndm[a4]te[s5]?/.test(host)) return "This link isn't the Bandmates site. Don't sign in there.";
    if (SHORTENERS.has(host)) return "This short link hides where it goes. Only open it if you trust it.";
  }
  return null;
}
