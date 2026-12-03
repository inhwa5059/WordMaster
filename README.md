# 석현이의 단어 공부장

## 로컬 실행

```powershell
npm ci
npm.cmd run dev
```

## GitHub Pages 배포

`.github/workflows/deploy-pages.yml`이 `main` 브랜치에 반영되면 GitHub Actions가 앱을 빌드하고 `dist/`를 게시합니다.

저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택하세요. 이후 `main`에 푸시할 때마다 자동 배포됩니다.
