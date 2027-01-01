import type { ReactNode } from 'react';

/**
 * Just enough Markdown for docs/blog.md (headings, paragraphs, lists, *em*, **strong**, `code`,
 * [links](url) and bare URLs), rendered to React elements: no HTML strings, no dependency.
 */
export interface Post {
  title: string;
  blocks: ReactNode[];
}

const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s)]+[^\s).,:;])/g;

function inline(text: string, key: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={k}>{inline(part.slice(2, -2), k)}</strong>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={k}>{part.slice(1, -1)}</em>;
    if (part.startsWith('`') && part.endsWith('`')) return <code key={k} className="bg-asphalt px-1 font-mono text-[0.9em]">{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    const href = link ? link[2]! : /^https?:\/\//.test(part) ? part : null;
    if (href)
      return (
        <a key={k} href={href} className="font-semibold underline underline-offset-4 hover:text-red">
          {link ? link[1] : part.replace(/^https?:\/\//, '')}
        </a>
      );
    return part;
  });
}

export function parsePost(md: string): Post {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let title = '';
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    const k = `b${blocks.length}`;
    if (para.length) {
      blocks.push(
        <p key={k} className="text-lg leading-relaxed">
          {inline(para.join(' '), k)}
        </p>,
      );
      para = [];
    }
    if (list) {
      const items = list.items.map((it, i) => (
        <li key={i} className="pl-1">
          {inline(it, `${k}-${i}`)}
        </li>
      ));
      blocks.push(
        list.ordered ? (
          <ol key={k} className="flex list-decimal flex-col gap-2 pl-6 text-lg leading-relaxed marker:font-timing marker:text-red">
            {items}
          </ol>
        ) : (
          <ul key={k} className="flex list-disc flex-col gap-2 pl-6 text-lg leading-relaxed marker:text-red">
            {items}
          </ul>
        ),
      );
      list = null;
    }
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = /^- (.*)$/.exec(line);
    const numbered = /^\d+\. (.*)$/.exec(line);
    if (line.startsWith('# ')) {
      flush();
      title = line.slice(2);
    } else if (line.startsWith('## ')) {
      flush();
      blocks.push(
        <h2 key={`b${blocks.length}`} className="display mt-6 text-3xl md:text-4xl">
          {line.slice(3)}
        </h2>,
      );
    } else if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (para.length || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]!);
    } else if (line === '') {
      flush();
    } else if (list && /^\s+\S/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      if (list) flush();
      para.push(line);
    }
  }
  flush();
  return { title, blocks };
}
