import { describe, expect, it } from 'vitest'
import { WINE_PLUGIN } from '../builtin-plugins'
import { applyPatch, findPage, resolveConfig, schemaFields, setPath, validateSchema, visible, type SettingsSchema } from '../settings-schema'

const schema: SettingsSchema = {
  children: [
    { type: 'boolean', key: 'fullscreen', title: 'Fullscreen', default: true },
    {
      type: 'tabs',
      tabs: [
        {
          id: 'video',
          title: 'Video',
          children: [
            { type: 'number', key: 'video.scale', title: 'Scale', min: 1, max: 4, default: 2 },
            {
              type: 'page',
              id: 'filters',
              title: 'Filters',
              children: [{ type: 'select', key: 'video.filter', title: 'Filter', options: [{ value: 'none', label: 'None' }, { value: 'crt', label: 'CRT' }] }]
            }
          ]
        },
        { id: 'misc', title: 'Misc', children: [{ type: 'group', title: 'G', children: [{ type: 'list', key: 'args', title: 'Args' }] }] }
      ]
    }
  ]
}

describe('settings schema', () => {
  it('lists fields through tabs, groups and pages', () => {
    expect(schemaFields(schema).map((f) => f.key)).toEqual(['fullscreen', 'video.scale', 'video.filter', 'args'])
  })

  it('stores dotted keys nested and fills defaults', () => {
    expect(resolveConfig(schema, undefined)).toEqual({ fullscreen: true, video: { scale: 2, filter: 'none' }, args: [] })
    expect(resolveConfig(schema, { fullscreen: false, video: { scale: 9, filter: 'bogus' }, stale: 1 })).toEqual({
      fullscreen: false,
      video: { scale: 4, filter: 'none' },
      args: []
    })
  })

  it('applies patches by dotted key and rejects unknown keys and bad values', () => {
    const stored = applyPatch(schema, {}, { 'video.filter': 'crt', fullscreen: false })
    expect(stored).toEqual({ video: { filter: 'crt' }, fullscreen: false })
    expect(applyPatch(schema, stored, { fullscreen: null })).toEqual({ video: { filter: 'crt' } })
    expect(() => applyPatch(schema, {}, { nope: 1 })).toThrow(/Unknown setting "nope"/)
    expect(() => applyPatch(schema, {}, { 'video.filter': 'vhs' })).toThrow(/Invalid value/)
  })

  it('finds nested pages with their trail', () => {
    expect(findPage(schema, 'filters')?.map((p) => p.id)).toEqual(['filters'])
    expect(findPage(WINE_PLUGIN.settings!, 'virtual-desktop')?.[0].title).toBe('Virtual desktop')
    expect(findPage(schema, 'missing')).toBeNull()
  })

  it('evaluates conditions', () => {
    expect(visible({ when: { key: 'a.b', equals: true } }, setPath({}, 'a.b', true))).toBe(true)
    expect(visible({ when: { key: 'm', equals: ['x', 'y'] } }, { m: 'y' })).toBe(true)
    expect(visible({ when: { key: 'm', equals: 'x' } }, { m: 'y' })).toBe(false)
  })

  it('validates schemas from plugin files', () => {
    expect(validateSchema(schema)).toEqual([])
    expect(validateSchema(WINE_PLUGIN.settings)).toEqual([])
    expect(
      validateSchema({
        children: [
          { type: 'boolean', key: 'a', title: 'A' },
          { type: 'string', key: 'a', title: 'A again' },
          { type: 'select', key: 'b', title: 'B' },
          { type: 'slider', key: 'c' }
        ]
      })
    ).toEqual(['settings.children[1]: duplicate key "a"', 'settings.children[2]: a select needs "options"', 'settings.children[3]: unknown type "slider"'])
  })
})
