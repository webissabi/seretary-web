const health = document.querySelector("#health");
const healthDate = document.querySelector("#health-date");
const healthRefresh = document.querySelector("#health-refresh");
const healthForm = document.querySelector("#health-form");
const healthStatus = document.querySelector("#health-status");
const healthCycle = healthForm.elements.namedItem("cycle");
const cycleValues = ["unrecorded", "start", "ongoing", "end", "none"];
const supplementTimes = { morning: "아침", lunch: "점심", evening: "저녁" };
const supplementPlanName = "health-supplement-plan";
const supplementPlan = document.querySelector("#supplement-plan");
const supplementList = document.querySelector("#supplement-list");
const supplementForm = document.querySelector("#supplement-form");
const supplementName = supplementForm.elements.namedItem("name");
const supplementTimeInputs = [...supplementForm.elements.namedItem("times")];
const supplementChecklist = document.querySelector("#supplement-checklist");
const supplementEmpty = document.querySelector("#supplement-empty");
const supplementPlanStatus = document.querySelector("#supplement-plan-status");
const emptyHealthEntry = { cycle: "unrecorded", supplementDoses: [] };
let healthSession;

setRegistrationRule(supplementForm, () => supplementTimeInputs.some((input) => input.checked));
setRegistrationRule(healthForm, () => {
  const session = healthSession;
  return Boolean(session?.loaded && (healthCycle.value !== "unrecorded" || session.doses.length
    || session.entry.cycle !== "unrecorded" || session.entry.supplementDoses.length));
});

function renderSupplements() {
  const session = healthSession;
  const plan = session?.plan ?? [];
  const doses = session?.doses ?? [];
  supplementList.replaceChildren();
  supplementChecklist.replaceChildren();

  for (const item of plan) {
    const row = document.createElement("li");
    const title = document.createElement("span");
    title.textContent = item.name + " · " + item.times.map((time) => supplementTimes[time]).join("·");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary-button";
    remove.textContent = "목록에서 빼기";
    remove.setAttribute("aria-label", item.name + " 목록에서 빼기");
    remove.addEventListener("click", () => saveSupplementPlan(plan.filter(({ id }) => id !== item.id)));
    row.append(title, remove);
    supplementList.append(row);
  }

  supplementEmpty.hidden = plan.length > 0 || doses.length > 0;
  if (!supplementEmpty.hidden) return;
  for (const [time, timeLabel] of Object.entries(supplementTimes)) {
    const items = new Map(plan.filter((item) => item.times.includes(time)).map((item) => [item.id, item]));
    for (const dose of doses.filter((dose) => dose.time === time)) {
      if (!items.has(dose.id)) items.set(dose.id, dose);
    }
    if (!items.size) continue;

    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = timeLabel;
    group.append(legend);
    for (const { id, name } of items.values()) {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = doses.some((dose) => dose.id === id && dose.time === time);
      checkbox.addEventListener("change", () => {
        if (session !== healthSession || !session.loaded || session.saving) return;
        session.doses = session.doses.filter((dose) => dose.id !== id || dose.time !== time);
        if (checkbox.checked) session.doses.push({ id, name, time });
        healthStatus.textContent = "변경 내용을 저장하려면 건강 기록 저장을 눌러 주세요.";
      });
      label.append(checkbox, document.createTextNode(name));
      group.append(label);
    }
    supplementChecklist.append(group);
  }
}

function updateHealthControls() {
  const session = healthSession;
  healthDate.disabled = !session || session.saving;
  healthRefresh.hidden = !session;
  healthRefresh.disabled = !session || session.loading || session.saving;
  healthForm.hidden = !session?.loaded;
  supplementPlan.hidden = !session?.loaded;
  const disabled = !session?.loaded || session.saving;
  healthCycle.disabled = disabled;
  for (const control of health.querySelectorAll('#supplement-plan input, #supplement-plan button:not([type="submit"]), #supplement-checklist input')) {
    control.disabled = disabled;
  }
  lockRegistration(healthForm, disabled);
  lockRegistration(supplementForm, disabled);
}

function setHealthVisible(visible) {
  health.hidden = !visible;
  healthDate.max = taskDateKey();
  if (!healthDate.value) healthDate.value = healthDate.max;
  if (visible && healthSession && !healthSession.loaded && !healthSession.loading) loadHealth();
}

function setHealthDatabase(database) {
  healthSession = database ? { database, loading: false, loaded: false, saving: false } : null;
  healthCycle.value = emptyHealthEntry.cycle;
  supplementForm.reset();
  supplementPlan.open = false;
  supplementPlanStatus.textContent = "";
  healthStatus.textContent = database ? "" : "iCloud에 로그인하면 건강 기록을 저장할 수 있습니다.";
  renderSupplements();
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
  if (!cycleValues.includes(entry.cycle) || !Array.isArray(entry.supplementDoses)
    || entry.supplementDoses.some((dose) => !isSupplement(dose) || !Object.hasOwn(supplementTimes, dose.time))) {
    throw new Error("Invalid health entry");
  }
  return entry;
}

function isSupplement(item) {
  return typeof item?.id === "string" && typeof item?.name === "string";
}

function readSupplementPlan(record) {
  if (!record) return [];
  const plan = JSON.parse(record.fields.entry.value);
  if (!Array.isArray(plan) || plan.some((item) => !isSupplement(item)
    || !Array.isArray(item.times) || item.times.some((time) => !Object.hasOwn(supplementTimes, time)))) {
    throw new Error("Invalid supplement plan");
  }
  return plan;
}

function showHealthError(operation, error, status = healthStatus, label = "건강 기록") {
  const code = error?.ckErrorCode;
  if (["CONFLICT", "EXISTS"].includes(code)) {
    status.textContent = "다른 기기에서 변경했습니다. 기록을 새로고침한 뒤 다시 시도해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    status.textContent = label + " " + operation + "에 실패했습니다" + detail + ".";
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
    const [record, planRecord] = await Promise.all([
      fetchCloudRecord(session.database, "health-" + date),
      fetchCloudRecord(session.database, supplementPlanName),
    ]);
    if (session !== healthSession || session.request !== request) return;
    const entry = readHealthEntry(record);
    const plan = readSupplementPlan(planRecord);
    Object.assign(session, { date, record, entry, planRecord, plan, doses: entry.supplementDoses, loaded: true });
    healthCycle.value = entry.cycle;
    supplementPlanStatus.textContent = "";
    renderSupplements();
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

async function saveSupplementPlan(plan) {
  const session = healthSession;
  if (!session?.loaded || session.saving) return false;
  session.saving = true;
  updateHealthControls();
  supplementPlanStatus.textContent = "영양제 목록을 저장하는 중입니다.";
  try {
    const planRecord = await saveCloudRecord(session.database, {
      recordType: "HealthRecord",
      recordName: supplementPlanName,
      fields: { entry: { value: JSON.stringify(plan), type: "STRING" } },
    }, session.planRecord);
    if (session !== healthSession) return false;
    Object.assign(session, { plan, planRecord });
    renderSupplements();
    supplementPlanStatus.textContent = "영양제 목록을 저장했습니다.";
    return true;
  } catch (error) {
    if (session === healthSession) showHealthError("저장", error, supplementPlanStatus, "영양제 목록");
    return false;
  } finally {
    if (session === healthSession) {
      session.saving = false;
      updateHealthControls();
    }
  }
}

function reloadHealth() {
  const session = healthSession;
  const dirty = session?.loaded && (healthCycle.value !== session.entry.cycle
    || session.doses.length !== session.entry.supplementDoses.length
    || session.doses.some((dose) => !session.entry.supplementDoses.some(({ id, time }) => dose.id === id && dose.time === time)));
  if (dirty) {
    if (!confirm("저장하지 않은 편집 내용을 지우고 기록을 불러올까요?")) {
      healthDate.value = session.date;
      return;
    }
  }
  loadHealth();
}

healthDate.addEventListener("change", reloadHealth);
healthRefresh.addEventListener("click", reloadHealth);
supplementForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = healthSession;
  if (!session?.loaded || session.saving) return;
  const name = supplementName.value.trim();
  const times = supplementTimeInputs.filter((input) => input.checked).map((input) => input.value);
  if (!name || !times.length) {
    supplementPlanStatus.textContent = "영양제 이름을 입력하고 복용 시간대를 하나 이상 선택해 주세요.";
    return;
  }
  const existing = session.plan.find((item) => item.name.toLowerCase() === name.toLowerCase());
  const item = { id: existing?.id ?? crypto.randomUUID(), name, times };
  const plan = existing ? session.plan.map((saved) => saved.id === item.id ? item : saved) : [...session.plan, item];
  if (await saveSupplementPlan(plan)) supplementForm.reset();
});

healthForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = healthSession;
  if (!session?.loaded || session.saving) return;
  const cycle = healthCycle.value;
  if (!canRegister(healthForm)) {
    healthStatus.textContent = "생리 주기 또는 영양제 복용을 기록해 주세요.";
    return;
  }
  const entry = { ...session.entry, cycle, supplementDoses: session.doses };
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
