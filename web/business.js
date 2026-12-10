const project = document.querySelector("#project");
const projectStatus = document.querySelector("#project-status");
const projectContent = document.querySelector("#project-content");
const projectRefresh = document.querySelector("#project-refresh");
const projectCurrent = document.querySelector("#project-current");
const projectForm = document.querySelector("#project-form");
const projectStage = document.querySelector("#project-stage");
const projectReasonRow = document.querySelector("#project-reason-row");
const projectStageReason = document.querySelector("#project-stage-reason");
const projectNextAction = document.querySelector("#project-next-action");
const projectOutput = document.querySelector("#project-output");
const projectDecisionForm = document.querySelector("#project-decision-form");
const projectDecision = document.querySelector("#project-decision");
const projectDecisionReason = document.querySelector("#project-decision-reason");
const projectDecisions = document.querySelector("#project-decisions");
const projectTaskForm = document.querySelector("#project-task-form");
const projectTask = document.querySelector("#project-task");
const projectTasks = document.querySelector("#project-tasks");
const projectForms = [projectForm, projectDecisionForm, projectTaskForm];
const projectRecordName = "business-seretary";
const projectStages = {
  problem: ["문제 정의", "대상 사용자, 해결할 문제, 성공 기준"],
  validation: ["검증", "가설, 인터뷰나 실험 결과, 진행 여부와 근거"],
  planning: ["기획", "MVP 범위, 우선순위, 작업별 완료 조건"],
  build: ["구현·테스트", "작업 상태, 핵심 흐름 테스트 결과, 남은 이슈"],
  launch: ["출시", "출시 체크리스트, 피드백 수집 계획"],
  iteration: ["측정·개선", "성공 기준과 실제 결과 비교, 회고, 다음 실험"],
};
const initialProject = {
  stage: "build",
  nextAction: "생활 흐름을 일주일 동안 사용하며 개선할 부분을 기록한다.",
  outputs: {},
  decisions: [],
  tasks: [],
};
let projectSession;

for (const [id, [label]] of Object.entries(projectStages)) projectStage.add(new Option(label, id));

function updateProjectControls() {
  const session = projectSession;
  projectContent.hidden = !session?.data;
  projectRefresh.hidden = !session;
  projectRefresh.disabled = !session || session.busy;
  const disabled = !session?.data || session.busy;
  for (const control of projectContent.querySelectorAll('input, textarea, select, button:not([type="submit"])')) {
    control.disabled = disabled;
  }
  for (const form of projectForms) lockRegistration(form, disabled);
}

function setProjectVisible(visible) {
  project.hidden = !visible;
  if (visible && projectSession && !projectSession.data) loadProject();
}

function setProjectDatabase(database) {
  projectSession = database ? { database, busy: false } : null;
  projectForm.reset();
  projectDecisionForm.reset();
  projectTaskForm.reset();
  projectDecisions.replaceChildren();
  projectTasks.replaceChildren();
  projectCurrent.textContent = "";
  projectStatus.textContent = database ? "" : "iCloud에 로그인하면 프로젝트를 기록할 수 있습니다.";
  updateProjectControls();
  if (database && !project.hidden) loadProject();
}

function readProject(record) {
  const data = JSON.parse(record.fields.entry.value);
  if (!data || !Object.hasOwn(projectStages, data.stage) || typeof data.nextAction !== "string"
    || !data.outputs || typeof data.outputs !== "object" || !Array.isArray(data.decisions) || !Array.isArray(data.tasks)
    || data.decisions.some((item) => typeof item?.title !== "string" || typeof item?.reason !== "string" || typeof item?.date !== "string")
    || data.tasks.some((item) => typeof item?.id !== "string" || typeof item?.title !== "string" || typeof item?.done !== "boolean")) {
    throw new Error("Invalid business project");
  }
  return data;
}

function writeProject(database, data, existing) {
  return saveCloudRecord(database, {
    recordName: projectRecordName,
    recordType: "BusinessProject",
    fields: { entry: { value: JSON.stringify(data), type: "STRING" } },
  }, existing);
}

function showProjectError(operation, error) {
  const code = error?.ckErrorCode;
  if (["EXISTS", "CONFLICT"].includes(code)) {
    projectStatus.textContent = "다른 기기에서 기록을 변경했습니다. 새로고침 후 다시 시도해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    projectStatus.textContent = operation + "에 실패했습니다" + detail + ".";
  }
}

async function loadProject() {
  const session = projectSession;
  if (!session || session.busy) return;
  session.busy = true;
  updateProjectControls();
  projectStatus.textContent = "iCloud에서 프로젝트를 불러오는 중입니다.";
  try {
    let record = await fetchCloudRecord(session.database, projectRecordName);
    if (session !== projectSession) return;
    if (!record) {
      try {
        record = await writeProject(session.database, initialProject, null);
      } catch (error) {
        if (error?.ckErrorCode !== "EXISTS") throw error;
        record = await fetchCloudRecord(session.database, projectRecordName);
        if (!record) throw error;
      }
    }
    if (session !== projectSession) return;
    Object.assign(session, { record, data: readProject(record) });
    showProjectForm(session);
    renderProject(session);
    projectStatus.textContent = "프로젝트를 불러왔습니다.";
    const taskAnchor = location.hash.slice(1);
    if (taskAnchor.startsWith("project-task-")) {
      projectContent.hidden = false;
      document.getElementById(taskAnchor)?.scrollIntoView({ block: "nearest" });
    }
  } catch (error) {
    if (session === projectSession) showProjectError("프로젝트 불러오기", error);
  } finally {
    if (session === projectSession) {
      session.busy = false;
      updateProjectControls();
    }
  }
}

function showProjectStage(session) {
  projectOutput.value = session.outputs[projectStage.value] ?? "";
  projectOutput.placeholder = projectStages[projectStage.value][1];
  projectReasonRow.hidden = projectStage.value === session.data.stage;
  projectStageReason.required = !projectReasonRow.hidden;
  updateRegistration(projectForm);
}

function showProjectForm(session) {
  projectStage.value = session.data.stage;
  projectNextAction.value = session.data.nextAction;
  projectStageReason.value = "";
  session.editStage = session.data.stage;
  session.outputs = { ...session.data.outputs };
  showProjectStage(session);
}

function renderProject(session) {
  const { data } = session;
  projectCurrent.textContent = "현재 단계 · " + projectStages[data.stage][0];
  projectDecisions.replaceChildren();
  for (const decision of [...data.decisions].reverse()) {
    const row = document.createElement("li");
    const title = document.createElement("strong");
    const reason = document.createElement("p");
    const date = document.createElement("time");
    title.textContent = decision.title;
    reason.textContent = decision.reason;
    date.dateTime = date.textContent = decision.date;
    date.className = "budget-expense-meta";
    row.append(title, reason, date);
    projectDecisions.append(row);
  }

  projectTasks.replaceChildren();
  for (const task of data.tasks) {
    const row = document.createElement("li");
    row.id = "project-task-" + task.id;
    const label = document.createElement("label");
    const checked = document.createElement("input");
    checked.type = "checkbox";
    checked.checked = task.done;
    checked.addEventListener("change", () => {
      const tasks = session.data.tasks.map((saved) => saved.id === task.id ? { ...saved, done: checked.checked } : saved);
      saveProject(session, { ...session.data, tasks }, "사업 작업 상태를 저장했습니다.");
    });
    const title = document.createElement("span");
    title.textContent = task.title;
    label.append(checked, title);
    row.append(label);
    if (!task.done) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "secondary-button";
      add.textContent = "오늘 할 일에 추가";
      add.setAttribute("aria-label", task.title + " 오늘 할 일에 추가");
      add.addEventListener("click", () => copyProjectTask(session, task));
      row.append(add);
    }
    projectTasks.append(row);
  }
}

async function saveProject(session, data, message) {
  if (session !== projectSession || session.busy) return false;
  session.busy = true;
  updateProjectControls();
  projectStatus.textContent = "iCloud에 프로젝트를 저장하는 중입니다.";
  try {
    const record = await writeProject(session.database, data, session.record);
    if (session !== projectSession) return false;
    Object.assign(session, { record, data });
    renderProject(session);
    projectStatus.textContent = message;
    return true;
  } catch (error) {
    if (session === projectSession) {
      renderProject(session);
      showProjectError("프로젝트 저장", error);
    }
    return false;
  } finally {
    if (session === projectSession) {
      session.busy = false;
      updateProjectControls();
    }
  }
}

async function copyProjectTask(session, task) {
  if (session !== projectSession || session.busy) return;
  session.busy = true;
  updateProjectControls();
  projectStatus.textContent = "프라이빗의 오늘 할 일을 확인하는 중입니다.";
  try {
    const added = await addProjectTaskToToday(session.database, task);
    if (session === projectSession) {
      projectStatus.textContent = added ? "프라이빗의 오늘 할 일에 추가했습니다." : "오늘 이미 추가한 작업입니다.";
    }
  } catch (error) {
    if (session === projectSession) showProjectError("오늘 할 일 추가", error);
  } finally {
    if (session === projectSession) {
      session.busy = false;
      updateProjectControls();
    }
  }
}

projectStage.addEventListener("change", () => {
  const session = projectSession;
  if (!session?.data) return;
  session.outputs[session.editStage] = projectOutput.value;
  session.editStage = projectStage.value;
  showProjectStage(session);
});

projectRefresh.addEventListener("click", () => {
  const session = projectSession;
  if (session?.data && (projectStage.value !== session.data.stage
    || projectNextAction.value.trim() !== session.data.nextAction
    || projectOutput.value !== (session.data.outputs[projectStage.value] ?? "")
    || Object.entries(session.outputs).some(([id, text]) => text !== (session.data.outputs[id] ?? "")))
    && !confirm("저장하지 않은 프로젝트 편집 내용을 지우고 새로고침할까요?")) return;
  loadProject();
});

projectForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = projectSession;
  if (!session?.data) return;
  const stage = projectStage.value;
  const nextAction = projectNextAction.value.trim();
  const reason = projectStageReason.value.trim();
  const changed = stage !== session.data.stage;
  if (!nextAction || (changed && !reason)) {
    projectStatus.textContent = "다음 행동과 단계 변경 근거를 입력해 주세요.";
    return;
  }
  const data = { ...session.data, stage, nextAction, outputs: { ...session.outputs, [stage]: projectOutput.value.trim() } };
  if (changed) {
    const title = projectStages[session.data.stage][0] + " → " + projectStages[stage][0];
    data.decisions = [...data.decisions, { title, reason: reason + "\n다음 행동 · " + nextAction, date: taskDateKey() }];
  }
  if (await saveProject(session, data, "프로젝트를 저장했습니다.")) showProjectForm(session);
});

projectDecisionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = projectSession;
  if (!session?.data) return;
  const title = projectDecision.value.trim();
  const reason = projectDecisionReason.value.trim();
  if (!title || !reason) {
    projectStatus.textContent = "결정과 근거를 입력해 주세요.";
    return;
  }
  const decisions = [...session.data.decisions, { title, reason, date: taskDateKey() }];
  if (await saveProject(session, { ...session.data, decisions }, "결정을 저장했습니다.")) projectDecisionForm.reset();
});

projectTaskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = projectSession;
  if (!session?.data) return;
  const title = projectTask.value.trim();
  if (!title) {
    projectStatus.textContent = "사업 작업 제목을 입력해 주세요.";
    return;
  }
  const task = { id: crypto.randomUUID(), title, done: false };
  if (await saveProject(session, { ...session.data, tasks: [...session.data.tasks, task] }, "사업 작업을 추가했습니다.")) {
    projectTaskForm.reset();
  }
});
