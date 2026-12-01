// Draft Naver Clips without opening the app window (e.g. from Windows Task Scheduler).
//   npm run clip:draft            -> clips due today/tomorrow
//   npm run clip:draft -- B05 B06 -> specific clips by code or file name
const path = require("node:path");
const { readSettings } = require("../src/lib/settings");
const { runClipDrafts, readClipState } = require("../src/lib/clipRunner");

const runtimeRoot = path.resolve(process.env.BLOGAUTO_RUNTIME_ROOT || path.join(__dirname, "..", "runtime"));
const settings = readSettings(runtimeRoot);
const wanted = process.argv.slice(2);
const fileNames = wanted.length
  ? readClipState(runtimeRoot, settings).queue
    .filter((item) => wanted.some((key) => item.fileName === key || item.code === key))
    .map((item) => item.fileName)
  : null;

runClipDrafts({
  runtimeRoot,
  settings,
  fileNames,
  trigger: wanted.length ? "manual" : "schedule",
  log: (message, level = "info") => console.log(`[${level}] ${message}`)
}).then((result) => {
  console.log(`임시저장 ${result.drafted.length}개, 실패 ${result.failed.length}개. 최종 등록은 클립 스튜디오에서 직접 눌러 주세요.`);
  process.exit(result.failed.length ? 1 : 0);
}).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
