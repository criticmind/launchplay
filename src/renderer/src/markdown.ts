/**
 * A small Markdown reader for release notes (GitHub flavour, the parts release notes use):
 * headings, paragraphs, bullet and numbered lists, code blocks, quotes, rules, and inline
 * code, bold, italic, links and bare URLs. Raw HTML is shown as text, never rendered.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] }

export type Block =
  | { type: 'heading'; level: number; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; text: string }
  | { type: 'quote'; children: Inline[] }
  | { type: 'hr' }

const SAFE_HREF = /^(https?:|mailto:)/i

/** Trailing punctuation after a bare URL belongs to the sentence, not the link. */
function trimUrl(url: string): string {
  return url.replace(/[.,;:!?)\]]+$/, '')
}

/** Short label for well-known GitHub links: pull requests and issues as #12, compares as v1...v2. */
export function linkLabel(url: string): string {
  const m = /^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:pull|issues)\/(\d+)\/?$/.exec(url)
  if (m) return `#${m[1]}`
  const c = /^https:\/\/github\.com\/[^/]+\/[^/]+\/compare\/([^/?#]+)$/.exec(url)
  if (c) return c[1]
  return url
}

const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<]+)/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  const push = (node: Inline) => {
    const last = out[out.length - 1]
    if (node.type === 'text' && last?.type === 'text') last.text += node.text
    else out.push(node)
  }
  let pos = 0
  for (const m of text.matchAll(INLINE)) {
    const start = m.index ?? 0
    let end = start + m[0].length
    if (start > pos) push({ type: 'text', text: text.slice(pos, start) })
    if (m[2] !== undefined) push({ type: 'code', text: m[2].trim() })
    else if (m[3] !== undefined || m[4] !== undefined) push({ type: 'strong', children: parseInline(m[3] ?? m[4]) })
    else if (m[5] !== undefined || m[6] !== undefined) push({ type: 'em', children: parseInline(m[5] ?? m[6]) })
    else if (m[7] !== undefined) {
      const href = m[8]
      if (SAFE_HREF.test(href)) push({ type: 'link', href, children: parseInline(m[7]) })
      else push({ type: 'text', text: m[7] })
    } else if (m[9] !== undefined) push({ type: 'link', href: m[9], children: [{ type: 'text', text: linkLabel(m[9]) }] })
    else if (m[10] !== undefined) {
      const url = trimUrl(m[10])
      end = start + url.length
      push({ type: 'link', href: url, children: [{ type: 'text', text: linkLabel(url) }] })
    }
    // A trimmed bare URL leaves its tail to the text that follows.
    pos = end
  }
  if (pos < text.length) push({ type: 'text', text: text.slice(pos) })
  return out
}

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null
  let quote: string[] = []

  const flush = () => {
    if (para.length) blocks.push({ type: 'paragraph', children: parseInline(para.join(' ')) })
    if (list) blocks.push({ type: 'list', ordered: list.ordered, items: list.items.map(parseInline) })
    if (quote.length) blocks.push({ type: 'quote', children: parseInline(quote.join(' ')) })
    para = []
    list = null
    quote = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !lines[i].trimStart().startsWith(fence[1])) code.push(lines[i])
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      flush()
      blocks.push({ type: 'heading', level: heading[1].length, children: parseInline(heading[2]) })
      continue
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush()
      blocks.push({ type: 'hr' })
      continue
    }
    const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line)
    if (item) {
      const ordered = item[2] !== undefined
      if (!list || list.ordered !== ordered) {
        flush()
        list = { ordered, items: [] }
      }
      list.items.push(item[3])
      continue
    }
    const q = /^\s*>\s?(.*)$/.exec(line)
    if (q) {
      if (!quote.length) flush()
      quote.push(q[1])
      continue
    }
    // A plain line right after a list item continues that item.
    if (list) {
      list.items[list.items.length - 1] += ` ${line.trim()}`
      continue
    }
    if (quote.length) flush()
    para.push(line.trim())
  }
  flush()
  return blocks
}
