// Naver Clip draft checks: queue/schedule logic + an offline end-to-end run against
// scripts/fixtures/clip-mock.html (modeled on the real Clip upload form). The real
// clipcreators.naver.com page still needs a manual check with a logged-in account.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const q = require("../src/lib/clipQueue");
const { readClipState } = require("../src/lib/clipRunner");
const { saveClipDraft } = require("../src/lib/clipPublisher");

const BALI = [
  "B65_피니시크루즈_대체뭐야.mp4",
  "B56_디너크루즈_한국대표로나갔습니다.mp4",
  "B11_발리첫날저녁_계획없다면.mp4",
  "B08_따나롯_한낮의현실.mp4",
  "B06_따나롯_파도치는바위아치.mp4",
  "B05_하퍼꾸따.mp4"
];

function loadChromium() {
  try { return require("playwright-core").chromium; } catch { /* fall through */ }
  try { return require("playwright").chromium; } catch { return null; }
}

function makeRuntime() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dalgomi-clip-"));
  const clips = path.join(root, "clips");
  fs.mkdirSync(clips);
  for (const name of BALI) fs.writeFileSync(path.join(clips, name), Buffer.alloc(2048));
  return { runtimeRoot: path.join(root, "runtime"), clips };
}

function checkQueue() {
  const { runtimeRoot, clips } = makeRuntime();
  const settings = { clipFolderPath: clips, clipStartDate: "2026-12-02", clipDailyCount: 2, clipPublishTimes: "12:00,21:00" };
  const state = readClipState(runtimeRoot, settings);
  assert.equal(state.queue.length, 6, "드라이브 폴더 영상 6개");
  const plan = state.queue.map((item) => `${item.code}@${item.publishAt}`);
  assert.deepEqual(plan, [
    "B05@2026-12-02T12:00", "B06@2026-12-02T21:00",
    "B08@2026-12-03T12:00", "B11@2026-12-03T21:00",
    "B56@2026-12-04T12:00", "B65@2026-12-04T21:00"
  ], "12월 2일부터 하루 2개, 한국 시간 예약");
  for (const item of state.queue) {
    assert.equal(item.captionSource, "seed", `${item.code} 준비된 설명`);
    assert.ok(item.caption.length >= 150, `${item.code} 설명 분량`);
    assert.ok(item.hashtags.includes("#달고미") && item.hashtags.length >= 10, `${item.code} 해시태그`);
    assert.equal(`${item.category} > ${item.subCategory}`, "여행 > 해외여행", `${item.code} 카테고리`);
    assert.equal(item.location, "프리다이빙 달고미");
  }
  assert.deepEqual(q.dueClips(state.queue, "2026-12-01").map((item) => item.code), ["B05", "B06"], "12/1 밤에는 12/2 분량");
  assert.deepEqual(q.dueClips(state.queue, "2026-12-02").map((item) => item.code), ["B05", "B06", "B08", "B11"], "밀린 분량 포함");
  assert.equal(q.shouldRunClipNow(new Date(2026, 11, 1, 22, 0), "22:00", ""), true);
  assert.equal(q.shouldRunClipNow(new Date(2026, 11, 1, 21, 59), "22:00", ""), false);
  assert.equal(q.shouldRunClipNow(new Date(2026, 11, 1, 23, 0), "22:00", "2026-12-01"), false, "하루 한 번");

  const water = q.defaultCategoryFor({ fileName: "B70_프리다이빙_딥스테이션.mp4", hint: "프리다이빙 딥스테이션" });
  assert.deepEqual(water, { category: "아웃도어, 운동", subCategory: "수상운동, 레저" }, "다이빙은 수상운동, 레저");
  assert.equal(q.isWaterClip("디너크루즈"), false, "크루즈는 여행");

  const split = q.splitClipDescription("훅 🌊\n본문\n\n#발리여행 #Bali #달고미");
  assert.equal(split.caption, "훅 🌊\n본문");
  assert.deepEqual(split.hashtags, ["#발리여행", "#Bali", "#달고미"]);

  q.writeClipLedger(runtimeRoot, { lastRunDate: "", items: {} });
  assert.equal(readClipState(runtimeRoot, settings).queue[0].captionSource, "", "초기화 후에는 시드를 다시 불러오지 않음");
  console.log("clip queue: 일정·카테고리·설명·초기화 검사 통과");
}

async function checkDraftFlow() {
  const chromium = loadChromium();
  if (!chromium) {
    console.log("clip e2e: Playwright 브라우저가 없어 모의 업로드 검사를 건너뜁니다.");
    return;
  }
  const { runtimeRoot, clips } = makeRuntime();
  const browser = await chromium.launch();
  try {
    for (const scenario of [
      { file: "B05_하퍼꾸따.mp4", category: "여행", subCategory: "해외여행", publishAt: "2026-12-02T12:00", sponsored: false },
      { file: "B06_따나롯_파도치는바위아치.mp4", category: "아웃도어, 운동", subCategory: "수상운동, 레저", publishAt: "2026-12-02T21:00", sponsored: true }
    ]) {
      const context = await browser.newContext();
      let reported = null;
      await context.exposeFunction("__report", (state) => { reported = state; });
      const result = await saveClipDraft({
        runtimeRoot,
        preparedContext: context,
        uploadUrl: pathToFileURL(path.join(__dirname, "fixtures", "clip-mock.html")).toString(),
        videoPath: path.join(clips, scenario.file),
        caption: "첫 줄 훅 🌊\n둘째 줄",
        hashtags: ["#달고미", "#발리여행"],
        location: "프리다이빙 달고미",
        category: scenario.category,
        subCategory: scenario.subCategory,
        publishAt: scenario.publishAt,
        sponsored: scenario.sponsored,
        uploadTimeoutMs: 15000,
        log: process.env.CLIP_DEBUG ? (m) => console.log("  ·", m) : undefined
      });
      assert.equal(result.status, "drafted");
      assert.deepEqual(result.manualChecks, [], "모든 항목 자동 입력");
      assert.ok(reported, "임시저장 버튼 클릭");
      assert.match(reported.file, new RegExp(`^${scenario.file.slice(0, 3)}_\\d+\\.mp4$`), "영상 업로드(영문 이름 사본)");
      assert.equal(reported.description, "첫 줄 훅 🌊\n둘째 줄\n\n#달고미 #발리여행", "설명 + 해시태그");
      assert.equal(reported.cover, "0", "커버는 첫 화면");
      assert.equal(reported.category, `${scenario.category} > ${scenario.subCategory}`, "카테고리");
      assert.equal(reported.place, "프리다이빙 달고미", "장소 태그");
      assert.equal(reported.reserveAt, scenario.publishAt, "공개 예약(한국 시간)");
      assert.equal(reported.ad, scenario.sponsored, "광고·협찬");
      assert.equal(reported.published, false, "최종 '등록(게시)' 버튼은 절대 자동으로 누르지 않음");
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log("clip e2e: 업로드→설명→커버→카테고리→장소→예약→임시저장 통과, 등록(게시) 버튼 미클릭 확인");
}

checkQueue();
checkDraftFlow().catch((error) => {
  console.error(error);
  process.exit(1);
});
