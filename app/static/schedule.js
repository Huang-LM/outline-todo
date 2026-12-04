"use strict";

const deadlineFormat = new Intl.DateTimeFormat("zh-CN", {
  year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit", hourCycle:"h23"
});

function updateDeadlineTime(node, now) {
  const date = new Date(node.dateTime);
  const remaining = date.getTime() - now;
  const minutes = Math.floor(Math.abs(remaining) / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  const span = days ? days + " 天 " + hours + " 小时"
    : hours ? hours + " 小时 " + minutes % 60 + " 分钟"
    : minutes ? minutes + " 分钟" : "不到 1 分钟";
  const done = node.dataset.done === "true";
  node.textContent = done ? "截止 " + deadlineFormat.format(date)
    : (remaining <= 0 ? "已逾期 " : "剩余 ") + span;
  node.classList.toggle("overdue", !done && remaining <= 0);
  node.classList.toggle("soon", !done && remaining > 0 && remaining <= 24 * 3600000);
  if (node.parentElement?.classList.contains("deadline-badge")) {
    node.parentElement.setAttribute("aria-label", "调整截止时间，" + node.textContent);
  }
}

function deadlineTime(value, done = false) {
  const time = el("time", "deadline-time");
  time.dateTime = value;
  time.dataset.done = String(done);
  time.title = "截止 " + deadlineFormat.format(new Date(value));
  updateDeadlineTime(time, Date.now());
  return time;
}

const deadlineDayFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "UTC", year: "numeric", month: "long", day: "numeric", weekday: "long"
});

function deadlineDay(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function localDeadlineDay(date) {
  return deadlineDay(date.getFullYear(), date.getMonth(), date.getDate());
}

function dateKey(date) {
  return date.toISOString().split("T")[0];
}

function clockLabel(date) {
  return [date.getHours(), date.getMinutes()].map(value => String(value).padStart(2, "0")).join(":");
}

function normalizeClock(text) {
  const value = text.trim().normalize("NFKC");
  const parts = /^(\d{1,2}):(\d{2})$/.exec(value) || /^(\d{1,2})(\d{2})$/.exec(value);
  if (!parts || Number(parts[1]) > 23 || Number(parts[2]) > 59) return "";
  return parts[1].padStart(2, "0") + ":" + parts[2];
}

function deadlinePromptButton(label, className) {
  const control = el("button", className, label);
  control.type = "button";
  return control;
}

function createDeadlineCalendar(initialDay, today, onSelect) {
  const panel = el("div", "deadline-calendar");
  const heading = el("p", "deadline-calendar-month");
  heading.id = "deadline-calendar-month";
  heading.setAttribute("aria-live", "polite");
  const nav = el("div", "deadline-calendar-nav");
  const previous = deadlinePromptButton("", "icon-button deadline-previous");
  const next = deadlinePromptButton("", "icon-button");
  for (const [control, label, step] of [[previous, "上个月", -1], [next, "下个月", 1]]) {
    control.setAttribute("aria-label", label);
    control.title = label;
    control.dataset.monthStep = String(step);
    control.append(icon("chevron"));
    control.addEventListener("click", () => moveByMonth(step));
    nav.append(control);
  }
  const bar = el("div", "deadline-calendar-bar");
  bar.append(heading, nav);
  const table = el("table", "deadline-calendar-table");
  table.setAttribute("aria-label", "选择截止日期");
  const weekdayRow = table.createTHead().insertRow();
  for (const day of ["一", "二", "三", "四", "五", "六", "日"]) {
    const cell = el("th", "", day);
    cell.scope = "col";
    cell.setAttribute("aria-label", "星期" + day);
    weekdayRow.append(cell);
  }
  const body = table.createTBody();
  panel.append(bar, table);

  let selected = initialDay;
  let cursor = initialDay && initialDay.getUTCFullYear() >= 1 && initialDay.getUTCFullYear() <= 9999
    ? initialDay : today;

  function paint() {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const monthLabel = year + " 年 " + (month + 1) + " 月";
    if (heading.textContent !== monthLabel) heading.textContent = monthLabel;
    previous.disabled = year === 1 && month === 0;
    next.disabled = year === 9999 && month === 11;
    const first = deadlineDay(year, month, 1);
    const start = 1 - (first.getUTCDay() + 6) % 7;
    const rows = document.createDocumentFragment();
    for (let week = 0; week < 6; week++) {
      const row = el("tr");
      for (let day = 0; day < 7; day++) {
        const date = deadlineDay(year, month, start + week * 7 + day);
        const cell = el("td");
        if (date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999) {
          const option = deadlinePromptButton(date.getUTCDate(), "deadline-day");
          option.dataset.date = dateKey(date);
          option.setAttribute("aria-label", deadlineDayFormat.format(date));
          option.setAttribute("aria-pressed", String(date.getTime() === selected?.getTime()));
          if (date.getTime() === today.getTime()) option.setAttribute("aria-current", "date");
          option.tabIndex = date.getTime() === cursor.getTime() ? 0 : -1;
          option.classList.toggle("adjacent", date.getUTCMonth() !== month);
          cell.append(option);
        }
        row.append(cell);
      }
      rows.append(row);
    }
    body.replaceChildren(rows);
  }

  function focusDay() {
    body.querySelector('.deadline-day[tabindex="0"]')?.focus({preventScroll: true});
  }

  function moveByMonth(step, focus = false) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth() + step;
    const last = deadlineDay(year, month + 1, 0).getUTCDate();
    moveTo(deadlineDay(year, month, Math.min(cursor.getUTCDate(), last)), focus);
  }

  function moveTo(date, focus) {
    if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return;
    cursor = date;
    paint();
    if (focus) focusDay();
  }

  function setSelected(date, focus = false) {
    selected = date;
    moveTo(date || cursor, focus);
  }

  body.addEventListener("click", event => {
    const day = event.target.closest(".deadline-day");
    if (!day) return;
    const date = new Date(day.dataset.date + "T00:00:00Z");
    setSelected(date, true);
    onSelect(date);
  });
  body.addEventListener("keydown", event => {
    if (!event.target.matches(".deadline-day") || event.altKey || event.ctrlKey || event.metaKey) return;
    const weekday = (cursor.getUTCDay() + 6) % 7;
    const step = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday}[event.key];
    if (step !== undefined) {
      event.preventDefault();
      moveTo(deadlineDay(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate() + step), true);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      moveByMonth((event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1), true);
    }
  });
  paint();
  return {panel, setSelected, focusDay};
}

function showDeadlineEditor(task) {
  const original = task.due_at ? new Date(task.due_at) : null;
  const initialDay = original && localDeadlineDay(original);
  let selectedDay = initialDay;
  let preferredInstant = original;
  const initialClock = original ? clockLabel(original) : "18:00";
  const clock = el("input", "deadline-clock");
  clock.id = "deadline-clock";
  clock.name = "deadline-time";
  clock.type = "text";
  clock.autocomplete = "off";
  clock.inputMode = "numeric";
  clock.placeholder = "HH:mm";
  clock.title = "本机时间，24 小时制";
  clock.value = initialClock;

  const selection = el("p", "deadline-selection");
  selection.setAttribute("aria-live", "polite");
  const timeLabel = el("label", "deadline-clock-label", "时间");
  timeLabel.htmlFor = clock.id;
  const timeControl = el("div", "deadline-clock-control");
  timeControl.append(timeLabel, clock);
  const timeRow = el("div", "deadline-clock-row");
  timeRow.append(selection, timeControl);

  const clear = deadlinePromptButton("清空截止时间", "deadline-clear");
  clear.setAttribute("data-deadline-clear", "");
  const calendar = createDeadlineCalendar(initialDay, localDeadlineDay(new Date()), selectDay);

  function selectDay(date) {
    selectedDay = date;
    syncSelection();
  }

  function syncSelection() {
    selection.textContent = selectedDay ? deadlineDayFormat.format(selectedDay) : "请选择截止日期";
    clock.disabled = !selectedDay;
    clear.disabled = !selectedDay;
    validateClock();
  }

  function validateClock() {
    clock.setCustomValidity("");
    if (!selectedDay) return null;
    const time = normalizeClock(clock.value);
    if (!time) {
      clock.setCustomValidity("请输入 24 小时时间，例如 09:30");
      return null;
    }
    const localValue = dateKey(selectedDay) + "T" + time;
    // Keep the original instant when a local clock time occurs twice.
    if (preferredInstant && dateKey(localDeadlineDay(preferredInstant)) + "T" + clockLabel(preferredInstant) === localValue) {
      return preferredInstant;
    }
    const result = new Date(localValue);
    if (!Number.isFinite(result.getTime()) || dateKey(localDeadlineDay(result)) + "T" + clockLabel(result) !== localValue
        || result.getUTCFullYear() < 1 || result.getUTCFullYear() > 9999) {
      clock.setCustomValidity("请选择本机时区中的有效时间");
      return null;
    }
    return result;
  }

  clock.addEventListener("input", validateClock);
  clock.addEventListener("blur", () => {
    const time = normalizeClock(clock.value);
    if (time) clock.value = time;
  });
  clear.addEventListener("click", () => {
    calendar.setSelected(null, true);
    selectDay(null);
  });

  const presets = el("div", "deadline-presets");
  const options = [
    ["today", "今天", "23:59", 0], ["tomorrow", "明天", "18:00", 0],
    ["hour", "1 小时后", "", 1], ["day", "24 小时后", "", 24]
  ];
  for (const [key, label, timeLabel, hours] of options) {
    const option = deadlinePromptButton(label, "deadline-preset");
    option.dataset.preset = key;
    if (timeLabel) option.append(el("span", "deadline-preset-time", timeLabel));
    option.addEventListener("click", () => {
      const now = new Date();
      preferredInstant = hours ? new Date(Math.floor(now.getTime() / 60000) * 60000 + hours * 3600000) : null;
      const day = localDeadlineDay(preferredInstant || now);
      if (key === "tomorrow") day.setUTCDate(day.getUTCDate() + 1);
      clock.value = timeLabel || clockLabel(preferredInstant);
      calendar.setSelected(day);
      selectDay(day);
    });
    presets.append(option);
  }

  const content = el("div", "deadline-picker");
  const taskTitle = el("p", "deadline-task-name", task.title);
  taskTitle.title = task.title;
  content.append(taskTitle, presets, calendar.panel, timeRow);
  syncSelection();
  $("#dialog").setAttribute("aria-labelledby", "dialog-title");
  showDialog("设置截止时间", content, async () => {
    const result = validateClock();
    if (selectedDay && !result) {
      clock.reportValidity();
      throw new Error(clock.validationMessage);
    }
    if (!selectedDay && !task.due_at) return;
    const due_at = result?.toISOString().replace(/\.\d{3}Z$/, "Z") ?? null;
    await api(pathFor(task.id), "PATCH", {due_at});
    await refresh();
    render();
    toast(due_at ? "已保存截止时间" : "已清除截止时间");
  }, "保存");
  $("#dialog-actions").prepend(clear);
  calendar.focusDay();
}

function showSchedule() {
  const list = el("ul", "schedule-list");
  const tasks = state.tasks.filter(task => !task.done && task.due_at)
    .sort((a,b) => a.due_at.localeCompare(b.due_at));
  if (!tasks.length) {
    list.append(el("li", "schedule-empty", "暂无设了截止时间的待办。在事项的更多菜单里可设置。"));
  }
  const byId = new Map(state.tasks.map(task => [task.id, task]));
  for (const task of tasks) {
    const path = [];
    for (let parent = byId.get(task.parent_id); parent; parent = byId.get(parent.parent_id)) path.unshift(parent.title);
    path.unshift(listById(task.list_id).name);
    const item = el("li");
    const jump = button("schedule-jump", task.title, null, "schedule-row");
    jump.dataset.id = task.id;
    const content = el("span", "schedule-row-content");
    content.append(el("strong", "", task.title), el("span", "search-path", path.join(" › ")));
    const when = deadlineTime(task.due_at);
    const date = el("span", "schedule-date", deadlineFormat.format(new Date(task.due_at)));
    const timing = el("span", "schedule-timing");
    timing.append(when, date);
    jump.append(content, timing);
    item.append(jump);
    list.append(item);
  }
  showDialog("排期", list, null, "关闭");
}

setInterval(() => {
  const now = Date.now();
  for (const node of document.querySelectorAll(".deadline-time")) updateDeadlineTime(node, now);
}, 15000);
