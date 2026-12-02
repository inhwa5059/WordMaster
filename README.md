# 석현이의 단어 공부장

## 로컬 실행

```powershell
npm ci
npm.cmd run dev
```

## GitHub Pages 배포

`.github/workflows/deploy-pages.yml`이 `main` 브랜치에 반영되면 GitHub Actions가 앱을 빌드하고 `dist/`를 게시합니다.

저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택하세요. 이후 `main`에 푸시할 때마다 자동 배포됩니다.

## 그냥 마법 이야기 만들기

이 기능은 인터넷 연결, 서버, 생성형 AI, API 키 없이 브라우저 안에서 작동합니다. 선택한 단어의 기존 사전 예문과 장르별 도입·전개·위기·결말 템플릿을 조합해 이야기를 만들며, 같은 단어를 다시 선택해도 문구와 예문을 바꾸어 새 이야기를 구성합니다. 생성 방식은 화면에도 로컬 템플릿이라고 표시합니다.

저장한 이야기는 단어장과 분리된 `wordmaster.stories.v1` 브라우저 저장소에 보관하고, 기존 단어 ID를 참조합니다. 현재 프로젝트에는 JSON 백업/복원 기능이 없어 이야기 백업 연동 지점도 없습니다. 브라우저 저장소를 지우면 저장된 이야기도 사라질 수 있습니다.
