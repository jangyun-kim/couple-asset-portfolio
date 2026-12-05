/** 화면의 모든 것(body로 포털한 창과 알림 포함)을 가린다. 상태는 그대로 남는다. */
const VEILED = 'veiled'

export const veil = (on: boolean) => void document.body.classList.toggle(VEILED, on)

export const isVeiled = () => document.body.classList.contains(VEILED)
