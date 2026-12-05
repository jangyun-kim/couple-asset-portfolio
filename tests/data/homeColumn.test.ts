import { describe, expect, it } from 'vitest'
import { DEMO } from '../../src/data/demoData'
import { findSheetIssues, fromRows, toRows } from '../../src/data/google/schema'
import type { Asset, Portfolio } from '../../src/domain/types'

const AT = '2026-12-05T00:00:00.000Z'
const home = { housing: '=아파트', monthly: 600_000, signed: '2026-03-01' }
const lease = { ...DEMO.assets.find((a) => a.id === 'asset-jeonse')!, home } as Asset
const portfolio: Portfolio = { ...DEMO, assets: DEMO.assets.map((a) => (a.id === lease.id ? lease : a)) }
const find = (p: Portfolio) => p.assets.find((a) => a.id === lease.id)!

describe('home column', () => {
  it('follows trade, holds the values as text, and writes both headers', () => {
    const rows = toRows(portfolio)
    expect(rows.assets[0]!.slice(-3)).toEqual(['region', 'trade', 'home'])
    expect(rows.assets.find((r) => r[0] === lease.id)!.at(-1)).toBe(JSON.stringify(home))
    expect(find(fromRows(rows, AT)).home).toEqual(home)
    expect(findSheetIssues(rows)).toEqual([])
  })

  it('leaves its header blank until it holds a value', () => {
    const rows = toRows(DEMO)
    expect(rows.assets[0]!.slice(-3)).toEqual(['region', '', ''])
    expect(findSheetIssues(rows)).toEqual([])
  })

  it.each([15, 16, 17])('reads a sheet that has %i asset columns', (width) => {
    const rows = toRows(DEMO)
    const assets = rows.assets.map((r) => r.slice(0, width))
    expect(findSheetIssues({ ...rows, assets })).toEqual([])
    expect(fromRows({ ...rows, assets }, AT).assets).toHaveLength(DEMO.assets.length)
  })

  it.each(['메모', '{}', '{"presale":{}}', '{"housing":"아파트","later":1}'])('reports %s so that the tab is not written over', (cell) => {
    const rows = toRows(portfolio)
    const assets = rows.assets.map((r) => (r[0] === lease.id ? [...r.slice(0, -1), cell] : r))
    expect(findSheetIssues({ ...rows, assets }).map((i) => i.tab)).toEqual(['assets'])
    expect(find(fromRows({ ...rows, assets }, AT))).not.toHaveProperty('home')
  })
})
