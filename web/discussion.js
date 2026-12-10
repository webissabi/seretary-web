const discussion = document.querySelector("#discussion");
const discussionStatus = document.querySelector("#discussion-status");
const discussionRefresh = document.querySelector("#discussion-refresh");
const discussionContent = document.querySelector("#discussion-content");
const discussionForm = document.querySelector("#discussion-form");
const discussionCancel = document.querySelector("#discussion-cancel");
const discussionList = document.querySelector("#discussion-list");
const discussionRecordName = "discussion-life";
const discussionLabels = { argument: "주요 논거", counterargument: "반론", question: "이어갈 질문" };
const discussionFields = ["topic", ...Object.keys(discussionLabels)];
let discussionSession;

function updateDiscussionControls() {
  const session = discussionSession;
  const disabled = !session?.notes || session.busy;
  discussionContent.hidden = !session?.notes;
  discussionRefresh.hidden = !session;
  discussionRefresh.disabled = !session || session.busy;
  discussionCancel.hidden = !session?.editing;
  for (const control of discussionContent.querySelectorAll('input, textarea, button:not([type="submit"])')) {
    control.disabled = disabled;
  }
  lockRegistration(discussionForm, disabled);
}

function setDiscussionVisible(visible) {
  discussion.hidden = !visible;
  if (visible && discussionSession && !discussionSession.notes) loadDiscussion();
}

function setDiscussionDatabase(database) {
  discussionSession = database ? { database, busy: false } : null;
  discussionForm.reset();
  discussionList.replaceChildren();
  discussionStatus.textContent = database ? "" : "iCloud에 로그인하면 토론 기록을 저장할 수 있습니다.";
  updateDiscussionControls();
  if (database && !discussion.hidden) loadDiscussion();
}

function readDiscussionNotes(record) {
  if (!record) return [];
  const notes = JSON.parse(record.fields.entry.value);
  if (!Array.isArray(notes) || notes.some((note) =>
    ["id", "date", ...discussionFields].some((field) => typeof note?.[field] !== "string"))) {
    throw new Error("Invalid discussion notes");
  }
  return notes;
}

function showDiscussionError(operation, error) {
  const code = error?.ckErrorCode;
  if (["EXISTS", "CONFLICT"].includes(code)) {
    discussionStatus.textContent = "다른 기기에서 토론 기록을 변경했습니다. 새로고침 후 다시 시도해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    discussionStatus.textContent = "토론 기록 " + operation + "에 실패했습니다" + detail + ".";
  }
}

function readDiscussionForm() {
  return Object.fromEntries(discussionFields.map((field) => [field, discussionForm.elements.namedItem(field).value.trim()]));
}

function startDiscussionEdit(note) {
  discussionSession.editing = note;
  for (const field of discussionFields) {
    discussionForm.elements.namedItem(field).value = note?.[field] ?? "";
  }
  updateDiscussionControls();
  if (note) discussionForm.elements.namedItem("topic").focus();
}

function hasDiscussionDraft() {
  return Object.entries(readDiscussionForm()).some(([field, value]) =>
    value !== (discussionSession?.editing?.[field] ?? ""));
}

function renderDiscussion(notes) {
  discussionList.replaceChildren();
  for (const note of [...notes].reverse()) {
    const row = document.createElement("li");
    const heading = document.createElement("div");
    heading.className = "today-heading";
    const title = document.createElement("h3");
    title.textContent = note.topic;
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "secondary-button";
    edit.textContent = "편집";
    edit.setAttribute("aria-label", note.topic + " 편집");
    edit.addEventListener("click", () => {
      if (hasDiscussionDraft() && !confirm("작성 중인 내용을 지우고 다른 기록을 편집할까요?")) return;
      startDiscussionEdit(note);
      discussionStatus.textContent = "";
    });
    heading.append(title, edit);
    const date = document.createElement("time");
    date.dateTime = date.textContent = note.date;
    date.className = "budget-expense-meta";
    const content = document.createElement("dl");
    for (const [field, label] of Object.entries(discussionLabels)) {
      if (!note[field]) continue;
      const name = document.createElement("dt");
      name.textContent = label;
      const value = document.createElement("dd");
      value.textContent = note[field];
      content.append(name, value);
    }
    row.append(heading, date, content);
    discussionList.append(row);
  }
}

async function loadDiscussion() {
  const session = discussionSession;
  if (!session || session.busy) return;
  session.busy = true;
  updateDiscussionControls();
  discussionStatus.textContent = "iCloud에서 토론 기록을 불러오는 중입니다.";
  try {
    const record = await fetchCloudRecord(session.database, discussionRecordName);
    if (session !== discussionSession) return;
    const notes = readDiscussionNotes(record);
    Object.assign(session, { record, notes });
    startDiscussionEdit(null);
    renderDiscussion(notes);
    discussionStatus.textContent = notes.length ? "토론 기록을 불러왔습니다." : "아직 저장한 토론 기록이 없습니다.";
  } catch (error) {
    if (session === discussionSession) showDiscussionError("불러오기", error);
  } finally {
    if (session === discussionSession) {
      session.busy = false;
      updateDiscussionControls();
    }
  }
}

discussionCancel.addEventListener("click", () => startDiscussionEdit(null));
discussionRefresh.addEventListener("click", () => {
  if (!hasDiscussionDraft() || confirm("저장하지 않은 내용을 지우고 새로고침할까요?")) loadDiscussion();
});

discussionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = discussionSession;
  if (!session?.notes || session.busy) return;
  const previous = session.editing;
  const note = {
    id: previous?.id ?? crypto.randomUUID(),
    date: previous?.date ?? taskDateKey(),
    ...readDiscussionForm(),
  };
  const notes = previous ? session.notes.map((item) => item.id === note.id ? note : item) : [...session.notes, note];
  session.busy = true;
  updateDiscussionControls();
  discussionStatus.textContent = "iCloud에 토론 기록을 저장하는 중입니다.";
  try {
    const record = await saveCloudRecord(session.database, {
      recordType: "DiscussionNotes",
      recordName: discussionRecordName,
      fields: { entry: { value: JSON.stringify(notes), type: "STRING" } },
    }, session.record);
    if (session !== discussionSession) return;
    Object.assign(session, { record, notes });
    startDiscussionEdit(null);
    renderDiscussion(notes);
    discussionStatus.textContent = "토론 기록을 저장했습니다.";
  } catch (error) {
    if (session === discussionSession) showDiscussionError("저장", error);
  } finally {
    if (session === discussionSession) {
      session.busy = false;
      updateDiscussionControls();
    }
  }
});
