# Google 설정 안내

이 앱은 서버 없이 동작하며, 자산 데이터는 사용자의 Google 시트에 저장됩니다. 직접 배포해서 쓰려면 아래 설정을 한 번 해 주세요. 처음이라면 순서대로 따라 하면 됩니다. PC 브라우저에서 진행하는 것이 편합니다.

> **비용에 대해:** 이 설정에는 결제가 필요 없습니다. Google Cloud 프로젝트의 **결제는 사용 중지 상태로 두고, 결제 계정이나 카드를 연결하지 마세요.** 무료 체험 등록 안내가 나와도 건너뜁니다. 이미 결제 계정이 연결된 프로젝트라면 콘솔의 **결제** 메뉴에서 이 프로젝트의 결제를 사용 중지합니다. 어떤 단계에서 결제 계정을 요구하면 이 안내에 없는 것을 켜려는 것이므로 멈추고 단계를 다시 확인하세요.

아래의 주소는 이 저장소 기준입니다. 저장소를 복사(fork)해 쓴다면 본인의 주소(`https://사용자명.github.io/저장소이름/`)로 바꿔 넣고, [public/privacy.html](../public/privacy.html)의 문의 링크(GitHub 저장소 주소)도 본인 저장소로 고치세요. 이 링크는 `tests/app/static.test.ts`에서도 확인하므로 함께 고칩니다.

| 항목 | 값 |
|---|---|
| 앱 주소 | `https://jangyun-kim.github.io/couple-asset-portfolio/` |
| OAuth 승인된 JavaScript 원본 | `https://jangyun-kim.github.io` |
| API 키 웹사이트 제한 | `https://jangyun-kim.github.io/*` |
| 개인정보처리방침 주소 | `https://jangyun-kim.github.io/couple-asset-portfolio/privacy.html` |
| OAuth 승인된 도메인 | `jangyun-kim.github.io` |

Google 콘솔의 메뉴 이름은 바뀔 수 있습니다. 보이지 않으면 콘솔 위쪽 검색창에서 이름으로 찾으세요.

## 1. Google Cloud 프로젝트 만들기

1. [Google Cloud 콘솔](https://console.cloud.google.com/)에 Google 계정으로 로그인합니다.
2. 위쪽의 프로젝트 선택 메뉴에서 **새 프로젝트**를 누릅니다.
3. 이름(예: `asset-app`)을 적고 **만들기**를 누릅니다.
4. 만든 프로젝트가 선택되어 있는지 확인합니다. 이후 모든 단계는 이 프로젝트에서 합니다.

## 2. API 3개 사용 설정

**API 및 서비스 → 라이브러리**에서 아래를 각각 검색해 **사용**을 누릅니다.

- Google Sheets API
- Google Drive API
- Google Picker API

## 3. OAuth 동의 화면

**Google 인증 플랫폼**(이전 이름: OAuth 동의 화면)에서 설정합니다.

1. **시작하기**를 누르고 앱 이름(예: `자산관리`)과 사용자 지원 이메일을 입력합니다.
2. 대상은 **외부**를 선택합니다.
3. 연락처 이메일을 입력하고 정책에 동의한 뒤 만듭니다.
4. **데이터 액세스 → 범위 추가 또는 삭제**에서 아래 범위 **하나만** 추가하고 저장합니다.
   - `https://www.googleapis.com/auth/drive.file` : 앱이 만들었거나 사용자가 선택한 파일만

   모든 시트에 접근하는 `spreadsheets` 범위는 앱이 요청하지 않습니다. 전에 추가했다면 지웁니다.
5. 게시 상태는 여기서 바꾸지 않고, 첫 배포가 끝난 뒤 [7번](#7-앱-게시프로덕션)에서 **프로덕션**으로 게시합니다.

Google의 확인(verification)을 받지 않은 앱은 로그인할 때 "Google에서 확인하지 않은 앱" 경고가 나올 수 있습니다. 본인이 만든 앱이 맞을 때만 계속하세요.

## 4. 웹 OAuth 클라이언트 만들기

1. **Google 인증 플랫폼 → 클라이언트 → 클라이언트 만들기**를 누릅니다.
2. 애플리케이션 유형은 **웹 애플리케이션**을 선택합니다.
3. **승인된 JavaScript 원본**에 `https://jangyun-kim.github.io` 를 넣습니다. 뒤에 `/`나 경로를 붙이지 않습니다.
4. **승인된 리디렉션 URI**는 비워 둡니다.
5. 만든 뒤 보이는 **클라이언트 ID**(`...apps.googleusercontent.com`)를 복사해 둡니다.

**클라이언트 보안 비밀번호(secret)는 이 앱에서 쓰지 않습니다.** 어디에도 넣지 마세요.

## 5. API 키 만들기

파일 선택기(Picker)에 필요합니다. 4번의 클라이언트와 **같은 프로젝트**에서 만듭니다.

1. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → API 키**를 누릅니다.
2. 만든 키의 수정 화면에서 **애플리케이션 제한사항**을 **웹사이트**로 하고 `https://jangyun-kim.github.io/*` 를 추가합니다.
3. **API 제한사항**은 **키 제한**을 선택하고 **Google Picker API**만 고릅니다.
4. 저장한 뒤 키를 복사해 둡니다. 설정이 반영되기까지 몇 분 걸릴 수 있습니다.
5. 수정 화면을 다시 열어 **API 제한사항**이 Google Picker API 하나로, 웹사이트 제한이 위의 주소로 저장되었는지 확인합니다. 제한이 없는 키는 배포하지 마세요.

## 6. GitHub 저장소에 값 등록

클라이언트 ID와 API 키는 배포된 웹 페이지에 포함되는 **공개 값**입니다. 그래서 4번의 승인된 원본과 5번의 제한 설정이 중요합니다. 그래도 코드나 문서에 직접 적지 말고 저장소 변수로 넣습니다.

1. 저장소의 **Settings → Secrets and variables → Actions → Variables** 탭을 엽니다.
2. **New repository variable**로 아래 두 개를 만듭니다.

   | 이름 | 값 |
   |---|---|
   | `GOOGLE_CLIENT_ID` | 4번의 클라이언트 ID |
   | `GOOGLE_API_KEY` | 5번의 API 키 |

3. (선택) 아파트 실거래가를 보려면 [공공데이터포털](https://www.data.go.kr/data/15126469/openapi.do)에서 **국토교통부 아파트 매매 실거래가 자료**와 **국토교통부 아파트 전월세 실거래가 자료**를 각각 활용신청하고(전월세를 신청하지 않으면 전세·월세의 시세만 빠집니다), **Secrets** 탭의 **New repository secret**으로 `MOLIT_KEY`에 일반 인증키(Decoding)를 넣습니다. 넣지 않으면 실거래가 기능만 빠집니다. 이 키도 배포된 웹 페이지에 포함되어 누구나 볼 수 있습니다. 누가 가져다 써서 하루 한도가 계속 소진되면 포털에서 재발급해 바꿉니다.
4. **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 선택합니다.
5. `main` 브랜치에 push하면 자동으로 배포됩니다. 값을 나중에 넣었다면 다시 배포해야 반영됩니다. **Actions** 탭에서 마지막 배포를 열고 **Re-run all jobs**를 누릅니다.

## 7. 앱 게시(프로덕션)

홈페이지와 개인정보처리방침 주소가 실제로 열려야 하므로 6번의 첫 배포가 끝난 뒤에 합니다.

1. 앱 주소와 개인정보처리방침 주소(위 표)가 브라우저에서 열리는지 확인합니다.
2. **Google 인증 플랫폼 → 브랜딩**에서 아래를 넣고 저장합니다.

   | 항목 | 값 |
   |---|---|
   | 애플리케이션 홈페이지 | `https://jangyun-kim.github.io/couple-asset-portfolio/` |
   | 개인정보처리방침 링크 | `https://jangyun-kim.github.io/couple-asset-portfolio/privacy.html` |
   | 승인된 도메인 | `jangyun-kim.github.io` |

   **로고는 올리지 않는 것을 권합니다.** 로고를 올리면 브랜드 확인(verification)이 필요해질 수 있습니다.
3. **Google 인증 플랫폼 → 대상 → 앱 게시**를 누르고 확인해 게시 상태를 **프로덕션**으로 바꿉니다. 게시하면 로그인할 계정을 하나씩 등록하지 않아도 됩니다.

앱이 요청하는 권한은 `drive.file` 하나지만, Google이 확인(verification)을 요청하지 않는다고 보장할 수는 없습니다. 콘솔에 확인 요청이나 안내가 나오면 내용을 읽고 판단하세요.

## 8. 확인

앱 주소를 열어 **시작하기**를 누르고 로그인한 뒤 **새로 만들기**를 누르면 새 시트가 만들어집니다(같은 계정으로 전에 만든 시트가 있으면 묻지 않고 그것을 엽니다). 이어서 [사용 설정 안내](setup-guide.md)를 따라 이름을 정하고 필요하면 가족을 초대합니다. **시작하기**가 눌리지 않으면 6번의 저장소 변수를 넣은 뒤 다시 배포했는지 확인합니다.

본 제작 전에 쓴 사전 테스트 페이지는 배포에 포함되지 않습니다. 필요하면 아래처럼 내 컴퓨터에서 `/spike/`를 열 수 있고, 기록 칸은 [spike-results.md](spike-results.md)에 있습니다.

## (선택) 내 컴퓨터에서 실행

1. 4번의 승인된 JavaScript 원본에 `http://localhost:5173` 을 추가합니다.
2. 파일 선택기까지 시험하려면 5번의 웹사이트 제한에 `http://localhost:5173/*` 을 추가합니다.
3. 프로젝트 폴더에 `.env.local` 파일을 만들고 값을 채웁니다. 이 파일은 저장소에 올라가지 않습니다.

   ```
   VITE_GOOGLE_CLIENT_ID=
   VITE_GOOGLE_API_KEY=
   VITE_MOLIT_KEY=
   ```

4. `npm run dev`를 실행하고 `http://localhost:5173/` 를 엽니다.

## 문제가 생기면

| 증상 | 확인할 것 |
|---|---|
| `origin_mismatch` | 승인된 JavaScript 원본의 주소가 정확한지 |
| `access_denied` 또는 로그인 차단 | 7번의 게시 상태가 프로덕션인지, 동의 화면에서 취소하지 않았는지 |
| `disallowed_useragent` | 메신저 같은 앱 안의 브라우저가 아니라 Safari에서 열었는지 |
| `SERVICE_DISABLED` 또는 `API has not been used` | 2번의 API를 모두 사용 설정했는지 |
| 파일 선택기의 API 키 오류 | 5번의 제한 설정과 키 값. 오류 원문을 기록해 둡니다 |
