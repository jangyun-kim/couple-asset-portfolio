/** Google 파일 선택기. drive.file 권한에서는 사용자가 고른 파일만 앱이 열 수 있다. */
import { RequestError } from '../repository'
import { isSheetId } from './setup'

const API_SCRIPT = 'https://apis.google.com/js/api.js'

export interface SheetPicker {
  /** 선택기를 미리 불러온다. */
  prepare(): void
  /** 연결한 시트만 보여주고 고르게 한다. 그 시트를 골랐으면 true. */
  pick(sheetId: string, token: string): Promise<boolean>
  /** 공유받은 스프레드시트를 보여주고 하나를 고르게 한다. 고른 id, 고르지 않았으면 null. */
  pickShared(token: string): Promise<string | null>
}

interface PickerData {
  action: string
  docs?: { id: string }[]
}

interface Builder {
  setAppId(id: string): Builder
  setOAuthToken(token: string): Builder
  setDeveloperKey(key: string): Builder
  setLocale(locale: string): Builder
  addView(view: unknown): Builder
  setCallback(callback: (data: PickerData) => void): Builder
  build(): { setVisible(visible: boolean): void }
}

interface DocsView {
  setFileIds(ids: string): void
  setOwnedByMe(me: boolean): void
}

interface PickerApi {
  DocsView: new (viewId: unknown) => DocsView
  PickerBuilder: new () => Builder
  ViewId: { SPREADSHEETS: unknown }
  Action: { PICKED: string; CANCEL: string }
}

type Globals = {
  gapi?: { load(name: string, options: { callback(): void; onerror(): void }): void }
  google?: { picker?: PickerApi }
}

const globals = () => globalThis as Globals

const failed = () => new RequestError('파일 선택기를 불러오지 못했어요. 네트워크를 확인하고 다시 눌러 주세요.')

function loadScript(): Promise<void> {
  if (globals().gapi) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const element = document.createElement('script')
    const fail = () => {
      element.remove()
      reject(failed())
    }
    element.src = API_SCRIPT
    element.async = true
    element.onload = () => (globals().gapi ? resolve() : fail())
    element.onerror = fail
    document.head.append(element)
  })
}

let loading: Promise<PickerApi> | null = null

function loadPicker(): Promise<PickerApi> {
  const ready = globals().google?.picker
  if (ready) return Promise.resolve(ready)
  loading ??= loadScript()
    .then(
      () =>
        new Promise<void>((resolve, reject) => globals().gapi!.load('picker', { callback: resolve, onerror: () => reject(failed()) })),
    )
    .then(() => {
      const api = globals().google?.picker
      if (!api) throw failed()
      return api
    })
    .finally(() => (loading = null))
  return loading
}

export function createPicker({ clientId, apiKey }: { clientId: string; apiKey: string }): SheetPicker {
  /** 스프레드시트 선택기를 띄운다. 고른 파일의 id, 취소하면 null. */
  async function show(token: string, narrow: (view: DocsView) => void): Promise<string | null> {
    if (!apiKey) throw new RequestError('파일 선택기를 쓸 수 없어요. API 키가 설정되지 않았어요.')
    const api = await loadPicker()
    const view = new api.DocsView(api.ViewId.SPREADSHEETS)
    narrow(view)
    return new Promise((resolve) => {
      new api.PickerBuilder()
        // 클라이언트 ID 앞의 숫자(프로젝트 번호)가 있어야 고른 파일의 접근 권한이 앱에 생긴다.
        .setAppId(/^(\d+)-/.exec(clientId)?.[1] ?? '')
        .setOAuthToken(token)
        .setDeveloperKey(apiKey)
        .setLocale('ko')
        .addView(view)
        .setCallback((data) => {
          if (data.action === api.Action.PICKED) resolve(data.docs?.[0]?.id ?? null)
          else if (data.action === api.Action.CANCEL) resolve(null)
        })
        .build()
        .setVisible(true)
    })
  }

  return {
    prepare: () => void loadPicker().catch(() => {}),
    pick: async (sheetId, token) => (await show(token, (view) => view.setFileIds(sheetId))) === sheetId,
    async pickShared(token) {
      const id = await show(token, (view) => view.setOwnedByMe(false))
      return isSheetId(id) ? id : null
    },
  }
}
