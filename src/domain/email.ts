/** 이메일은 대소문자와 앞뒤 공백을 무시하고 비교한다. 빈 값은 누구와도 같지 않다. */
export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  const normal = (value: string | null | undefined) => value?.trim().toLowerCase() ?? ''
  return normal(a) !== '' && normal(a) === normal(b)
}
