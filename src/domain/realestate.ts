/** 부동산 시세 검색어: `지역 이름`. 빈 것과 이름에 이미 든 지역은 뺀다. 종류나 `시세`는 단지 검색에 방해돼 넣지 않는다. */
export function realEstateQuery(a: { region?: string; name: string }): string {
  const name = a.name.trim()
  const region = a.region?.trim() ?? ''
  return [name.includes(region) ? '' : region, name].filter(Boolean).join(' ') || region
}

/** 네이버 부동산 모바일의 검색 결과. 검색어가 경로에 들어가므로 `/`는 띄어쓰기로 바꾼다. */
export const realEstateUrl = (a: { region?: string; name: string }) =>
  `https://m.land.naver.com/search/result/${encodeURIComponent(realEstateQuery(a).replaceAll('/', ' '))}`
