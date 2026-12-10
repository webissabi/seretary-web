const budget = document.querySelector("#budget");
const budgetMonth = document.querySelector("#budget-month");
const budgetRefresh = document.querySelector("#budget-refresh");
const budgetStatus = document.querySelector("#budget-status");
const budgetContent = document.querySelector("#budget-content");
const budgetBreakdown = document.querySelector("#budget-breakdown");
const budgetLimitsForm = document.querySelector("#budget-limits");
const budgetTotalInput = document.querySelector("#budget-limit-total");
const expenseForm = document.querySelector("#expense-form");
const expenseDate = document.querySelector("#expense-date");
const expenseCategory = document.querySelector("#expense-category");
const expenseAmount = document.querySelector("#expense-amount");
const expenseNote = document.querySelector("#expense-note");
const expenseList = document.querySelector("#expense-list");
const expenseEmpty = document.querySelector("#expense-empty");
const budgetCategories = {
  food: "식비", transport: "교통", home: "생활", health: "건강", leisure: "여가", other: "기타",
};
const amountLimit = Number(expenseAmount.max);
const wonFormatter = new Intl.NumberFormat("ko-KR");
const budgetCategoryInputs = new Map();
let budgetSession;

for (const [id, name] of Object.entries(budgetCategories)) {
  expenseCategory.add(new Option(name, id));

  const field = document.createElement("div");
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.id = "budget-limit-" + id;
  input.type = "number";
  input.inputMode = "numeric";
  input.min = "0";
  input.max = String(amountLimit);
  input.step = "1";
  label.htmlFor = input.id;
  label.textContent = name + " 예산(원)";
  field.append(label, input);
  document.querySelector("#budget-category-limits").append(field);
  budgetCategoryInputs.set(id, input);
}

setRegistrationRule(budgetLimitsForm, () => {
  const limits = budgetSession?.data?.limits;
  return budgetTotalInput.value !== "" || [...budgetCategoryInputs.values()].some((input) => input.value !== "")
    || Boolean(limits && (limits.total !== null || Object.keys(limits.categories).length));
});

function money(value) {
  return value == null ? "미설정" : wonFormatter.format(value) + "원";
}

function validMoney(value, minimum) {
  return Number.isSafeInteger(value) && value >= minimum && value <= amountLimit;
}

function validExpenseDate(date, month) {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !date.startsWith(month + "-")) return false;
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function readBudgetRecord(record, month) {
  if (!record) return { limits: { total: null, categories: {} }, expenses: [] };
  const data = JSON.parse(record.fields.entry.value);
  const categories = data?.limits?.categories;
  if (!categories || typeof categories !== "object" || Array.isArray(categories)
    || (data.limits.total !== null && !validMoney(data.limits.total, 0))
    || Object.values(categories).some((limit) => !validMoney(limit, 0))
    || !Array.isArray(data.expenses)
    || data.expenses.some((expense) => !validExpenseDate(expense?.date, month)
      || !Object.hasOwn(budgetCategories, expense.category) || !validMoney(expense.amount, 1)
      || typeof expense.id !== "string" || typeof expense.note !== "string")) {
    throw new Error("Invalid monthly budget");
  }
  return data;
}

function updateBudgetControls() {
  const session = budgetSession;
  budgetMonth.disabled = !session || session.saving;
  budgetRefresh.hidden = !session;
  budgetRefresh.disabled = !session || session.saving || session.loading;
  budgetContent.hidden = !session?.data;
  const disabled = !session?.data || session.saving;
  for (const control of budgetContent.querySelectorAll('input, select, button:not([type="submit"])')) {
    control.disabled = disabled;
  }
  lockRegistration(budgetLimitsForm, disabled);
  lockRegistration(expenseForm, disabled);
}

function setBudgetVisible(visible) {
  budget.hidden = !visible;
  if (!budgetMonth.value) budgetMonth.value = taskDateKey().slice(0, 7);
  if (visible && budgetSession && !budgetSession.data && !budgetSession.loading) loadBudget();
}

function setBudgetDatabase(database) {
  budgetSession = database ? { database, loading: false, saving: false } : null;
  expenseForm.reset();
  budgetLimitsForm.reset();
  budgetBreakdown.replaceChildren();
  expenseList.replaceChildren();
  budgetStatus.textContent = database ? "" : "iCloud에 로그인하면 예산과 지출을 기록할 수 있습니다.";
  updateBudgetControls();
  if (database && !budget.hidden) loadBudget();
}

function showBudgetError(operation, error) {
  const code = error?.ckErrorCode;
  if (["CONFLICT", "EXISTS"].includes(code)) {
    budgetStatus.textContent = "다른 기기에서 이 달의 기록을 변경했습니다. 새로고침 후 다시 시도해 주세요.";
  } else {
    const detail = typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? " (" + code + ")" : "";
    budgetStatus.textContent = "예산·지출 " + operation + "에 실패했습니다" + detail + ".";
  }
}

function setBudgetLimits(limits) {
  budgetTotalInput.value = limits.total ?? "";
  for (const [category, input] of budgetCategoryInputs) input.value = limits.categories[category] ?? "";
}

async function loadBudget() {
  const session = budgetSession;
  if (!session || session.saving) return;
  const month = budgetMonth.value;
  session.request = {};
  const request = session.request;
  session.data = null;
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
    session.loading = false;
    budgetStatus.textContent = "기록할 월을 선택해 주세요.";
    updateBudgetControls();
    return;
  }

  session.loading = true;
  updateBudgetControls();
  budgetStatus.textContent = "iCloud에서 월별 기록을 불러오는 중입니다.";
  try {
    const record = await fetchCloudRecord(session.database, "budget-" + month);
    if (session !== budgetSession || session.request !== request) return;
    const data = readBudgetRecord(record, month);
    if (session.month !== month) expenseForm.reset();
    Object.assign(session, { month, record, data });
    const today = taskDateKey();
    expenseDate.min = month + "-01";
    expenseDate.max = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
    if (!validExpenseDate(expenseDate.value, month)) expenseDate.value = today.startsWith(month) ? today : expenseDate.min;
    setBudgetLimits(data.limits);
    renderBudget(session);
    budgetStatus.textContent = record ? "월별 기록을 불러왔습니다." : "이 달의 첫 예산이나 지출을 기록해 보세요.";
  } catch (error) {
    if (session === budgetSession && session.request === request) showBudgetError("불러오기", error);
  } finally {
    if (session === budgetSession && session.request === request) {
      session.loading = false;
      updateBudgetControls();
    }
  }
}

function renderMoney(element, value) {
  element.textContent = money(value);
  element.classList.toggle("budget-over", value != null && value < 0);
}

function renderBudget(session) {
  const { limits, expenses } = session.data;
  const spentByCategory = new Map(Object.keys(budgetCategories).map((id) => [id, 0]));
  let totalSpent = 0;
  for (const expense of expenses) {
    totalSpent += expense.amount;
    spentByCategory.set(expense.category, spentByCategory.get(expense.category) + expense.amount);
  }
  renderMoney(document.querySelector("#budget-total"), limits.total);
  renderMoney(document.querySelector("#budget-spent"), totalSpent);
  renderMoney(document.querySelector("#budget-remaining"), limits.total == null ? null : limits.total - totalSpent);
  budgetBreakdown.replaceChildren();
  for (const [id, label] of Object.entries(budgetCategories)) {
    const row = document.createElement("tr");
    const heading = document.createElement("th");
    heading.scope = "row";
    heading.textContent = label;
    row.append(heading);
    const limit = limits.categories[id];
    const spent = spentByCategory.get(id);
    for (const amount of [limit, spent, limit == null ? null : limit - spent]) {
      const cell = document.createElement("td");
      renderMoney(cell, amount);
      row.append(cell);
    }
    budgetBreakdown.append(row);
  }

  expenseEmpty.hidden = expenses.length > 0;
  expenseList.replaceChildren();
  for (const expense of [...expenses].reverse().sort((a, b) => b.date.localeCompare(a.date))) {
    const row = document.createElement("li");
    const description = document.createElement("div");
    const title = document.createElement("strong");
    const meta = document.createElement("span");
    const remove = document.createElement("button");
    const label = budgetCategories[expense.category];
    title.textContent = (expense.note || label) + " · " + money(expense.amount);
    meta.textContent = expense.date + (expense.note ? " · " + label : "");
    meta.className = "budget-expense-meta";
    remove.type = "button";
    remove.className = "secondary-button";
    remove.textContent = "삭제";
    remove.setAttribute("aria-label", title.textContent + " 지출 삭제");
    remove.addEventListener("click", () => {
      if (confirm(title.textContent + " 지출을 삭제할까요?")) {
        saveBudget(session, { ...session.data, expenses: session.data.expenses.filter(({ id }) => id !== expense.id) }, "지출을 삭제했습니다.");
      }
    });
    description.append(title, meta);
    row.append(description, remove);
    expenseList.append(row);
  }
}

async function saveBudget(session, data, message) {
  if (!session?.data || session !== budgetSession || session.saving || session.loading) return false;
  session.saving = true;
  updateBudgetControls();
  budgetStatus.textContent = "iCloud에 저장하는 중입니다.";
  try {
    const record = await saveCloudRecord(session.database, {
      recordType: "BudgetMonth",
      recordName: "budget-" + session.month,
      fields: { entry: { value: JSON.stringify(data), type: "STRING" } },
    }, session.record);
    if (session !== budgetSession) return false;
    Object.assign(session, { data, record });
    renderBudget(session);
    budgetStatus.textContent = message;
    return true;
  } catch (error) {
    if (session === budgetSession) showBudgetError("저장", error);
    return false;
  } finally {
    if (session === budgetSession) {
      session.saving = false;
      updateBudgetControls();
    }
  }
}

budgetMonth.addEventListener("change", loadBudget);
budgetRefresh.addEventListener("click", loadBudget);
budgetLimitsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const session = budgetSession;
  if (!session?.data) return;
  const total = budgetTotalInput.value === "" ? null : budgetTotalInput.valueAsNumber;
  const categories = Object.fromEntries([...budgetCategoryInputs]
    .filter(([, input]) => input.value !== "").map(([id, input]) => [id, input.valueAsNumber]));
  if ((total !== null && !validMoney(total, 0)) || Object.values(categories).some((value) => !validMoney(value, 0))) {
    budgetStatus.textContent = "예산을 원 단위의 0 이상 금액으로 입력해 주세요.";
    return;
  }
  saveBudget(session, { ...session.data, limits: { total, categories } }, "예산을 저장했습니다.");
});

expenseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const session = budgetSession;
  if (!session?.data) return;
  const date = expenseDate.value;
  const category = expenseCategory.value;
  const amount = expenseAmount.valueAsNumber;
  if (!validExpenseDate(date, session.month) || !Object.hasOwn(budgetCategories, category) || !validMoney(amount, 1)) {
    budgetStatus.textContent = "선택한 달의 날짜, 분류, 1원 이상 금액을 입력해 주세요.";
    return;
  }
  const expense = { id: crypto.randomUUID(), date, category, amount, note: expenseNote.value.trim() };
  if (await saveBudget(session, { ...session.data, expenses: [...session.data.expenses, expense] }, "지출을 추가했습니다.")) {
    expenseAmount.value = "";
    expenseNote.value = "";
    updateRegistration(expenseForm);
    if (!budget.hidden) expenseAmount.focus();
  }
});
