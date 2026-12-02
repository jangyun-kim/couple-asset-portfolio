import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // 서비스 워커는 앱 파일만 미리 보관한다. Google 응답은 보관하지 않는다.
    // manifest의 start_url이 홈 화면에 추가할 때 주소의 시트 연결을 버리지 않게 manifest를 만들지 않는다.
    VitePWA({
      manifest: false,
      registerType: 'autoUpdate',
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'] },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './tests/setup.ts',
  },
})
