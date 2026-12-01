// Orchestrates nightly Naver Clip drafts. No Electron dependency so it also runs from scripts/.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { readAccountStore, getAccountProfileDir } = require("./accountStore");
const { resolveCodexCmdPath, normalizeCodexModel } = require("./settings");
const {
  DEFAULT_CLIP_UPLOAD_URL,
  readClipLedger,
  writeClipLedger,
  updateClipItem,
  listClipVideos,
  mergeClipQueue,
  assignClipSchedule,
  dueClips,
  localDateKey,
  buildClipCaptionPrompt,
  parseClipCaptionResult,
  fallbackClipCaption
} = require("./clipQueue");
const { saveClipDraft } = require("./clipPublisher");

function clipSettings(settings) {
  return {
    folderPath: String(settings.clipFolderPath || "").trim(),
    driveUrl: String(settings.clipDriveFolderUrl || "").trim(),
    uploadUrl: String(settings.clipUploadUrl || DEFAULT_CLIP_UPLOAD_URL).trim() || DEFAULT_CLIP_UPLOAD_URL,
    scheduleEnabled: settings.clipScheduleEnabled === true,
    scheduleTime: settings.clipScheduleTime,
    startDate: settings.clipStartDate,
    dailyCount: settings.clipDailyCount,
    accountId: String(settings.clipAccountId || ""),
    globalInstruction: String(settings.clipGlobalInstruction || ""),
    publishTimes: String(settings.clipPublishTimes || ""),
    defaultLocation: settings.clipDefaultLocation,
    defaultCategory: settings.clipDefaultCategory,
    defaultSubCategory: settings.clipDefaultSubCategory
  };
}

function readClipState(runtimeRoot, settings) {
  const config = clipSettings(settings);
  const ledger = readClipLedger(runtimeRoot);
  let videos = [];
  let folderError = "";
  try {
    videos = listClipVideos(config.folderPath);
  } catch (error) {
    folderError = error.message;
  }
  const queue = assignClipSchedule(mergeClipQueue(videos, ledger), config.startDate, config.dailyCount, {
    publishTimes: config.publishTimes,
    location: config.defaultLocation,
    category: config.defaultCategory,
    subCategory: config.defaultSubCategory
  }).map((item) => ({ ...item, fileUrl: pathToFileURL(item.filePath).toString() }));
  return { config, lastRunDate: ledger.lastRunDate, folderError, queue, today: localDateKey() };
}

function resolveClipAccount(runtimeRoot, settings) {
  const store = readAccountStore(runtimeRoot, settings);
  const wanted = String(settings.clipAccountId || store.selectedAccountId || "");
  const account = store.accounts.find((item) => item.id === wanted) || store.accounts[0];
  if (!account) throw new Error("클립을 올릴 Naver 계정이 없습니다. 계정 관리에서 먼저 계정을 추가해 주세요.");
  return account;
}

function runCodexOnce({ codexCmdPath, codexModel, prompt, workDir, timeoutMs = 4 * 60 * 1000 }) {
  fs.mkdirSync(workDir, { recursive: true });
  const outFile = path.join(workDir, "clip-caption-result.txt");
  try { fs.rmSync(outFile, { force: true }); } catch { /* ignore */ }
  const model = normalizeCodexModel(codexModel);
  const args = ["exec", "--skip-git-repo-check", ...(model ? ["--model", model] : []),
    "-c", "model_reasoning_effort=low", "--output-last-message", outFile, "-"];
  return new Promise((resolve, reject) => {
    const child = spawn(codexCmdPath, args, {
      cwd: workDir,
      windowsHide: true,
      shell: /\.(cmd|bat)$/i.test(codexCmdPath) || !/[\\/]/.test(codexCmdPath)
    });
    let stdout = "";
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", () => {});
    const timer = setTimeout(() => { child.kill(); reject(new Error("캡션 생성 시간이 초과되었습니다.")); }, timeoutMs);
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const fileText = fs.existsSync(outFile) ? fs.readFileSync(outFile, "utf8") : "";
      if (fileText.trim()) return resolve(fileText);
      if (code === 0 && stdout.trim()) return resolve(stdout);
      reject(new Error(`codex 실행 실패 (exit ${code})`));
    });
    child.stdin.end(prompt, "utf8");
  });
}

async function generateClipCaption({ runtimeRoot, settings, item, log = () => {} }) {
  const prompt = buildClipCaptionPrompt({
    hint: item.hint,
    code: item.code,
    instruction: item.instruction,
    globalInstruction: clipSettings(settings).globalInstruction
  });
  try {
    const text = await runCodexOnce({
      codexCmdPath: resolveCodexCmdPath(settings.codexCmdPath),
      codexModel: settings.codexModel,
      prompt,
      workDir: path.join(runtimeRoot, "clip-jobs", item.code || "clip")
    });
    const result = parseClipCaptionResult(text);
    log(`AI 캡션 생성 완료: ${item.fileName}`);
    return { ...result, captionSource: "ai" };
  } catch (error) {
    log(`AI 캡션 생성 실패, 기본 문구를 사용합니다: ${error.message}`, "warn");
    return { ...fallbackClipCaption(item.hint), captionSource: "fallback" };
  }
}

async function ensureCaption({ runtimeRoot, settings, item, log }) {
  if (item.caption) return item;
  const result = await generateClipCaption({ runtimeRoot, settings, item, log });
  updateClipItem(runtimeRoot, item.fileName, { ...result, status: "captioned", error: "" });
  return { ...item, ...result, status: "captioned" };
}

// fileNames: explicit list (manual run). Otherwise every clip due today or earlier.
async function runClipDrafts({ runtimeRoot, settings, fileNames = null, trigger = "manual", preparedContext = null, log = () => {}, onUpdate = () => {} }) {
  const state = readClipState(runtimeRoot, settings);
  if (state.folderError) throw new Error(state.folderError);
  if (!state.config.folderPath) throw new Error("클립 폴더(구글 드라이브 동기화 폴더)를 먼저 지정해 주세요.");
  const targets = fileNames
    ? state.queue.filter((item) => fileNames.includes(item.fileName))
    : dueClips(state.queue, state.today);
  if (trigger === "schedule") {
    const ledger = readClipLedger(runtimeRoot);
    writeClipLedger(runtimeRoot, { ...ledger, lastRunDate: state.today });
  }
  if (!targets.length) {
    log("오늘 임시저장할 클립이 없습니다.");
    return { drafted: [], failed: [] };
  }
  const account = resolveClipAccount(runtimeRoot, settings);
  const browserProfileDir = getAccountProfileDir(runtimeRoot, account);
  log(`클립 ${targets.length}개 임시저장을 시작합니다. 계정: ${account.label}`);
  const drafted = [];
  const failed = [];
  for (const target of targets) {
    try {
      const item = await ensureCaption({ runtimeRoot, settings, item: target, log });
      updateClipItem(runtimeRoot, item.fileName, { status: "drafting", error: "" });
      onUpdate();
      const result = await saveClipDraft({
        runtimeRoot,
        browserProfileDir,
        preparedContext,
        uploadUrl: state.config.uploadUrl,
        videoPath: item.filePath,
        caption: item.caption,
        hashtags: item.hashtags,
        publishAt: item.publishAt,
        location: item.location,
        category: item.category,
        subCategory: item.subCategory,
        sponsored: item.sponsored,
        log
      });
      updateClipItem(runtimeRoot, item.fileName, {
        status: "drafted",
        draftedAt: new Date().toISOString(),
        clipUrl: result.clipUrl,
        manualChecks: result.manualChecks || [],
        error: ""
      });
      drafted.push(item.fileName);
    } catch (error) {
      updateClipItem(runtimeRoot, target.fileName, {
        status: "failed",
        error: error.message,
        diagnosticsPath: error.diagnosticsPath || ""
      });
      failed.push(target.fileName);
      log(`클립 임시저장 실패 (${target.fileName}): ${error.message}`, "error");
      if (error.diagnosticsPath) break; // Browser left open for manual finish; don't stack more windows.
    }
    onUpdate();
  }
  return { drafted, failed };
}

module.exports = { clipSettings, readClipState, generateClipCaption, runClipDrafts, resolveClipAccount };
