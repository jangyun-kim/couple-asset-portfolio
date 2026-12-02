/** 아이폰 홈 화면에 추가하는 방법. 그림은 직접 그린 것이다. */
const share = (
  <>
    <path d="M8 10H6v11h12V10h-2" />
    <path d="M12 15V3M8.5 6.5L12 3l3.5 3.5" />
  </>
)

const add = (
  <>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M12 8v8M8 12h8" />
  </>
)

const opened = (
  <>
    <rect x="6" y="2" width="12" height="20" rx="3" />
    <rect x="9" y="6" width="6" height="6" rx="1.5" />
  </>
)

const STEPS = [
  [share, 'Safari의 공유 버튼을 누르세요', '네모에서 화살표가 위로 나가는 모양이에요.'],
  [add, '"홈 화면에 추가"를 고르세요', '목록을 아래로 내리면 보여요. 오른쪽 위의 "추가"를 누르면 끝나요.'],
  [opened, '홈 화면의 아이콘으로 여세요', '처음에는 Google 로그인을 한 번 더 할 수 있어요.'],
] as const

export function InstallGuide({ onDone }: { onDone(): void }) {
  return (
    <main className="screen soft">
      <h1>홈 화면에 추가</h1>
      <p className="mu hint">아이폰에서는 홈 화면에 추가하면 앱처럼 쓸 수 있어요.</p>
      <ol className="list steps">
        {STEPS.map(([icon, title, text]) => (
          <li className="r" key={title}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {icon}
            </svg>
            <span className="g">
              <span>{title}</span>
              <span className="mu">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <button type="button" className="del blue" onClick={onDone}>
        계속
      </button>
    </main>
  )
}

/** 이미 홈 화면 앱으로 실행 중인가 */
export const isStandalone = () =>
  (navigator as { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true
