# 석현이의 단어 공부장

## 로컬 실행

```powershell
npm ci
npm.cmd run dev
```

## GitHub Pages 배포

`.github/workflows/deploy-pages.yml`이 `main` 브랜치에 반영되면 GitHub Actions가 앱을 빌드하고 `dist/`를 게시합니다.

저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택하세요. 이후 `main`에 푸시할 때마다 자동 배포됩니다.

## 단어 데이터 갱신

앱은 `public/word_basic.json`을 단어 DB로 사용합니다. 원본은 `data/word_basic.xlsx`이며, 수정한 뒤 아래 명령으로 JSON을 다시 만드세요.

```powershell
pip install openpyxl
python scripts/build_word_basic.py            # data/word_basic.xlsx -> public/word_basic.json
python scripts/build_word_basic.py --strict   # 경고가 있어도 실패 처리
```

엑셀 열: `Uid, Word, Class, Meaning, Example1, Example1Meaning, Example2, Example2Meaning, Day, Importance, Book`
(`Day`가 앱의 학습 카테고리가 되므로 모든 행에 숫자 `Day`가 필요합니다.)

> 이전 prototype 샘플(`data/words.xlsx`, `public/words.json`, `scripts/build_data.py`)은 더 이상 앱에서 사용하지 않습니다.
