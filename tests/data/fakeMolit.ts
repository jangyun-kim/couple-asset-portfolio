/** 국토교통부 실거래가 API를 흉내 낸다. 값은 모두 가짜다. */
export const item = (patch: Record<string, string>) => ({
  aptNm: '예시단지',
  umdNm: '예시동',
  excluUseAr: '84.8',
  floor: '10',
  dealAmount: '50,000',
  dealYear: '2026',
  dealMonth: '11',
  dealDay: '1',
  dealingGbn: '중개거래',
  cdealType: ' ',
  ...patch,
})

const xml = (fields: Record<string, string>) => Object.entries(fields).map(([k, v]) => `<${k}>${v}</${k}>`).join('')

const refusal = (code: string) =>
  `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>ERROR</errMsg><returnReasonCode>${code}</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`

export function fakeMolit(months: Record<string, Record<string, string>[]>, rents: Record<string, Record<string, string>[]> = {}) {
  const molit = {
    /** 전월세 서비스만 실패하게 한다(활용신청 전). */
    rentFail: false,
    calls: [] as string[],
    /** 다음부터의 응답을 실패로 만든다. 200은 XML이 아닌 응답이다. */
    fail: undefined as undefined | 'offline' | 'quota' | 'key' | number,
    fetch: (async (input: RequestInfo | URL) => {
      const url = String(input)
      molit.calls.push(url)
      if (molit.fail === 'offline') throw new TypeError(`fetch failed ${url}`)
      if (molit.fail === 'quota') return new Response(refusal('22'), { status: 429 })
      if (molit.fail === 'key') return new Response(refusal('30'), { status: 403 })
      if (molit.fail !== undefined) return new Response('<html>', { status: molit.fail })
      const rented = url.includes('RTMSDataSvcAptRent')
      if (rented && molit.rentFail) return new Response(refusal('30'), { status: 403 })
      const params = new URL(url).searchParams
      const all = (rented ? rents : months)[params.get('DEAL_YMD')!] ?? []
      const size = Number(params.get('numOfRows'))
      const page = all.slice((Number(params.get('pageNo')) - 1) * size).slice(0, size)
      return new Response(
        `<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${page.map((i) => `<item>${xml(i)}</item>`).join('')}</items><totalCount>${all.length}</totalCount></body></response>`,
      )
    }) as typeof fetch,
  }
  return molit
}

/** 전월세 한 건. 값은 모두 가짜다. */
export const rentItem = (patch: Record<string, string>) => ({
  aptNm: '예시단지',
  umdNm: '예시동',
  excluUseAr: '84.8',
  floor: '10',
  deposit: '40,000',
  monthlyRent: '0',
  dealYear: '2026',
  dealMonth: '11',
  dealDay: '1',
  contractType: '신규',
  ...patch,
})
