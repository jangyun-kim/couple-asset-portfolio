import { useState } from 'react'
import { errorMessage, useStore } from '../state/store'
import { Field } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'
import { expenseInput, parseExpense } from './validate'

/** 월 생활비 수정 */
export function SettingsForm({ onClose }: { onClose(): void }) {
  const { data, mutate } = useStore()
  const toast = useToast()
  const [initial] = useState(() => expenseInput(data.settings.monthlyExpense))
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string>()

  const save = async () => {
    const monthlyExpense = parseExpense(value)
    if (monthlyExpense === null) return setError('0보다 큰 금액을 입력해 주세요')
    try {
      await mutate({ type: 'settings', monthlyExpense })
    } catch (failure) {
      toast(errorMessage(failure, '저장하지 못했습니다'))
      return
    }
    onClose()
    toast('저장했습니다')
  }

  return (
    <Sheet title="월 생활비" onCancel={onClose} onSave={save} dirty={value !== initial}>
      <div className="list">
        <Field
          label="월 생활비(만원)"
          type="decimal"
          value={value}
          error={error}
          onChange={(v) => {
            setValue(v)
            setError(undefined)
          }}
        />
      </div>
    </Sheet>
  )
}
