# 석현이의 단어 공부장

## 로컬 실행

```powershell
npm ci
npm.cmd run dev
```

## GitHub Pages 배포

`.github/workflows/deploy-pages.yml`이 `main` 브랜치에 반영되면 GitHub Actions가 앱을 빌드하고 `dist/`를 게시합니다.

저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택하세요. 이후 `main`에 푸시할 때마다 자동 배포됩니다.

## AI 이야기 생성 서버 연결

현재 GitHub Pages 앱에는 서버나 AI 제공자 연결이 없어 실제 이야기를 생성하지 않습니다. 화면과 `StoryGenerationService`/`StoryProvider` 호출 인터페이스만 준비되어 있으며, 서버 주소가 없으면 오류 안내와 재시도 버튼을 보여 줍니다.

AI 연결 시 저장소 **Settings → Secrets and variables → Actions → Variables**에 `VITE_STORY_API_URL` 변수를 만들고, 배포할 서버리스 API의 공개 URL을 지정하세요. 이 주소는 비밀 값이 아니므로 Actions 변수로 설정합니다. AI 제공자의 비밀 키는 서버리스 함수의 서버 측 Secret에만 저장하고, `VITE_*` 변수나 프런트엔드 코드에 넣지 마세요.

앱은 해당 URL에 `POST` 요청으로 `{ "request": { "words": [{ "wordId": 123, "word": "forest", "meaning": "숲" }], "language": "en", "genre": "adventure", "difficulty": "easy", "length": "normal" }, "prompt": "..." }`를 보냅니다. 서버는 `{ "title": "...", "content": "...", "usedWords": [{ "wordId": 123, "originalWord": "forest", "usedForm": "forest", "included": true }] }` 형식(또는 이를 `story` 필드로 감싼 형식)을 JSON으로 반환해야 합니다. 서버는 요청 인증, AI 키 보관, 제공자 호출을 담당해야 합니다.
