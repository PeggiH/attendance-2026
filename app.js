"use strict";

const FIRST_YEAR = 2000;
const DEFAULT_ROW_COUNT = 20;
const MAX_ROW_COUNT = 30;
// Keep the original shared settings key so existing titles and departments survive the update.
const SETTINGS_KEY = "attendance-2026-settings-v1";
const WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];

const STATUS_OPTIONS = [
  { key: "present", label: "出勤", mark: "✓" },
  { key: "rest", label: "休息", mark: "休" },
  { key: "leave", label: "请假", mark: "假" },
  { key: "late", label: "迟到", mark: "迟" },
  { key: "early", label: "早退", mark: "早" },
  { key: "absent", label: "缺勤", mark: "旷" },
  { key: "blank", label: "清空", mark: "空" },
];

const SUMMARY_OPTIONS = STATUS_OPTIONS.filter((item) =>
  ["present", "leave", "late", "early", "absent"].includes(item.key),
);

const elements = {
  headerYear: document.querySelector("#headerYear"),
  yearSelect: document.querySelector("#yearSelect"),
  monthSelect: document.querySelector("#monthSelect"),
  rowCountInput: document.querySelector("#rowCountInput"),
  titleInput: document.querySelector("#titleInput"),
  departmentInput: document.querySelector("#departmentInput"),
  addPersonButton: document.querySelector("#addPersonButton"),
  resetMonthButton: document.querySelector("#resetMonthButton"),
  printButton: document.querySelector("#printButton"),
  statusToolbar: document.querySelector("#statusToolbar"),
  attendanceTable: document.querySelector("#attendanceTable"),
  printDepartment: document.querySelector("#printDepartment"),
  printMonth: document.querySelector("#printMonth"),
  saveState: document.querySelector("#saveState"),
  toast: document.querySelector("#toast"),
};

function getChinaYearAndMonth() {
  const parts = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

const chinaToday = getChinaYearAndMonth();
let activeStatus = "present";
let monthData = null;
let saveTimer = null;
let toastTimer = null;

function daysInMonth({ year, month }) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function weekdayFor({ year, month }, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function createDefaultStatuses(period) {
  return Array.from({ length: daysInMonth(period) }, (_, index) => {
    const weekday = weekdayFor(period, index + 1);
    return weekday === 0 || weekday === 6 ? "rest" : "present";
  });
}

function createPerson(period, index = 0) {
  return {
    id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${index}-${Math.random()}`,
    name: "",
    remark: "",
    statuses: createDefaultStatuses(period),
  };
}

function createDefaultMonth(period) {
  return {
    year: period.year,
    month: period.month,
    rowCount: DEFAULT_ROW_COUNT,
    people: Array.from({ length: DEFAULT_ROW_COUNT }, (_, index) => createPerson(period, index)),
  };
}

function normalizeMonthData(raw, period) {
  const dayCount = daysInMonth(period);
  if (!raw || !Array.isArray(raw.people)) return createDefaultMonth(period);

  const defaults = createDefaultStatuses(period);
  const people = raw.people.map((person, index) => {
    const statuses = Array.from({ length: dayCount }, (_, dayIndex) => {
      const value = person.statuses?.[dayIndex];
      return STATUS_OPTIONS.some((option) => option.key === value) ? value : defaults[dayIndex];
    });
    return {
      id: person.id || createPerson(period, index).id,
      name: typeof person.name === "string" ? person.name : "",
      remark: typeof person.remark === "string" ? person.remark : "",
      statuses,
    };
  });

  while (people.length < DEFAULT_ROW_COUNT) {
    people.push(createPerson(period, people.length));
  }

  const fallbackRowCount = Math.min(Math.max(raw.people.length, 1), MAX_ROW_COUNT);
  const requestedRowCount = Number(raw.rowCount ?? fallbackRowCount);
  const rowCount = Math.min(Math.max(Math.round(requestedRowCount) || fallbackRowCount, 1), MAX_ROW_COUNT);

  while (people.length < rowCount) {
    people.push(createPerson(period, people.length));
  }

  return { year: period.year, month: period.month, rowCount, people };
}

function loadSettings() {
  try {
    const settings = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    if (settings?.title) elements.titleInput.value = settings.title;
    if (typeof settings?.department === "string") elements.departmentInput.value = settings.department;
  } catch {
    // Ignore malformed local data and keep safe defaults.
  }
}

function monthKey({ year, month }) {
  return `attendance-${year}-v1-${month}`;
}

function loadMonth(period) {
  try {
    const raw = JSON.parse(localStorage.getItem(monthKey(period)));
    return normalizeMonthData(raw, period);
  } catch {
    return createDefaultMonth(period);
  }
}

function persistNow() {
  clearTimeout(saveTimer);
  localStorage.setItem(monthKey(monthData), JSON.stringify(monthData));
  localStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      title: elements.titleInput.value.trim() || "考勤表",
      department: elements.departmentInput.value.trim(),
    }),
  );
  saveTimer = null;
  elements.saveState.textContent = "已保存";
  elements.saveState.classList.remove("saving");
}

function scheduleSave() {
  clearTimeout(saveTimer);
  elements.saveState.textContent = "保存中…";
  elements.saveState.classList.add("saving");
  saveTimer = setTimeout(persistNow, 220);
}

function showToast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 2200);
}

function renderDateOptions() {
  for (let year = FIRST_YEAR; year <= chinaToday.year + 10; year++) {
    elements.yearSelect.add(new Option(`${year} 年`, String(year)));
  }
  elements.yearSelect.value = String(chinaToday.year);
  elements.monthSelect.innerHTML = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    return `<option value="${month}">${month} 月</option>`;
  }).join("");
  elements.monthSelect.value = String(chinaToday.month);
}

function renderStatusToolbar() {
  elements.statusToolbar.innerHTML = STATUS_OPTIONS.map(
    (option) => `
      <button class="status-option ${option.key === activeStatus ? "active" : ""}"
        type="button" data-status="${option.key}" aria-pressed="${option.key === activeStatus}">
        <span class="status-swatch" data-status="${option.key}">${option.mark}</span>
        <span>${option.label}</span>
      </button>`,
  ).join("");
}

function getStatusOption(key) {
  return STATUS_OPTIONS.find((option) => option.key === key) ?? STATUS_OPTIONS.at(-1);
}

function summaryFor(person, status) {
  return person.statuses.reduce((total, value) => total + Number(value === status), 0);
}

function renderTable() {
  const dayCount = daysInMonth(monthData);
  const totalColumns = 2 + dayCount + SUMMARY_OPTIONS.length + 2;
  const visiblePeople = monthData.people.slice(0, monthData.rowCount);
  const printRowHeight = 157 / Math.max(visiblePeople.length, 1);

  const dayCols = Array.from({ length: dayCount }, () => '<col class="col-day">').join("");
  const summaryCols = SUMMARY_OPTIONS.map(() => '<col class="col-summary">').join("");

  const weekdayHeaders = Array.from({ length: dayCount }, (_, index) => {
    const day = index + 1;
    const weekday = weekdayFor(monthData, day);
    const weekendClass = weekday === 0 || weekday === 6 ? "weekend-header" : "";
    return `<th class="${weekendClass}" scope="col">${WEEKDAY_LABELS[weekday]}</th>`;
  }).join("");

  const dateHeaders = Array.from({ length: dayCount }, (_, index) => {
    const day = index + 1;
    const weekday = weekdayFor(monthData, day);
    const weekendClass = weekday === 0 || weekday === 6 ? "weekend-header" : "";
    return `<th class="${weekendClass}" scope="col">${day}</th>`;
  }).join("");

  const summaryHeaders = SUMMARY_OPTIONS.map(
    (option) => `<th scope="col">${option.label}</th>`,
  ).join("");

  const bodyRows = visiblePeople.map((person, personIndex) => {
    const attendanceCells = person.statuses.map((status, dayIndex) => {
      const option = getStatusOption(status);
      const weekday = weekdayFor(monthData, dayIndex + 1);
      const weekendClass = weekday === 0 || weekday === 6 ? "weekend-cell" : "";
      return `
        <td class="${weekendClass}">
          <button class="attendance-cell" type="button" data-person-id="${person.id}"
            data-day-index="${dayIndex}" data-status="${status}"
            aria-label="${person.name || `第 ${personIndex + 1} 行`}，${dayIndex + 1} 日，${option.label}"
            title="${option.label}">${option.key === "blank" ? "" : option.mark}</button>
        </td>`;
    }).join("");

    const summaryCells = SUMMARY_OPTIONS.map(
      (option) => `<td><span class="summary-value" data-summary-person="${person.id}"
        data-summary-status="${option.key}">${summaryFor(person, option.key)}</span></td>`,
    ).join("");

    return `
      <tr class="${person.name.trim() ? "" : "empty-person"}" data-person-row="${person.id}">
        <td class="sticky-sequence">${personIndex + 1}</td>
        <td class="sticky-name">
          <input class="name-input" data-person-id="${person.id}" value="${escapeHtml(person.name)}"
            maxlength="20" aria-label="第 ${personIndex + 1} 行姓名" placeholder="填写姓名">
        </td>
        ${attendanceCells}
        ${summaryCells}
        <td><input class="remark-input" data-person-id="${person.id}" value="${escapeHtml(person.remark)}"
          maxlength="50" aria-label="${person.name || `第 ${personIndex + 1} 行`}备注"></td>
        <td class="action-cell"><button class="delete-row-button" type="button"
          data-person-id="${person.id}" aria-label="删除第 ${personIndex + 1} 行">删除</button></td>
      </tr>`;
  }).join("");

  elements.attendanceTable.innerHTML = `
    <colgroup>
      <col class="col-sequence"><col class="col-name">${dayCols}${summaryCols}
      <col class="col-remark"><col class="col-action">
    </colgroup>
    <thead>
      <tr><th class="table-title" colspan="${totalColumns}">${escapeHtml(elements.titleInput.value.trim() || "考勤表")}</th></tr>
      <tr>
        <th class="sticky-sequence" rowspan="2" scope="col">序号</th>
        <th class="sticky-name" rowspan="2" scope="col">姓名</th>
        ${weekdayHeaders}
        <th colspan="${SUMMARY_OPTIONS.length}" scope="colgroup">出勤情况</th>
        <th rowspan="2" scope="col">备注</th>
        <th class="col-action" rowspan="2" scope="col">操作</th>
      </tr>
      <tr>${dateHeaders}${summaryHeaders}</tr>
    </thead>
    <tbody>${bodyRows}</tbody>`;
  elements.attendanceTable.style.setProperty("--print-row-height", `${printRowHeight}mm`);

  elements.printDepartment.textContent = elements.departmentInput.value.trim();
  elements.headerYear.textContent = String(monthData.year);
  elements.printMonth.textContent = `${monthData.year} 年 ${monthData.month} 月`;
  elements.rowCountInput.value = String(monthData.rowCount);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function updateSummary(personId) {
  const person = monthData.people.find((item) => item.id === personId);
  if (!person) return;
  SUMMARY_OPTIONS.forEach((option) => {
    const cell = elements.attendanceTable.querySelector(
      `[data-summary-person="${CSS.escape(personId)}"][data-summary-status="${option.key}"]`,
    );
    if (cell) cell.textContent = String(summaryFor(person, option.key));
  });
}

function handleTableClick(event) {
  const attendanceButton = event.target.closest(".attendance-cell");
  if (attendanceButton) {
    const person = monthData.people.find((item) => item.id === attendanceButton.dataset.personId);
    const dayIndex = Number(attendanceButton.dataset.dayIndex);
    if (!person || !Number.isInteger(dayIndex)) return;
    person.statuses[dayIndex] = activeStatus;
    const option = getStatusOption(activeStatus);
    attendanceButton.dataset.status = activeStatus;
    attendanceButton.textContent = activeStatus === "blank" ? "" : option.mark;
    attendanceButton.title = option.label;
    attendanceButton.setAttribute("aria-label", `${person.name || "未填写姓名"}，${dayIndex + 1} 日，${option.label}`);
    updateSummary(person.id);
    scheduleSave();
    return;
  }

  const deleteButton = event.target.closest(".delete-row-button");
  if (!deleteButton) return;
  if (monthData.people.length <= 1) {
    showToast("考勤表至少保留一行");
    return;
  }
  monthData.people = monthData.people.filter((person) => person.id !== deleteButton.dataset.personId);
  monthData.rowCount = Math.max(1, monthData.rowCount - 1);
  if (monthData.people.length === 0) monthData.people.push(createPerson(monthData));
  renderTable();
  scheduleSave();
}

function handleTableInput(event) {
  const personId = event.target.dataset.personId;
  const person = monthData.people.find((item) => item.id === personId);
  if (!person) return;

  if (event.target.classList.contains("name-input")) {
    person.name = event.target.value;
    event.target.closest("tr").classList.toggle("empty-person", !person.name.trim());
  } else if (event.target.classList.contains("remark-input")) {
    person.remark = event.target.value;
  } else {
    return;
  }
  scheduleSave();
}

function handleStatusSelection(event) {
  const button = event.target.closest(".status-option");
  if (!button) return;
  activeStatus = button.dataset.status;
  renderStatusToolbar();
}

function handleDateChange() {
  if (saveTimer !== null) persistNow();
  monthData = loadMonth({
    year: Number(elements.yearSelect.value),
    month: Number(elements.monthSelect.value),
  });
  renderTable();
  showToast(`已切换到 ${monthData.year} 年 ${monthData.month} 月`);
}

function handleRowCountChange() {
  const requested = Math.round(Number(elements.rowCountInput.value));
  const rowCount = Math.min(Math.max(Number.isFinite(requested) ? requested : DEFAULT_ROW_COUNT, 1), MAX_ROW_COUNT);

  while (monthData.people.length < rowCount) {
    monthData.people.push(createPerson(monthData, monthData.people.length));
  }

  monthData.rowCount = rowCount;
  elements.rowCountInput.value = String(rowCount);
  renderTable();
  scheduleSave();
  showToast(`表格已调整为 ${rowCount} 行`);
}

function resetCurrentMonth() {
  const confirmed = window.confirm(`确定重置 ${monthData.year} 年 ${monthData.month} 月吗？本月已填写的数据将被清除。`);
  if (!confirmed) return;
  monthData = createDefaultMonth(monthData);
  persistNow();
  renderTable();
  showToast("本月已重置");
}

function preparePrint() {
  if (saveTimer !== null) persistNow();
  renderTable();
  const oldTitle = document.title;
  document.title = `${monthData.year}年${monthData.month}月-${elements.titleInput.value.trim() || "考勤表"}`;
  window.print();
  setTimeout(() => {
    document.title = oldTitle;
  }, 500);
}

function setPrintingColumnSpan(isPrinting) {
  const titleCell = elements.attendanceTable.querySelector(".table-title");
  if (!titleCell) return;
  const printableColumns = 2 + daysInMonth(monthData) + SUMMARY_OPTIONS.length + 1;
  titleCell.colSpan = printableColumns + Number(!isPrinting);
}

function bindEvents() {
  elements.statusToolbar.addEventListener("click", handleStatusSelection);
  elements.attendanceTable.addEventListener("click", handleTableClick);
  elements.attendanceTable.addEventListener("input", handleTableInput);
  elements.yearSelect.addEventListener("change", handleDateChange);
  elements.monthSelect.addEventListener("change", handleDateChange);
  elements.rowCountInput.addEventListener("change", handleRowCountChange);
  elements.addPersonButton.addEventListener("click", () => {
    if (monthData.rowCount >= MAX_ROW_COUNT) {
      showToast(`最多支持 ${MAX_ROW_COUNT} 行`);
      return;
    }
    monthData.people.splice(monthData.rowCount, 0, createPerson(monthData, monthData.people.length));
    monthData.rowCount += 1;
    renderTable();
    scheduleSave();
    elements.attendanceTable.querySelector("tbody tr:last-child .name-input")?.focus();
  });
  elements.resetMonthButton.addEventListener("click", resetCurrentMonth);
  elements.printButton.addEventListener("click", preparePrint);
  elements.titleInput.addEventListener("input", () => {
    renderTable();
    scheduleSave();
  });
  elements.departmentInput.addEventListener("input", () => {
    elements.printDepartment.textContent = elements.departmentInput.value.trim();
    scheduleSave();
  });
  window.addEventListener("beforeprint", () => setPrintingColumnSpan(true));
  window.addEventListener("afterprint", () => setPrintingColumnSpan(false));
  window.addEventListener("pagehide", () => {
    if (saveTimer !== null) persistNow();
  });
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {
      // The app remains fully usable when offline installation is unavailable.
    });
  }
}

function init() {
  loadSettings();
  renderDateOptions();
  renderStatusToolbar();
  monthData = loadMonth(chinaToday);
  renderTable();
  bindEvents();
  registerServiceWorker();
}

init();
