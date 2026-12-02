export type SegmentedProps<T extends string | number = string> = {
  value: T
  options: readonly (readonly [value: T, label: string])[]
  onChange: (value: T) => void
}

export function Segmented<T extends string | number = string>({ value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="seg" role="group">
      {options.map(([v, label]) => (
        <button
          type="button"
          key={v}
          className={v === value ? 'on' : undefined}
          aria-pressed={v === value}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
