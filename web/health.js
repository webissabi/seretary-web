const health = document.querySelector("#health");
const healthDate = document.querySelector("#health-date");
const healthRefresh = document.querySelector("#health-refresh");
const healthForm = document.querySelector("#health-form");
const healthStatus = document.querySelector("#health-status");
const healthFields = {
  cycle: healthForm.elements.namedItem("cycle"),
  supplementStatus: healthForm.elements.namedItem("supplementStatus"),
  supplements: healthForm.elements.namedItem("supplements"),
};
const healthSave = healthForm.querySelector("button");
const cycleValues = ["unrecorded", "start", "ongoing", "end", "none"];
const supplementValues = ["unrecorded", "taken", "notTaken"];
const emptyHealthEntry = { cycle: "unrecorded", supplementStatus: "unrecorded", supplements: "" };
let healthSession;

function showHealthEntry(entry) {
  for (const [name, field] of Object.entries(healthFields)) field.value = entry[name];
}

function updateHealthControls() {
  const session = healthSession;
  healthDate.disabled = !session || session.saving;
  healthRefresh.hidden = !session;
  healthRefresh.disabled = !session || session.loading || session.saving;
  healthForm.hidden = !session?.loaded;
  for (const field of Object.values(healthFields)) field.disabled = session?.saving ?? false;
  healthSave.disabled = !session?.loaded || session.saving;
}

function setHealthVisible(visible) {
  health.hidden = !visible;
  healthDate.max = taskDateKey();
  if (!healthDate.value) healthDate.value = healthDate.max;
  if (visible && healthSession && !healthSession.loaded && !healthSession.loading) loadHealth();
}

function setHealthDatabase(database) {
  healthSession = database ? { database, loading: false, loaded: false, saving: false } : null;
  showHealthEntry(emptyHealthEntry);
  healthStatus.textContent = database ? "" : "iCloud에 로그인하면 건강 기록을 저장할 수 있습니다.";
  updateHealthControls();
  if (database && !health.hidden) loadHealth();
}

function readHealthEntry(record) {
  if (!record) return emptyHealthEntry;
  const stored = JSON.parse(record.fields.entry.value);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
    throw new Error("Invalid health entry");
  }
  const entry = { ...emptyHealthEntry, ...stored };
  if (!cycleValues.includes(entry.cycle) || !supplementValues.includes(entry.supplementStatus)
    || typeof entry.supplements !== "string") {
    throw new Error("Invalid health entry");
  }
  return entry;
}

function showHealthError(operation, error) {
  const code = error?.ckErrorCode;
  if (["CONFLICT", "EXISTS"].includes(code)) {
    healthStatus.textContent = "다른 기기에서 기록을 변경했습니다. 내용을 확인한 후 기록을 새로고침해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    healthStatus.textContent = "건강 기록 " + operation + "에 실패했습니다" + detail + ".";
  }
}

async function loadHealth() {
  const session = healthSession;
  if (!session || session.saving) return;
  if (!healthDate.value || !healthDate.validity.valid) {
    session.request = null;
    session.loading = false;
    session.loaded = false;
    healthStatus.textContent = "오늘 또는 이전 날짜를 선택해 주세요.";
    updateHealthControls();
    return;
  }

  const date = healthDate.value;
  const request = {};
  session.request = request;
  session.loading = true;
  session.loaded = false;
  updateHealthControls();
  healthStatus.textContent = "iCloud에서 건강 기록을 불러오는 중입니다.";

  try {
    const record = await fetchCloudRecord(session.database, "health-" + date);
    if (session !== healthSession || session.request !== request) return;
    const entry = readHealthEntry(record);
    Object.assign(session, { date, record, entry, loaded: true });
    showHealthEntry(entry);
    healthStatus.textContent = record ? "건강 기록을 불러왔습니다." : "선택한 날짜에 저장된 기록이 없습니다.";
  } catch (error) {
    if (session === healthSession && session.request === request) showHealthError("불러오기", error);
  } finally {
    if (session === healthSession && session.request === request) {
      session.loading = false;
      updateHealthControls();
    }
  }
}

function readHealthForm() {
  return {
    cycle: healthFields.cycle.value,
    supplementStatus: healthFields.supplementStatus.value,
    supplements: healthFields.supplements.value.trim(),
  };
}

function reloadHealth() {
  const session = healthSession;
  if (session?.loaded && Object.entries(readHealthForm()).some(([key, value]) => value !== session.entry[key])) {
    if (!confirm("저장하지 않은 편집 내용을 지우고 기록을 불러올까요?")) {
      healthDate.value = session.date;
      return;
    }
  }
  loadHealth();
}

healthDate.addEventListener("change", reloadHealth);
healthRefresh.addEventListener("click", reloadHealth);
healthForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = healthSession;
  if (!session?.loaded || session.saving) return;
  const fields = readHealthForm();
  if (!session.record && Object.entries(fields).every(([key, value]) => value === emptyHealthEntry[key])) {
    healthStatus.textContent = "생리 주기 또는 영양제 복용을 기록해 주세요.";
    return;
  }
  const entry = { ...session.entry, ...fields };
  session.saving = true;
  updateHealthControls();
  healthStatus.textContent = "iCloud에 건강 기록을 저장하는 중입니다.";
  try {
    const record = await saveCloudRecord(session.database, {
      recordType: "HealthRecord",
      recordName: "health-" + session.date,
      fields: { entry: { value: JSON.stringify(entry), type: "STRING" } },
    }, session.record);
    if (session !== healthSession) return;
    Object.assign(session, { record, entry });
    showHealthEntry(entry);
    healthStatus.textContent = "건강 기록을 저장했습니다.";
  } catch (error) {
    if (session === healthSession) showHealthError("저장", error);
  } finally {
    if (session === healthSession) {
      session.saving = false;
      updateHealthControls();
    }
  }
});
