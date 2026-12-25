import type { MessageEntity } from "grammy/types";
import ReactMarkdown from "react-markdown";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";

/** 텔레그램이 한 메시지에 허용하는 길이. 서식을 뺀 글자를 UTF-16 단위로 세므로 JS의 length와 같다. */
export const MESSAGE_LIMIT = 4096;
/** 텔레그램은 한 메시지에서 서식 100개까지만 적용한다. 머리글 몫을 남겨 둔다. */
const ENTITY_LIMIT = 95;
/** 휴대전화 화면에서 고정폭 표가 줄바꿈 없이 보이는 너비 */
const TABLE_WIDTH = 40;

export interface Entity {
  type: "bold" | "italic" | "strikethrough" | "code" | "pre" | "text_link" | "blockquote";
  offset: number;
  length: number;
  url?: string;
  language?: string;
}

/**
 * 보낼 글과 서식. HTML 문자열 대신 위치 정보로 서식을 지정하면
 * 닫히지 않은 태그나 이스케이프 실수가 생길 수 없고, 어디서 잘라도 서식이 깨지지 않는다.
 * Markdown을 그대로 받는 sendRichMessage는 AI가 쓴 글이 버튼이나 외부 이미지로 바뀔 수 있어 쓰지 않는다.
 */
export interface Rich {
  text: string;
  entities: Entity[];
}

export const toApiEntities = (entities: Entity[]) => entities as MessageEntity[];

export const plain = (text: string): Rich => ({ text, entities: [] });

export const styled = (type: "bold" | "italic", text: string): Rich => ({
  text,
  entities: text ? [{ type, offset: 0, length: text.length }] : [],
});

export function join(...parts: Rich[]): Rich {
  const out = plain("");
  for (const part of parts) {
    out.entities.push(...part.entities.map((e) => ({ ...e, offset: e.offset + out.text.length })));
    out.text += part.text;
  }
  return out;
}

interface Node {
  type: string;
  value?: string;
  children?: Node[];
  url?: string;
  alt?: string | null;
  lang?: string | null;
  ordered?: boolean | null;
  start?: number | null;
  spread?: boolean | null;
  checked?: boolean | null;
  identifier?: string;
  label?: string | null;
}

/** 웹 화면과 같은 파서를 쓰되, 화면을 그리기 직전의 구문 트리만 가져온다. */
function parse(markdown: string): Node {
  let tree: Node = { type: "root", children: [] };
  const capture = () => (root: Node) => {
    tree = root;
    return { type: "root" as const, children: [] };
  };
  ReactMarkdown({ children: markdown, remarkPlugins: [remarkGfm, remarkCjkFriendly, capture] });
  return tree;
}

type Style = Pick<Entity, "type" | "url"> & { open?: Entity };

class Writer {
  text = "";
  entities: Entity[] = [];
  definitions = new Map<string, string>();
  quoted = false;
  #styles: Style[] = [];

  write(value: string) {
    this.#append(value, this.#styles);
  }

  /** 코드에는 다른 서식을 겹칠 수 없다. 링크 안의 코드는 링크만 남긴다. */
  code(value: string) {
    const link = this.#styles.find((s) => s.type === "text_link");
    this.#append(value, [link ?? { type: "code" }]);
  }

  with(style: Style, body: () => void) {
    this.#styles.push(style);
    body();
    this.#styles.pop();
  }

  /** 본문을 통째로 감싸는 서식 */
  wrap(entity: Omit<Entity, "offset" | "length">, body: () => void) {
    const offset = this.text.length;
    const outer = this.#styles;
    if (entity.type === "pre") this.#styles = [];
    body();
    this.#styles = outer;
    const length = this.text.length - offset;
    if (length > 0) this.entities.push({ ...entity, offset, length });
  }

  #append(value: string, styles: Style[]) {
    if (!value) return;
    const offset = this.text.length;
    this.text += value;
    for (const style of styles) {
      if (style.open && style.open.offset + style.open.length === offset) style.open.length += value.length;
      else {
        style.open = { type: style.type, offset, length: value.length, ...(style.url ? { url: style.url } : {}) };
        this.entities.push(style.open);
      }
    }
  }
}

const isWebLink = (url: string) => /^(https?|tg):\/\/\S+$/i.test(url);

function link(w: Writer, url: string, body: () => void) {
  if (isWebLink(url)) w.with({ type: "text_link", url }, body);
  else body();
}

function html(w: Writer, value: string) {
  if (/^<br\s*\/?>$/i.test(value.trim())) w.write("\n");
  else if (!value.trim().startsWith("<!--")) w.write(value);
}

function inline(w: Writer, nodes: Node[] = []) {
  for (const node of nodes) {
    const children = () => inline(w, node.children);
    switch (node.type) {
      case "strong":
        w.with({ type: "bold" }, children);
        break;
      case "emphasis":
        w.with({ type: "italic" }, children);
        break;
      case "delete":
        w.with({ type: "strikethrough" }, children);
        break;
      case "inlineCode":
        w.code(node.value ?? "");
        break;
      case "link": {
        const label = node.children?.length === 1 ? node.children[0].value : undefined;
        // 주소를 그대로 쓴 링크는 텔레그램이 알아서 연결한다.
        if (label && [label, `http://${label}`, `mailto:${label}`].includes(node.url ?? "")) children();
        else link(w, node.url ?? "", children);
        break;
      }
      case "linkReference":
        link(w, w.definitions.get(node.identifier ?? "") ?? "", children);
        break;
      case "image":
        link(w, node.url ?? "", () => w.write(node.alt || "이미지"));
        break;
      case "imageReference":
        link(w, w.definitions.get(node.identifier ?? "") ?? "", () => w.write(node.alt || "이미지"));
        break;
      case "footnoteReference":
        w.write(`[${node.label ?? node.identifier}]`);
        break;
      case "break":
        w.write("\n");
        break;
      case "html":
        html(w, node.value ?? "");
        break;
      default:
        if (node.children) children();
        else w.write(node.value ?? "");
    }
  }
}

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;

/** 고정폭 글꼴에서 차지하는 칸 수. 한글은 두 칸이다. */
const columns = (text: string) =>
  [...text].reduce((sum, c) => sum + (/[\p{M}\u200d]/u.test(c) ? 0 : WIDE.test(c) ? 2 : 1), 0);

function cellText(w: Writer, cell: Node | undefined): string {
  const inner = new Writer();
  inner.definitions = w.definitions;
  inline(inner, cell?.children);
  return inner.text.replace(/\s+/g, " ").trim();
}

function table(w: Writer, node: Node) {
  const rows = (node.children ?? []).map((row) => row.children ?? []);
  const cells = rows.map((row) => rows[0].map((_, i) => cellText(w, row[i])));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((row) => columns(row[i])), 1));
  const total = widths.reduce((sum, n) => sum + n, 0) + (widths.length - 1) * 3;

  if (total <= TABLE_WIDTH) {
    const line = (row: string[]) =>
      row.map((cell, i) => cell + " ".repeat(widths[i] - columns(cell))).join(" | ").trimEnd();
    const rule = widths.map((n) => "-".repeat(n)).join("-+-");
    w.wrap({ type: "pre" }, () => w.write([line(cells[0]), rule, ...cells.slice(1).map(line)].join("\n")));
    return;
  }
  // 넓은 표는 휴대전화에서 줄이 엉키므로 한 행씩 "제목: 값"으로 풀어 쓴다.
  rows.slice(1).forEach((row, r) => {
    if (r > 0) w.write("\n\n");
    w.with({ type: "bold" }, () => inline(w, row[0]?.children));
    row.slice(1).forEach((cell, i) => {
      if (!cells[r + 1][i + 1]) return;
      w.write(`\n${cells[0][i + 1]}: `);
      inline(w, cell.children);
    });
  });
}

function list(w: Writer, node: Node, depth: number) {
  const indent = "    ".repeat(depth);
  (node.children ?? []).forEach((item, i) => {
    if (i > 0) w.write(node.spread ? "\n\n" : "\n");
    const check = item.checked == null ? "" : item.checked ? "☑" : "☐";
    const bullet = node.ordered ? `${(node.start ?? 1) + i}.` : check || (depth % 2 === 0 ? "•" : "◦");
    w.write(`${indent}${bullet} ${node.ordered && check ? `${check} ` : ""}`);
    (item.children ?? []).forEach((child, j) => {
      if (j > 0 || child.type === "list" || child.type === "code") w.write("\n");
      if (child.type === "list") list(w, child, depth + 1);
      else {
        if (j > 0 && child.type === "paragraph") w.write(indent + "    ");
        block(w, child);
      }
    });
  });
}

function blocks(w: Writer, nodes: Node[] = []) {
  nodes
    .filter((node) => node.type !== "definition")
    .forEach((node, i, all) => {
      if (i > 0) w.write(all[i - 1].type === "heading" ? "\n" : "\n\n");
      block(w, node);
    });
}

function block(w: Writer, node: Node) {
  switch (node.type) {
    case "heading":
      w.with({ type: "bold" }, () => inline(w, node.children));
      break;
    case "code":
      w.wrap({ type: "pre", ...(node.lang ? { language: node.lang } : {}) }, () => w.write(node.value ?? ""));
      break;
    case "blockquote":
      // 텔레그램은 인용 안의 인용을 지원하지 않아 바깥 인용만 표시한다.
      if (w.quoted) blocks(w, node.children);
      else {
        w.quoted = true;
        w.wrap({ type: "blockquote" }, () => blocks(w, node.children));
        w.quoted = false;
      }
      break;
    case "list":
      list(w, node, 0);
      break;
    case "table":
      table(w, node);
      break;
    case "thematicBreak":
      w.write("──────────");
      break;
    case "html":
      html(w, node.value ?? "");
      break;
    case "footnoteDefinition":
      w.write(`[${node.label ?? node.identifier}] `);
      blocks(w, node.children);
      break;
    default:
      inline(w, node.children);
  }
}

/** AI가 쓴 Markdown을 텔레그램 글과 서식으로 바꾼다. 쓰다 만 Markdown도 그대로 보낼 수 있는 결과가 나온다. */
export function render(markdown: string): Rich {
  const w = new Writer();
  const root = parse(markdown);
  for (const node of root.children ?? [])
    if (node.type === "definition" && node.identifier && node.url) w.definitions.set(node.identifier, node.url);
  blocks(w, root.children);
  const entities = w.entities.sort((a, b) => a.offset - b.offset || b.length - a.length);
  // 스트리밍 중에 이모지가 반만 도착하면 JSON으로 보낼 수 없는 글자가 남는다.
  return { text: w.text.toWellFormed(), entities };
}

function slice({ text, entities }: Rich, start: number, end: number): Rich {
  return {
    text: text.slice(start, end),
    entities: entities.flatMap((e) => {
      const from = Math.max(e.offset, start);
      const to = Math.min(e.offset + e.length, end);
      return to > from ? [{ ...e, offset: from - start, length: to - from }] : [];
    }),
  };
}

const graphemes = new Intl.Segmenter("ko", { granularity: "grapheme" });

const insidePre = (entities: Entity[], at: number) =>
  entities.find((e) => e.type === "pre" && e.offset < at && at < e.offset + e.length);

/** limit 안에서 가장 자연스럽게 끊을 자리 */
function cutPoint({ text, entities }: Rich, limit: number): number {
  const max = Math.max(1, Math.min(limit, entities[ENTITY_LIMIT]?.offset ?? limit));
  const crossing = insidePre(entities, max);
  // 코드 블록이 다음 메시지 하나에 들어가면 나누지 않고 통째로 넘긴다.
  if (crossing && crossing.offset > 0 && (crossing.length <= limit || crossing.offset >= max / 4)) return crossing.offset;

  const find = (mark: string, allowed: (at: number) => boolean) => {
    for (let at = text.lastIndexOf(mark, max); at >= max / 2; at = text.lastIndexOf(mark, at - 1)) if (allowed(at)) return at;
    return 0;
  };
  const outside = (at: number) => !insidePre(entities, at);
  return (
    find("\n\n", outside) ||
    find("\n", outside) ||
    find("\n", () => true) ||
    find(" ", () => true) ||
    graphemes.segment(text.slice(0, max + 64)).containing(max)?.index ||
    max
  );
}

/** 긴 글을 여러 메시지로 나눈다. 앞부분이 같으면 나누는 자리도 같아 스트리밍 중에 앞 메시지가 흔들리지 않는다. */
export function split(rich: Rich, limit: number): Rich[] {
  const parts: Rich[] = [];
  let rest = rich;
  while (rest.text.length > limit || rest.entities.length > ENTITY_LIMIT) {
    const cut = cutPoint(rest, limit);
    const code = insidePre(rest.entities, cut);
    const end = code ? cut : rest.text.slice(0, cut).trimEnd().length;
    if (end > 0) parts.push(slice(rest, 0, end));
    // 경계가 된 줄바꿈만 버리고, 코드의 들여쓰기와 빈 줄은 살린다.
    const nextCode = rest.entities.find((e) => e.type === "pre" && e.offset >= cut)?.offset ?? Infinity;
    const separator = /^ ?\n*/.exec(rest.text.slice(cut))?.[0].length ?? 0;
    const gap = code ? Number(rest.text[cut] === "\n") : Math.min(separator, nextCode - cut);
    rest = slice(rest, cut + gap, rest.text.length);
  }
  if (rest.text.trim() || parts.length === 0) parts.push(rest);
  return parts;
}
