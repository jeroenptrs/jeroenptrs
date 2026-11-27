export interface ParsedXStatus {
  username: string | null;
  statusId: string;
  canonicalUrl: string;
  fallbackLabel: string;
}

const ALLOWED_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);

const USERNAME_RE = /^[A-Za-z0-9_]{1,30}$/;
const STATUS_ID_RE = /^\d+$/;

/**
 * Parses a single X/Twitter status URL into a clean canonical URL with all
 * tracking query params (s, t, a, etc.) and fragments stripped.
 */
export function parseXStatusUrl(raw: string): ParsedXStatus | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) {
    return null;
  }

  const segments = url.pathname.split("/").filter(Boolean);

  // /<username>/status/<id> or /<username>/statuses/<id>
  if (
    segments.length === 3 &&
    USERNAME_RE.test(segments[0]) &&
    (segments[1] === "status" || segments[1] === "statuses") &&
    STATUS_ID_RE.test(segments[2])
  ) {
    const isAnonymous = segments[0].toLowerCase() === "i";
    const username = isAnonymous ? null : segments[0];
    const statusId = segments[2];
    const canonicalUrl = username
      ? `https://x.com/${username}/status/${statusId}`
      : `https://x.com/i/status/${statusId}`;
    const fallbackLabel = username ? `View post by @${username} on X` : "View post on X";

    return { username, statusId, canonicalUrl, fallbackLabel };
  }

  // /i/web/status/<id>
  if (
    segments.length === 4 &&
    segments[0].toLowerCase() === "i" &&
    segments[1].toLowerCase() === "web" &&
    (segments[2] === "status" || segments[2] === "statuses") &&
    STATUS_ID_RE.test(segments[3])
  ) {
    const statusId = segments[3];
    return {
      username: null,
      statusId,
      canonicalUrl: `https://x.com/i/status/${statusId}`,
      fallbackLabel: "View post on X",
    };
  }

  return null;
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeHtmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function renderXEmbedHtml(status: ParsedXStatus, theme: "light" | "dark" = "light"): string {
  const safeUrl = escapeHtmlAttribute(status.canonicalUrl);
  const safeLabelAttr = escapeHtmlAttribute(status.fallbackLabel);
  const safeLabelText = escapeHtmlText(status.fallbackLabel);

  return [
    `<div class="x-embed" data-x-embed-url="${safeUrl}" data-x-embed-label="${safeLabelAttr}">`,
    `<blockquote class="twitter-tweet" data-dnt="true" data-theme="${theme}">`,
    `<a href="${safeUrl}" rel="noopener noreferrer">${safeLabelText}</a>`,
    `</blockquote>`,
    `</div>\n`,
  ].join("");
}
