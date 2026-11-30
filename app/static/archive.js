"use strict";

const archiveDialog = $("#archive-dialog");
const archiveSearch = $("#archive-search");
let archiveEntries = [];
let confirmingList = null;
let archiveBusy = false;

function listPath(id) {
  return "/api/lists/" + encodeURIComponent(id);
}

async function archiveList(id) {
  const list = listById(id);
  if (!list || list.kind === "quick") return;
  const personal = state.lists.filter(item => item.kind !== "quick");
  const index = personal.findIndex(item => item.id === id);
  const next = personal[index + 1] || personal[index - 1] || state.lists.find(item => item.kind === "quick");
  const wasSelected = activeList === id;
  await api(listPath(id) + "/archive","POST",{archived:true});
  if (wasSelected) {
    savedScroll.set(id,$("#document-scroll").scrollTop);
    activeList = next.id;
    filter = "all";
    filteredFolds.clear();
  }
  await refresh();
  render();
  if (wasSelected) $("#document-scroll").scrollTop = savedScroll.get(activeList) || 0;
  toast("已归档「" + list.name + "」",9000);
  const undo = button("undo-archive","撤销归档",null,"toast-undo","撤销");
  undo.dataset.id = id;
  if (wasSelected) undo.dataset.returnFrom = activeList;
  $("#toast").append(undo);
  $("#open-archive").focus({preventScroll:true});
}

async function undoArchive(id, returnFrom) {
  await api(listPath(id) + "/archive","POST",{archived:false});
  await refresh();
  if (activeList === returnFrom) await selectList(id);
  else render();
  toast("已恢复「" + listById(id).name + "」");
  const trigger = menuButton("list",id);
  trigger?.focus({preventScroll:true});
}

function archiveButton(action, list, text, cls, glyph) {
  const b = el("button",cls);
  b.type = "button";
  b.dataset.archiveAction = action;
  b.dataset.id = list.id;
  b.setAttribute("aria-label",text + "「" + list.name + "」");
  if (glyph) { b.title = text; b.append(icon(glyph)); }
  else b.textContent = text;
  return b;
}

function renderArchive() {
  const query = archiveSearch.value.trim().toLocaleLowerCase();
  const rows = [];
  for (const list of archiveEntries) {
    if (!list.name.toLocaleLowerCase().includes(query)) continue;
    const row = el("div","archive-row");
    const copy = el("div","archive-copy");
    copy.append(el("strong","",list.name),el("span","",list.task_count + " 项 · 已完成 " + list.done_count + " 项"));
    row.append(copy);
    if (confirmingList === list.id) {
      const warning = el("div","archive-confirm");
      const text = "永久删除本机清单「" + list.name + "」及其中的 " + list.task_count + " 个事项和相关附件？删除后无法恢复。";
      const controls = el("div","archive-confirm-actions");
      controls.append(archiveButton("cancel",list,"取消","secondary"),archiveButton("delete",list,"永久删除","secondary danger"));
      warning.append(el("p","",text),controls);
      row.append(warning);
    } else {
      row.append(archiveButton("restore",list,"恢复","secondary"),archiveButton("confirm",list,"永久删除","icon-button archive-bin","bin"));
    }
    rows.push(row);
  }
  if (!rows.length) rows.push(el("p","archive-empty",archiveEntries.length ? "没有找到匹配的清单" : "还没有已归档的清单"));
  $("#archive-rows").replaceChildren(...rows);
  archiveSearch.hidden = !archiveEntries.length;
}

async function showArchive(importedId) {
  archiveEntries = await api("/api/archive");
  const duplicate = archiveEntries.find(entry => entry.id === importedId);
  archiveSearch.value = duplicate?.name || "";
  confirmingList = null;
  renderArchive();
  $("#archive-status").textContent = duplicate ? "这份 Markdown 已经导入，可恢复对应清单。" : "";
  archiveDialog.showModal();
  (archiveEntries.length ? archiveSearch : $("#close-archive")).focus({preventScroll:true});
}

function focusArchiveAction(action,id) {
  const control = archiveDialog.querySelector('[data-archive-action="' + action + '"][data-id="' + CSS.escape(id) + '"]');
  control?.focus({preventScroll:true});
}

archiveSearch.addEventListener("input",() => {
  confirmingList = null;
  $("#archive-status").textContent = "";
  renderArchive();
});
$("#close-archive").addEventListener("click",() => archiveDialog.close());
archiveDialog.addEventListener("close",() => $("#open-archive").focus({preventScroll:true}));
archiveDialog.addEventListener("cancel",event => {
  if (archiveBusy) { event.preventDefault(); return; }
  if (confirmingList) {
    event.preventDefault();
    const id = confirmingList;
    confirmingList = null;
    renderArchive();
    focusArchiveAction("confirm",id);
  }
});
$("#archive-rows").addEventListener("click",event => {
  const control = event.target.closest("[data-archive-action]");
  if (!control || archiveBusy) return;
  const list = archiveEntries.find(item => item.id === control.dataset.id);
  if (!list) return;
  const action = control.dataset.archiveAction;
  if (action === "confirm" || action === "cancel") {
    confirmingList = action === "confirm" ? list.id : null;
    $("#archive-status").textContent = "";
    renderArchive();
    focusArchiveAction(action === "confirm" ? "cancel" : "confirm",list.id);
    return;
  }
  if (action !== "restore" && (action !== "delete" || confirmingList !== list.id)) return;
  archiveBusy = true;
  control.disabled = true;
  enqueue(async () => {
    try {
      if (action === "restore") await api(listPath(list.id)+"/archive","POST",{archived:false});
      else await api(listPath(list.id),"DELETE",{name:list.name,task_count:list.task_count});
      if ($("#toast [data-act=undo-archive]")?.dataset.id === list.id) $("#toast").hidden = true;
      confirmingList = null;
      archiveEntries = archiveEntries.filter(item => item.id !== list.id);
      renderArchive();
      await refresh();
      render();
      const verb = action === "restore" ? "已恢复" : "已永久删除";
      $("#archive-status").textContent = verb + "「" + list.name + "」";
      if (archiveDialog.open) (archiveEntries.length ? archiveSearch : $("#close-archive")).focus({preventScroll:true});
    } catch (error) {
      $("#archive-status").textContent = error.message;
      confirmingList = null;
      archiveEntries = await api("/api/archive");
      renderArchive();
    } finally {
      control.disabled = false;
      archiveBusy = false;
    }
  });
});
