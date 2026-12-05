/** 부동산 시세 검색어: `지역 이름`. 빈 것과 이름에 이미 든 지역은 뺀다. 종류나 `시세`는 단지 검색에 방해돼 넣지 않는다. */
export function realEstateQuery(a: { region?: string; name: string }): string {
  const name = a.name.trim()
  const region = a.region?.trim() ?? ''
  return [name.includes(region) ? '' : region, name].filter(Boolean).join(' ') || region
}

/** 네이버페이 부동산의 검색 화면 */
export const realEstateUrl = (a: { region?: string; name: string }) => `https://fin.land.naver.com/search?q=${encodeURIComponent(realEstateQuery(a))}`
