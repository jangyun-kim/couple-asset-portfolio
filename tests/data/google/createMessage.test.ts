import { describe, expect, it } from 'vitest'
import { createPortfolioSheet } from '../../../src/data/google/setup'
import { fakeTokens, TOKEN } from './fakeGoogle'

const answering = (status: number) => (async () => new Response('{}', { status })) as typeof fetch
const create = (status: number) => createPortfolioSheet(fakeTokens(TOKEN), answering(status))

describe('why a new sheet could not be made', () => {
  it.each([400, 403, 500, 503])('mentions a full Drive when Google answers %i', async (status) => {
    await expect(create(status)).rejects.toThrow('Google 드라이브 저장 공간이 가득 차지 않았는지')
  })

  it('still mentions the file permission on a refusal', async () => {
    await expect(create(403)).rejects.toThrow('파일 접근 권한')
  })

  it('keeps the status number for other failures', async () => {
    await expect(create(500)).rejects.toThrow('(500)')
  })

  it('does not blame storage when there are too many requests', async () => {
    await expect(create(429)).rejects.toThrow('요청이 많아요')
    await expect(create(429)).rejects.not.toThrow('저장 공간')
  })
})
