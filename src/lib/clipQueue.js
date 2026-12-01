// Naver Clip draft queue: local (Google Drive for Desktop synced) folder -> drafts each night for the next day.
const fs = require("node:fs");
const path = require("node:path");
const { VOICE } = require("./blogProfile");

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm"]);
const CLIP_STATUSES = new Set(["pending", "captioned", "drafting", "drafted", "published", "failed", "skipped"]);
const DEFAULT_CLIP_SCHEDULE_TIME = "22:00";
const DEFAULT_CLIP_UPLOAD_URL = "https://clipcreators.naver.com/web/dashboard";
const DEFAULT_CLIP_START_DATE = "2026-12-02";
const DEFAULT_CLIP_DAILY_COUNT = 2;
const DEFAULT_CLIP_PUBLISH_TIMES = "12:00,21:00";
const DEFAULT_CLIP_LOCATION = "프리다이빙 달고미";
const DEFAULT_CLIP_CATEGORY = "여행";
const DEFAULT_CLIP_SUB_CATEGORY = "해외여행";
const WATER_CATEGORY = "아웃도어, 운동";
const WATER_SUB_CATEGORY = "수상운동, 레저";
const WATER_KEYWORDS = /다이빙|다이버|프리다이|스쿠버|스노클|수영|수중|서핑|서프|카약|패들|SUP|래프팅|워터|물놀이|해녀|잠수|돌고래|거북|만타|freediv|scuba|snorkel|swim|surf/i;

function isWaterClip(text) {
  return WATER_KEYWORDS.test(String(text || ""));
}

// 다이빙·물 관련 영상은 아웃도어, 운동 > 수상운동, 레저 / 그 외는 기본(여행 > 해외여행).
function defaultCategoryFor(item, options = {}) {
  if (item.waterLeisure === true || isWaterClip(`${item.fileName} ${item.hint}`)) {
    return { category: WATER_CATEGORY, subCategory: WATER_SUB_CATEGORY };
  }
  return {
    category: options.category ?? DEFAULT_CLIP_CATEGORY,
    subCategory: options.subCategory ?? DEFAULT_CLIP_SUB_CATEGORY
  };
}
const MAX_HASHTAGS = 15;
const REQUIRED_HASHTAG = "#달고미";

function getClipLedgerPath(runtimeRoot) {
  return path.join(runtimeRoot, "clip-queue.json");
}

function readClipSeed() {
  try {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "clipSeed.json"), "utf8"));
    return seed.items && typeof seed.items === "object" ? seed.items : {};
  } catch {
    return {};
  }
}

// A brand-new runtime starts from the bundled seed (prepared descriptions); reset writes an empty ledger.
function readClipLedger(runtimeRoot) {
  if (!fs.existsSync(getClipLedgerPath(runtimeRoot))) {
    return { lastRunDate: "", items: readClipSeed() };
  }
  try {
    const raw = fs.readFileSync(getClipLedgerPath(runtimeRoot), "utf8").replace(/^﻿/, "");
    const parsed = JSON.parse(raw);
    return {
      lastRunDate: String(parsed.lastRunDate || ""),
      items: parsed.items && typeof parsed.items === "object" ? parsed.items : {}
    };
  } catch {
    return { lastRunDate: "", items: {} };
  }
}

function writeClipLedger(runtimeRoot, ledger) {
  fs.mkdirSync(runtimeRoot, { recursive: true });
  const normalized = {
    lastRunDate: String(ledger?.lastRunDate || ""),
    items: ledger?.items && typeof ledger.items === "object" ? ledger.items : {}
  };
  fs.writeFileSync(getClipLedgerPath(runtimeRoot), `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}

function updateClipItem(runtimeRoot, fileName, patch) {
  const ledger = readClipLedger(runtimeRoot);
  const key = String(fileName || "");
  if (!key) throw new Error("클립 파일 이름이 필요합니다.");
  const next = { ...(ledger.items[key] || {}), ...patch, updatedAt: new Date().toISOString() };
  if (next.status && !CLIP_STATUSES.has(next.status)) next.status = "pending";
  if (patch && Object.prototype.hasOwnProperty.call(patch, "hashtags")) {
    next.hashtags = normalizeHashtags(patch.hashtags);
  }
  ledger.items[key] = next;
  writeClipLedger(runtimeRoot, ledger);
  return next;
}

function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), "ko", { numeric: true, sensitivity: "base" });
}

function listClipVideos(folderPath) {
  const folder = String(folderPath || "").trim();
  if (!folder) return [];
  if (!fs.existsSync(folder)) {
    throw new Error(`클립 폴더를 찾을 수 없습니다: ${folder}`);
  }
  return fs.readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => {
      const filePath = path.join(folder, entry.name);
      let size = 0;
      try { size = fs.statSync(filePath).size; } catch { size = 0; }
      return { fileName: entry.name, filePath, size, ...describeClipFileName(entry.name) };
    })
    .sort((a, b) => naturalCompare(a.fileName, b.fileName));
}

// "B65_피니시크루즈_대체뭐야.mp4" -> { code: "B65", hint: "피니시크루즈 대체뭐야" }
function describeClipFileName(fileName) {
  const base = path.basename(String(fileName || ""), path.extname(String(fileName || "")));
  const parts = base.split(/[_\-]+/).map((part) => part.trim()).filter(Boolean);
  const code = parts.length > 1 && /^[A-Za-z]{0,3}\d{1,4}$/.test(parts[0]) ? parts.shift() : "";
  return { code, hint: parts.join(" ") || base };
}

function mergeClipQueue(videos, ledger) {
  return videos.map((video) => {
    const item = ledger.items[video.fileName] || {};
    return {
      ...video,
      status: CLIP_STATUSES.has(item.status) ? item.status : "pending",
      caption: String(item.caption || ""),
      hashtags: normalizeHashtags(item.hashtags || []),
      instruction: String(item.instruction || ""),
      captionSource: String(item.captionSource || ""),
      draftedAt: String(item.draftedAt || ""),
      clipUrl: String(item.clipUrl || ""),
      error: String(item.error || ""),
      publishTimeOverride: /^\d{2}:\d{2}$/.test(String(item.publishTime || "")) ? String(item.publishTime) : "",
      location: typeof item.location === "string" ? item.location : null,
      category: typeof item.category === "string" ? item.category : null,
      subCategory: typeof item.subCategory === "string" ? item.subCategory : null,
      sponsored: item.sponsored === true,
      waterLeisure: item.waterLeisure === true,
      publishedAt: String(item.publishedAt || ""),
      manualChecks: Array.isArray(item.manualChecks) ? item.manualChecks.map(String) : [],
      plannedDateOverride: /^\d{4}-\d{2}-\d{2}$/.test(String(item.plannedDate || "")) ? String(item.plannedDate) : "",
      updatedAt: String(item.updatedAt || "")
    };
  });
}

function addDays(dateKey, days) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  return localDateKey(new Date(year, month - 1, day + days));
}

function normalizeStartDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "").trim()) ? String(value).trim() : DEFAULT_CLIP_START_DATE;
}

function normalizeDailyCount(value) {
  const count = Math.round(Number(value));
  return Number.isFinite(count) && count >= 1 ? Math.min(count, 10) : DEFAULT_CLIP_DAILY_COUNT;
}

function normalizePublishTimes(value) {
  const times = String(value || DEFAULT_CLIP_PUBLISH_TIMES)
    .split(/[,\s]+/)
    .map((entry) => entry.trim())
    .filter((entry) => /^\d{1,2}:\d{2}$/.test(entry))
    .map(normalizeScheduleTime);
  return times.length ? times : DEFAULT_CLIP_PUBLISH_TIMES.split(",");
}

// Skipped clips leave the plan; the rest fill startDate onward, dailyCount per day, in file order.
// publishAt is Korea time (KST), the time zone Naver Clip reservations use.
function assignClipSchedule(queue, startDate, dailyCount, options = {}) {
  const start = normalizeStartDate(startDate);
  const perDay = normalizeDailyCount(dailyCount);
  const times = normalizePublishTimes(options.publishTimes);
  let slot = 0;
  return queue.map((item) => {
    const fallback = defaultCategoryFor(item, options);
    const withDefaults = {
      ...item,
      location: item.location ?? (options.location ?? DEFAULT_CLIP_LOCATION),
      category: item.category ?? fallback.category,
      subCategory: item.subCategory ?? fallback.subCategory
    };
    if (item.status === "skipped") return { ...withDefaults, plannedDate: "", publishTime: "", publishAt: "" };
    const plannedDate = item.plannedDateOverride || addDays(start, Math.floor(slot / perDay));
    const publishTime = item.publishTimeOverride || times[Math.min(slot % perDay, times.length - 1)];
    slot += 1;
    return { ...withDefaults, plannedDate, publishTime, publishAt: `${plannedDate}T${publishTime}` };
  });
}

// Drafts are prepared the night before their reservation day so 달고미 can register them in time.
function dueClips(scheduledQueue, todayKey, daysAhead = 1) {
  const horizon = addDays(todayKey, daysAhead);
  return scheduledQueue.filter((item) => item.plannedDate
    && item.plannedDate <= horizon
    && ["pending", "captioned", "failed"].includes(item.status));
}

// One editable description like the Clip editor: caption, blank line, hashtag line.
function splitClipDescription(text) {
  const paragraphs = String(text || "").replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
  const last = paragraphs[paragraphs.length - 1] || "";
  const tokens = last.trim().split(/\s+/).filter(Boolean);
  if (tokens.length && tokens.every((token) => token.startsWith("#"))) {
    return { caption: paragraphs.slice(0, -1).join("\n\n").trim(), hashtags: normalizeHashtags(tokens) };
  }
  return { caption: String(text || "").trim(), hashtags: null };
}

function nextPendingClip(queue) {
  return queue.find((item) => ["pending", "captioned", "failed"].includes(item.status)) || null;
}

function normalizeScheduleTime(value) {
  const match = String(value || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return DEFAULT_CLIP_SCHEDULE_TIME;
  const hour = Math.min(23, Number(match[1]));
  const minute = Math.min(59, Number(match[2]));
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function localDateKey(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

// Fires once per local day, at or after the scheduled time (catches up if the PC woke late).
function shouldRunClipNow(now, scheduleTime, lastRunDate) {
  const [hour, minute] = normalizeScheduleTime(scheduleTime).split(":").map(Number);
  const scheduled = new Date(now);
  scheduled.setHours(hour, minute, 0, 0);
  return now >= scheduled && String(lastRunDate || "") !== localDateKey(now);
}

function normalizeHashtags(value) {
  const raw = Array.isArray(value) ? value : String(value || "").split(/[\s,]+/);
  const seen = new Set();
  const tags = [];
  for (const entry of raw) {
    const word = String(entry || "").replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
    if (!word) continue;
    const tag = `#${word}`;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  if (!seen.has(REQUIRED_HASHTAG)) tags.unshift(REQUIRED_HASHTAG);
  return tags.slice(0, MAX_HASHTAGS);
}

function buildClipCaptionPrompt({ hint, code, instruction = "", globalInstruction = "" }) {
  return [
    "[DALGOMI NAVER CLIP DESCRIPTION]",
    "네이버 클립(세로 숏폼) 영상의 설명과 해시태그를 꼼꼼하게 작성한다. 영상은 달고미가 직접 촬영·편집한 해외여행/수중 숏폼이다.",
    `영상 파일 제목(유일한 사실 근거): ${hint}${code ? ` (관리코드 ${code})` : ""}`,
    "설명(caption) 구성, 총 6~10줄, 줄당 45자 이내, 공백 포함 250~600자:",
    "1) 3초 훅 1줄: 궁금증·공감·현실 드립 중 하나, 끝 이모지 1개.",
    "2) 상황 2~3줄: 어디서 무엇을 하는 장면인지, 파일 제목에 있는 장소·활동 이름을 자연스럽게 넣는다.",
    "3) 📌 포인트 2~3줄: 이런 분께 좋아요 / 알아두면 좋은 점 / 분위기. 사실을 지어내지 않고 일반적 준비 팁·느낌 위주.",
    "4) 마무리 1~2줄: 저장·댓글·팔로우 중 하나를 질문형으로 부드럽게 유도한다.",
    "- 파일 제목에 없는 가격·시간·업체명·순위·수치는 만들지 않는다. 다이빙·물 활동이면 안전을 보장하는 표현을 쓰지 않는다.",
    "- 해시태그(hashtags) 10~15개: #달고미 필수. 장소(한글+영문 1~2개), 활동, 여행 테마, 검색형 키워드(예: #발리여행 #Bali)를 섞는다. 다이빙·물 활동이면 #프리다이빙 #수중촬영 같은 레저 태그를 포함한다. 공백 없이.",
    "- caption 안에는 해시태그를 넣지 않는다(앱이 마지막 줄에 붙인다).",
    "- waterLeisure: 다이빙·스노클링·수영·서핑 등 물 활동 영상이면 true, 아니면 false.",
    "달고미 말투 참고:",
    VOICE,
    globalInstruction ? `전체 공통 지시: ${globalInstruction}` : "",
    instruction ? `이 영상 전용 지시(최우선): ${instruction}` : "",
    "출력은 JSON 한 개만: {\"caption\": \"...\", \"hashtags\": [\"#...\"], \"waterLeisure\": false}"
  ].filter(Boolean).join("\n");
}

function parseClipCaptionResult(text) {
  const source = String(text || "");
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("캡션 결과에서 JSON을 찾지 못했습니다.");
  const parsed = JSON.parse(source.slice(start, end + 1));
  const caption = String(parsed.caption || "").replace(/#[\p{L}\p{N}_]+/gu, "").trim();
  if (!caption) throw new Error("캡션 결과가 비어 있습니다.");
  return { caption, hashtags: normalizeHashtags(parsed.hashtags || []), waterLeisure: parsed.waterLeisure === true };
}

function fallbackClipCaption(hint) {
  const words = String(hint || "").split(/\s+/).filter(Boolean);
  const water = isWaterClip(hint);
  return {
    caption: [
      `${hint}, 이 장면 그냥 넘기기 아깝잖아요 🌊`,
      "",
      `달고미가 직접 담아온 ${words[0] || "여행"}의 순간이에요.`,
      "사진으로는 다 안 담기는 분위기, 영상으로 먼저 느껴보세요.",
      "",
      water ? "📌 물 활동은 컨디션과 현지 안내를 꼭 먼저 확인하세요." : "📌 일정 짜실 때 이 장면 하나 넣어두시면 좋아요.",
      "",
      "여기 가보신 분, 댓글로 후기 남겨주실래요? 💙"
    ].join("\n"),
    hashtags: normalizeHashtags(["달고미", ...words, water ? "프리다이빙" : "해외여행", water ? "수중촬영" : "여행숏폼", "발리여행", "Bali", "달고미여행"]),
    waterLeisure: water
  };
}

function composeClipDescription(caption, hashtags) {
  const tags = normalizeHashtags(hashtags);
  return [String(caption || "").trim(), tags.join(" ")].filter(Boolean).join("\n\n");
}

module.exports = {
  DEFAULT_CLIP_SCHEDULE_TIME,
  DEFAULT_CLIP_UPLOAD_URL,
  DEFAULT_CLIP_START_DATE,
  DEFAULT_CLIP_DAILY_COUNT,
  DEFAULT_CLIP_PUBLISH_TIMES,
  DEFAULT_CLIP_LOCATION,
  DEFAULT_CLIP_CATEGORY,
  DEFAULT_CLIP_SUB_CATEGORY,
  normalizePublishTimes,
  isWaterClip,
  defaultCategoryFor,
  splitClipDescription,
  addDays,
  getClipLedgerPath,
  readClipSeed,
  readClipLedger,
  writeClipLedger,
  updateClipItem,
  listClipVideos,
  describeClipFileName,
  mergeClipQueue,
  nextPendingClip,
  assignClipSchedule,
  dueClips,
  normalizeStartDate,
  normalizeDailyCount,
  normalizeScheduleTime,
  localDateKey,
  shouldRunClipNow,
  normalizeHashtags,
  buildClipCaptionPrompt,
  parseClipCaptionResult,
  fallbackClipCaption,
  composeClipDescription
};
