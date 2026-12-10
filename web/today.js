const today = document.querySelector("#today");
const todayDate = document.querySelector("#today-date");
const todayForm = document.querySelector("#today-form");
const taskTitle = document.querySelector("#task-title");
const addTaskButton = todayForm.querySelector("button");
const todayList = document.querySelector("#today-list");
const todayRefresh = document.querySelector("#today-refresh");
const todayStatus = document.querySelector("#today-status");
let todaySession;

function todayKey() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return [date.getFullYear(), month, day].join("-");
}

function setTodayVisible(visible) {
  today.hidden = !visible;
  todayDate.dateTime = todayKey();
  todayDate.textContent = new Intl.DateTimeFormat("ko-KR", {
    month: "long", day: "numeric", weekday: "long",
  }).format(new Date());
  if (visible && todaySession?.date !== todayDate.dateTime) loadToday();
}

function setTodayDatabase(database) {
  todaySession = database ? { database, busy: false, loaded: false, items: [] } : null;
  taskTitle.value = "";
  renderToday();
  if (todaySession && !today.hidden) {
    loadToday();
  } else {
    todayStatus.textContent = "iCloud에 로그인하면 오늘 할 일을 저장할 수 있습니다.";
  }
}

function renderToday() {
  const session = todaySession;
  todayForm.hidden = !session?.loaded;
  todayRefresh.hidden = !session;
  todayRefresh.disabled = session?.busy ?? false;
  addTaskButton.disabled = !session?.loaded || session.busy;
  todayList.replaceChildren();

  for (const item of session?.items ?? []) {
    const row = document.createElement("li");
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    const title = document.createElement("span");
    checkbox.type = "checkbox";
    checkbox.checked = item.done;
    checkbox.disabled = session.busy || !session.loaded;
    checkbox.addEventListener("change", () => {
      const items = session.items.map((task) => task.id === item.id ? { ...task, done: checkbox.checked } : task);
      saveToday(session, items);
    });
    title.textContent = item.title;
    label.append(checkbox, title);
    row.append(label);
    todayList.append(row);
  }
}

async function loadToday() {
  const session = todaySession;
  if (!session || session.busy) return;
  const date = todayKey();
  session.busy = true;
  if (session.date !== date) {
    session.loaded = false;
    session.items = [];
  }
  renderToday();
  todayStatus.textContent = "iCloud에서 오늘 할 일을 불러오는 중입니다.";

  try {
    const record = await fetchCloudRecord(session.database, "daily-tasks-" + date);
    if (session !== todaySession) return;
    const items = record ? JSON.parse(record.fields.items.value) : [];
    if (!Array.isArray(items) || items.some((item) =>
      typeof item?.id !== "string" || typeof item?.title !== "string" || typeof item?.done !== "boolean")) {
      throw new Error("Invalid daily tasks");
    }
    Object.assign(session, { record, items, date, loaded: true });
    todayStatus.textContent = items.length ? "iCloud에서 불러왔습니다." : "오늘 할 일이 비어 있습니다.";
  } catch (error) {
    if (session === todaySession) showTodayError("불러오기", error);
  } finally {
    session.busy = false;
    if (session === todaySession) renderToday();
  }
}

async function saveToday(session, items) {
  if (session !== todaySession || !session?.loaded || session.busy) return false;
  if (session.date !== todayKey()) {
    setTodayVisible(true);
    return false;
  }
  session.busy = true;
  renderToday();
  todayStatus.textContent = "iCloud에 오늘 할 일을 저장하는 중입니다.";

  try {
    const record = await saveCloudRecord(session.database, {
      recordName: "daily-tasks-" + session.date,
      recordType: "DailyTasks",
      fields: { items: { value: JSON.stringify(items), type: "STRING" } },
    }, session.record);
    if (session !== todaySession) return false;
    Object.assign(session, { record, items });
    todayStatus.textContent = "iCloud에 저장했습니다.";
    return true;
  } catch (error) {
    if (session === todaySession) showTodayError("저장", error);
    return false;
  } finally {
    session.busy = false;
    if (session === todaySession) renderToday();
  }
}

function showTodayError(operation, error) {
  const code = error?.ckErrorCode;
  if (["CONFLICT", "EXISTS"].includes(code)) {
    todayStatus.textContent = "다른 기기에서 목록을 변경했습니다. 새로고침 후 다시 시도해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    todayStatus.textContent = "오늘 할 일 " + operation + "에 실패했습니다" + detail + ".";
  }
}

todayRefresh.addEventListener("click", loadToday);
window.addEventListener("focus", () => {
  if (!today.hidden) setTodayVisible(true);
});

todayForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = todaySession;
  if (!session?.loaded || session.busy) return;
  const title = taskTitle.value.trim();
  if (!title) {
    todayStatus.textContent = "할 일을 입력해 주세요.";
    taskTitle.focus();
    return;
  }
  const item = { id: crypto.randomUUID(), title, done: false };
  if (await saveToday(session, [...session.items, item]) && taskTitle.value.trim() === title) {
    taskTitle.value = "";
    if (!today.hidden) taskTitle.focus();
  }
});
