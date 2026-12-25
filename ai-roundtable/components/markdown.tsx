"use client";

import { memo, useRef, useState, type ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkCjkFriendly from "remark-cjk-friendly";
import remarkGfm from "remark-gfm";
import { splitMarkdown } from "@/lib/split-markdown";

function CodeBlock({ children, node, ...props }: ComponentProps<"pre"> & { node?: unknown }) {
  const ref = useRef<HTMLPreElement>(null);
  const [label, setLabel] = useState("복사");
  const code = (node as { children?: { properties?: { className?: unknown } }[] } | undefined)?.children?.[0];
  const classes = Array.isArray(code?.properties?.className) ? code.properties.className.map(String) : [];
  const language = classes.find((c) => c.startsWith("language-"))?.slice(9) ?? "코드";

  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current?.textContent?.replace(/\n$/, "") ?? "");
      setLabel("복사됨");
    } catch {
      setLabel("복사 실패");
    }
    setTimeout(() => setLabel("복사"), 1600);
  }

  return (
    <div className="code-block overflow-hidden rounded-md border border-line bg-white">
      <div className="flex items-center justify-between border-b border-line bg-mist py-1 pr-1 pl-4 text-xs text-muted">
        <span>{language}</span>
        <button type="button" onClick={copy} aria-live="polite" className="rounded px-2.5 py-1.5 font-medium text-ink hover:bg-ink/8">
          {label}
        </button>
      </div>
      <pre ref={ref} {...props}>{children}</pre>
    </div>
  );
}

const components: Components = {
  pre: CodeBlock,
  a: ({ node: _node, ...props }) => (props.href?.startsWith("#") ? <a {...props} /> : <a {...props} target="_blank" rel="noreferrer" />),
  // 답변에 든 외부 이미지는 자동으로 불러오지 않고 링크로 보여 준다.
  img: ({ src, alt }) =>
    typeof src === "string" ? <a href={src} target="_blank" rel="noreferrer">{alt || "이미지 보기"}</a> : null,
  table: ({ node: _node, ...props }) => <div className="table-wrap"><table {...props} /></div>,
};

// "**주제(Topic)**는"처럼 강조 뒤에 조사가 붙어도 굵게 보이도록 CJK 규칙을 더한다.
const remarkPlugins = [remarkGfm, remarkCjkFriendly];
const rehypePlugins = [rehypeHighlight];

const Part = memo(function Part({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
      {text}
    </ReactMarkdown>
  );
});

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-chat">
      {splitMarkdown(text).map((part, i) => <Part key={i} text={part} />)}
    </div>
  );
});
