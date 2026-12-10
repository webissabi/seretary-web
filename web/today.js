const today = document.querySelector("#today");
const todayDate = document.querySelector("#today-date");
const todayForm = document.querySelector("#today-form");
const taskTitle = document.querySelector("#task-title");
const addTaskButton = todayForm.querySelector("button");
const todayList = document.querySelector("#today-list");
const todayRefresh = document.querySelector("#today-refresh");
const todayStatus = document.querySelector("#today-status");
const tomorrowPreview = document.querySelector("#tomorrow-preview");
const tomorrowList = document.querySelector("#tomorrow-list");
const tomorrowEmpty = document.querySelector("#tomorrow-empty");
const todayRoutines = document.querySelector("#today-routines");
const routineOptions = todayRoutines.querySelectorAll("input");
const routineStatus = document.querySelector("#routine-status");
const routineStates = ["pending", "done", "skipped"];
const taskZoneName = "DailyTaskLists";
const taskZone = { zoneID: { zoneName: taskZoneName } };
let todaySession;

function taskDateKey(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return [date.getFullYear(), month, day].join("-");
}

function setTodayVisible(visible) {
  const wasHidden = today.hidden;
  today.hidden = !visible;
  todayDate.dateTime = taskDateKey();
  todayDate.textContent = new Intl.DateTimeFormat("ko-KR", {
    month: "long", day: "numeric", weekday: "long",
  }).format(new Date());
  if (visible && (wasHidden || todaySession?.days?.current.date !== todayDate.dateTime)) loadToday();
}

function setTodayDatabase(database) {
  todaySession = database ? { database, busy: false, zoneReady: false } : null;
  taskTitle.value = "";
  routineStatus.textContent = "";
  renderToday();
  if (todaySession && !today.hidden) {
    loadToday();
  } else {
    todayStatus.textContent = "iCloud에 로그인하면 오늘 할 일을 저장할 수 있습니다.";
  }
}

function renderToday() {
  const session = todaySession;
  todayForm.hidden = !session?.days;
  todayRefresh.hidden = !session;
  todayRefresh.disabled = session?.busy ?? false;
  addTaskButton.disabled = !session?.days || session.busy;
  todayList.replaceChildren();
  tomorrowList.replaceChildren();
  tomorrowPreview.hidden = !session?.days;
  todayRoutines.hidden = !session;
  for (const option of routineOptions) {
    option.disabled = !session?.routine || session.busy;
    option.checked = option.value === (session?.routine?.statuses[option.name] ?? "pending");
  }

  for (const item of session?.days?.current.items ?? []) {
    const row = document.createElement("li");
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    const title = document.createElement("span");
    checkbox.type = "checkbox";
    checkbox.checked = item.done;
    checkbox.disabled = session.busy;
    checkbox.addEventListener("change", () => {
      const items = session.days.current.items.map((task) =>
        task.id === item.id ? { ...task, done: checkbox.checked } : task);
      saveTaskDays(session, { current: items }, "iCloud에 저장했습니다.");
    });
    title.textContent = item.title;
    label.append(checkbox, title);
    const titleBlock = document.createElement("div");
    titleBlock.className = "task-title-block";
    titleBlock.append(label);
    if (item.origin?.projectId === "seretary" && typeof item.origin.taskId === "string") {
      const origin = document.createElement("a");
      origin.className = "task-origin";
      origin.href = "?mode=business#project-task-" + encodeURIComponent(item.origin.taskId);
      origin.textContent = "Seretary 프로젝트 원본";
      titleBlock.append(origin);
    }
    row.append(titleBlock);
    if (!item.done) {
      const move = document.createElement("button");
      move.type = "button";
      move.className = "secondary-button";
      move.textContent = "내일로 옮기기";
      move.setAttribute("aria-label", item.title + " 내일로 옮기기");
      move.disabled = session.busy;
      move.addEventListener("click", () => moveToTomorrow(session, item.id));
      row.append(move);
    }
    todayList.append(row);
  }

  const tomorrowItems = session?.days?.tomorrow.items ?? [];
  tomorrowEmpty.hidden = tomorrowItems.length > 0;
  for (const item of tomorrowItems) {
    const row = document.createElement("li");
    row.textContent = item.title;
    tomorrowList.append(row);
  }
}

async function ensureTaskZone(database) {
  const response = await database.fetchAllRecordZones();
  if (response.hasErrors) throw response.errors[0];
  if (response.zones.some((zone) => zone.zoneID.zoneName === taskZoneName)) return;
  try {
    const created = await database.saveRecordZones(taskZoneName);
    if (created.hasErrors) throw created.errors[0];
  } catch (error) {
    if (error?.ckErrorCode !== "EXISTS") throw error;
  }
}

async function loadTaskDay(database, date) {
  const name = "daily-tasks-" + date;
  const record = await fetchCloudRecord(database, name, taskZone);
  // Lists saved before transfers used the default zone. Their first edit copies them into the task zone.
  const source = record ?? await fetchCloudRecord(database, name);
  const items = source ? JSON.parse(source.fields.items.value) : [];
  if (!Array.isArray(items) || items.some((item) =>
    typeof item?.id !== "string" || typeof item?.title !== "string" || typeof item?.done !== "boolean")) {
    throw new Error("Invalid daily tasks");
  }
  return { date, items, record };
}

function taskDayChange(day, items) {
  return {
    record: {
      recordName: "daily-tasks-" + day.date,
      recordType: "DailyTasks",
      fields: { items: { value: JSON.stringify(items), type: "STRING" } },
    },
    existing: day.record,
  };
}

async function addProjectTaskToToday(database, task) {
  await ensureTaskZone(database);
  const date = taskDateKey();
  const nextDate = taskDateKey(1);
  const id = "seretary-" + task.id + "-" + date;
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = await loadTaskDay(database, date);
    const tomorrow = await loadTaskDay(database, nextDate);
    if ([...current.items, ...tomorrow.items].some((item) => item.id === id)) return false;
    const item = { id, title: task.title, done: false, origin: { projectId: "seretary", taskId: task.id } };
    try {
      await saveCloudRecords(database, [taskDayChange(current, [...current.items, item])], taskZone);
      return true;
    } catch (error) {
      if (attempt || !["CONFLICT", "EXISTS"].includes(error?.ckErrorCode)) throw error;
    }
  }
}

async function loadRoutineDay(database, date) {
  const record = await fetchCloudRecord(database, "daily-routines-" + date, taskZone);
  const statuses = record ? JSON.parse(record.fields.items.value) : { morning: "pending", evening: "pending" };
  if (!routineStates.includes(statuses?.morning) || !routineStates.includes(statuses?.evening)) {
    throw new Error("Invalid routine statuses");
  }
  return { date, statuses, record };
}

async function loadToday() {
  const session = todaySession;
  if (!session || session.busy) return;
  const date = taskDateKey();
  const tomorrowDate = taskDateKey(1);
  session.busy = true;
  if (session.days?.current.date !== date) session.days = null;
  if (session.routine?.date !== date) session.routine = null;
  renderToday();
  todayStatus.textContent = "iCloud에서 오늘 할 일을 불러오는 중입니다.";
  routineStatus.textContent = "iCloud에서 루틴을 불러오는 중입니다.";

  try {
    if (!session.zoneReady) {
      await ensureTaskZone(session.database);
      session.zoneReady = true;
    }
    if (session !== todaySession) return;
    const [tasks, routine] = await Promise.allSettled([
      Promise.all([loadTaskDay(session.database, date), loadTaskDay(session.database, tomorrowDate)]),
      loadRoutineDay(session.database, date),
    ]);
    if (session !== todaySession) return;
    if (tasks.status === "fulfilled") {
      const [current, tomorrow] = tasks.value;
      session.days = { current, tomorrow };
      todayStatus.textContent = current.items.length ? "iCloud에서 불러왔습니다." : "오늘 할 일이 비어 있습니다.";
    } else {
      showTodayError("불러오기", tasks.reason);
    }
    if (routine.status === "fulfilled") {
      session.routine = routine.value;
      routineStatus.textContent = "";
    } else {
      showTodayError("불러오기", routine.reason, routineStatus, "오늘 루틴");
    }
  } catch (error) {
    if (session === todaySession) {
      showTodayError("불러오기", error);
      showTodayError("불러오기", error, routineStatus, "오늘 루틴");
    }
  } finally {
    session.busy = false;
    if (session === todaySession) renderToday();
  }
}

function moveToTomorrow(session, id) {
  const current = session.days.current.items;
  const item = current.find((task) => task.id === id);
  if (!item || item.done) return;
  const tomorrow = session.days.tomorrow.items;
  saveTaskDays(session, {
    current: current.filter((task) => task.id !== id),
    tomorrow: tomorrow.some((task) => task.id === id) ? tomorrow : [...tomorrow, item],
  }, "할 일을 내일로 옮겼습니다.");
}

async function saveTaskDays(session, updatedLists, successMessage) {
  if (session !== todaySession || !session?.days || session.busy) return false;
  if (session.days.current.date !== taskDateKey()) {
    setTodayVisible(true);
    return false;
  }
  session.busy = true;
  renderToday();
  todayStatus.textContent = "iCloud에 오늘 할 일을 저장하는 중입니다.";

  try {
    const changes = Object.entries(updatedLists);
    const records = await saveCloudRecords(session.database,
      changes.map(([key, items]) => taskDayChange(session.days[key], items)),
      { ...taskZone, atomic: true });
    if (session !== todaySession) return false;
    changes.forEach(([key, items], index) => {
      Object.assign(session.days[key], { items, record: records[index] });
    });
    todayStatus.textContent = successMessage;
    return true;
  } catch (error) {
    if (session === todaySession) showTodayError("저장", error);
    return false;
  } finally {
    session.busy = false;
    if (session === todaySession) renderToday();
  }
}

function showTodayError(operation, error, status = todayStatus, label = "오늘 할 일") {
  const code = error?.ckErrorCode;
  if (["CONFLICT", "EXISTS", "ATOMIC_ERROR"].includes(code)) {
    status.textContent = "다른 기기에서 변경했습니다. 새로고침 후 다시 시도해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    status.textContent = label + " " + operation + "에 실패했습니다" + detail + ".";
  }
}

async function saveRoutineStatus(event) {
  const session = todaySession;
  const routine = session?.routine;
  if (!routine || session.busy) return;
  if (routine.date !== taskDateKey()) {
    setTodayVisible(true);
    return;
  }
  const { name, value } = event.currentTarget;
  const statuses = { ...routine.statuses, [name]: value };
  session.busy = true;
  renderToday();
  routineStatus.textContent = "iCloud에 루틴을 저장하는 중입니다.";
  try {
    const [record] = await saveCloudRecords(session.database, [{
      record: {
        recordName: "daily-routines-" + routine.date,
        recordType: "DailyTasks",
        fields: { items: { value: JSON.stringify(statuses), type: "STRING" } },
      },
      existing: routine.record,
    }], taskZone);
    if (session !== todaySession) return;
    Object.assign(routine, { statuses, record });
    routineStatus.textContent = "루틴 상태를 저장했습니다.";
  } catch (error) {
    if (session === todaySession) showTodayError("저장", error, routineStatus, "오늘 루틴");
  } finally {
    session.busy = false;
    if (session === todaySession) renderToday();
  }
}

for (const option of routineOptions) option.addEventListener("change", saveRoutineStatus);
todayRefresh.addEventListener("click", loadToday);
window.addEventListener("focus", () => {
  if (!today.hidden) setTodayVisible(true);
});

todayForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = todaySession;
  if (!session?.days || session.busy) return;
  const title = taskTitle.value.trim();
  if (!title) {
    todayStatus.textContent = "할 일을 입력해 주세요.";
    taskTitle.focus();
    return;
  }
  const item = { id: crypto.randomUUID(), title, done: false };
  const items = [...session.days.current.items, item];
  if (await saveTaskDays(session, { current: items }, "iCloud에 저장했습니다.") && taskTitle.value.trim() === title) {
    taskTitle.value = "";
    if (!today.hidden) taskTitle.focus();
  }
});
