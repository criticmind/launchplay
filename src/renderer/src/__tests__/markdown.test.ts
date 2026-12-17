import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown } from '../markdown'

describe('parseMarkdown', () => {
  it('reads GitHub generated release notes', () => {
    const notes = [
      "## What's Changed",
      '* Add updates by @demdxx in https://github.com/criticmind/launchplay/pull/31',
      '* Fix `saves` path',
      '',
      '<!-- hidden -->',
      '**Full Changelog**: https://github.com/criticmind/launchplay/compare/v0.1.0...v0.2.0'
    ].join('\n')
    expect(parseMarkdown(notes)).toEqual([
      { type: 'heading', level: 2, children: [{ type: 'text', text: "What's Changed" }] },
      {
        type: 'list',
        ordered: false,
        items: [
          [
            { type: 'text', text: 'Add updates by @demdxx in ' },
            { type: 'link', href: 'https://github.com/criticmind/launchplay/pull/31', children: [{ type: 'text', text: '#31' }] }
          ],
          [{ type: 'text', text: 'Fix ' }, { type: 'code', text: 'saves' }, { type: 'text', text: ' path' }]
        ]
      },
      {
        type: 'paragraph',
        children: [
          { type: 'strong', children: [{ type: 'text', text: 'Full Changelog' }] },
          { type: 'text', text: ': ' },
          { type: 'link', href: 'https://github.com/criticmind/launchplay/compare/v0.1.0...v0.2.0', children: [{ type: 'text', text: 'v0.1.0...v0.2.0' }] }
        ]
      }
    ])
  })

  it('keeps code blocks as they are and joins paragraph lines', () => {
    expect(parseMarkdown('one\ntwo\n\n```sh\nmake *x*\n```\n---\n1. a\n2. b\n> quote')).toEqual([
      { type: 'paragraph', children: [{ type: 'text', text: 'one two' }] },
      { type: 'code', text: 'make *x*' },
      { type: 'hr' },
      { type: 'list', ordered: true, items: [[{ type: 'text', text: 'a' }], [{ type: 'text', text: 'b' }]] },
      { type: 'quote', children: [{ type: 'text', text: 'quote' }] }
    ])
  })
})

describe('parseInline', () => {
  it('links only web and mail addresses', () => {
    expect(parseInline('[x](javascript:void) [y](https://a.b)')).toEqual([
      { type: 'text', text: 'x ' },
      { type: 'link', href: 'https://a.b', children: [{ type: 'text', text: 'y' }] }
    ])
  })
  it('leaves trailing punctuation out of bare links and keeps snake_case words', () => {
    expect(parseInline('see https://a.b/c. and some_file_name *em*')).toEqual([
      { type: 'text', text: 'see ' },
      { type: 'link', href: 'https://a.b/c', children: [{ type: 'text', text: 'https://a.b/c' }] },
      { type: 'text', text: '. and some_file_name ' },
      { type: 'em', children: [{ type: 'text', text: 'em' }] }
    ])
  })
})
