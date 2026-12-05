#!/usr/bin/env python3
"""word_basic.xlsx -> word_basic.json 변환 스크립트.

사용법:
    python scripts/build_word_basic.py                       # data/word_basic.xlsx -> public/word_basic.json
    python scripts/build_word_basic.py -i my.xlsx -o out.json
    python scripts/build_word_basic.py --pretty              # 사람이 읽기 쉬운 들여쓰기 JSON
    python scripts/build_word_basic.py --strict              # 경고가 있어도 실패(exit 1) 처리

필요 패키지: openpyxl

엑셀 열 (헤더 이름으로 읽으므로 열 순서는 바뀌어도 되고, 대소문자는 구분하지 않음):
    Uid, Word, Class, Meaning, Example1, Example1Meaning, Example2, Example2Meaning, Day, Importance, Book

JSON 필드 대응:
    Uid -> id            Word -> word          Class -> pos          Meaning -> meaning
    Example1/2 -> examples (비어 있지 않은 예문만)
    Example1/2Meaning -> exampleMeanings (examples와 같은 순서·같은 길이)
    Day -> category (앱의 학습 카테고리, 문자열 숫자)    Importance -> importance    Book -> book
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import unicodedata
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_IN = ROOT / "data" / "word_basic.xlsx"
DEFAULT_OUT = ROOT / "public" / "word_basic.json"

REQUIRED = ["Uid", "Word", "Meaning", "Day"]
EXAMPLE_PAIRS = [("Example1", "Example1Meaning"), ("Example2", "Example2Meaning")]
OPTIONAL = ["Class", "Importance", "Book"] + [c for pair in EXAMPLE_PAIRS for c in pair]
KNOWN = REQUIRED + OPTIONAL
CANONICAL = {name.casefold(): name for name in KNOWN}  # 헤더 대소문자 무시용

DEFAULT_IMPORTANCE = 3  # 비어 있을 때 기본값


class Report:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def error(self, row: int, msg: str) -> None:
        self.errors.append(f"  [오류] {row}행: {msg}")

    def warn(self, row: int, msg: str) -> None:
        self.warnings.append(f"  [경고] {row}행: {msg}")


def clean_text(v) -> str:
    """None -> '', 공백/줄바꿈 정리, 한글 NFC 정규화(맥 엑셀의 자모 분리 방지)."""
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = unicodedata.normalize("NFC", str(v))
    s = s.replace(" ", " ").replace("​", "")
    return re.sub(r"[ \t]+", " ", s).strip()


def to_int(v):
    """'01', 1, 1.0, ' 2 ' -> int. 변환 불가면 None."""
    if v is None or v == "":
        return None
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return int(v) if float(v).is_integer() else None
    s = clean_text(v)
    return int(s) if re.fullmatch(r"\d+", s) else None


def to_day(v):
    """1, 1.0, '01', 'Day 1' -> int. 숫자를 찾을 수 없으면 None."""
    n = to_int(v)
    if n is not None:
        return n
    m = re.search(r"\d+", clean_text(v))
    return int(m.group()) if m else None


def read_rows(path: Path, sheet: str | None):
    wb = load_workbook(path, data_only=True, read_only=True)
    ws = wb[sheet] if sheet else wb.worksheets[0]
    it = ws.iter_rows(values_only=True)
    try:
        raw_header = [clean_text(h) for h in next(it)]
    except StopIteration:
        sys.exit("오류: 빈 시트입니다.")
    header = [CANONICAL.get(h.casefold(), h) for h in raw_header]
    missing = [c for c in REQUIRED if c not in header]
    if missing:
        sys.exit(f"오류: 필수 열이 없습니다: {', '.join(missing)}\n  현재 헤더: {raw_header}")
    unknown = [h for h in header if h and h not in KNOWN]
    idx = {h: i for i, h in enumerate(header) if h}
    return ws.title, idx, unknown, it


def build(path: Path, sheet: str | None):
    title, idx, unknown, rows = read_rows(path, sheet)
    rep = Report()
    if unknown:
        print(f"참고: 사용하지 않는 열은 무시합니다: {', '.join(unknown)}")

    def cell(row, col):
        i = idx.get(col)
        return row[i] if i is not None and i < len(row) else None

    words: list[dict] = []
    seen_uid: dict[int, int] = {}
    seen_word: dict[str, int] = {}

    for n, row in enumerate(rows, start=2):  # 엑셀 행 번호 (헤더가 1행)
        if all(v is None or clean_text(v) == "" for v in row):
            continue  # 완전히 빈 행

        uid = to_int(cell(row, "Uid"))
        word = clean_text(cell(row, "Word"))
        meaning = clean_text(cell(row, "Meaning"))
        day = to_day(cell(row, "Day"))

        if uid is None:
            rep.error(n, f"Uid가 없거나 숫자가 아닙니다 ({cell(row, 'Uid')!r})")
        elif uid in seen_uid:
            rep.error(n, f"Uid {uid} 중복 (첫 등장: {seen_uid[uid]}행)")
        else:
            seen_uid[uid] = n
        if not word:
            rep.error(n, "Word가 비어 있습니다")
        if not meaning:
            rep.error(n, "Meaning이 비어 있습니다")
        if day is None:
            # 앱은 Day로 학습 카테고리를 만들기 때문에, Day가 없으면 학습 화면에서 단어에 접근할 수 없다
            rep.error(n, f"Day가 없거나 숫자를 읽을 수 없습니다 ({cell(row, 'Day')!r})")
        if uid is None or not word or not meaning or day is None:
            continue

        key = word.casefold()
        if key in seen_word:
            rep.warn(n, f"'{word}' 단어 중복 (첫 등장: {seen_word[key]}행)")
        else:
            seen_word[key] = n

        # 예문과 해석은 같은 순서·같은 길이로 유지한다 (예문이 비어 있으면 해석도 버림)
        examples: list[str] = []
        example_meanings: list[str] = []
        for ex_col, ko_col in EXAMPLE_PAIRS:
            ex = clean_text(cell(row, ex_col))
            ko = clean_text(cell(row, ko_col))
            if not ex:
                if ko:
                    rep.warn(n, f"{ex_col}는 비어 있는데 {ko_col}만 있습니다 (해석 무시)")
                continue
            if not ko:
                rep.warn(n, f"{ex_col}에 해석({ko_col})이 없습니다")
            examples.append(ex)
            example_meanings.append(ko)

        raw_imp = cell(row, "Importance")
        importance = to_int(raw_imp)
        if importance is None:
            if clean_text(raw_imp):
                rep.warn(n, f"Importance 값을 읽을 수 없어 {DEFAULT_IMPORTANCE}로 대체: {raw_imp!r}")
            importance = DEFAULT_IMPORTANCE
        elif not 1 <= importance <= 5:
            rep.warn(n, f"Importance는 1~5 권장 (현재 {importance})")

        words.append(
            {
                "id": uid,
                "word": word,
                "pos": clean_text(cell(row, "Class")),
                "meaning": meaning,
                "examples": examples,
                "exampleMeanings": example_meanings,
                "importance": importance,
                "category": str(day),
                "book": clean_text(cell(row, "Book")),
            }
        )

    words.sort(key=lambda w: w["id"])
    return title, words, rep


def main() -> int:
    ap = argparse.ArgumentParser(description="word_basic.xlsx -> word_basic.json")
    ap.add_argument("-i", "--input", type=Path, default=DEFAULT_IN)
    ap.add_argument("-o", "--output", type=Path, default=DEFAULT_OUT)
    ap.add_argument("-s", "--sheet", help="시트 이름 (기본: 첫 번째 시트)")
    ap.add_argument("--pretty", action="store_true", help="들여쓰기 JSON 출력")
    ap.add_argument("--strict", action="store_true", help="경고도 실패로 처리")
    args = ap.parse_args()

    if not args.input.exists():
        print(f"오류: 입력 파일이 없습니다: {args.input}")
        return 1

    sheet, words, rep = build(args.input, args.sheet)

    for line in rep.errors + rep.warnings:
        print(line)
    if rep.errors or (args.strict and rep.warnings):
        print(f"\n변환 실패: 오류 {len(rep.errors)}건, 경고 {len(rep.warnings)}건. JSON을 만들지 않았습니다.")
        return 1

    body = json.dumps(words, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    data_version = hashlib.sha1(body.encode("utf-8")).hexdigest()[:10]  # 데이터가 바뀌면 값도 바뀜
    out = {
        "version": data_version,
        "count": len(words),
        "categories": sorted({w["category"] for w in words}, key=int),
        "books": sorted({w["book"] for w in words if w["book"]}),
        "words": words,
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as f:
        if args.pretty:
            json.dump(out, f, ensure_ascii=False, indent=2)
        else:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")

    size_kb = args.output.stat().st_size / 1024
    print(f"완료: 시트 '{sheet}' -> {args.output} | 단어 {len(words)}개, {size_kb:.1f}KB, 경고 {len(rep.warnings)}건, version {data_version}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
