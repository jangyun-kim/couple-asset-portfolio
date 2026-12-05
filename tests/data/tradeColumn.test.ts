import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { findSheetIssues, fromRows, toRows, type SheetRows } from '../../src/data/google/schema'
import type { Portfolio } from '../../src/domain/types'
import { draftOf, validateAsset } from '../../src/forms/validate'

const AT = '2026-12-05T00:00:00.000Z'
const trade = { sgg: '11110', dong: '예시동', apt: '=예시단지', area: 84 }
const home = DEMO.assets.find((a) => a.category === 'realestate') ?? {
  id: 'asset-home',
  ownerId: DEMO.owners[0]!.id,
  category: 'realestate' as const,
  name: '예시 집',
  kind: '아파트',
  memo: '',
  amount: 100_000_000,
}
const linked = { ...home, kind: '아파트', trade }
const portfolio: Portfolio = { ...DEMO, assets: [...DEMO.assets.filter((a) => a.id !== home.id), linked] }
const find = (p: Portfolio) => p.assets.find((a) => a.id === home.id)!
const cut = (rows: SheetRows, width: number): SheetRows => ({ ...rows, assets: rows.assets!.map((r) => r.slice(0, width)) })

describe('trade column', () => {
  it('is the last column of assets and holds the link as text', () => {
    const rows = toRows(portfolio)
    expect(rows.assets[0]!.slice(-2)).toEqual(['region', 'trade'])
    expect(rows.assets.find((r) => r[0] === home.id)!.at(-1)).toBe(JSON.stringify(trade))
    expect(find(fromRows(rows, AT)).trade).toEqual(trade)
    expect(findSheetIssues(rows)).toEqual([])
  })

  it('leaves the header blank until an apartment is linked, so an older app can still save', () => {
    const rows = toRows(DEMO)
    expect(rows.assets[0]).toHaveLength(17)
    expect(rows.assets[0]!.slice(-2)).toEqual(['region', ''])
    expect(rows.assets.every((r) => r.length === 17 && (r[16] ?? '') === '')).toBe(true)
    expect(findSheetIssues(rows)).toEqual([])
  })

  it.each([15, 16])('reads a sheet that has %i asset columns', (width) => {
    const rows = cut(toRows(DEMO), width)
    expect(findSheetIssues(rows)).toEqual([])
    expect(fromRows(rows, AT).assets).toHaveLength(DEMO.assets.length)
  })

  it.each(['메모', '{"sgg":"1","dong":"","apt":"a","area":84}', '{"sgg":"11110","dong":"","apt":"","area":84}', '{"sgg":"11110","dong":"","apt":"a","area":"84"}'])(
    'reports %s so that the tab is not written over',
    (cell) => {
      const rows = toRows(portfolio)
      const assets = rows.assets.map((r) => (r[0] === home.id ? [...r.slice(0, -1), cell] : r))
      expect(findSheetIssues({ ...rows, assets }).map((i) => i.tab)).toEqual(['assets'])
      expect(find(fromRows({ ...rows, assets }, AT))).not.toHaveProperty('trade')
    },
  )

  it('reports a value under a blank trade header', () => {
    const rows = cut(toRows(DEMO), 16)
    const assets = rows.assets!.map((r, i) => (i === 1 ? [...r.slice(0, 16), ...Array(16 - r.slice(0, 16).length).fill(''), '메모'] : r))
    expect(findSheetIssues({ ...rows, assets }).map((i) => i.row)).toEqual([2])
  })

  it('stays through the form only for an apartment', () => {
    const draft = draftOf(linked)
    expect(draft.trade).toEqual(trade)
    const kept = validateAsset(draft)
    expect(kept.ok && 'trade' in kept.asset && kept.asset.trade).toEqual(trade)
    for (const changed of [{ ...draft, kind: '토지' }, { ...draft, category: 'cash' as const }]) {
      const result = validateAsset(changed)
      expect(result.ok && result.asset).not.toHaveProperty('trade')
    }
  })
})
