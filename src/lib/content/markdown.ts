import { Marked, type TokenizerAndRendererExtension, type Tokens } from "marked";
import {
  matchCheckpointDirectiveAtStart,
  matchDiagramDirectiveAtStart,
  type ParsedCheckpointDirective,
  type ParsedDiagramDirective,
} from "../../diagrams/directive";
import { getDiagram } from "../../diagrams/registry";
import {
  escapeHtmlAttribute,
  parseXStatusUrl,
  renderXEmbedHtml,
  type ParsedXStatus,
} from "./twitter";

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

interface CheckpointToken extends Tokens.Generic {
  type: "checkpoint";
  raw: string;
  directive: ParsedCheckpointDirective;
}

const BARE_X_STATUS_LINE_RE =
  /^[ \t]*(https?:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\/[^\s<>]+)[ \t]*(?:\r?\n|$)/;

const SCROLLY_FIGURE_RE =
  /<figure\b[^>]*\bdata-diagram="([^"]+)"[^>]*\bdata-diagram-scroll="h2"[^>]*>[\s\S]*?<\/figure>\n?/g;
const STAGES_ATTR_RE = /\bdata-stages="(\d+)"/;
const PRE_OR_H2_RE = /<pre\b[\s\S]*?<\/pre>|<h2(\b[^>]*)>/gi;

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
    return entry.renderHtml({
      caption: diagramToken.directive.caption,
      scroll: diagramToken.directive.scroll,
    });
  },
};

const checkpointExtension: TokenizerAndRendererExtension = {
  name: "checkpoint",
  level: "inline",
  start(src) {
    return src.indexOf(":checkpoint{");
  },
  tokenizer(src): CheckpointToken | undefined {
    const matched = matchCheckpointDirectiveAtStart(src);
    if (!matched) return undefined;

    return {
      type: "checkpoint",
      raw: matched.raw,
      directive: matched.directive,
    };
  },
  renderer(token) {
    const checkpointToken = token as CheckpointToken;
    return `<span class="diagram-checkpoint" data-checkpoint="${escapeHtmlAttribute(checkpointToken.directive.step)}" aria-hidden="true"></span>`;
  },
};

interface HeadingMatch {
  index: number;
  length: number;
  attrs: string;
}

function findTopLevelH2s(fragment: string): HeadingMatch[] {
  const matches: HeadingMatch[] = [];
  PRE_OR_H2_RE.lastIndex = 0;

  let match = PRE_OR_H2_RE.exec(fragment);
  while (match !== null) {
    if (match[0].toLowerCase().startsWith("<h2")) {
      matches.push({
        index: match.index,
        length: match[0].length,
        attrs: match[1] ?? "",
      });
    }
    match = PRE_OR_H2_RE.exec(fragment);
  }

  return matches;
}

function stripScrollAttr(figureHtml: string): string {
  return figureHtml.replace(/\s+data-diagram-scroll="h2"/, "");
}

function wrapScrollyDiagrams(html: string): string {
  SCROLLY_FIGURE_RE.lastIndex = 0;
  const figureMatches: Array<{ index: number; raw: string; name: string }> = [];

  let match = SCROLLY_FIGURE_RE.exec(html);
  while (match !== null) {
    figureMatches.push({
      index: match.index,
      raw: match[0],
      name: match[1],
    });
    match = SCROLLY_FIGURE_RE.exec(html);
  }

  if (figureMatches.length === 0) {
    return html;
  }

  const output: string[] = [];
  let cursor = 0;

  for (let idx = 0; idx < figureMatches.length; idx += 1) {
    const current = figureMatches[idx];
    if (current.index < cursor) continue;

    output.push(html.slice(cursor, current.index));

    const figureEnd = current.index + current.raw.length;
    const nextFigureStart =
      idx + 1 < figureMatches.length ? figureMatches[idx + 1].index : html.length;
    const cleanFigure = stripScrollAttr(current.raw);

    const stagesMatch = STAGES_ATTR_RE.exec(current.raw);
    const stages = stagesMatch ? Number(stagesMatch[1]) : (getDiagram(current.name)?.stages ?? 1);

    const candidateSlice = html.slice(figureEnd, nextFigureStart);
    const headings = findTopLevelH2s(candidateSlice);

    if (headings.length === 0) {
      output.push(cleanFigure);
      cursor = figureEnd;
      continue;
    }

    const boundCount = Math.min(headings.length, stages);
    const boundEndInSlice =
      headings.length > stages ? headings[stages].index : candidateSlice.length;

    const boundSlice = candidateSlice.slice(0, boundEndInSlice);
    const markedParts: string[] = [];
    let sliceCursor = 0;

    for (let h = 0; h < boundCount; h += 1) {
      const heading = headings[h];
      const step = h === boundCount - 1 && boundCount < stages ? stages : h + 1;
      markedParts.push(boundSlice.slice(sliceCursor, heading.index));
      markedParts.push(`<h2${heading.attrs} data-diagram-step="${step}">`);
      sliceCursor = heading.index + heading.length;
    }
    markedParts.push(boundSlice.slice(sliceCursor));

    output.push(
      `<div data-diagram-scrolly="${current.name}" data-diagram-stages="${stages}" class="diagram-scrolly">${cleanFigure}${markedParts.join("")}</div><!-- /diagram-scrolly -->\n`,
    );
    cursor = figureEnd + boundEndInSlice;
  }

  if (cursor < html.length) {
    output.push(html.slice(cursor));
  }

  return output.join("");
}

const markdownParser = new Marked({
  async: false,
  gfm: true,
  breaks: false,
});

markdownParser.use({
  extensions: [xEmbedExtension, diagramExtension, checkpointExtension],
});

export function renderMarkdown(source: string): string {
  const rendered = markdownParser.parse(source, { async: false });
  return wrapScrollyDiagrams(rendered);
}
