import { memo, createElement } from "react";

interface MarkdownProps {
  content: string;
}

export const Markdown = memo(function Markdown({ content }: MarkdownProps) {
  const blocks = content.split(/\n\n+/);

  return (
    <div className="space-y-4 text-sm leading-relaxed text-gray-200">
      {blocks.map((block, i) => {
        const headerMatch = block.match(/^(#{1,6})\s+(.*)/s);
        if (headerMatch) {
          const level = Math.min(Math.max(headerMatch[1].length, 1), 6) as 1 | 2 | 3 | 4 | 5 | 6;
          const text = headerMatch[2];
          const classNames: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
            1: "text-2xl font-bold text-white mt-6 mb-4",
            2: "text-xl font-semibold text-white mt-5 mb-3",
            3: "text-lg font-medium text-white mt-4 mb-2",
            4: "text-base font-medium text-white mt-3 mb-2",
            5: "text-sm font-medium text-white mt-2 mb-1",
            6: "text-sm font-medium text-gray-300 mt-2 mb-1",
          };
          const tag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
          return createElement(tag, { key: i, className: classNames[level] }, renderInline(text));
        }

        if (block.startsWith("- ") || block.startsWith("* ")) {
          const items = block.split(/\n/).filter(line => line.trim().length > 0);
          return (
            <ul key={i} className="list-disc pl-5 space-y-1 my-3">
              {items.map((item, j) => {
                const text = item.replace(/^[-*]\s+/, "");
                return <li key={j}>{renderInline(text)}</li>;
              })}
            </ul>
          );
        }

        if (/^\d+\.\s/.test(block)) {
          const items = block.split(/\n/).filter(line => line.trim().length > 0);
          return (
            <ol key={i} className="list-decimal pl-5 space-y-1 my-3">
              {items.map((item, j) => {
                const text = item.replace(/^\d+\.\s+/, "");
                return <li key={j}>{renderInline(text)}</li>;
              })}
            </ol>
          );
        }

        return (
          <p key={i} className="my-2">
            {renderInline(block)}
          </p>
        );
      })}
    </div>
  );
});

function renderInline(text: string) {
  const parts = text.split(/(\*\*.*?\*\*)/g);

  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**")) {
          return <strong key={i} className="font-semibold text-white">{part.slice(2, -2)}</strong>;
        }
        return part;
      })}
    </>
  );
}
