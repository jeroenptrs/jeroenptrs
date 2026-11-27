import { Marked, type TokenizerAndRendererExtension, type Tokens } from "marked";
import { parseXStatusUrl, renderXEmbedHtml, type ParsedXStatus } from "./twitter";

interface XEmbedToken extends Tokens.Generic {
  type: "xEmbed";
  raw: string;
  status: ParsedXStatus;
}

const BARE_X_STATUS_LINE_RE =
  /^[ \t]*(https?:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\/[^\s<>]+)[ \t]*(?:\r?\n|$)/;

const xEmbedExtension: TokenizerAndRendererExtension = {
  name: "xEmbed",
  level: "block",
  start(src) {
    return src.search(/^[ \t]*https?:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\//m);
  },
  tokenizer(src): XEmbedToken | undefined {
    const match = BARE_X_STATUS_LINE_RE.exec(src);
    if (!match) return undefined;

    const status = parseXStatusUrl(match[1]);
    if (!status) return undefined;

    return {
      type: "xEmbed",
      raw: match[0],
      status,
    };
  },
  renderer(token) {
    const embedToken = token as XEmbedToken;
    return renderXEmbedHtml(embedToken.status);
  },
};

const markdownParser = new Marked({
  async: false,
  gfm: true,
  breaks: false,
});

markdownParser.use({
  extensions: [xEmbedExtension],
});

export function renderMarkdown(source: string): string {
  return markdownParser.parse(source, { async: false });
}
