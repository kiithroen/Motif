# Motif 아키텍처

## 3단 학습 모드 및 추상화 구조

| 모드 / 층 | 데이터 구조 | 사용자 조작 | 전이 |
|---|---|---|---|
| **기초 입문 (4유닛 15강)** | `BasicLessonDefinition` (`basics.json`) | 4유닛 코스 목차, A/B 소리 비교, 원리 카드, 건반 음 고르기·'정답 확인' 귀 훈련·피아노롤·화성 기능 코드 교체·단조 멜로디·캐논 진행 위 멜로디 작곡, 완료 배너의 처음 상태/내 곡 비교 청취, 도움을 걷어 낸 랜덤 복습 | `실전 미션` 또는 `자유 스케치`로 편곡 내보내기 |
| **실전 미션 (4유닛 12강)** | `LessonDefinition` (`lessons.json`) | 4유닛 미션 목차, 완료한 미션 랜덤 복습, L1/L2/L3 샌드박스 위 퍼즐 목표·브릿지·이론 코치 체크리스트 달성 | `자유 스케치`와 진행도 분리 저장 |
| **장르 실습 (코스별, 첫 코스 8비트 게임 BGM 3유닛 12강)** | `GenreCourseDefinition` (`genreCourses.json`, 강은 `LessonDefinition`) | 실전 미션과 같은 샌드박스·체크리스트 위에 채널 솔로 듣기·귀 훈련 퀴즈(`earQuiz`), 장르 전용 규칙(8비트 세트·음색·BPM 범위·드럼 스텝·필인·A/B 대비·Velocity) 달성 | `자유 스케치 슬롯으로 보내기`로 새 슬롯 생성, 진행도는 `motif_genre_v1` 에 분리 저장 |
| **자유 스케치 (L1→L2→L3)** | `L1Blocks` → `L2Chain` → `NoteEvent[]` | 블록 조립, 변형 체인 전/후 비교, 2옥타브 피아노롤 직접 편집, 읽기 전용 Gemini 이론 튜터 비교 청취 | 상단 탭·버튼으로 층 간 왕복 |

## 모듈 분리

- `src/data/*.json`: 프리셋·그루브·윤곽·변형 메타데이터·음표 길이 옵션·분석 임계값·믹서/메트로놈·이펙트·렌더 재생 설정(`playback`)·드럼 세기와 필인 스텝(`drums`)·곡 라이브러리 제한·피아노롤 터치/배율 메트릭과 트랙별 음역(`pianoRoll.trackBounds`, L3 편집과 불러오기 보정이 함께 쓴다)(`presets.json`), 기초 강의 랜덤 복습 설정(`basicsReview`: 코드 교체 강을 옮길 키 후보, 음 고르기 강의 확인 기회 수)(`presets.json`), 기타 6현 운지표(`guitarChords.json`), 15강 기초 원리·귀 훈련·클래식 해부 커리큘럼(`basics.json`), 12강 실전 미션 커리큘럼(`lessons.json`), 장르 실습 코스·귀 훈련 채널 설명(`genreCourses.json`), Gemini 튜터 모델·생성 옵션·국소 비교 제한·질문 프리셋(`coach.json`).
- `src/core/`: DOM·오디오·네트워크 비의존 순수 로직(`theory.ts`, `model.ts`, `projectLibrary.ts`, `compiler.ts`(L2 변형 Diff 캐싱 포함, 코드 슬롯을 바꾸는 화성 변형은 `HARMONY_MODIFIER_IDS` 에 등록해 미리보기에서 반주까지 다시 컴파일한다), `analyzer.ts`, `coachPatch.ts`, `history.ts`, `pianoRollOps.ts`, `playbackControl.ts`, `basics.ts`, `wav.ts`(심리스 루프 접기·꼬리 정리·피크 제한·16비트 WAV 인코딩), `lesson.ts`(실전 미션·장르 실습 공용 규칙 평가, 귀 훈련 정답 수는 `LessonEvalContext` 로 받음), `midi.ts`(콘덕터 트랙·트랙명·섹션 마커가 있는 6트랙 Format 1)).
- `src/app/`: 브라우저 상태·저장소·단축키·튜터 제어 모듈(`storage.ts`(웹 Blob 다운로드 + Capacitor Filesystem/Share 네이티브 내보내기 분기), `shortcuts.ts`, `coachController.ts`).
- `src/ai/`: 브라우저 `fetch` 기반 Gemini REST API 어댑터 및 로컬 설정 저장(`geminiCoach.ts`).
- `src/audio/`: `smplr` 기반 실제 악기 샘플 엔진(`SplendidGrandPiano`, 나일론 기타·일렉 핑거 베이스 Soundfont, `LM-2` 드럼 머신)과 클린 폴백 신스·악기별 EQ·메트로놈 버스(`instruments.ts`), 건반 기본·기타 전환형 화음 반주 및 Seek·구간 반복·트랙 볼륨·메트로놈 룩어헤드 스케줄러(`transport.ts`, 스텝 예약은 `scheduleSongStep` 하나를 실시간·오프라인이 함께 쓴다), `OfflineAudioContext` 위에 같은 엔진을 띄워 샘플 로딩을 기다린 뒤 곡 한 바퀴를 렌더링하는 WAV 렌더러(`offlineRender.ts`, 설정은 `presets.json` 의 `playback.render`).
- `src/ui/`: 기초 코스 목차 및 집중 학습 뷰(`basicsView.ts`), 실전 미션·장르 실습 공용 목차 및 배너·채널 귀 훈련 패널(`lessonPanel.ts`, 코스별 문구는 `LessonTrackView`), 자유 스케치 다중 곡 슬롯 바(한 줄 곡 선택·이름·새 곡과 `곡 관리` 드롭다운의 복제·삭제·목록·JSON 백업, `songLibraryBar.ts`), 피아노 건반(기본)/기타 운지표 전환형 코드 스트립(`guitarStrip.ts`), L1/L2/L3(`advanced: true` 템플릿은 `어드밴스드 템플릿 보기` 체크박스로 걸러 보이고, 템플릿 목록은 스크롤 영역에 담긴다) 및 마디 Seek·구간 반복·터치 입력/선택·배율 조절 피아노롤(`layers.ts`, 기초 강의는 `pianoRollTools`(기본 `simple`)에 따라 화면 폭 맞춤·드래그/추가/삭제만 보이는 간단 모드로 열고, 강 id 별로 가로 스크롤을 기억하며 처음 열 때 첫 충돌음으로 스크롤한다), 로컬 이론 코치(진단은 `warn` 주의·`tip` 다듬을 거리로 구분해 보인다) 및 읽기 전용 Gemini 이론 튜터 패널(`coachPanel.ts`, 키가 없으면 질문 입력 대신 키 발급 안내를 보인다).
- PWA & Android(`index.html`, `public/manifest.webmanifest`, `public/sw.js`, `capacitor.config.ts`, `android/`): standalone 설치 및 웹 전용 앱 셸 서비스 워커, Capacitor 8 Android 네이티브 래퍼(`io.motif.sketchbook`, 폴드7 폴더블 `configChanges`, 다크 테마/아이콘), 폴드7 커버/펼침 듀얼 폼팩터 CSS 및 하단 엄지 독(`src/styles.css`, `src/main.ts`).

## 음악 이론 표기 규칙

- 저장하는 도수(`DegreeSymbol`)는 장조 기준 슬롯 이름이다. 단조에서 같은 슬롯이 실제로 내는 화음(I→Cm, vi→A♭ 등)은 `resolveChord` 가 계산하고, 화면의 로마 숫자는 `degreeLabel`(`ResolvedChord.romanLabel`)로 실제 성질에 맞춰 보인다(i, ii°, ♭III, iv, V, ♭VI, ♭VII). 단조에서 IV 와 iv 는 같은 화음이므로 L2 목록에는 하나만 보인다.
- 검은 건반 음 이름은 조표를 따른다. `keyUsesFlats(keyRoot, mode)`(단조는 나란한조로 판단)가 참이면 코드·키·피아노롤·코치 문구를 ♭ 로 적는다. 기타 운지표는 ASCII 키(`Bb`, `C#`)라서 `getGuitarDiagram` 이 화면 이름을 바꿔 찾는다.
- 진행 카드의 코드 이름은 프리셋에 적지 않고 현재 키·조성·`inversions` 로 계산한다.

## 강 데이터 규칙

- 기초 강의 마디 화음(`initialProject.chordOverrides`, `compareDemos[].chords`)은 도수 문자열 또는 `{ degree, inversion, halfDegree, halfInversion }` 객체다. 원곡처럼 2박마다 화음이 바뀌면 `halfDegree`(3·4박)를 쓴다.
- `earCheckAttempts` 가 있는 기초 강은 고르는 동안 맞고 틀림과 코드 건반 그림을 숨기고, '정답 확인'을 눌렀을 때만 채점한다(`applyEarCheck`). 확인 기회를 다 쓰면 구성음을 보여 준다.
- 랜덤 복습은 `buildReviewLesson` 으로 힌트를 숨기고 음 고르기 강을 귀 훈련 방식으로 바꾼다. 도수로만 채점하는 코드 교체 강만 다른 키로 옮긴다(`pickReviewKeyRoot`). 음표가 있는 강은 설명이 C 장조 음 이름에 묶여 있어 옮기지 않는다.
- 실전 미션·장르 실습은 특정 프리셋 선택보다 결과(템포·세기·조성 등)로 채점하고, 이론 코치 균형 점수는 통과 조건으로 쓰지 않는다.

