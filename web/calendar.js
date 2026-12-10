const googleCalendarClientId = "363926310930-u2ohdlvj7c6f2avp0e5mpavh2uq9soas.apps.googleusercontent.com";
const googleCalendarScope = "https://www.googleapis.com/auth/calendar.events.owned.readonly";
const calendarButton = document.querySelector("#calendar-connect");
const calendarStatus = document.querySelector("#calendar-status");
const calendarAgenda = document.querySelector("#calendar-agenda");
const calendarLists = [document.querySelector("#calendar-today"), document.querySelector("#calendar-tomorrow")];
const calendarClock = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
let calendarAccess;
let calendarTokenClient;
let calendarDateLoaded;

function calendarDays() {
  const now = new Date();
  return [0, 1, 2].map((offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
}

async function fetchCalendarEvents(token, days) {
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.search = new URLSearchParams({
    timeMin: days[0].toISOString(),
    timeMax: days[2].toISOString(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    singleEvents: "true",
    orderBy: "startTime",
    fields: "nextPageToken,items(summary,status,start,end)",
  });
  const events = [];
  let pageToken;
  do {
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
    });
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      const reasons = [...(error?.details ?? []), ...(error?.errors ?? [])].map((entry) => entry.reason);
      throw Object.assign(new Error("Google Calendar request failed"), { status: response.status, reasons });
    }
    const page = await response.json();
    events.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return events;
}

function renderCalendarDay(list, events, start, end) {
  list.replaceChildren();
  for (const event of events) {
    if (event.status === "cancelled") continue;
    const allDay = Boolean(event.start?.date);
    const eventStart = new Date(allDay ? event.start.date + "T00:00:00" : event.start?.dateTime);
    const eventEnd = new Date(allDay ? event.end?.date + "T00:00:00" : event.end?.dateTime);
    if (!(eventStart < end && eventEnd > start)) continue;

    const row = document.createElement("li");
    const time = document.createElement("span");
    const title = document.createElement("span");
    time.textContent = allDay ? "종일" : eventStart < start ? "계속" : calendarClock.format(eventStart);
    title.textContent = event.summary || "제목 없음";
    row.append(time, title);
    list.append(row);
  }
  if (!list.childElementCount) {
    const empty = document.createElement("li");
    empty.className = "calendar-empty";
    empty.textContent = "예정된 일정 없음";
    list.append(empty);
  }
}

async function loadCalendar() {
  const days = calendarDays();
  calendarButton.disabled = true;
  calendarStatus.textContent = "Google 캘린더를 불러오는 중입니다.";
  try {
    const events = await fetchCalendarEvents(calendarAccess.token, days);
    calendarLists.forEach((list, index) => renderCalendarDay(list, events, days[index], days[index + 1]));
    calendarDateLoaded = days[0].getTime();
    calendarAgenda.hidden = false;
    calendarStatus.textContent = "";
  } catch (error) {
    calendarAgenda.hidden = true;
    const reasons = error.reasons ?? [];
    if (error.status === 401) {
      calendarAccess = null;
      calendarStatus.textContent = "Google 연결이 만료됐습니다. 다시 연결해 주세요.";
    } else if (reasons.includes("SERVICE_DISABLED") || reasons.includes("accessNotConfigured")) {
      calendarStatus.textContent = "이 OAuth 프로젝트에서 Google Calendar API가 꺼져 있습니다. 활성화 후 일정을 새로고침해 주세요.";
    } else if (reasons.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT") || reasons.includes("insufficientPermissions")) {
      calendarAccess = null;
      calendarStatus.textContent = "Google 캘린더 읽기 권한이 필요합니다. 다시 연결해 권한을 허용해 주세요.";
    } else if (error.status === 403) {
      const reason = reasons.find((value) => typeof value === "string" && /^[a-zA-Z_]{1,60}$/.test(value));
      calendarStatus.textContent = "Google 캘린더 조회가 거부됐습니다 (403" + (reason ? " · " + reason : "") + ").";
    } else {
      calendarStatus.textContent = "Google 일정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
    }
  } finally {
    calendarButton.textContent = calendarAccess ? "일정 새로고침" : "Google 캘린더 연결";
    calendarButton.disabled = false;
  }
}

function calendarAuthError() {
  calendarStatus.textContent = "Google 캘린더 연결을 완료하지 못했습니다. 다시 시도해 주세요.";
  calendarButton.disabled = false;
}

function initGoogleCalendar() {
  if (!googleCalendarClientId) {
    calendarStatus.textContent = "Google 캘린더 연결 설정이 필요합니다.";
    return;
  }

  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.onload = () => {
    try {
      const oauth = google.accounts.oauth2;
      calendarTokenClient = oauth.initTokenClient({
        client_id: googleCalendarClientId,
        scope: googleCalendarScope,
        include_granted_scopes: false,
        callback: (response) => {
          if (!response.access_token || !oauth.hasGrantedAllScopes(response, googleCalendarScope)) {
            calendarAuthError();
            return;
          }
          calendarAccess = {
            token: response.access_token,
            expiresAt: Date.now() + Number(response.expires_in) * 1000,
          };
          loadCalendar();
        },
        error_callback: calendarAuthError,
      });
      calendarStatus.textContent = "Google 기본 캘린더의 오늘·내일 일정을 읽어옵니다.";
      calendarButton.disabled = false;
    } catch {
      calendarStatus.textContent = "Google 연결을 시작할 수 없습니다.";
    }
  };
  script.onerror = () => {
    calendarStatus.textContent = "Google 연결을 시작할 수 없습니다. 페이지를 새로고침해 주세요.";
  };
  document.head.append(script);
}

calendarButton.addEventListener("click", () => {
  if (calendarAccess?.expiresAt > Date.now()) {
    loadCalendar();
    return;
  }
  calendarAccess = null;
  calendarAgenda.hidden = true;
  calendarButton.disabled = true;
  calendarStatus.textContent = "Google 연결을 확인하는 중입니다.";
  try {
    calendarTokenClient.requestAccessToken({ prompt: "select_account" });
  } catch {
    calendarAuthError();
  }
});

window.addEventListener("focus", () => {
  if (calendarAgenda.hidden || calendarDateLoaded === calendarDays()[0].getTime()) return;
  calendarAgenda.hidden = true;
  calendarStatus.textContent = "날짜가 바뀌었습니다. 일정을 새로고침해 주세요.";
});

initGoogleCalendar();
