import { useId } from 'react'

export type FieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'decimal' | 'date' | 'month' | 'email'
  error?: string
}

/** 플로팅 라벨 입력칸. 날짜와 연·월은 기기 기본 선택기를 쓴다. */
export function Field({ label, value, onChange, type = 'text', error }: FieldProps) {
  const id = useId()
  return (
    <div className={error ? 'fl invalid' : 'fl'}>
      <div className="box">
        <input
          id={id}
          type={type === 'decimal' ? 'text' : type}
          inputMode={type === 'decimal' ? 'decimal' : undefined}
          value={value}
          placeholder=" "
          autoComplete="off"
          autoCapitalize={type === 'email' ? 'none' : undefined}
          spellCheck={type === 'email' ? false : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}e` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        <label htmlFor={id}>{label}</label>
      </div>
      {error && (
        <p className="err" id={`${id}e`}>
          {error}
        </p>
      )}
    </div>
  )
}
