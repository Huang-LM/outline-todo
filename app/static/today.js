"use strict";

const todayDateFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "long", day: "numeric", weekday: "long"
});
const snoozeDateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "UTC", month: "long", day: "numeric", weekday: "short"
});

function localTodayKey(now = new Date()) {
  return dateKey(localDeadlineDay(now));
}

function isSnoozed(task, key = localTodayKey()) {
  return Boolean(task.snoozed_until && task.snoozed_until > key);
}

function formatSnoozeDate(key) {
  return snoozeDateFormat.format(new Date(key + "T00:00:00Z"));
}

function getNextSnoozeWorkday(key) {
  const date = new Date(key + "T00:00:00Z");
  do {
    date.setUTCDate(date.getUTCDate() + 1);
  } while (date.getUTCDay() === 0 || date.getUTCDay() === 6);
  return dateKey(date);
}

function showSnooze(task) {
  const key = localTodayKey();
  const tomorrow = new Date(key + "T00:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const options = el("div", "snooze-options");
  options.append(el("p", "snooze-task", task.title));

  function addChoice(kind, label, key) {
    const choice = button("snooze-until", label, "clock", "snooze-choice");
    const caption = el("span", "snooze-choice-label", label);
    const date = el("span", "snooze-choice-date", formatSnoozeDate(key));
    choice.dataset.id = task.id;
    choice.dataset.snoozeChoice = kind;
    choice.dataset.until = key;
    choice.append(caption, date);
    choice.setAttribute("aria-label", label + "，" + date.textContent);
    options.append(choice);
  }
  addChoice("tomorrow", "明天", dateKey(tomorrow));
  addChoice("workday", "下个工作日（周一至周五）", getNextSnoozeWorkday(key));
  if (task.snoozed_until) {
    const action = isSnoozed(task, key) ? "snooze-restore" : "snooze-clear";
    const label = action === "snooze-restore" ? "提前恢复到今天" : "清除稍后安排";
    const restore = button(action, label, null, "snooze-restore", label);
    restore.dataset.id = task.id;
    options.append(restore);
  }
  showDialog("稍后处理", options, null, "取消");
}

function todayTasks(now = new Date()) {
  const key = localTodayKey(now);
  const tomorrow = new Date(now.getTime());
  tomorrow.setHours(24, 0, 0, 0);
  const end = tomorrow.getTime();
  return state.tasks
    // Reached snoozes stay available even if the app was closed on the return day.
    .filter(task => !task.done && !isSnoozed(task, key)
      && (task.snoozed_until || task.today_on === key || Date.parse(task.due_at) < end))
    .sort((a, b) => {
      if (!a.due_at) return b.due_at ? 1 : 0;
      if (!b.due_at) return -1;
      return a.due_at.localeCompare(b.due_at);
    });
}

function updateTodayBadge(tasks = todayTasks()) {
  const count = $("#today-count");
  count.textContent = tasks.length;
  count.hidden = !tasks.length;
}

function todayTaskLocation(task, byId, byList) {
  const path = [];
  for (let entry = byId.get(task.parent_id); entry; entry = byId.get(entry.parent_id)) {
    path.push(entry.title);
  }
  path.push(byList.get(task.list_id).name);
  return path.reverse().join(" › ");
}

function renderTodayView() {
  const now = new Date();
  const key = localTodayKey(now);
  const tasks = todayTasks(now);
  updateTodayBadge(tasks);
  const date = $("#today-date");
  date.dateTime = key;
  date.textContent = todayDateFormat.format(now);
  $("#today-summary").textContent = tasks.length + " 项待办";

  const rows = $("#today-rows");
  const focused = rows.contains(document.activeElement) ? document.activeElement.dataset : null;
  const byId = new Map(state.tasks.map(task => [task.id, task]));
  const byList = new Map(state.lists.map(list => [list.id, list]));
  const fragment = document.createDocumentFragment();
  let restoreFocus;
  for (const task of tasks) {
    const row = el("li", "today-row");
    const jump = button("today-jump", task.title, null, "today-jump");
    jump.dataset.id = task.id;
    const copy = el("span", "today-copy");
    const path = el("span", "today-path", todayTaskLocation(task, byId, byList));
    path.id = "today-path-" + task.id;
    jump.setAttribute("aria-describedby", path.id);
    copy.append(el("strong", "today-task-title", task.title), path);
    const timing = el("span", "today-timing");
    if (task.due_at) {
      timing.append(deadlineTime(task.due_at));
      timing.append(el("span", "today-exact-date", deadlineFormat.format(new Date(task.due_at))));
    } else {
      timing.append(el("span", "today-exact-date", "无截止时间"));
    }
    jump.append(copy, timing);
    const check = button("check", "完成「" + task.title + "」", "check", "task-check today-check");
    check.dataset.id = task.id;
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-checked", "false");
    row.append(check, jump);
    if (focused?.id === task.id) restoreFocus = focused.act === "check" ? check : jump;
    const actions = el("div", "today-actions");
    const snooze = button("task-snooze", "稍后处理", "clock", "icon-button today-snooze");
    snooze.dataset.id = task.id;
    snooze.setAttribute("aria-label", "稍后处理「" + task.title + "」");
    actions.append(snooze);
    if (focused?.id === task.id && focused.act === "task-snooze") restoreFocus = snooze;
    if (task.today_on === key) {
      const remove = button("today-unpin", "移除手动加入", "x", "icon-button today-unpin");
      remove.dataset.id = task.id;
      remove.setAttribute("aria-label", "移除「" + task.title + "」的手动加入");
      actions.append(remove);
      if (focused?.id === task.id && focused.act === "today-unpin") restoreFocus = remove;
    }
    row.append(actions);
    fragment.append(row);
  }
  if (!tasks.length) {
    const empty = el("li", "empty today-empty");
    empty.append(el("strong", "", "今天没有待办"));
    empty.append(el("span", "", "在其他清单里右键事项，即可「加入今天」。"));
    fragment.append(empty);
  }
  rows.replaceChildren(fragment);
  if (focused) {
    const target = restoreFocus || rows.querySelector(".today-jump") || $("#today-title");
    if (target.id === "today-title") target.tabIndex = -1;
    target.focus({preventScroll: true});
  }
}

document.addEventListener("DOMContentLoaded", () => {
  let day = localTodayKey();
  let timer;
  function checkTodayRollover() {
    const now = new Date();
    const key = localTodayKey(now);
    if (key !== day) {
      day = key;
      if ($("#today-view").hidden) updateTodayBadge();
      else renderTodayView();
    }
    const midnight = new Date(now.getTime());
    midnight.setHours(24, 0, 0, 0);
    clearTimeout(timer);
    timer = setTimeout(checkTodayRollover, midnight.getTime() - now.getTime() + 100);
  }
  window.addEventListener("focus", checkTodayRollover);
  document.addEventListener("visibilitychange", checkTodayRollover);
  checkTodayRollover();
});
