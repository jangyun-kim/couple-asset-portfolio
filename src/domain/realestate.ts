/** 부동산 시세 검색어: `지역 이름 종류 시세`. 빈 것, `기타`, 이름에 이미 든 종류는 뺀다. */
export function realEstateQuery(a: { region?: string; name: string; kind: string }): string {
  const name = a.name.trim()
  const kind = a.kind.trim()
  const extra = kind === '기타' || name.includes(kind) ? '' : kind
  return [a.region?.trim(), name, extra, '시세'].filter(Boolean).join(' ')
}
