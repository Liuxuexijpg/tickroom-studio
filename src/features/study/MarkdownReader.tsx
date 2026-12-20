import { Component, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Root, RootContent } from 'mdast'

// Transform only plain text nodes. Links in code blocks remain code, and an
// embed never causes the reader to fetch another document or image.
function wikiLinks() {
  function visit(node: Root | RootContent) {
    if (
      !('children' in node) ||
      node.type === 'link' ||
      node.type === 'linkReference'
    )
      return
    const children: RootContent[] = []
    for (const child of node.children) {
      if (child.type !== 'text') {
        visit(child)
        children.push(child)
        continue
      }
      const value = child.value
      let i = 0
      for (const match of value.matchAll(
        /(?<!!)\[\[([^\[\]\n|]{1,1024})(?:\|([^\]\n]{1,220}))?\]\]/g,
      )) {
        if (match.index > i)
          children.push({ type: 'text', value: value.slice(i, match.index) })
        children.push({
          type: 'link',
          url: '#wiki:' + encodeURIComponent(match[1]),
          children: [{ type: 'text', value: match[2] || match[1] }],
        })
        i = match.index + match[0].length
      }
      if (i < value.length)
        children.push({ type: 'text', value: value.slice(i) })
    }
    node.children = children
  }
  return (tree: Root) => visit(tree)
}

class PlainFallback extends Component<
  { children: ReactNode; source: string },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <pre className="noteRaw">{this.props.source}</pre>
    ) : (
      this.props.children
    )
  }
}

export default function MarkdownReader({
  body,
  follow,
}: {
  body: string
  follow: (target: string) => void
}) {
  // The original source (including metadata) remains available in source view.
  const text = body.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
  return (
    <PlainFallback source={body}>
      <Markdown
        skipHtml
        remarkPlugins={[remarkGfm, wikiLinks]}
        components={{
          img: ({ alt }) => (
            <span className="mdMedia">〔图片{alt ? ' · ' + alt : ''}〕</span>
          ),
          a: ({ href, children }) => {
            if (href && /^https?:\/\//i.test(href))
              return (
                <a target="_blank" rel="noreferrer noopener" href={href}>
                  {children}
                </a>
              )
            if (
              href?.startsWith('#wiki:') ||
              (href && /\.md(#.*)?$/i.test(href))
            ) {
              return (
                <button
                  type="button"
                  className="mdLink"
                  onClick={() => follow(href)}
                >
                  {children}
                </button>
              )
            }
            return <span>{children}</span>
          },
          table: ({ children }) => (
            <div className="mdTable">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {text}
      </Markdown>
    </PlainFallback>
  )
}
