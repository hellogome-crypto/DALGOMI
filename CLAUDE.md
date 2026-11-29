# 달고미 작업 안내 (클라우드 세션용)

## "시작" — 달고미님이 이 한 마디만 보내면

달고미 OS를 켜는 말이다. 다른 일보다 먼저 아래 순서로 한다. 진행은 한 줄씩, 쉬운 말로.

1. **노트북 작업실 확인**: `list_computer_folders`로 `dalgomi-os` 폴더가 보이면 연결을 요청하고, 연결되면 그 폴더의 `CLAUDE.md`와 `dalgomi-start` 스킬 순서(프로그램 점검 → 새 버전 받기 → 남은 세팅 → 오늘 할 일)를 따른다. 안 보이면 "노트북 작업실은 아직 연결 안 됨" 한 줄만 말하고 넘어간다.
2. **콘텐츠 연구소 상황**: 아티팩트 https://claude.ai/artifact/KDfpmzwVQJ3xXxDXt7BLv2 의 `tasks` · `bench` 컬렉션을 읽어 알려 준다.
   - 달고미님이 확정할 것(stage 4) · Claude 수정 차례(flag "got" 또는 stage 3) · 마감 지난 것
   - 오늘의 추천 유형 3개(`bench` 가장 최근 문서의 `recs`)
   - 릴스 업로드 일정(`library/uploads`, 발리 기획 양식 07탭)에서 오늘·내일 올릴 것
3. **오늘 할 일 3개**를 제안하고 무엇부터 할지 묻는다.

## "코드 시작" — 노트북(내 컴퓨터) 작업실 연결

캡컷 초안 넣기처럼 노트북에서만 되는 일을 할 때 쓰는 말이다. 순서:

1. `list_computer_folders`로 `dalgomi_os`(또는 `dalgomi-os`) 폴더를 찾는다.
2. 보이면(online) 바로 `request_computer_folder`로 연결을 요청한다. 노트북에 허용 창이 뜬다고 한 줄 알린다.
3. 연결되면 그 폴더 `CLAUDE.md`·`처음세팅.md` 순서를 따른다. 캡컷 초안을 쓸 때는 캡컷이 꺼져 있는지 먼저 확인하고, 캡컷 목록(`root_meta_info.json`)은 `작업/_백업/`에 백업한 뒤 고친다.
4. 이어서 할 일은 연구소 `library/handoff` 메모를 읽고 진행한다.
5. 안 보이면: "노트북 바탕화면의 `달고미OS_원격연결.bat`를 더블클릭하고 창을 켜 둔 채로 '코드 시작'을 다시 보내 주세요" 한 줄만 안내한다. (노트북에서 직접 하려면 `달고미OS_시작.bat`)
   - 두 파일은 `dalgomi_os` 폴더를 찾아 이동한 뒤 각각 `claude remote-control` / `claude "시작"`을 실행한다. 폴더 후보: `문서\dalgomi_os`, `OneDrive\Documents\dalgomi_os`, `OneDrive\문서\dalgomi_os`.

## 연구소 "만들기"(자동화팀) 흐름

연구소 첫 화면에서 ① 릴스/롱폼 → ② 유형 카드 → ③ 시트 기획(`library/shorts`·`library/longs`) 고르기 또는 제목 입력 → "자동화팀에 맡기기". 그러면 숏폼팀(B34~) 또는 롱폼팀(L09~, 시트 L01~L08은 그 번호 그대로)에 할 일이 생기고 Claude에게 맡길 말이 복사된다. 그 말을 받으면 `tasks/<id>`의 `planId`·`plan`·`rtype`/`ltype`을 읽고 MD 마스터프롬프트 v2 + dalgomi-os 편집규칙으로 진행한다.

예전 말 "달고미 전용 os 시작하자", "달고미 OS 기존작업호출"도 같은 뜻이다.

## 자주 쓰는 곳

- 달고미 OS(브랜드 운영 원칙): https://claude.ai/artifact/QKoemSZ21wveH8TYfFCUNM
- 크리에이터 마케팅 연구소(구 콘텐츠 연구소): https://claude.ai/artifact/KDfpmzwVQJ3xXxDXt7BLv2
  - 프로젝트: 달고미 · 달나 · 핀스팟 · 강사(슈퍼곰스) · 달맵(보류). `tasks.brand`가 프로젝트, 없으면 계정으로 정함
  - 팀: 숏폼(B) · 롱폼(L) · 썸네일(T) · 블로그(G, 달나는 N11-/N12-, 핀스팟 랜딩은 FL) · 지난 기획은 `archived:true`로 보관함
  - 줄마다 편집 지시 버튼·편집 담당·구글 링크(link/doc/sheet/final)·편집 지시서 복사
- 숏폼 규칙: Drive `달고미_숏폼_기획편집_마스터프롬프트_v2.md` + 노트북 `dalgomi-os/편집규칙.md`
- 숏폼 번호: 발리 쇼츠가 B01~B33을 쓰므로 새 숏폼은 B34부터.

## 지킬 것

- `AURA_아쿠아디바_12-1월_60일_기획표`는 달고미님이 다른 곳을 위해 대신 만들어 준 대행 작업이다. 달고미 콘텐츠·연구소 할 일·추천에 섞지 않는다.

- 숫자·후기·마감·가격은 지어내지 않는다. 모르면 `[확인 필요]`.
- 원본 파일(Drive·SD·외장하드·사람이 손본 캡컷 초안)은 지우거나 고치지 않는다.
- 달고미님 개인정보(이메일 등)는 외부 서비스에 넣지 않는다.
