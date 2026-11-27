import { Marked, type TokenizerAndRendererExtension, type Tokens } from "marked";
import {
  matchDiagramDirectiveAtStart,
  type ParsedDiagramDirective,
} from "../../diagrams/directive";
import { getDiagram } from "../../diagrams/registry";
import { parseXStatusUrl, renderXEmbedHtml, type ParsedXStatus } from "./twitter";

interface XEmbedToken extends Tokens.Generic {
  type: "xEmbed";
  raw: string;
  status: ParsedXStatus;
}

interface DiagramToken extends Tokens.Generic {
  type: "diagram";
  raw: string;
  directive: ParsedDiagramDirective;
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

const diagramExtension: TokenizerAndRendererExtension = {
  name: "diagram",
  level: "block",
  start(src) {
    return src.search(/^[ \t]*::diagram\{/m);
  },
  tokenizer(src): DiagramToken | undefined {
    const matched = matchDiagramDirectiveAtStart(src);
    if (!matched) return undefined;

    if (!getDiagram(matched.directive.name)) {
      return undefined;
    }

    return {
      type: "diagram",
      raw: matched.raw,
      directive: matched.directive,
    };
  },
  renderer(token) {
    const diagramToken = token as DiagramToken;
    const entry = getDiagram(diagramToken.directive.name);
    if (!entry) return "";
    return entry.renderHtml({ caption: diagramToken.directive.caption });
  },
};

const markdownParser = new Marked({
  async: false,
  gfm: true,
  breaks: false,
});

markdownParser.use({
  extensions: [xEmbedExtension, diagramExtension],
});

export function renderMarkdown(source: string): string {
  return markdownParser.parse(source, { async: false });
}
