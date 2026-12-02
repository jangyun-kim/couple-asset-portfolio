export function Welcome({ onDemo }: { onDemo: () => void }) {
  return (
    <main className="screen soft welcome">
      <h1>우리 자산</h1>
      <p className="mu">자산과 대출을 한곳에 정리하고 비중과 흐름을 한눈에 봅니다.</p>
      <button type="button" className="del" disabled>
        시작하기 <span className="mu">준비 중</span>
      </button>
      <button type="button" className="del blue" onClick={onDemo}>
        체험하기
      </button>
      <p className="mu">체험하기의 값은 모두 가짜 예시이며, 바꾼 내용은 새로고침하면 사라집니다.</p>
    </main>
  )
}
