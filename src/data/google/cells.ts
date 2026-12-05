/** spreadsheets.batchUpdate로 칸을 쓰는 요청. 사용자의 글은 언제나 글로, 식은 quotes 탭의 식만 식으로 넣는다. */
import type { Tab } from './schema'

/** 칸 하나. 빈 글은 칸을 비운다. 숫자는 수, quotes 탭에서 '='로 시작하는 글만 식, 그 밖은 모두 글이다. */
export function cellData(tab: Tab, value: unknown): { userEnteredValue?: Record<string, unknown> } {
  if (typeof value === 'number' && Number.isFinite(value)) return { userEnteredValue: { numberValue: value } }
  const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value)
  if (text === '') return {}
  return { userEnteredValue: tab === 'quotes' && text.startsWith('=') ? { formulaValue: text } : { stringValue: text } }
}

/** 탭의 A1부터 행들을 덮어쓰는 updateCells. 칸의 서식은 그대로 둔다. */
export function updateCellsRequest(sheetId: number, tab: Tab, rows: readonly (readonly unknown[])[]): object {
  return {
    updateCells: {
      start: { sheetId, rowIndex: 0, columnIndex: 0 },
      rows: rows.map((row) => ({ values: row.map((value) => cellData(tab, value)) })),
      fields: 'userEnteredValue',
    },
  }
}
