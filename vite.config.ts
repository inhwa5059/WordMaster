import { defineConfig } from 'vite'
import { execSync } from 'node:child_process'

// 배포 확인용 버전 정보: GitHub Actions의 커밋 번호(없으면 로컬 git, 그것도 없으면 'dev')와 빌드 시각
function commitId() {
  const fromCi = process.env.GITHUB_SHA?.slice(0, 7)
  if (fromCi) return fromCi
  try { return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return 'dev' }
}
const version = commitId()
const builtAt = new Date().toISOString()

// https://vite.dev/config/
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_BUILT_AT__: JSON.stringify(builtAt),
  },
  plugins: [{
    // 앱이 '새 버전이 나왔는지' 확인할 수 있도록 dist/version.json을 함께 내보낸다
    name: 'emit-version-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, builtAt }) })
    },
  }],
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
})
