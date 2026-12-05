import { beforeEach, describe, expect, it } from 'vitest'
import { findSheetIssues, TABS, toRows } from '../../../src/data/google/schema'
import { createPortfolioSheet, findPortfolioSheets, invite, isPortfolioSheet, sheetIdFromUrl } from '../../../src/data/google/setup'
import { createSheetsRepository } from '../../../src/data/google/sheetsRepository'
import { AuthRequiredError, PermissionError } from '../../../src/data/repository'
import { DEMO } from '../../../src/data/demoData'
import { RuleError } from '../../../src/domain/mutations'
import { CREATED_ID, fakeGoogle, fakeTokens, portfolioFile, SHEET_ID, TOKEN } from './fakeGoogle'

beforeEach(() => localStorage.clear())

describe('sheetIdFromUrl', () => {
  it('reads the id from the #s= fragment', () => {
    expect(sheetIdFromUrl('https://example.com/app/#s=abc')).toBe('abc')
    expect(sheetIdFromUrl('https://example.com/app/?x=1#s=A_b-9')).toBe('A_b-9')
  })

  it.each([
    'https://example.com/app/',
    'https://example.com/app/#',
    'https://example.com/app/#s=',
    'https://example.com/app/#s=ab',
    'https://example.com/app/#s=../etc',
    'https://example.com/app/#s=abc%20def',
    'https://example.com/app/#s=abc/def',
    'https://example.com/app/?s=abc',
    `https://example.com/app/#s=${'a'.repeat(200)}`,
    '',
  ])('reads nothing from %s', (url) => {
    expect(sheetIdFromUrl(url)).toBeNull()
  })
})

describe('createPortfolioSheet', () => {
  it('creates every tab with its headers in one request and returns the id', async () => {
    const google = fakeGoogle(DEMO)
    await expect(createPortfolioSheet(fakeTokens(), google.fetchFn)).resolves.toBe(CREATED_ID)
    expect(google.calls).toHaveLength(1)
    expect(google.calls[0]!.authorization).toBe(`Bearer ${TOKEN}`)
    const headers = toRows(DEMO)
    // 빈 머리글 칸(아직 쓰지 않는 trade 열)은 시트에서 빈 칸이다.
    const filled = (row: unknown[] = []) => row.filter((cell) => (cell ?? '') !== '')
    for (const tab of TABS) expect(filled(google.rows(tab)[0])).toEqual(filled(headers[tab][0]))
  })

  it('makes a sheet the repository reads cleanly, with initial owners and the exchange rate formula', async () => {
    const google = fakeGoogle(DEMO)
    const id = await createPortfolioSheet(fakeTokens(), google.fetchFn)
    expect(findSheetIssues(google.sheet)).toEqual([])
    const data = await createSheetsRepository(id, fakeTokens(), google.fetchFn).load()
    expect(data.owners.map((o) => o.name)).toEqual(['본인', '배우자', '공동'])
    expect(data.assets).toEqual([])
    expect(data.loans).toEqual([])
    expect(data.fx).toBe(1400)
  })

  it('sends text as literal strings and only the quote as a formula', async () => {
    const google = fakeGoogle(DEMO)
    await createPortfolioSheet(fakeTokens(), google.fetchFn)
    const body = JSON.stringify(google.calls[0]!.body)
    expect(body).toContain('"stringValue":"본인"')
    expect(body.match(/formulaValue/g)).toHaveLength(1)
  })

  it('asks for a login without any request', async () => {
    const google = fakeGoogle(DEMO)
    await expect(createPortfolioSheet(fakeTokens(null), google.fetchFn)).rejects.toBeInstanceOf(AuthRequiredError)
    expect(google.calls).toHaveLength(0)
  })

  it.each([500, 403, 'offline', 'garbage'] as const)('reports a failure (%s) with a message', async (reply) => {
    const google = fakeGoogle(DEMO)
    google.state.fail.create = reply
    await expect(createPortfolioSheet(fakeTokens(), google.fetchFn)).rejects.toBeInstanceOf(RuleError)
  })
})

describe('findPortfolioSheets', () => {
  const setup = () => {
    const google = fakeGoogle(DEMO)
    google.state.files = [
      portfolioFile('sheet-old', '2026-01-01T00:00:00.000Z'),
      { id: 'sheet-spike', name: '시험', modifiedTime: '2026-12-01T00:00:00.000Z', tabs: ['test'] },
      portfolioFile('sheet-new', '2026-11-01T00:00:00.000Z', '이름을 바꾼 시트'),
    ]
    return google
  }

  it('asks only for spreadsheets this account owns that are not in the trash', async () => {
    const google = setup()
    await findPortfolioSheets(fakeTokens(), google.fetchFn)
    const q = google.calls[0]!.url.searchParams.get('q')
    expect(q).toContain("mimeType='application/vnd.google-apps.spreadsheet'")
    expect(q).toContain('trashed=false')
    expect(q).toContain("'me' in owners")
  })

  it('keeps only sheets with the app tabs, newest first, across pages', async () => {
    const google = setup()
    google.state.pageSize = 1
    const found = await findPortfolioSheets(fakeTokens(), google.fetchFn)
    expect(found).toEqual([
      { id: 'sheet-new', name: '이름을 바꾼 시트', modifiedAt: '2026-11-01T00:00:00.000Z' },
      { id: 'sheet-old', name: '우리 자산', modifiedAt: '2026-01-01T00:00:00.000Z' },
    ])
    expect(google.writes()).toEqual([])
  })

  it.each(['list', 'meta'] as const)('fails rather than reporting nothing when the %s request fails', async (kind) => {
    for (const reply of [500, 403, 404, 'offline', 'garbage'] as const) {
      const google = setup()
      google.state.fail[kind] = reply
      await expect(findPortfolioSheets(fakeTokens(), google.fetchFn)).rejects.toBeInstanceOf(RuleError)
    }
  })

  it('does not take an answer without a file list as an empty drive', async () => {
    const fetchFn = (async () => new Response('{}')) as typeof fetch
    await expect(findPortfolioSheets(fakeTokens(), fetchFn)).rejects.toBeInstanceOf(RuleError)
  })

  it('asks for a login', async () => {
    const google = setup()
    google.state.fail.list = 401
    await expect(findPortfolioSheets(fakeTokens(), google.fetchFn)).rejects.toBeInstanceOf(AuthRequiredError)
  })
})

describe('isPortfolioSheet', () => {
  const setup = () => {
    const google = fakeGoogle(DEMO)
    google.state.files = [portfolioFile('sheet-app'), { ...portfolioFile('sheet-partial'), tabs: TABS.slice(1) }]
    return google
  }

  it('is true only for a sheet that has every app tab, and writes nothing', async () => {
    const google = setup()
    await expect(isPortfolioSheet('sheet-app', fakeTokens(), google.fetchFn)).resolves.toBe(true)
    await expect(isPortfolioSheet('sheet-partial', fakeTokens(), google.fetchFn)).resolves.toBe(false)
    expect(google.writes()).toEqual([])
  })

  it('fails rather than answering when the sheet cannot be checked', async () => {
    for (const reply of [500, 403, 404, 'offline', 'garbage'] as const) {
      const google = setup()
      google.state.fail.meta = reply
      await expect(isPortfolioSheet('sheet-app', fakeTokens(), google.fetchFn)).rejects.toThrow('고른 시트를 확인하지 못했어요')
    }
    const empty = (async () => new Response('{}')) as typeof fetch
    await expect(isPortfolioSheet('sheet-app', fakeTokens(), empty)).rejects.toThrow('고른 시트를 확인하지 못했어요')
  })

  it('asks for a login', async () => {
    const google = setup()
    google.state.fail.meta = 401
    await expect(isPortfolioSheet('sheet-app', fakeTokens(), google.fetchFn)).rejects.toBeInstanceOf(AuthRequiredError)
  })
})

describe('invite', () => {
  const APP = 'https://example.com/app/?from=x#s=old'

  it('grants edit access and returns the app link of the sheet', async () => {
    const google = fakeGoogle(DEMO)
    const link = await invite(SHEET_ID, '  family@example.com ', fakeTokens(), google.fetchFn, APP)
    expect(link).toBe(`https://example.com/app/#s=${SHEET_ID}`)
    expect(google.invited()).toEqual([{ type: 'user', role: 'writer', emailAddress: 'family@example.com' }])
    expect(google.calls[0]!.url.pathname).toBe(`/drive/v3/files/${SHEET_ID}/permissions`)
    expect(google.calls[0]!.url.searchParams.get('sendNotificationEmail')).toBe('false')
    expect(google.calls[0]!.url.searchParams.get('fields')).toBe('role')
  })

  it('tells to change a person who stays a viewer to an editor in the Drive sharing settings', async () => {
    const google = fakeGoogle(DEMO)
    google.state.invitedRole = 'reader'
    const error = await invite(SHEET_ID, 'a@example.com', fakeTokens(), google.fetchFn, APP).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RuleError)
    expect((error as Error).message).toContain('Google 드라이브')
    expect((error as Error).message).toContain('편집자')
  })

  it.each([
    ['no role', null],
    ['an unreadable answer', 'garbage'],
  ] as const)('does not claim success with %s', async (_, reply) => {
    const google = fakeGoogle(DEMO)
    if (reply === null) google.state.invitedRole = null
    else google.state.fail.invite = reply
    const error = await invite(SHEET_ID, 'a@example.com', fakeTokens(), google.fetchFn, APP).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(RuleError)
    expect((error as Error).message).toMatch(/확인|초대하지 못했어요/)
  })

  it.each(['', 'family', 'family@example', 'a b@example.com', 'a@@example.com', 'a@example.com,b@example.com'])(
    'refuses "%s" without any request',
    async (email) => {
      const google = fakeGoogle(DEMO)
      await expect(invite(SHEET_ID, email, fakeTokens(), google.fetchFn, APP)).rejects.toThrow('올바른 Google 계정 이메일')
      expect(google.calls).toHaveLength(0)
    },
  )

  it('explains a rejected address and a missing right', async () => {
    const google = fakeGoogle(DEMO)
    google.state.fail.invite = 400
    await expect(invite(SHEET_ID, 'a@example.com', fakeTokens(), google.fetchFn, APP)).rejects.toThrow('Google 계정')
    google.state.fail.invite = 403
    await expect(invite(SHEET_ID, 'a@example.com', fakeTokens(), google.fetchFn, APP)).rejects.toBeInstanceOf(PermissionError)
  })

  it('drops an expired token and asks for a login', async () => {
    const google = fakeGoogle(DEMO)
    google.state.fail.invite = 401
    const tokens = fakeTokens()
    await expect(invite(SHEET_ID, 'a@example.com', tokens, google.fetchFn, APP)).rejects.toBeInstanceOf(AuthRequiredError)
    expect(tokens.peek()).toBeNull()
  })
})
