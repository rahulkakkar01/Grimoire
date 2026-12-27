import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'

/** Note blocks as plain lines with light markers, so Claude can see the structure. */
export function blocksToText(doc: PMNode, from: number, to: number): string {
  const lines: string[] = []
  const inlineText = (node: PMNode) => node.textBetween(0, node.content.size, '', ' ')

  const visit = (node: PMNode, indent: string) => {
    if (node.type.name === 'heading' && node.content.size) lines.push(`${'#'.repeat(node.attrs.level)} ${inlineText(node)}`)
    else if (node.isTextblock) lines.push(indent + inlineText(node))
    else {
      const ordered = node.type.name === 'orderedList'
      node.forEach((item, _offset, i) => {
        item.forEach((child, _o, childIndex) => {
          if (!child.isTextblock) visit(child, `${indent}  `)
          else if (childIndex === 0) lines.push(`${indent}${ordered ? `${i + 1}.` : '-'} ${inlineText(child)}`)
          else lines.push(`${indent}  ${inlineText(child)}`)
        })
      })
    }
  }

  doc.forEach((node, pos) => {
    if (pos < to && pos + node.nodeSize > from) visit(node, '')
  })
  return lines.join('\n').trim()
}

const wrap = (mark: string, text: string) => text.replace(/^(\s*)([^]*?)(\s*)$/, `$1${mark}$2${mark}$3`)

/** The whole note as standard Markdown, for export. */
export function toMarkdown(doc: JSONContent): string {
  const inline = (node: JSONContent): string =>
    (node.content ?? [])
      .map((child) => {
        if (child.type === 'hardBreak') return '  \n'
        const has = (type: string) => child.marks?.some((m) => m.type === type)
        let text = (child.text ?? '').replace(/([\\*_`[\]])/g, '\\$1')
        if (text.trim() && has('italic')) text = wrap('*', text)
        if (text.trim() && has('bold')) text = wrap('**', text)
        return text
      })
      .join('')
  const block = (node: JSONContent): string => {
    if (node.type === 'heading' && node.content?.length) return `${'#'.repeat(node.attrs!.level)} ${inline(node)}`
    if (node.type !== 'bulletList' && node.type !== 'orderedList') return inline(node)
    return node
      .content!.map((item, i) => {
        const marker = node.type === 'orderedList' ? `${i + 1}. ` : '- '
        const body = item.content!.map(block).join('\n')
        return marker + body.replace(/\n/g, `\n${' '.repeat(marker.length)}`)
      })
      .join('\n')
  }
  return `${(doc.content ?? []).map(block).join('\n\n').trim()}\n`
}

/** The reverse: turn Claude's lines back into note blocks. */
export function textToBlocks(text: string): JSONContent[] {
  const blocks: JSONContent[] = []
  const inline = (value: string): JSONContent[] =>
    value
      .split(/(\*\*[^*]+\*\*)/)
      .filter(Boolean)
      .map((part) =>
        /^\*\*[^*]+\*\*$/.test(part)
          ? { type: 'text', text: part.slice(2, -2), marks: [{ type: 'bold' }] }
          : { type: 'text', text: part },
      )
  const addItem = (type: string, value: string) => {
    const item = { type: 'listItem', content: [{ type: 'paragraph', content: inline(value) }] }
    const last = blocks.at(-1)
    if (last?.type === type) last.content!.push(item)
    else blocks.push({ type, content: [item] })
  }

  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const heading = line.match(/^(#+)\s+(.*)$/)
    const bullet = line.match(/^[-*•]\s+(.*)$/)
    const numbered = line.match(/^\d+[.)]\s+(.*)$/)
    if (heading) {
      blocks.push({ type: 'heading', attrs: { level: Math.min(heading[1].length, 2) }, content: inline(heading[2]) })
    } else if (bullet) addItem('bulletList', bullet[1])
    else if (numbered) addItem('orderedList', numbered[1])
    else blocks.push({ type: 'paragraph', content: inline(line) })
  }
  return blocks
}
