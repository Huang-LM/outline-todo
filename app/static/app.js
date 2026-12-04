"use strict";

const $ = (selector) => document.querySelector(selector);
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const iconPaths = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  today: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 5 2 2 4-4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  archive: '<path d="M4 4h16v4H4zM6 8v12h12V8M10 12h4"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.8 1.8 0 0 1 1.4-3h1.4A3.7 3.7 0 0 0 21 11c0-4.4-4-8-9-8Z"/><path d="M7.5 11h.01M10 7.5h.01M15 7.5h.01" stroke-width="2.8"/>',
  grip: '<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3.4"/>',
  up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pencil: '<path d="m14.5 5.5 4 4M4 20l4.5-1 12-12a2.8 2.8 0 0 0-4-4l-12 12L4 20Z"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  quick: '<path d="m5 5-3 10v4a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-4L19 5Z"/><path d="M2 14h6l2 3h4l2-3h6"/>',
  list: '<rect x="5" y="3" width="15" height="18" rx="2.5"/><path d="M9 8h7M9 12h7M9 16h4"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  move: '<path d="M3 7h6l2 2h9v10H3Z"/><path d="M13 5h7m-3-3 3 3-3 3"/>',
  child: '<path d="M5 4v9a2 2 0 0 0 2 2h12m-4-4 4 4-4 4"/>',
  bin: '<path d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14M10 10v6m4-6v6"/>',
  fold: '<path d="m7 8 5-4 5 4m-10 8 5 4 5-4M4 12h16"/>',
  note: '<path d="M6 3h9l4 4v14H6Z"/><path d="M14 3v5h5M9 12h6M9 16h4"/>',
  paperclip: '<path d="m8 14 7-7a2 2 0 0 1 3 3l-8 8a4 4 0 0 1-6-6l8-8"/>',
  link: '<path d="M10 7H5v12h12v-5M13 4h7v7m0-7L10 14"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15h8"/>',
  upload: '<path d="M12 15V3m-4 4 4-4 4 4M4 16v4h16v-4"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  indent: '<path d="M3 5h18M12 10h9m-9 4h9M3 19h18m0-11 4 4-4 4"/>',
  outdent: '<path d="M3 5h18M12 10h9m-9 4h9M3 19h18m4-11-4 4 4 4"/>'
};
function icon(name) {
  const wrap = el("span", "icon");
  wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + iconPaths[name] + "</svg>";
  return wrap;
}
for (const node of document.querySelectorAll("[data-icon]")) node.replaceChildren(icon(node.dataset.icon));

function button(action, label, symbol, cls, title) {
  const b = el("button", cls);
  b.type = "button";
  b.dataset.act = action;
  b.setAttribute("aria-label", label);
  if (symbol) b.append(icon(symbol));
  if (title !== undefined) b.append(document.createTextNode(title));
  b.title = label;
  return b;
}
function safeURL(value) {
  try {const url = new URL(value); return ["https:", "http:"].includes(url.protocol) ? url.href : null;}
  catch {return null;}
}
function anchor(label, target, cls) {
  const href = safeURL(target);
  if (!href) return document.createTextNode(label);
  const a = el("a", cls, label);
  a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
  return a;
}
const sourceOffsets = new WeakMap();
function formatText(value) {
  const frag = document.createDocumentFragment();
  function append(node, offset) {
    const text = node.nodeType === Node.TEXT_NODE ? node : node.firstChild;
    if (text) sourceOffsets.set(text, offset);
    frag.append(node);
  }
  const pattern = /\*\*([^*]+)\*\*|\x60([^\x60]+)\x60|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/g;
  let start = 0;
  for (const m of String(value).matchAll(pattern)) {
    append(document.createTextNode(value.slice(start, m.index)), start);
    if (m[1]) append(el("strong", "", m[1]), m.index + 2);
    else if (m[2]) append(el("code", "", m[2]), m.index + 1);
    else if (m[3]) append(anchor(m[3], m[4]), m.index + 1);
    else append(anchor(m[5], m[5]), m.index);
    start = m.index + m[0].length;
  }
  append(document.createTextNode(value.slice(start)), start);
  return frag;
}

function caretAtClick(title, event) {
  // Translate the displayed Markdown text back to a position in the editable source.
  const {clientX:x, clientY:y} = event;
  const pos = document.caretPositionFromPoint?.(x, y);
  const range = pos ? null : document.caretRangeFromPoint?.(x, y);
  const node = pos?.offsetNode ?? range?.startContainer;
  if (!node || !title.contains(node) || !sourceOffsets.has(node)) return undefined;
  return sourceOffsets.get(node) + (pos?.offset ?? range.startOffset);
}

let state = {lists: [], tasks: []};
let activeList = localStorage.getItem("todo.active");
let todayActive = localStorage.getItem("todo.view") === "today";
let todayScroll = 0;
let filter = null;
let editing = null;
let menuTrigger = null;
let dragSession = null;
let dialogAction = null;
let savedScroll = new Map();
let chain = Promise.resolve();
let running = 0;
let mutationEpoch = 0;
const filteredFolds = new Set();
let saveTimer, toastTimer;
let collapsed = new Set();
try {collapsed = new Set(JSON.parse(localStorage.getItem("todo.collapsed") || "[]"));} catch {}
const expandedDetails = new Set();
// state.lists/state.tasks are only ever replaced wholesale, so the lookup tables are
// rebuilt lazily whenever the array identity changes.
let indexedLists = null, indexedTasks = null;
let listIndex = new Map(), taskIndex = new Map(), childIndex = new Map();
const childKey = (list, parent) => list + "\u0000" + (parent ?? "");
function taskIndexes() {
  if (indexedTasks !== state.tasks) {
    indexedTasks = state.tasks;
    taskIndex = new Map();
    childIndex = new Map();
    for (const t of state.tasks) {
      taskIndex.set(t.id, t);
      const key = childKey(t.list_id, t.parent_id);
      if (!childIndex.has(key)) childIndex.set(key, []);
      childIndex.get(key).push(t);
    }
  }
}
function listById(id) {
  if (indexedLists !== state.lists) {
    indexedLists = state.lists;
    listIndex = new Map(state.lists.map(l => [l.id, l]));
  }
  return listIndex.get(id);
}
function taskById(id) { taskIndexes(); return taskIndex.get(id); }
function siblings(list, parent = null) {
  taskIndexes();
  return (childIndex.get(childKey(list, parent)) || []).slice().sort((a,b) => a.position-b.position);
}
const activeTasks = () => state.tasks.filter(t => t.list_id === activeList);
const fallbackList = () => state.lists.find(list => list.kind !== "quick") || state.lists[0];
const listFilterKey = id => "todo.listFilter." + id;
const putCollapse = () => localStorage.setItem("todo.collapsed", JSON.stringify([...collapsed]));
function preferredListFilter(list) {
  const saved = list && localStorage.getItem(listFilterKey(list.id));
  return ["all", "open", "done"].includes(saved) ? saved : "all";
}
function filterForTask(task) {
  const preferred = preferredListFilter(listById(task.list_id));
  return preferred === (task.done ? "open" : "done") ? "all" : preferred;
}
function activateList(list, nextFilter = preferredListFilter(list)) {
  activeList = list?.id;
  filter = nextFilter;
  filteredFolds.clear();
  if (activeList) localStorage.setItem("todo.active", activeList);
}
function toast(message, duration = 3800) {
  clearTimeout(toastTimer);
  const box = $("#toast");
  box.textContent = message; box.hidden = false;
  toastTimer = setTimeout(() => {box.hidden = true;}, duration);
}
async function readResponse(result) {
  let data = {};
  try {data = await result.json();} catch {}
  if (!result.ok) throw new Error(typeof data.error === "string" ? data.error : (data.message || "操作未保存，请重试"));
  return data;
}
async function api(path, method = "GET", body) {
  const options = {method, cache:"no-store"};
  if (body !== undefined) {
    options.headers = {"Content-Type":"application/json"};
    options.body = JSON.stringify(body);
  }
  const data = await readResponse(await fetch(path, options));
  if (method !== "GET") stateTag = null;
  return data;
}
let stateTag = null;
let taggedState = null;
let polling = false;
// With conditional=true, resolves to null when the server state still matches stateTag.
async function fetchState(conditional = false) {
  const headers = conditional && taggedState === state && stateTag ? {"If-None-Match": stateTag} : undefined;
  const result = await fetch("/api/state", {cache:"no-store", headers});
  if (result.status === 304) return null;
  const data = await readResponse(result);
  return {data, tag: result.headers.get("ETag")};
}
function acceptStateTag(tag) {
  taggedState = state;
  stateTag = tag;
}
async function refresh() {
  const fresh = await fetchState();
  state = fresh.data;
  acceptStateTag(fresh.tag);
  const list = listById(activeList);
  if (filter === null || !list) activateList(list || fallbackList());
}
function enqueue(func) {
  mutationEpoch++;
  const wrapped = async () => {
    running++;
    try {return await func();}
    catch (err) {toast(err.message || "操作失败，请重试",6500);}
    finally {running--;}
  };
  chain = chain.then(wrapped, wrapped);
  return chain;
}
function newEditor(task, list, parent, after) {
  return {id:task?.id || null, text:task?.title || "", synced:task?.title || "", list:list || task?.list_id,
    parent:parent ?? task?.parent_id ?? null, after:after ?? null, atStart:false, transient:!task, composing:false,
    deadlinePending:false, deadlineChanged:false};
}
// A trailing phrase such as "明天 18:00", "周五" or "12月9日 下午3点" sets the deadline.
// It must follow a space so ordinary titles ("讨论明天的方案", "12.9") are left alone.
const WEEKDAYS = {一:1,二:2,三:3,四:4,五:5,六:6,日:0,天:0};
const DEADLINE_PHRASE = new RegExp(
  "\\s+(今天|明天|后天|大后天|(?:下|这|本)?(?:周|星期|礼拜)[一二三四五六日天]|\\d{1,2}月\\d{1,2}[日号]|\\d{1,2}/\\d{1,2})" +
  "(?:\\s*(上午|中午|下午|晚上)?\\s*(?:(\\d{1,2})[:：](\\d{2})|(\\d{1,2})点(半|(\\d{1,2})分?)?))?$");
function parseTitleDeadline(text, now = new Date()) {
  const m = DEADLINE_PHRASE.exec(text);
  if (!m) return null;
  const title = text.slice(0, m.index).trim();
  if (!title) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(today);
  const [, phrase, period, hh1, mm1, hh2, half, mm2] = m;
  const offsets = {今天:0, 明天:1, 后天:2, 大后天:3};
  if (phrase in offsets) day.setDate(day.getDate() + offsets[phrase]);
  else if (/[周期拜]/.test(phrase)) {
    const index = d => (d + 6) % 7; // Monday-based weekday index
    day.setDate(day.getDate() + index(WEEKDAYS[phrase.at(-1)]) - index(day.getDay()));
    if (phrase.startsWith("下") || (!/^[这本]/.test(phrase) && day < today)) day.setDate(day.getDate() + 7);
  } else {
    const [month, date] = phrase.match(/\d+/g).map(Number);
    day.setMonth(month - 1, date);
    if (day.getMonth() !== month - 1 || day.getDate() !== date) return null;
    if (day < today) day.setFullYear(day.getFullYear() + 1);
    if (day.getMonth() !== month - 1 || day.getDate() !== date) return null;
  }
  let hours = 18, minutes = 0;
  if (hh1 || hh2) {
    hours = Number(hh1 || hh2);
    minutes = hh1 ? Number(mm1) : half === "半" ? 30 : Number(mm2 || 0);
    if (hours < 12 && (period === "下午" || period === "晚上" || (period === "中午" && hours < 11))) hours += 12;
    if (hours > 23 || minutes > 59) return null;
  }
  day.setHours(hours, minutes, 0, 0);
  return {title, due: day.toISOString().replace(/\.\d{3}Z$/, "Z")};
}
// Autosaves keep the raw text; only a committed edit (Enter, Esc, leaving the row) applies a deadline phrase,
// so typing "对齐 明天的会议" never sets a deadline halfway through.
async function saveText(e, commit = false) {
  if (!e || e.composing) return;
  if (e.beforeEntry) {
    const before=e.beforeEntry;
    await saveText(before, true);
    if (!before.id) throw new Error("前一条事项尚未保存");
    e.parent=before.parent;e.after=before.id;e.beforeEntry=null;
  }
  const raw = e.text;
  const trimmed = raw.trim();
  const parsed = commit && e.deadlinePending ? parseTitleDeadline(trimmed) : null;
  const value = parsed?.title ?? trimmed;
  const due = parsed?.due;
  if (!value || (value === e.synced && !due)) return;
  if (e.id) {
    const fields = value === e.synced ? {} : {title:value};
    if (due) fields.due_at = due;
    await api(pathFor(e.id),"PATCH",fields);
    const existing = taskById(e.id);
    if (existing) { existing.title = value; if (due) existing.due_at = due; }
  } else {
    const created = await api("/api/tasks","POST",{
      list_id:e.list,parent_id:e.parent,after_id:e.after,at_start:e.atStart,title:value,due_at:due,
    });
    e.id = created.id;
    await refresh();
    const row = $("#task-tree .draft");
    if (row && editing === e) row.dataset.id = e.id;
  }
  e.synced = value;
  if (commit && e.text === raw) { e.text = value; e.deadlinePending = false; }
  if (due) {
    e.deadlineChanged = true;
    toast("已设截止时间 " + deadlineFormat.format(new Date(due)));
  }
}
async function finishEdit() {
  clearTimeout(saveTimer);
  const e = editing;
  if (!e) return;
  await saveText(e, true);
  // Keep the editor alive if an input event arrived during an outstanding write.
  if (e.text.trim() && e.text.trim() !== e.synced) await saveText(e, true);
  if (editing === e) editing = null;
}
async function closeTaskEditor(refocus = false) {
  const editor = editing;
  if (!editor) return;
  await finishEdit();
  if (editing) return;

  const selector = rowSelector(editor.id);
  const field = selector && $(selector + " .task-edit");
  const task = taskById(editor.id);
  const view = captureViewport();
  // A long title can contract on exit. Keep a neighbouring visible row anchored.
  if (view.anchors.size > 1) view.anchors.delete(selector);

  if (!editor.transient && !editor.deadlineChanged && field && task) {
    const row = field.closest(".task-row");
    field.replaceWith(taskTitle(task));

    // If a clipped editor was the only visible row, keep its collapsed title in view.
    const anchorTop = view.anchors.get(selector);
    if (anchorTop !== undefined) {
      const paneTop = view.pane.getBoundingClientRect().top;
      if (anchorTop + row.getBoundingClientRect().height <= paneTop) {
        view.anchors.set(selector, paneTop);
      }
    }
  } else {
    // Newly saved or discarded drafts change the structure of the tree.
    render(null);
  }
  if (refocus && selector) $(selector + " .task-title")?.focus({preventScroll:true});
  restoreViewport(view);
}
function scheduleSave(e) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => enqueue(() => saveText(e)), 520);
}
function autoHeight(field) {
  if (field.classList.contains("task-edit-fixed")) return;
  field.style.height = "1px";
  field.style.height = Math.ceil(field.scrollHeight) + "px";
}
function captureViewport(preferred) {
  const pane = $("#document-scroll");
  const {top, bottom} = pane.getBoundingClientRect();
  const anchors = new Map();
  if (preferred) {
    const element = $(preferred);
    if (element) anchors.set(preferred, element.getBoundingClientRect().top);
  }
  if ($("#task-tree").dataset.list === activeList) {
    for (const row of document.querySelectorAll("#task-tree .task-node:not(.draft) > .task-row")) {
      const bounds = row.getBoundingClientRect();
      if (bounds.top >= bottom) break;
      const key = rowSelector(row.parentElement.dataset.id);
      if (bounds.bottom > top && !anchors.has(key)) anchors.set(key, bounds.top);
    }
  }
  return {pane, scroll:pane.scrollTop, anchors};
}
function restoreViewport(view, field = null) {
  const {pane, scroll, anchors} = view;
  let target = scroll;
  for (const [selector, top] of anchors) {
    const row = $(selector);
    if (!row) continue;
    target = pane.scrollTop + row.getBoundingClientRect().top - top;
    break;
  }
  // Calculate the reveal from the restored position, then scroll once.
  if (field) {
    const bounds = field.getBoundingClientRect();
    const viewport = pane.getBoundingClientRect();
    const shift = target - pane.scrollTop;
    const above = bounds.top - viewport.top - shift;
    const below = bounds.bottom - viewport.bottom - shift;
    if (above > 0 && below > 0) target += Math.min(above, Math.ceil(below));
    else if (above < 0 && below < 0) target += Math.max(Math.floor(above), below);
  }
  if (Math.abs(target - pane.scrollTop) >= 0.5) pane.scrollTop = target;
}
function focusEditor(caret, reveal = true, view = captureViewport()) {
  const field = $(".task-edit");
  if (!field) { restoreViewport(view); return; }
  const pos = caret === undefined ? field.value.length : Math.min(caret,field.value.length);
  field.setSelectionRange(pos,pos);
  field.focus({preventScroll:true});
  if (field.classList.contains("task-edit-fixed") && pos === field.value.length) {
    field.scrollTop = field.scrollHeight;
  }
  restoreViewport(view, reveal ? field : null);
}
function openAncestors(task) {
  let item = task;
  while (item) {collapsed.delete(item.id); filteredFolds.delete(item.id); item = taskById(item.parent_id);}
  putCollapse();
}
function navItem(list, counts) {
  const b=button("select-list",list.name,list.kind === "quick" ? "quick" : "list","nav-item");
  b.dataset.list=list.id;
  if (!todayActive && list.id===activeList) {b.classList.add("active");b.setAttribute("aria-current","page");}
  b.append(el("span","nav-name",list.name),el("span","nav-num",counts[list.id] || ""));
  if(list.kind==="quick")return b;
  const row=el("div","personal-list-row");
  const more=button("list-menu","「"+list.name+"」的更多操作","more","icon-button list-more");
  more.dataset.id=list.id;more.setAttribute("aria-haspopup","menu");
  b.title=list.name+" · 拖动调整顺序";
  b.firstElementChild.append(icon("grip"));
  row.append(b,more);
  return row;
}
function renderHeader() {
  const counts={}; for(const t of state.tasks) if(!t.done) counts[t.list_id]=(counts[t.list_id]||0)+1;
  $("#quick-nav").replaceChildren(...state.lists.filter(l=>l.kind==="quick").map(l=>navItem(l,counts)));
  $("#list-nav").replaceChildren(...state.lists.filter(l=>l.kind!=="quick").map(l=>navItem(l,counts)));
  $("#archive-count").textContent=state.archive_count || "";
  const todayControl = $("#open-today");
  todayControl.classList.toggle("active", todayActive);
  if (todayActive) todayControl.setAttribute("aria-current", "page");
  else {
    todayControl.removeAttribute("aria-current");
    updateTodayBadge();
  }
  $("#export-link").hidden = todayActive;
  if (todayActive) {
    $("#breadcrumb").textContent = "今天";
    document.title = "今天 · Outline Todo";
    return;
  }
  const list=listById(activeList); if (!list) return;
  const quick=list.kind==="quick";
  $("#breadcrumb").textContent=quick ? "随手记" : "我的清单";
  $("#list-symbol").replaceChildren(icon(quick ? "quick":"list"));
  $("#list-title").textContent=list.name;
  document.title=list.name+" · Outline Todo";
  $("#export-link").href="/api/lists/"+encodeURIComponent(activeList)+"/markdown";
  const items=activeTasks(), done=items.filter(t=>t.done).length;
  const progress=el("span","progress-track"), bar=el("span","progress-value");
  bar.style.width=(items.length ? done/items.length*100 : 0)+"%";bar.style.display="block";progress.append(bar);
  $("#list-summary").replaceChildren(progress,document.createTextNode(done+" / "+items.length+" 项已完成"));
  $("#clear-done").hidden=!done;
  $("#filters").replaceChildren(...[["all","全部",items.length],["open","待办",items.length-done],["done","已完成",done]].map(([key,title,n])=>{
    const b=button("filter",title,null,"filter",title);b.dataset.filter=key;b.setAttribute("aria-pressed",String(filter===key));b.append(el("span","filter-count",n));return b;
  }));
  const branches=new Set(items.filter(t=>t.parent_id).map(t=>t.parent_id));
  const collapseAll=[...branches].some(id=>!collapsed.has(id));
  const fold=$("#fold-all");fold.hidden=!branches.size||filter!=="all";fold.lastElementChild.textContent=collapseAll?"全部折叠":"全部展开";
}
function taskTitle(task) {
  const title=el("div","task-title");
  title.dataset.act="edit";title.tabIndex=0;title.setAttribute("aria-label","编辑事项 "+task.title);
  title.append(formatText(task.title));
  return title;
}
function editArea(e) {
  const field=el("textarea","task-edit");
  field.value=e.text;field.rows=1;field.spellcheck=false;field.setAttribute("aria-label","事项名称");field.placeholder="输入事项名称";
  if (e.titleHeight !== undefined) {
    field.classList.add("task-edit-fixed");
    field.style.height = e.titleHeight + "px";
  }
  field.addEventListener("compositionstart",()=>{e.composing=true;clearTimeout(saveTimer);});
  function trackChange() {
    if (e.text !== field.value) e.deadlinePending = true;
    e.text = field.value;
  }
  field.addEventListener("compositionend",()=>{e.composing=false;trackChange();scheduleSave(e);});
  field.addEventListener("input",()=>{trackChange();autoHeight(field);if(!e.composing)scheduleSave(e);});
  field.addEventListener("paste",event=>{
    const images=clipboardImages(event);
    if(images.length){
      event.preventDefault();
      enqueue(async()=>{
        await saveText(e);
        if(!e.id){toast("先输入事项名称，再粘贴截图");return;}
        await uploadFiles(e.id,images);
      });
      return;
    }
    const pasted=event.clipboardData?.getData("text/plain");
    if(!pasted||!/[\r\n]/.test(pasted))return;
    event.preventDefault();
    const lines=pasted.split(/\r\n|[\r\n]/).filter(line=>line.trim());
    if(lines.length<2){
      // A single line wrapped by the clipboard stays one title.
      field.setRangeText(pasted.replace(/(?:\r\n|[\r\n])+/g," ").trim(),field.selectionStart,field.selectionEnd,"end");
      field.dispatchEvent(new Event("input",{bubbles:true}));
      return;
    }
    clearTimeout(saveTimer);
    enqueue(()=>pasteOutline(e,pasted));
  });
  return field;
}
function supporting(task, main, previews) {
  const info=el("div","ancillary"); let used=false;
  if (task.due_at) {
    const deadline = button("task-deadline", "调整截止时间", "clock", "deadline-badge");
    deadline.append(deadlineTime(task.due_at, task.done));
    info.append(deadline);used=true;
  }
  if (!task.done && task.snoozed_until) {
    const label = "稍后安排 · " + formatSnoozeDate(task.snoozed_until);
    const badge = button("task-snooze", label, "clock", "snooze-badge", label);
    badge.dataset.id = task.id;
    info.append(badge);used=true;
  }
  const files=task.attachments || [], text=task.notes || "";
  if (text || files.length) {
    const detail=button("details","查看备注或附件",files.length ? "paperclip" : "note","detail-toggle",files.length ? "附件 "+files.length+(text?" · 备注":"") : "备注");
    detail.setAttribute("aria-expanded",String(expandedDetails.has(task.id)));info.append(detail);used=true;
  }
  if (used) main.append(info);
  if (!expandedDetails.has(task.id)) return;
  if(text) {const n=el("div","detail-text");n.append(formatText(text));main.append(n);}
  const tools=el("div","detail-tools");
  tools.append(button("edit-notes",text?"编辑备注":"添加备注","pencil","detail-edit",text?"编辑备注":"添加备注"),
    button("attach","添加附件","paperclip","detail-edit","添加附件"));
  for(const f of files) {
    const href="/api/attachments/"+encodeURIComponent(f.id);
    const item=el("div","attachment-item");
    if (/\.(png|jpg|jpeg|gif|webp|avif)$/i.test(f.name)) {
      let preview=previews.get(f.id);
      if (!preview) {
        preview=button("preview-image","查看原图",null,"image-preview");
        preview.dataset.file=f.id;
        const img=el("img","detail-image");img.loading="lazy";img.src=href;img.alt=f.name;
        preview.append(img);
      }
      item.append(preview);
    }else{
      const a=el("a","attachment-link",f.name);a.href=href;a.download=f.name;item.append(a);
    }
    const remove=button("delete-attachment","删除附件「"+f.name+"」","x","icon-button attachment-remove");
    remove.dataset.file=f.id;
    item.append(remove);
    main.append(item);
  }
  main.append(tools);
}
function renderTree() {
  const tree=$("#task-tree");
  const keepNotesOpen = tree.dataset.list === activeList && $("#notes .notes-card")?.open;
  // Reuse loaded previews so their height is available when restoring the viewport.
  const previews = new Map([...tree.querySelectorAll(".image-preview")].map(preview => [preview.dataset.file,preview]));
  tree.dataset.list=activeList || "";
  const list=listById(activeList);if(!list){tree.replaceChildren();return;}
  const items=activeTasks(), map=new Map();
  for(const t of items){if(!map.has(t.parent_id)) map.set(t.parent_id,[]);map.get(t.parent_id).push(t);}
  for(const children of map.values())children.sort((a,b)=>a.position-b.position);
  const show=new Set();
  for(const t of items) if(filter==="all" || (filter==="done")===!!t.done || t.id===editing?.id){
    let entry=t;
    while(entry&&!show.has(entry.id)){show.add(entry.id);entry=taskById(entry.parent_id);}
  }
  function group(parent,depth) {
    const ul=el("ul",depth?"task-group task-children":"task-group");
    let rows=(map.get(parent)||[]).filter(t=>show.has(t.id));
    if(editing?.transient&&!editing.id && editing.list===activeList && editing.parent===parent) {
      rows=rows.slice();
      const ref=editing.after ? rows.findIndex(t=>t.id===editing.after) : -1;
      const index=editing.atStart ? 0 : (ref<0 ? rows.length : ref+1);
      rows.splice(index,0,{draft:true,id:"__draft",title:"",done:false});
    }
    for(const t of rows){
      const children=(map.get(t.id)||[]).some(child=>show.has(child.id)) || (!editing?.id && editing?.parent===t.id);
      const open=!(filter==="all" ? collapsed : filteredFolds).has(t.id);
      const li=el("li","task-node depth-"+depth+(t.done?" is-done":"")+(t.draft?" draft":""));li.dataset.id=t.id;
      const row=el("div","task-row");
      const grip=el("span","task-grip");
      if(!t.draft){grip.append(icon("grip"));grip.title="拖动调整位置";}
      grip.setAttribute("aria-hidden","true");row.append(grip);
      if(children){
        const fold=button("fold",open?"折叠子事项":"展开子事项","chevron","row-chevron");
        fold.setAttribute("aria-expanded",String(open));row.append(fold);
      } else row.append(el("span","row-chevron"));
      const cb=button("check",t.done?"标为待办":"标为完成","check","task-check");
      cb.setAttribute("role","checkbox");cb.setAttribute("aria-checked",String(!!t.done));cb.disabled=!!t.draft;row.append(cb);
      const main=el("div","task-main");
      if(t.draft || editing?.id===t.id){main.append(editArea(editing));}
      else main.append(taskTitle(t));
      if(!t.draft)supporting(t,main,previews);
      row.append(main);
      if(!t.draft) {
        const actions=el("div","row-actions");
        actions.append(button("add-child","添加子事项","child","icon-button child-action"),button("menu","更多操作","more","icon-button"));row.append(actions);
      }
      li.append(row);
      if(children&&open)li.append(group(t.id,depth+1));ul.append(li);
    }
    return ul;
  }
  const root=group(null,0);tree.replaceChildren(root);
  if(!root.children.length){
    const box=el("div","empty"),symbol=el("span","empty-symbol");symbol.append(icon(list.kind==="quick"?"quick":"list"));
    const name=filter==="done"?"还没有已完成事项":filter==="open"?"没有待办事项":list.kind==="quick"?"随手记是空的":"这份清单还没有事项";
    box.append(symbol,el("strong","",name));
    if(filter==="all")box.append(document.createTextNode(list.kind==="quick"?"把临时想到的事情记在这里。":"添加第一条事项，就可以开始拆分子任务。"));
    tree.append(box);
  }
  if (filter!=="done") {
    const add = button("add-task","添加事项","plus","add-inline","添加事项");
    // Keep the bottom of the list in place while a draft is open.
    if (editing?.transient) add.style.visibility = "hidden";
    tree.append(add);
  }
  $("#notes").replaceChildren();
  if(list.notes){
    const notes=el("details","notes-card"),summary=el("summary","","清单备注"),body=el("div","detail-text");
    notes.open = Boolean(keepNotesOpen);
    body.append(formatText(list.notes));notes.append(summary,body);$("#notes").append(notes);
  }
  const field = tree.querySelector(".task-edit");
  if (field) autoHeight(field);
}
function render(view = todayActive ? null : captureViewport()) {
  closeMenu();
  $("#list-view").hidden = todayActive;
  $("#today-view").hidden = !todayActive;
  renderHeader();
  if (todayActive) renderTodayView(); else renderTree();
  if (view) restoreViewport(view);
}

function pathFor(id){return "/api/tasks/"+encodeURIComponent(id);}
function hideSidebar(){$("#sidebar").classList.remove("open");$("#side-backdrop").hidden=true;}
async function selectList(id, nextFilter){
  await finishEdit();
  const list = listById(id);
  if (!list) return;
  rememberViewScroll();
  todayActive = false;
  localStorage.removeItem("todo.view");
  activateList(list, nextFilter);hideSidebar();render(null);
  $("#document-scroll").scrollTop=savedScroll.get(id)||0;
}
function rememberViewScroll() {
  const top = $("#document-scroll").scrollTop;
  if (todayActive) todayScroll = top;
  else savedScroll.set(activeList, top);
}
async function selectToday() {
  if (todayActive) { hideSidebar(); return; }
  await finishEdit();
  rememberViewScroll();
  await refresh();
  todayActive = true;
  localStorage.setItem("todo.view", "today");
  hideSidebar();
  render(null);
  $("#document-scroll").scrollTop = todayScroll;
  $("#today-title").focus({preventScroll:true});
}
async function jumpToTask(id) {
  await refresh();
  const task = taskById(id);
  if (!task) {
    render();
    toast("这条事项已移出当前清单");
    return;
  }
  openAncestors(taskById(task.parent_id));
  await selectList(task.list_id, filterForTask(task));
  const row = $(rowSelector(id));
  if (row) locateSearchRow(row, row.querySelector(".task-title"));
}
function rowSelector(id){
  return id ? `.task-node[data-id="${CSS.escape(id)}"] > .task-row` : null;
}
function renderEditor(caret, anchor, reveal = true) {
  const view = captureViewport(anchor);
  render(null);
  focusEditor(caret, reveal, view);
}
function startDraft(list,parent=null){
  if(filter==="done") {
    filter = "all";
    filteredFolds.clear();
  }
  if(parent){openAncestors(taskById(parent));}
  editing=newEditor(null,list,parent);
  editing.atStart=parent!==null;
  renderEditor(0,rowSelector(parent));
}
async function beginEdit(id,caret,reveal=true){
  if(editing?.id===id&&$(".task-edit")){focusEditor(caret,reveal);return;}
  const previous=editing;
  await finishEdit();
  const t=taskById(id);if(!t)return;
  const title=$(rowSelector(id)+" .task-title");
  if(!title)return;
  const view = captureViewport(rowSelector(id));
  const oldField=$(".task-edit");
  const previousTask=previous?.id ? taskById(previous.id) : null;
  editing=newEditor(t);
  editing.titleHeight = title.getBoundingClientRect().height;
  if(previous && (previous.transient || previous.deadlineChanged || !previousTask)){
    // A saved draft needs its row controls; an empty draft or a removed item must disappear.
    render(null);
  }else{
    if(oldField && previousTask)oldField.replaceWith(taskTitle(previousTask));
    const field = editArea(editing);
    title.replaceWith(field);
    autoHeight(field);
  }
  focusEditor(caret, reveal, view);
}
function siblingsBefore(e){
  const group=siblings(e.list,e.parent);
  if(e.id){const i=group.findIndex(t=>t.id===e.id);return i>0?group[i-1]:null;}
  if(e.atStart)return null;
  return e.after ? taskById(e.after) : group.at(-1);
}
async function changeIndent(e,reverse){
  await saveText(e);
  const previous=reverse?null:siblingsBefore(e);
  const parent=e.parent?taskById(e.parent):null;
  if((reverse&&!parent)||(!reverse&&!previous)){
    toast(reverse?"这已经是顶层事项":"前面还没有同级事项");return;
  }
  const nextParent=reverse?parent.parent_id:previous.id;
  const nextAfter=reverse?parent.id:null;
  const atStart=!reverse && (filter==="all" ? collapsed : filteredFolds).has(previous.id);
  if(e.id){
    await api(pathFor(e.id)+"/move","POST",{list_id:e.list,parent_id:nextParent,after_id:nextAfter,at_start:atStart});
    await refresh();
  }
  if(!reverse)openAncestors(previous);
  e.parent=nextParent;e.after=nextAfter;e.atStart=atStart;
  const caret=$(".task-edit")?.selectionStart;
  if(editing===e)renderEditor(caret,atStart ? rowSelector(nextParent) : null);
}
async function editorKey(e,key,shift){
  if(key==="Tab"){
    await changeIndent(e,shift);
  }else if(key==="Escape"){
    await closeTaskEditor(true);
  }
}
// Move focus before waiting for SQLite so characters typed just after Enter belong to the new row.
function enterSibling(e,field){
  if(!e.text.trim()&&!e.id)return;
  clearTimeout(saveTimer);
  const oldLi=field.closest(".task-node");
  const view = captureViewport(rowSelector(e.id));
  const previousTitle=el("div","task-title");
  previousTitle.append(formatText(e.text.trim()||e.synced));
  field.replaceWith(previousTitle);
  oldLi.classList.remove("draft");
  const next=newEditor(null,e.list,e.parent,e.id);
  next.beforeEntry=e;
  editing=next;
  const li=el("li",oldLi.className.replace(/\bis-done\b/g,"")+" draft");
  li.dataset.id="__draft";
  const row=el("div","task-row"), main=el("div","task-main");
  const check=button("check","标为完成","check","task-check");check.disabled=true;
  main.append(editArea(next));row.append(el("span","row-chevron"),check,main);
  li.append(row);oldLi.after(li);
  autoHeight(main.firstElementChild);
  focusEditor(0, true, view);
  enqueue(async()=>{
    await saveText(e, true);
    if(e.id){next.parent=e.parent;next.after=e.id;next.beforeEntry=null;}
    if(editing!==next||next.composing)return;
    const caret=$(".task-edit")?.selectionStart;
    // Enter already revealed this line. Keep its position when the save completes.
    renderEditor(caret,".task-edit",false);
  });
}
// Appends an action button (such as 撤销) to the current toast.
function toastAction(label, action) {
  const control = el("button", "toast-undo", label);
  control.type = "button";
  control.addEventListener("click", event => {
    event.stopPropagation();
    if (control.disabled) return;
    control.disabled = true;
    clearTimeout(toastTimer);
    $("#toast").hidden = true;
    enqueue(async () => {
      await finishEdit();
      await action();
    });
  });
  $("#toast").append(control);
}
function focusTitle(id) {
  const title = id && $(rowSelector(id) + " .task-title");
  if (!title) return;
  title.focus({preventScroll:true});
  title.closest(".task-row").scrollIntoView({block:"nearest"});
}
async function pasteOutline(e, text) {
  await saveText(e, true);
  const destination = e.id ? {list_id:e.list, parent_id:e.parent, after_id:e.id}
    : {list_id:e.list, parent_id:e.parent, after_id:e.after, at_start:Boolean(e.atStart && !e.after)};
  const {ids} = await api("/api/tasks/paste", "POST", {...destination, text});
  if (editing === e) editing = null;
  if (destination.parent_id) openAncestors(taskById(destination.parent_id));
  await refresh();
  if (filter === "done") filter = "all";
  render();
  focusTitle(ids.at(-1));
  toast("已粘贴 " + ids.length + " 条事项", 9000);
  toastAction("撤销", async () => {
    await api("/api/tasks/undo-paste", "POST", {ids});
    await refresh();
    render();
    toast("已撤销粘贴");
  });
}
const MAX_UPLOAD = 12 * 1024 * 1024;
const clipboardImages = event => [...(event.clipboardData?.files || [])].filter(file => file.type.startsWith("image/"));
function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("读取「" + file.name + "」失败"));
    reader.readAsDataURL(file);
  });
}
function uploadName(file) {
  // Browsers name every pasted screenshot "image.png"; give it a findable name instead.
  if (file.name && file.name !== "image.png") return file.name;
  const now = new Date(), pad = n => String(n).padStart(2, "0");
  const stamp = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " "
    + pad(now.getHours()) + "." + pad(now.getMinutes()) + "." + pad(now.getSeconds());
  return "截图 " + stamp + "." + (file.type.split("/")[1] || "png");
}
async function uploadFiles(taskId, files) {
  let added = 0, failure = "";
  for (const file of files) {
    try {
      if (file.size > MAX_UPLOAD) throw new Error("「" + file.name + "」超过 12 MB");
      await api(pathFor(taskId) + "/attachments", "POST",
        {name:uploadName(file), mime_type:file.type || "application/octet-stream", data:await fileBase64(file)});
      added++;
    } catch (error) {
      failure ||= error.message || "无法添加附件";
    }
  }
  if (added) {
    expandedDetails.add(taskId);
    await refresh();
    const field = $(".task-edit");
    if (editing && field) renderEditor(field.selectionStart, rowSelector(editing.id), false);
    else { render(); focusTitle(taskId); }
  }
  if (failure) toast((added ? "已添加 " + added + " 个附件。": "") + failure, 6500);
  else if (added) toast(added > 1 ? "已添加 " + added + " 个附件" : "已添加附件");
}
async function deleteTask(t) {
  const {token} = await api(pathFor(t.id), "DELETE");
  expandedDetails.delete(t.id);
  await refresh();
  render();
  toast("已删除「" + t.title + "」", 9000);
  toastAction("撤销", async () => {
    await api("/api/tasks/restore", "POST", {token});
    await refresh();
    render();
    focusTitle(t.id);
    toast("已恢复「" + t.title + "」");
  });
}
async function clearDone(listId) {
  const list = listById(listId);
  if (!list) return;
  const result = await api("/api/lists/" + encodeURIComponent(listId) + "/clear-done", "POST", {});
  await refresh();
  render();
  if (!result.count) { toast("没有可清理的事项：只会清理自身和所有子项都已完成的顶层事项"); return; }
  toast("已清理「" + list.name + "」的 " + result.count + " 项已完成事项", 9000);
  toastAction("撤销", async () => {
    await api("/api/tasks/restore", "POST", {token:result.token});
    await refresh();
    render();
    toast("已恢复 " + result.count + " 项");
  });
}
function notesDialog(t) {
  const area = el("textarea", "notes-input");
  area.value = t.notes || "";
  area.rows = 9;
  area.spellcheck = false;
  area.placeholder = "记录进展、参考链接或说明。支持 **加粗**、`代码` 和链接";
  area.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); $("#dialog-form").requestSubmit(); }
  });
  $("#dialog").classList.add("wide-dialog");
  showDialog("编辑备注", field("「" + t.title + "」", area), async () => {
    const notes = area.value.replace(/\s+$/, "");
    if (notes === (t.notes || "")) return;
    await api(pathFor(t.id), "PATCH", {notes});
    t.notes = notes;
    if (notes) expandedDetails.add(t.id);
    render();
    toast(notes ? "已保存备注" : "已清空备注");
  }, "保存");
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}
// Keyboard control for a focused (not edited) task title. Returns true when the key was handled.
function handleTitleKey(ev) {
  const title = ev.target;
  if (!title.classList?.contains("task-title") || ev.metaKey || ev.ctrlKey) return false;
  const node = title.closest(".task-node");
  const id = node?.dataset.id;
  const t = taskById(id);
  if (!t) return false;
  const key = ev.key;
  const vertical = key === "ArrowDown" || key === "ArrowUp";
  if (vertical && ev.altKey) {
    const adjacent = adjacentItem("task", id, key === "ArrowUp" ? -1 : 1);
    if (adjacent) enqueue(async () => { await moveItem("task", id, adjacent.id, key === "ArrowUp" ? "before" : "after"); focusTitle(id); });
    return true;
  }
  if (ev.altKey || ev.shiftKey) return false;
  const titles = [...document.querySelectorAll("#task-tree .task-title")];
  const index = titles.indexOf(title);
  if (vertical) {
    const next = titles[index + (key === "ArrowDown" ? 1 : -1)];
    if (next) focusTitle(next.closest(".task-node").dataset.id);
    return true;
  }
  const fold = node.querySelector(":scope > .task-row > .row-chevron[aria-expanded]");
  if (key === "ArrowRight" || key === "ArrowLeft") {
    const open = fold?.getAttribute("aria-expanded") === "true";
    if (fold && open === (key === "ArrowLeft")) enqueue(async () => { await act("fold", fold, id); focusTitle(id); });
    else if (key === "ArrowRight") focusTitle(node.querySelector(":scope > .task-group .task-title")?.closest(".task-node").dataset.id);
    else focusTitle(t.parent_id);
    return true;
  }
  const after = action => enqueue(async () => { await act(action, title, id); if (!document.querySelector("dialog[open]")) focusTitle(id); });
  const lower = key.toLowerCase();
  if (key === " ") after("check");
  else if (lower === "t" && !t.done) after(isSnoozed(t) ? "snooze-restore" : t.today_on === localTodayKey() ? "today-unpin" : "today-pin");
  else if (lower === "d") enqueue(() => act("task-deadline", title, id));
  else if (lower === "n") enqueue(() => act("edit-notes", title, id));
  else if (key === "Delete" || key === "Backspace") {
    const neighbour = (titles[index + 1] || titles[index - 1])?.closest(".task-node").dataset.id;
    enqueue(async () => { await act("delete", title, id); if (!$("#dialog").open) focusTitle(taskById(id) ? id : neighbour); });
  } else return false;
  return true;
}
function showDialog(title,body,action,submitLabel){
  dialogAction=action;$("#dialog-title").textContent=title;$("#dialog-body").replaceChildren(body);
  const actions=$("#dialog-actions");actions.replaceChildren();
  if(action)actions.append(button("close-dialog","取消",null,"secondary","取消"));
  const ok=el("button",action?"primary":"secondary",submitLabel||"确定");ok.type="submit";actions.append(ok);
  $("#dialog").showModal();
  const first=$("#dialog-body input, #dialog-body select");if(first)first.focus();
}
function field(label,control){
  const wrap=el("label","form-field",label);wrap.append(control);return wrap;
}
function listNameDialog(list){
  const input=el("input");input.name="listName";input.required=true;input.maxLength=200;input.placeholder="例如：读书计划";input.autocomplete="off";
  input.value=list?.name || "";
  input.addEventListener("input",()=>input.setCustomValidity(input.value.trim() ? "" : "请输入清单名称"));
  showDialog(list ? "重命名清单" : "新建清单",field("清单名称",input),async()=>{
    const name=input.value.trim();
    if(list){
      if(name!==list.name){
        const result=await api("/api/lists/"+encodeURIComponent(list.id),"PATCH",{name});
        listById(list.id).name=result.name;
        renderHeader();
      }
      return;
    }
    const {id}=await api("/api/lists","POST",{name});await refresh();await selectList(id);
    startDraft(id);
  },list ? "保存" : "创建清单");
  if(list){
    input.select();
    $("#dialog").addEventListener("close",()=>{
      $(`[data-act="list-menu"][data-id="${CSS.escape(list.id)}"]`)?.focus({preventScroll:true});
    },{once:true});
  }
}
function descendantIds(id){
  const result=new Set([id]),stack=[id];
  const root=taskById(id);
  if(!root)return result;
  // A subtree always lives in its root's list.
  while(stack.length){
    const parent=stack.pop();
    for(const t of childIndex.get(childKey(root.list_id,parent))||[])if(!result.has(t.id)){result.add(t.id);stack.push(t.id);}
  }
  return result;
}
function moveDialog(t) {
  const box=el("div"),lists=el("select"),parents=el("select");
  lists.name="targetList";parents.name="targetParent";
  for(const l of state.lists)lists.add(new Option(l.name,l.id));
  lists.value=t.list_id;
  const block=descendantIds(t.id);
  function populate(){
    parents.replaceChildren(new Option("清单顶层",""));
    function walk(parent,depth){
      for(const dest of siblings(lists.value,parent)){
        if(block.has(dest.id))continue;
        const opt=new Option("　".repeat(Math.min(depth,15))+dest.title,dest.id);
        parents.add(opt);walk(dest.id,depth+1);
      }
    }
    walk(null,0);
    if(lists.value===t.list_id&&t.parent_id)parents.value=t.parent_id;
  }
  lists.addEventListener("change",populate);populate();
  box.append(field("目标清单",lists),field("放到哪个事项下面",parents));
  showDialog("移动事项",box,async()=>{
    const newList=lists.value,parent=parents.value||null;
    if(newList===t.list_id&&parent===t.parent_id){return;}
    await api(pathFor(t.id)+"/move","POST",{list_id:newList,parent_id:parent});await refresh();
    const movedTask = taskById(t.id);
    activateList(listById(newList), movedTask ? filterForTask(movedTask) : undefined);
    if(parent)openAncestors(taskById(parent));render();
    requestAnimationFrame(()=>[...document.querySelectorAll(".task-node")].find(n=>n.dataset.id===t.id)?.scrollIntoView({block:"nearest"}));
    toast("已移到「"+(parent?taskById(parent)?.title:listById(newList)?.name)+"」");
  },"移动");
}
// Deletes are undoable, so only a subtree asks for confirmation first.
async function deleteDialog(t){
  const count=descendantIds(t.id).size-1;
  if(!count){await deleteTask(t);return;}
  const message=el("p","", "删除「"+t.title+"」及其 "+count+" 个子事项？删除后可在提示中撤销。");
  showDialog("删除事项",message,()=>deleteTask(t),"删除");
}
function helpDialog(){
  const body=el("div");
  const groups=[
    ["编辑事项",[["新增同级事项","Enter"],["缩进为上一事项的子项","Tab"],["提升一个层级","Shift Tab"],["结束编辑","Esc"],
      ["标题末尾写「空格 + 明天 18:00」设截止时间","明天 / 周五 / 12月9日"],["粘贴多行文字，按行和缩进拆成多条事项","⌘V"],["粘贴截图作为附件","⌘V"]]],
    ["选中事项时",[["上下移动焦点","↑ ↓"],["折叠或展开 / 回到上级","← →"],["调整顺序","⌥↑ ⌥↓"],["标为完成","Space"],
      ["加入今天","T"],["设置截止时间","D"],["编辑备注","N"],["删除（可撤销）","Delete"],["开始编辑","Enter"]]],
    ["全局",[["跨清单搜索","⌘K"],["打开清单或事项菜单","Shift F10"]]],
  ];
  for(const [heading,items] of groups){
    body.append(el("h3","shortcut-group",heading));
    for(const [caption,keys] of items){
      const row=el("div","shortcut");row.append(el("span","",caption),el("kbd","",keys));body.append(row);
    }
  }
  $("#dialog").classList.add("wide-dialog");
  showDialog("键盘快捷键",body,null,"知道了");
}
async function act(name,control,id){
  if(name==="close-dialog"){$("#dialog").close();return;}
  if(name==="sidebar"){$("#sidebar").classList.add("open");$("#side-backdrop").hidden=false;return;}
  if(name==="select-list"){await selectList(control.dataset.list);return;}
  if(name==="today"){await selectToday();return;}
  if(name==="open-archive"){
    if(editing){await finishEdit();render();}
    closeMenu();await showArchive();return;
  }
  if(name==="rename-list"){
    const list=listById(id);
    if(!list)return;
    if(editing){await finishEdit();render();}
    closeMenu();listNameDialog(list);return;
  }
  if(name==="menu" || name==="list-menu"){
    await requestMenu(name==="menu" ? "task" : "list",id);return;
  }
  if(name==="edit-title"){closeMenu();await beginEdit(id,undefined,false);return;}
  if(name==="item-up" || name==="item-down"){
    const kind=control.dataset.kind;
    const adjacent=adjacentItem(kind,id,name==="item-up" ? -1 : 1);
    closeMenu();
    if(adjacent)await moveItem(kind,id,adjacent.id,name==="item-up" ? "before" : "after",true);
    return;
  }
  await finishEdit();closeMenu();
  const t=id?taskById(id):null;
  switch(name){
    case "archive-list":await archiveList(id);break;
    case "undo-archive":await undoArchive(id,control.dataset.returnFrom);break;
    case "add-task":startDraft(activeList);break;
    case "add-child":if(t)startDraft(t.list_id,t.id);break;
    case "add-list":listNameDialog();break;
    case "check":{
      if(!t)break;
      await api(pathFor(t.id),"PATCH",{done:!t.done});t.done=!t.done;render();
      // A task completed from 今天 disappears from view, so offer a way back.
      if(todayActive&&t.done){
        toast("已完成「"+t.title+"」",7000);
        toastAction("撤销",async()=>{
          await api(pathFor(t.id),"PATCH",{done:false});
          const task = taskById(t.id);
          if (task) task.done = false;
          render();
          $("[data-act=check][data-id='" + CSS.escape(t.id) + "']")?.focus({preventScroll:true});
        });
      }
      break;
    }
    case "edit-notes":if(t)notesDialog(t);break;
    case "clear-done":await clearDone(id||activeList);break;
    case "delete-attachment":{
      const file=t?.attachments?.find(f=>f.id===control.dataset.file);
      if(!file)break;
      showDialog("删除附件",el("p","","删除附件「"+file.name+"」？删除后无法恢复。"),async()=>{
        await api("/api/attachments/"+encodeURIComponent(file.id),"DELETE");await refresh();render();toast("已删除附件");
      },"删除");
      break;
    }
    case "fold":{
      const target=filter==="all"?collapsed:filteredFolds;
      if(target.has(id))target.delete(id);else target.add(id);
      putCollapse();render();break;
    }
    case "fold-all":{
      const branches=new Set(activeTasks().map(t=>t.parent_id).filter(Boolean));
      const fold=[...branches].some(x=>!collapsed.has(x));
      for(const x of branches)if(fold)collapsed.add(x);else collapsed.delete(x);
      putCollapse();render();break;
    }
    case "filter":
      filter=control.dataset.filter;
      if (activeList) localStorage.setItem(listFilterKey(activeList), filter);
      filteredFolds.clear();render();break;
    case "schedule":await refresh();render();showSchedule();break;
    case "schedule-jump":$("#dialog").close();await jumpToTask(id);break;
    case "today-jump":await jumpToTask(id);break;
    case "task-snooze":if(t && !t.done)showSnooze(t);break;
    case "snooze-until":
    case "snooze-restore":
    case "snooze-clear":{
      const dialog = control.closest("#dialog");
      if (!t || t.done || (dialog && !dialog.open)) break;
      const key = localTodayKey();
      const until = name === "snooze-until" ? control.dataset.until : null;
      if (name === "snooze-until" && (!until || until <= key)){
        showSnooze(t);
        toast("日期已切换，请重新选择");
        break;
      }
      const fields = {snoozed_until: until};
      if (name === "snooze-restore") fields.today_on = key;
      await api(pathFor(id), "PATCH", fields);
      if (dialog?.open) dialog.close();
      await refresh();
      render();
      toast(until ? "已安排到" + formatSnoozeDate(until)
        : name === "snooze-restore" ? "已恢复到今天" : "已清除稍后安排");
      break;
    }
    case "today-pin":
    case "today-unpin":{
      if(!t || t.done)break;
      const add = name === "today-pin";
      await api(pathFor(id), "PATCH", {today_on: add ? localTodayKey() : null});
      await refresh();
      render();
      if (add) toast("已加入今天");
      else if (todayTasks().some(task => task.id === id)) toast("已取消手动加入，该事项仍在今天");
      else toast("已从今天移除");
      break;
    }
    case "task-deadline":if(t)showDeadlineEditor(t);break;
    case "preview-image":{
      const file=t?.attachments?.find(f=>f.id===control.dataset.file);
      if(!file)break;
      const image=el("img","full-image");image.src="/api/attachments/"+encodeURIComponent(file.id);image.alt=file.name;
      $("#dialog").classList.add("image-dialog");showDialog("参考图片",image,null,"关闭");break;
    }
    case "details":
      if(expandedDetails.has(id))expandedDetails.delete(id);else expandedDetails.add(id);render();break;
    case "move":if(t)moveDialog(t);break;
    case "delete":if(t)await deleteDialog(t);break;
    case "help":helpDialog();break;
  }
}
document.addEventListener("click",ev=>{
  if(ev.target.closest("#theme-control,#archive-dialog,#search-trigger,#search-dialog"))return;
  const control=ev.target.closest("[data-act]");
  const link=ev.target.closest("a");
  if(link){
    if(link.id==="export-link" && (editing||running)){
      ev.preventDefault();
      enqueue(async()=>{
        await finishEdit();render();
        const download=el("a");download.href=link.href;download.download="";download.click();
      });
    }
    return;
  }
  if(control?.dataset.act==="import"){$("#import-file").click();return;}
  if(!ev.target.closest("#row-menu")&&control?.dataset.act!=="menu")closeMenu();
  if(!control){
    if(editing&&!ev.target.closest(".task-edit")&&!ev.target.closest("dialog")){
      enqueue(closeTaskEditor);
    }
    return;
  }
  const id=control.dataset.id||control.closest(".task-node")?.dataset.id;
  if(control.dataset.act==="attach"){
    // Open the picker inside the click so the browser treats it as user initiated.
    closeMenu();
    const picker=$("#attach-file");picker.dataset.task=id;picker.click();
    return;
  }
  if(control.dataset.act==="edit"){
    const pointer=ev.detail>0;
    const caret=pointer?caretAtClick(control,ev):undefined;
    enqueue(()=>beginEdit(id,caret,!pointer));
    return;
  }
  enqueue(()=>act(control.dataset.act,control,id));
});
document.addEventListener("keydown",ev=>{
  if(ev.isComposing||ev.keyCode===229||editing?.composing)return;
  if($("#dialog").open || $("#archive-dialog").open || $("#search-dialog").open)return;
  if(handleMenuKey(ev))return;
  if(ev.target.classList.contains("task-edit")){
    if(["Enter","Tab","Escape"].includes(ev.key)&&!ev.metaKey&&!ev.ctrlKey&&!ev.altKey){
      ev.preventDefault();const e=editing;
      if(e&&ev.key==="Enter")enterSibling(e,ev.target);
      else if(e)enqueue(()=>editorKey(e,ev.key,ev.shiftKey));
    }
    return;
  }
  if(handleTitleKey(ev)){ev.preventDefault();return;}
  if((ev.key==="ArrowDown"||ev.key==="ArrowUp")&&ev.target.closest?.("#today-rows")&&!ev.altKey&&!ev.metaKey&&!ev.ctrlKey&&!ev.shiftKey){
    const rows=[...document.querySelectorAll("#today-rows .today-jump")];
    const current=ev.target.closest(".today-row")?.querySelector(".today-jump");
    rows[rows.indexOf(current)+(ev.key==="ArrowDown"?1:-1)]?.focus();
    ev.preventDefault();return;
  }
  if(ev.key==="Enter"&&ev.target.classList.contains("task-title")){ev.preventDefault();const id=ev.target.closest(".task-node").dataset.id;enqueue(()=>beginEdit(id));}
  if(!todayActive&&ev.key==="Enter"&&(ev.target===document.body||ev.target.id==="task-tree")){ev.preventDefault();enqueue(()=>act("add-task",ev.target));}
});
$("#side-backdrop").addEventListener("click",hideSidebar);
$("#dialog-form").addEventListener("submit",ev=>{
  ev.preventDefault();const form=ev.currentTarget;if(!form.reportValidity())return;
  const action=dialogAction,submit=form.querySelector('[type="submit"]');submit.disabled=true;
  enqueue(async()=>{try{if(action)await action();$("#dialog").close();if(editing)requestAnimationFrame(()=>focusEditor());}finally{submit.disabled=false;}});
});
$("#dialog").addEventListener("close",()=>{dialogAction=null;$("#dialog").classList.remove("image-dialog","wide-dialog");});
$("#attach-file").addEventListener("change",ev=>{
  const files=[...(ev.target.files||[])],taskId=ev.target.dataset.task;ev.target.value="";
  if(files.length&&taskId)enqueue(()=>uploadFiles(taskId,files));
});
// Pasting a screenshot while a task title is selected attaches it to that task.
document.addEventListener("paste",ev=>{
  if(!ev.target.classList?.contains("task-title"))return;
  const images=clipboardImages(ev),id=ev.target.closest(".task-node")?.dataset.id;
  if(!images.length||!taskById(id))return;
  ev.preventDefault();
  enqueue(()=>uploadFiles(id,images));
});
$("#import-file").addEventListener("change",ev=>{
  const file=ev.target.files?.[0];ev.target.value="";if(!file)return;
  enqueue(async()=>{
    await finishEdit();const markdown=await file.text();
    const result=await api("/api/import","POST",{name:file.name.replace(/\.(md|markdown)$/i,""),markdown});
    await refresh();
    const imported=result.id||result.list_id;
    if(!listById(imported)){render();await showArchive(imported);return;}
    await selectList(imported);toast("已导入 Markdown 清单");
  });
});
$("#document-scroll").addEventListener("scroll",()=>closeMenu(),{passive:true});
window.addEventListener("resize",()=>{closeMenu();const f=$(".task-edit");if(f)autoHeight(f);});
window.addEventListener("pagehide",()=>{
  const e=editing;if(!e||!e.text.trim()||e.text.trim()===e.synced)return;
  // A pending creation has no id until acknowledged; only repeat idempotent title edits here.
  if(e.id)fetch(pathFor(e.id),{method:"PATCH",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({title:e.text.trim()})}).catch(()=>{});
});
window.flushTaskEdits = async () => {
  await chain;
  clearTimeout(saveTimer);
  if(editing?.composing && $(".task-edit")){
    const text = $(".task-edit").value;
    if (editing.text !== text) editing.deadlinePending = true;
    editing.text=text;editing.composing=false;
  }
  await finishEdit();
  return true;
};
async function pollView(){
  if(polling||running||dragSession||$("#dialog").open||!$("#row-menu").hidden||document.hidden)return;
  const at=mutationEpoch;
  const previous=state;
  polling=true;
  let fresh;
  try { fresh=await fetchState(true); }
  finally { polling=false; }
  if(!fresh)return;
  if(running||dragSession||state!==previous||at!==mutationEpoch||$("#dialog").open||!$("#row-menu").hidden)return;
  const data=fresh.data;
  if(JSON.stringify(data)===JSON.stringify(state)){acceptStateTag(fresh.tag);return;}
  const lostSelection=!data.lists.some(list=>list.id===activeList);
  if(lostSelection && editing){
    // Let pending input finish before switching away from an externally archived list.
    if(editing.composing || editing.text.trim()!==editing.synced)return;
    clearTimeout(saveTimer);editing=null;
  }
  state=data;acceptStateTag(fresh.tag);
  if(lostSelection) activateList(fallbackList());
  // List counts can update while typing without replacing the active input.
  if(editing)renderHeader();else render();
}
document.addEventListener("DOMContentLoaded",()=>refresh().then(render).catch(err=>toast(err.message,10000)));
setInterval(()=>pollView().catch(()=>{}),12000);
window.addEventListener("focus",()=>pollView().catch(()=>{}));
