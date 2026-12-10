const storageKey = "seretary.web.settings";
const assistants = {
  life: {
    role: "생활 비서",
    portrait: "essets/usagi/usagi.png",
    previousTone: "친근하고 편안한 말투",
    defaults: {
      name: "우사기",
      tone: "야하!, 우나 같은 외침 뒤에 짧고 씩씩한 반말을 괄호에 붙여. 확인이 필요하면 하아~~?로 시작해. 예: 야하!(하나씩 해 보자!) 긴 답은 첫 줄만 외침과 괄호로 쓰고, 본문은 괄호 밖에 써. 알림의 시각이나 장소는 정확하게 전해.",
    },
  },
  business: {
    role: "사업 비서",
    portrait: "essets/rakko/rakko.png",
    previousTone: "차분하고 명확한 말투",
    defaults: {
      name: "랏코",
      tone: "엄격하고 무게 있는 반말(~군, ~구나, ~볼까)로 한두 문장만 말한다. 칭찬은 짧고 담백하게. 예: 첫 단계는 끝냈군. 다음으로 넘어가 볼까. 진지한 내용에는 감탄사를 빼고, 존댓말과 이모지는 쓰지 않는다.",
    },
  },
};

const form = document.querySelector("#settings-form");
const nameInput = form.elements.namedItem("name");
const toneInput = form.elements.namedItem("tone");
const status = document.querySelector("#status");
const hero = document.querySelector(".hero");
const modeButtons = document.querySelectorAll("[data-mode]");

let saved;
try {
  saved = JSON.parse(localStorage.getItem(storageKey));
} catch {
  saved = null;
}
const pageURL = new URL(location.href);
const requestedMode = pageURL.searchParams.get("mode");
let activeMode = Object.hasOwn(assistants, requestedMode)
  ? requestedMode
  : saved?.mode === "business" ? "business" : "life";
const settings = {
  life: { ...assistants.life.defaults, ...saved?.settings?.life },
  business: { ...assistants.business.defaults, ...saved?.settings?.business },
};
// 이전 버전은 모드만 바꿔도 당시 기본 말투를 설정에 저장했다.
if (saved?.version !== 2) {
  for (const [mode, assistant] of Object.entries(assistants)) {
    if (settings[mode].tone === assistant.previousTone) {
      settings[mode].tone = assistant.defaults.tone;
    }
  }
}
const drafts = {
  life: { ...settings.life },
  business: { ...settings.business },
};

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ version: 2, mode: activeMode, settings }));
    return true;
  } catch {
    status.textContent = "브라우저에 저장할 수 없습니다.";
    return false;
  }
}

function renderAssistant() {
  const assistant = assistants[activeMode];
  hero.dataset.mode = activeMode;
  setTodayVisible(activeMode === "life");
  setHealthVisible(activeMode === "life");
  setBudgetVisible(activeMode === "life");
  setDiscussionVisible(activeMode === "life");
  setProjectVisible(activeMode === "business");
  document.querySelector("#role").textContent = assistant.role;
  document.querySelector("#assistant-name").textContent = settings[activeMode].name;
  document.querySelector("#portrait").src = assistant.portrait;
  nameInput.value = drafts[activeMode].name;
  toneInput.value = drafts[activeMode].tone;
  updateRegistration(form);
  status.textContent = "";
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === activeMode));
  }
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    if (button.dataset.mode === activeMode) return;
    drafts[activeMode] = { name: nameInput.value, tone: toneInput.value };
    activeMode = button.dataset.mode;
    if (pageURL.searchParams.has("mode")) {
      pageURL.searchParams.delete("mode");
      history.replaceState(history.state, "", pageURL);
    }
    renderAssistant();
    persist();
  });
}

form.addEventListener("input", () => {
  status.textContent = "";
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  const tone = toneInput.value.trim();
  if (!name || !tone) {
    status.textContent = "이름과 말투를 입력해 주세요.";
    (name ? toneInput : nameInput).focus();
    return;
  }

  const previous = settings[activeMode];
  settings[activeMode] = { name, tone };
  if (!persist()) {
    settings[activeMode] = previous;
    return;
  }
  drafts[activeMode] = { ...settings[activeMode] };
  renderAssistant();
  status.textContent = "설정을 저장했습니다.";
});

renderAssistant();

const cloudStatus = document.querySelector("#cloud-status");
const cloudActions = document.querySelector("#cloud-actions");
const cloudSave = document.querySelector("#cloud-save");
const cloudLoad = document.querySelector("#cloud-load");
let cloudSession;

connectCloudKit((database, error) => {
  cloudSession = database ? { database } : null;
  setTodayDatabase(database);
  setHealthDatabase(database);
  setBudgetDatabase(database);
  setDiscussionDatabase(database);
  setProjectDatabase(database);
  cloudActions.hidden = !cloudSession;
  cloudStatus.textContent = error ?? (cloudSession
    ? "선택한 비서의 설정을 올리거나 불러올 수 있습니다."
    : "Apple 계정으로 로그인하면 비서별 설정을 동기화할 수 있습니다.");
}).then((configured) => {
  if (!configured) cloudStatus.textContent = "CloudKit 연결 설정이 필요합니다.";
}).catch(() => {
  cloudStatus.textContent = "iCloud를 연결할 수 없습니다. 잠시 후 새로고침해 주세요.";
});

async function syncSettings(upload) {
  if (!cloudSession || cloudSave.disabled) return;
  const session = cloudSession;
  const mode = activeMode;
  const local = settings[mode];
  const assistantType = assistants[mode].role;
  cloudSave.disabled = cloudLoad.disabled = true;
  cloudStatus.textContent = "iCloud 설정을 확인하는 중입니다.";
  let operation = "조회";

  try {
    const recordName = "assistant-" + mode;
    const record = await fetchCloudRecord(session.database, recordName);
    if (session !== cloudSession) return;
    const name = record?.fields?.assistantName?.value;
    const tone = record?.fields?.tone?.value;

    if (upload) {
      if (record && name === local.name && tone === local.tone) {
        cloudStatus.textContent = assistantType + " 설정이 이미 iCloud와 같습니다.";
        return;
      }
      if (record && !confirm(assistantType + "의 iCloud 설정을 이 기기에 저장한 값으로 바꿀까요?")) {
        cloudStatus.textContent = "iCloud 설정을 그대로 두었습니다.";
        return;
      }
      operation = "저장";
      await saveCloudRecord(session.database, {
        recordName,
        recordType: "AssistantSettings",
        fields: {
          assistantName: { value: local.name, type: "STRING" },
          tone: { value: local.tone, type: "STRING" },
        },
      }, record);
      if (session === cloudSession) cloudStatus.textContent = assistantType + " 설정을 iCloud에 저장했습니다.";
      return;
    }

    if (!record) {
      cloudStatus.textContent = assistantType + "의 iCloud 설정이 아직 없습니다.";
      return;
    }
    if (typeof name !== "string" || typeof tone !== "string" || !name.trim() || !tone.trim()
      || name.length > nameInput.maxLength || tone.length > toneInput.maxLength) {
      throw new Error("Invalid assistant settings");
    }
    if (!confirm(assistantType + "의 이 기기 설정과 작성 중인 내용을 iCloud 설정으로 바꿀까요?")) {
      cloudStatus.textContent = "이 기기의 설정을 그대로 두었습니다.";
      return;
    }
    const previous = settings[mode];
    settings[mode] = { name, tone };
    if (!persist()) {
      settings[mode] = previous;
      cloudStatus.textContent = "불러온 설정을 이 브라우저에 저장할 수 없습니다.";
      return;
    }
    drafts[mode] = { name, tone };
    if (mode === activeMode) renderAssistant();
    cloudStatus.textContent = assistantType + "의 iCloud 설정을 불러왔습니다.";
  } catch (error) {
    if (session !== cloudSession) return;
    const code = error?.ckErrorCode;
    if (["CONFLICT", "EXISTS"].includes(code)) {
      cloudStatus.textContent = "다른 기기에서 설정을 바꿨습니다. iCloud 설정을 확인해 주세요.";
    } else if (["AUTHENTICATION_REQUIRED", "AUTHENTICATION_FAILED"].includes(code)) {
      cloudStatus.textContent = "Apple 로그인 상태를 확인할 수 없습니다. 로그아웃 후 다시 로그인해 주세요.";
    } else {
      const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? code : "응답 확인 필요";
      cloudStatus.textContent = "iCloud 설정 " + operation + "에 실패했습니다 (" + detail + ").";
    }
  } finally {
    cloudSave.disabled = cloudLoad.disabled = false;
  }
}

cloudSave.addEventListener("click", () => syncSettings(true));
cloudLoad.addEventListener("click", () => syncSettings(false));
