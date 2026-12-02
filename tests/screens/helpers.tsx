import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { Shell } from '../../src/App'
import { DEMO } from '../../src/data/demoData'
import { createDemoRepository } from '../../src/data/demoRepository'
import type { Repository } from '../../src/data/repository'
import type { Portfolio } from '../../src/domain/types'
import { FormHost } from '../../src/forms/FormHost'
import { StoreProvider } from '../../src/state/store'
import { ToastProvider } from '../../src/ui/Toast'

export const demo = (patch: Partial<Portfolio> = {}) => createDemoRepository({ ...DEMO, ...patch }, '2026-12-02')

export const viewer = (): Repository => ({ ...demo(), role: async () => 'viewer' })

/** extra는 입력 창을 여는 다른 화면을 흉내 낼 때 쓴다. */
export async function open(repository: Repository = demo(), extra?: ReactNode) {
  const view = render(
    <ToastProvider>
      <StoreProvider repository={repository} today="2026-12-02">
        <FormHost>
          {extra}
          <Shell />
        </FormHost>
      </StoreProvider>
    </ToastProvider>,
  )
  await screen.findByRole('heading', { name: '우리 자산' })
  return view
}

export const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
export const main = () => screen.getByRole('main')
export const dialog = () => screen.getByRole('dialog')

export async function type(label: string, text: string) {
  const input = screen.getByLabelText(label)
  await userEvent.clear(input)
  if (text) await userEvent.type(input, text)
}

export async function pick(label: string, option: string) {
  await click(new RegExp(`^${label} `))
  await userEvent.click(screen.getByRole('menuitemradio', { name: option }))
}

/** 홈의 자산 목록에서 종류 화면으로 간다. */
export const openCategory = (label: string) => click(new RegExp(`^.?${label}\\s*\\d+개 항목`))
