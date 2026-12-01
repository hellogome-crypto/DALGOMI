// Naver Clip draft upload through the account's dedicated Chrome profile.
// The Clip creator UI is not covered by an official API, so every step uses
// text/placeholder based fallbacks and stops with diagnostics instead of guessing.
const fs = require("node:fs");
const path = require("node:path");
const { _private: naver } = require("./naverPublisher");
const { DEFAULT_CLIP_UPLOAD_URL, composeClipDescription } = require("./clipQueue");

const UPLOAD_ENTRY_TEXTS = ["클립 업로드", "동영상 업로드", "업로드", "클립 만들기", "새 클립"];
const DESCRIPTION_SELECTORS = [
  "textarea[placeholder*='경험을 기록']",
  "textarea[placeholder*='설명']",
  "textarea[placeholder*='내용']",
  "textarea[placeholder*='소개']",
  "textarea[placeholder*='문구']",
  "[contenteditable='true'][data-placeholder*='설명']",
  "[contenteditable='true'][aria-label*='설명']",
  "[contenteditable='true'][placeholder*='설명']",
  "textarea"
];
const TAG_INPUT_SELECTORS = [
  "input[placeholder*='태그']",
  "input[placeholder*='해시태그']",
  "input[aria-label*='태그']"
];
const DRAFT_BUTTON_TEXTS = ["임시저장", "임시 저장"];
const DRAFT_DONE_PATTERN = /임시\s?저장(되었|했|완료)|저장되었습니다|저장 완료/;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chromeLaunchOptions() {
  return {
    channel: "chrome",
    chromiumSandbox: true,
    headless: false,
    slowMo: 30,
    viewport: { width: 1280, height: 860 },
    args: ["--hide-crash-restore-bubble", "--disable-session-crashed-bubble", "--no-first-run"]
  };
}

async function firstVisible(page, selectors, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const selector of selectors) {
      const locator = page.locator(selector);
      const count = await locator.count().catch(() => 0);
      for (let index = 0; index < count; index += 1) {
        const candidate = locator.nth(index);
        if (await candidate.isVisible().catch(() => false)) return candidate;
      }
    }
    await sleep(500);
  }
  return null;
}

async function clickVisibleButtonText(page, texts, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const text of texts) {
      const candidates = [
        page.getByRole("button", { name: text, exact: true }),
        page.getByRole("link", { name: text, exact: true }),
        page.locator(`button:has-text("${text}"), a:has-text("${text}")`)
      ];
      for (const locator of candidates) {
        const target = locator.first();
        if (await target.isVisible().catch(() => false)) {
          await target.click({ timeout: 5000 }).catch(() => {});
          return text;
        }
      }
    }
    await sleep(500);
  }
  return "";
}

async function findFileInput(page, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const input = page.locator("input[type='file']");
    const count = await input.count().catch(() => 0);
    for (let index = 0; index < count; index += 1) {
      const accept = String(await input.nth(index).getAttribute("accept").catch(() => "") || "");
      if (!accept || /video|mp4|mov/i.test(accept)) return input.nth(index);
    }
    await sleep(700);
  }
  return null;
}

async function saveDiagnostics(page, debugDir, label, log) {
  try {
    fs.mkdirSync(debugDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const base = path.join(debugDir, `${stamp}-${label}`);
    await page.screenshot({ path: `${base}.png`, fullPage: true }).catch(() => {});
    fs.writeFileSync(`${base}.html`, await page.content().catch(() => ""), "utf8");
    log(`클립 화면 진단 파일 저장: ${base}.png`, "warn");
    return `${base}.png`;
  } catch {
    return "";
  }
}

// Browsers can silently drop files whose names contain Korean characters, so upload an ASCII-named copy.
function stageAsciiCopy(videoPath, runtimeRoot) {
  const base = path.basename(videoPath);
  if (/^[\x20-\x7E]+$/.test(base)) return { uploadPath: videoPath, cleanup: () => {} };
  const dir = path.join(runtimeRoot || process.cwd(), "clip-upload");
  fs.mkdirSync(dir, { recursive: true });
  const code = (base.match(/^[A-Za-z]{0,3}\d{1,4}/) || ["clip"])[0];
  const uploadPath = path.join(dir, `${code}_${Date.now()}${path.extname(base).toLowerCase() || ".mp4"}`);
  fs.copyFileSync(videoPath, uploadPath);
  return { uploadPath, cleanup: () => fs.rmSync(uploadPath, { force: true }) };
}

function stepError(message, diagnosticsPath) {
  const error = new Error(message);
  error.diagnosticsPath = diagnosticsPath || "";
  return error;
}

const MAX_DESCRIPTION_LENGTH = 3000;

async function typeDescription(page, locator, text) {
  text = String(text).slice(0, MAX_DESCRIPTION_LENGTH);
  await locator.click({ timeout: 5000 });
  await page.keyboard.press("Control+A").catch(() => {});
  await page.keyboard.press("Backspace").catch(() => {});
  const lines = String(text).split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]) await page.keyboard.insertText(lines[index]);
    if (index < lines.length - 1) await page.keyboard.press("Shift+Enter");
  }
}

async function typeTags(page, locator, hashtags, log) {
  for (const tag of hashtags) {
    await locator.click({ timeout: 5000 }).catch(() => {});
    await page.keyboard.insertText(tag.replace(/^#/, ""));
    await page.keyboard.press("Enter");
    await sleep(250);
  }
  log(`해시태그 ${hashtags.length}개를 태그 입력란에 넣었습니다.`);
}

async function waitForDraftConfirmation(page, beforeUrl, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const body = await page.locator("body").innerText().catch(() => "");
    if (DRAFT_DONE_PATTERN.test(body)) return { confirmed: true, reason: "message" };
    if (page.url() !== beforeUrl && /draft|temp|임시|manage|list/i.test(page.url())) {
      return { confirmed: true, reason: "redirect" };
    }
    await sleep(800);
  }
  return { confirmed: false, reason: "timeout" };
}

async function clickLabeled(page, texts, timeout = 3000) {
  return clickVisibleButtonText(page, texts, timeout);
}

async function pickOptionText(page, text, timeout = 4000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const candidates = [
      page.getByRole("option", { name: text, exact: true }),
      page.getByRole("radio", { name: text, exact: true }),
      page.getByRole("menuitem", { name: text, exact: true }),
      page.locator(`li:text-is("${text}"), label:text-is("${text}"), button:text-is("${text}")`)
    ];
    for (const locator of candidates) {
      const target = locator.first();
      if (await target.isVisible().catch(() => false)) {
        await target.click({ timeout: 4000 }).catch(() => {});
        return true;
      }
    }
    await sleep(400);
  }
  return false;
}

async function fillCategory(page, category, subCategory, log) {
  if (!category) return true;
  // The Clip form offers quick chips such as "여행 > 해외여행" under the two dropdowns.
  if (subCategory) {
    const chipText = `${category} > ${subCategory}`;
    const chip = page.locator(`button:has-text("${chipText}"), li:has-text("${chipText}"), span:text-is("${chipText}")`).first();
    if (await chip.isVisible().catch(() => false)) {
      await chip.click({ timeout: 4000 }).catch(() => {});
      log(`카테고리 빠른 선택: ${chipText}`);
      return true;
    }
  }
  await clickLabeled(page, ["카테고리", "카테고리 선택", "주제", "주제 선택"]);
  const main = await pickOptionText(page, category);
  const sub = subCategory ? await pickOptionText(page, subCategory) : true;
  if (main && sub) log(`카테고리 선택: ${category}${subCategory ? ` > ${subCategory}` : ""}`);
  return main && sub;
}

async function fillLocation(page, location, log) {
  if (!location) return true;
  const input = await firstVisible(page, ["input[placeholder*='장소']", "input[aria-label*='장소']", "input[placeholder*='위치']"], 2500)
    || (await clickLabeled(page, ["장소 추가", "장소", "위치 추가"]) ? await firstVisible(page, ["input[placeholder*='장소']", "input[placeholder*='검색']"], 4000) : null);
  if (!input) return false;
  await input.click({ timeout: 4000 }).catch(() => {});
  await page.keyboard.insertText(location);
  await sleep(1500);
  const picked = await pickOptionText(page, location, 3000);
  if (!picked) {
    const firstResult = page.locator("[role='option'], [role='listbox'] li, ul li:has-text('" + location.split(" ")[0] + "')").first();
    if (!(await firstResult.isVisible().catch(() => false))) return false;
    await firstResult.click({ timeout: 4000 }).catch(() => {});
  }
  log(`장소 태그 선택: ${location}`);
  return true;
}

async function fillReservation(page, publishAt, log) {
  if (!publishAt) return true;
  const [date, time] = String(publishAt).split("T");
  await clickLabeled(page, ["예약", "예약 공개", "공개 예약", "예약 발행"]);
  const dateTimeInput = await firstVisible(page, ["input[type='datetime-local']"], 1500);
  if (dateTimeInput) {
    await dateTimeInput.fill(`${date}T${time}`).catch(() => {});
    log(`공개 예약 입력(한국 시간): ${date} ${time}`);
    return true;
  }
  const dateInput = await firstVisible(page, ["input[type='date']", "input[placeholder*='날짜']"], 1500);
  const timeInput = await firstVisible(page, ["input[type='time']", "input[placeholder*='시간']"], 1500);
  if (!dateInput || !timeInput) return false;
  await dateInput.fill(date).catch(() => {});
  await timeInput.fill(time).catch(() => {});
  log(`공개 예약 입력(한국 시간): ${date} ${time}`);
  return true;
}

async function fillSponsored(page, sponsored, log) {
  if (!sponsored) return true;
  const box = page.getByLabel(/광고|협찬|유료\s?광고/).first();
  if (!(await box.isVisible().catch(() => false))) return false;
  await box.check({ timeout: 4000 }).catch(() => box.click().catch(() => {}));
  log("광고·협찬 표시를 체크했습니다.");
  return true;
}

async function saveClipDraft(options) {
  const log = options.log || (() => {});
  const uploadUrl = String(options.uploadUrl || DEFAULT_CLIP_UPLOAD_URL);
  const debugDir = options.debugDir || path.join(options.runtimeRoot || process.cwd(), "clip-debug");
  if (!options.videoPath || !fs.existsSync(options.videoPath)) {
    throw new Error(`업로드할 영상 파일이 없습니다: ${options.videoPath || "(빈 경로)"}`);
  }

  const staged = stageAsciiCopy(options.videoPath, options.runtimeRoot);
  const uploadPath = staged.uploadPath;
  let context = options.preparedContext || null;
  const ownsContext = !context;
  if (!context) {
    const { chromium } = require("playwright-core");
    fs.mkdirSync(options.browserProfileDir, { recursive: true });
    context = await chromium.launchPersistentContext(options.browserProfileDir, chromeLaunchOptions());
  }
  const page = await context.newPage();
  let keepOpen = false;
  try {
    log(`클립 업로드 화면으로 이동합니다: ${uploadUrl}`);
    await page.goto(uploadUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    await sleep(1500);

    const loginState = await naver.detectLoginState(page, {});
    if (loginState.state !== "available") {
      log("네이버 로그인이 필요합니다. 열린 Chrome 창에서 직접 로그인해 주세요.", "warn");
      await naver.waitForLoginComplete(page, log, options.loginTimeoutMs || 10 * 60 * 1000);
      await page.goto(uploadUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
      await sleep(1500);
    }

    // Upload entry may open a native file chooser or reveal an <input type=file>; handle both.
    let uploaded = false;
    const chooserPromise = page.waitForEvent("filechooser", { timeout: 12000 }).catch(() => null);
    const entryClicked = await clickVisibleButtonText(page, UPLOAD_ENTRY_TEXTS, 10000);
    if (entryClicked) {
      log(`'${entryClicked}' 버튼을 눌렀습니다.`);
      const chooser = await chooserPromise;
      if (chooser) {
        log(`영상 업로드 시작: ${path.basename(options.videoPath)}`);
        await chooser.setFiles(uploadPath);
        uploaded = true;
      }
    }
    if (uploaded) {
      // Some pages fire a chooser but read a different <input type=file>; make sure one holds the video.
      const inputs = page.locator("input[type='file']");
      const count = await inputs.count().catch(() => 0);
      let holdsFile = count === 0;
      for (let index = 0; index < count && !holdsFile; index += 1) {
        holdsFile = await inputs.nth(index).evaluate((el) => el.files && el.files.length > 0).catch(() => false);
      }
      if (!holdsFile) uploaded = false;
    }
    if (!uploaded) {
      const fileInput = await findFileInput(page, 20000);
      if (!fileInput) {
        keepOpen = true;
        const shot = await saveDiagnostics(page, debugDir, "no-file-input", log);
        throw stepError("클립 업로드 파일 선택 영역을 찾지 못했습니다. 업로드 주소 설정을 확인해 주세요.", shot);
      }
      log(`영상 업로드 시작: ${path.basename(options.videoPath)}`);
      await fileInput.setInputFiles(uploadPath);
    }

    const description = await firstVisible(page, DESCRIPTION_SELECTORS, options.uploadTimeoutMs || 180000);
    if (!description) {
      keepOpen = true;
      const shot = await saveDiagnostics(page, debugDir, "no-description", log);
      throw stepError("영상은 올렸지만 설명 입력란을 찾지 못했습니다. 열린 창에서 직접 마무리해 주세요.", shot);
    }

    const hashtags = Array.isArray(options.hashtags) ? options.hashtags : [];
    const tagInput = await firstVisible(page, TAG_INPUT_SELECTORS, 1500);
    if (tagInput) {
      await typeDescription(page, description, String(options.caption || "").trim());
      await typeTags(page, tagInput, hashtags, log);
    } else {
      await typeDescription(page, description, composeClipDescription(options.caption, hashtags));
      log("별도 태그 입력란이 없어 설명 끝에 해시태그를 붙였습니다.");
    }

    log("커버: 영상 첫 화면(클립 기본 선택)을 그대로 사용합니다.");
    const manualChecks = [];
    if (!(await fillCategory(page, options.category, options.subCategory, log))) manualChecks.push("카테고리");
    if (!(await fillLocation(page, options.location, log))) manualChecks.push("장소");
    if (!(await fillReservation(page, options.publishAt, log))) manualChecks.push("공개 예약");
    if (!(await fillSponsored(page, options.sponsored, log))) manualChecks.push("광고·협찬");
    if (manualChecks.length) {
      log(`자동 입력을 확인하지 못한 항목: ${manualChecks.join(", ")} — 등록 전에 직접 확인해 주세요.`, "warn");
    }

    // Wait until the video finishes processing before the draft button becomes active.
    const beforeUrl = page.url();
    const deadline = Date.now() + (options.uploadTimeoutMs || 180000);
    let clicked = "";
    let sawDisabled = false;
    while (!clicked && Date.now() < deadline) {
      for (const text of DRAFT_BUTTON_TEXTS) {
        const button = page.locator(`button:has-text("${text}")`).filter({ hasNotText: "등록" }).first();
        if (!(await button.isVisible().catch(() => false))) continue;
        if (await button.isDisabled().catch(() => false)) {
          if (!sawDisabled) log("영상 처리 중이라 임시저장 버튼이 아직 비활성입니다. 기다립니다…");
          sawDisabled = true;
          continue;
        }
        await button.click({ timeout: 5000 }).then(() => { clicked = text; }).catch(() => {});
        if (clicked) break;
      }
      if (!clicked) await sleep(1500);
    }
    if (!clicked) {
      keepOpen = true;
      const shot = await saveDiagnostics(page, debugDir, "no-draft-button", log);
      throw stepError("임시저장 버튼을 찾지 못했습니다. 열린 창에서 직접 임시저장해 주세요.", shot);
    }

    const confirmation = await waitForDraftConfirmation(page, beforeUrl);
    if (!confirmation.confirmed) {
      keepOpen = true;
      const shot = await saveDiagnostics(page, debugDir, "draft-unconfirmed", log);
      throw stepError("임시저장 버튼은 눌렀지만 저장 완료 메시지를 확인하지 못했습니다. 클립 스튜디오에서 확인해 주세요.", shot);
    }
    log("네이버 클립 임시저장 완료를 확인했습니다.", "success");
    return { status: "drafted", clipUrl: page.url() || uploadUrl, manualChecks };
  } finally {
    if (!keepOpen) staged.cleanup();
    if (!keepOpen) {
      await page.close().catch(() => {});
      if (ownsContext) await context.close().catch(() => {});
    }
  }
}

module.exports = { saveClipDraft, _private: { UPLOAD_ENTRY_TEXTS, DESCRIPTION_SELECTORS, DRAFT_BUTTON_TEXTS, DRAFT_DONE_PATTERN } };
