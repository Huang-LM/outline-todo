"use strict";

function adjacentItem(kind, id, offset) {
  const task = kind === "task" && taskById(id);
  const group = kind === "list" ? state.lists.filter(list => list.kind !== "quick")
    : task ? siblings(task.list_id, task.parent_id) : [];
  const index = group.findIndex(item => item.id === id);
  return index < 0 ? null : group[index + offset];
}

function menuButton(kind, id) {
  return kind === "list" ? document.querySelector('[data-act="list-menu"][data-id="' + CSS.escape(id) + '"]')
    : document.querySelector(rowSelector(id))?.querySelector('[data-act="menu"]');
}

async function moveItem(kind, id, targetId, placement, focusAfter = false) {
  await finishEdit();
  try {
    if (kind === "list") {
      await api("/api/lists/" + encodeURIComponent(id) + "/move", "POST", {target_id:targetId, placement});
    } else {
      const target = taskById(targetId);
      let destination;
      if (placement === "list") {
        destination = {list_id:targetId, parent_id:null};
      } else {
        if (!target) throw new Error("找不到目标事项，请重新选择");
        destination = {list_id:target.list_id, parent_id:target.parent_id};
        if (placement === "child") {
          destination.parent_id = targetId;
          destination.at_start = true;
        } else if (placement === "after") {
          destination.after_id = targetId;
        } else {
          const group = siblings(target.list_id, target.parent_id).filter(item => item.id !== id);
          const previous = group[group.findIndex(item => item.id === targetId) - 1];
          if (previous) destination.after_id = previous.id;
          else destination.at_start = true;
        }
      }
      await api(pathFor(id) + "/move", "POST", destination);
      if (placement === "child") openAncestors(target);
      if (placement === "list") toast("已移到「" + listById(targetId).name + "」");
    }
    await refresh();
  } finally {
    render();
    if (focusAfter) menuButton(kind, id)?.focus({preventScroll:true});
  }
}

function closeMenu(restoreFocus = false) {
  const trigger = menuTrigger;
  menuTrigger = null;
  $("#row-menu").hidden = true;
  trigger?.closest(".menu-active")?.classList.remove("menu-active");
  if (restoreFocus) trigger?.focus({preventScroll:true});
}

async function requestMenu(kind, id, point) {
  if (editing) { await finishEdit(); render(); }
  const trigger = menuButton(kind, id);
  if (!trigger) return;
  closeMenu();
  menuTrigger = trigger;
  const box = $("#row-menu");
  box.replaceChildren();
  const actions = kind === "list" ? [["rename-list","重命名","pencil"]] : [["edit-title","编辑事项","pencil"]];
  if (kind === "task") {
    const task = taskById(id);
    if (task && !task.done) {
      if (isSnoozed(task)) actions.push(["snooze-restore","提前恢复到今天","today"]);
      else actions.push(task.today_on === localTodayKey()
        ? ["today-unpin","取消手动加入今天","x"] : ["today-pin","加入今天","today"]);
      actions.push(["task-snooze","稍后处理…","clock"]);
    }
  }
  actions.push(["item-up","上移","up"], ["item-down","下移","down"]);
  if (kind === "list") actions.push(["clear-done","清理已完成事项","bin"], ["archive-list","归档清单","archive"]);
  if (kind === "task") actions.push(["task-deadline","设置截止时间…","clock"], ["edit-notes","编辑备注…","note"],
    ["attach","添加附件…","paperclip"], ["add-child","添加子事项","child"], ["move","移动到…","move"], ["delete","删除事项","bin"]);
  for (const [action,label,symbol] of actions) {
    const option = button(action,label,symbol,"",label);
    option.dataset.id = id;
    option.dataset.kind = kind;
    option.setAttribute("role","menuitem");
    if (action === "item-up" || action === "item-down")
      option.disabled = !adjacentItem(kind,id,action === "item-up" ? -1 : 1);
    box.append(option);
  }
  trigger.closest(".personal-list-row,.task-row").classList.add("menu-active");
  box.hidden = false;
  const rect = trigger.getBoundingClientRect();
  const x = point ? point.x : rect.right - box.offsetWidth;
  const y = point ? point.y : rect.bottom + 4;
  const above = (point ? point.y : rect.top) - box.offsetHeight - 4;
  box.style.left = Math.max(6, Math.min(x,innerWidth - box.offsetWidth - 6)) + "px";
  box.style.top = Math.max(6,y + box.offsetHeight + 6 > innerHeight ? above : y) + "px";
  box.querySelector("button:enabled").focus({preventScroll:true});
}

function contextItem(element) {
  if (element.closest("input,textarea,a,[contenteditable=true]")) return null;
  const list = element.closest(".personal-list-row");
  if (list) return {kind:"list", id:list.querySelector(".nav-item").dataset.list};
  const task = element.closest(".task-row")?.parentElement;
  if (task && taskById(task.dataset.id)) return {kind:"task", id:task.dataset.id};
  return null;
}

document.addEventListener("contextmenu", event => {
  const item = contextItem(event.target);
  if (!item) return;
  event.preventDefault();
  const point = {x:event.clientX, y:event.clientY};
  enqueue(() => requestMenu(item.kind, item.id, point));
});

function handleMenuKey(event) {
  const menu = $("#row-menu");
  if (!menu.hidden) {
    if (event.key === "Tab") { closeMenu(true); return true; }
    const options = [...menu.querySelectorAll("button:enabled")];
    const index = options.indexOf(document.activeElement);
    if (event.key === "Escape") closeMenu(true);
    else if (event.key === "ArrowDown") options[(index + 1) % options.length].focus();
    else if (event.key === "ArrowUp") options[(index + options.length - 1) % options.length].focus();
    else if (event.key === "Home") options[0].focus();
    else if (event.key === "End") options.at(-1).focus();
    else return false;
    event.preventDefault();
    return true;
  }
  if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return false;
  const item = contextItem(event.target);
  if (!item) return false;
  event.preventDefault();
  enqueue(() => requestMenu(item.kind,item.id));
  return true;
}

$("#sidebar nav").addEventListener("scroll", () => closeMenu(), {passive:true});

function dropAt(drag) {
  const hit = document.elementFromPoint(drag.x,drag.y);
  if (!hit) return null;
  let nav = hit.closest(".nav-item,.personal-list-row");
  if (!nav && drag.kind === "list" && hit.closest("#sidebar nav")) {
    const rows = [...document.querySelectorAll(".personal-list-row")];
    const last = rows.at(-1);
    const bottom = last?.getBoundingClientRect().bottom;
    if (hit.id === "list-nav") nav = rows.find(row => row.getBoundingClientRect().bottom >= drag.y);
    if (!nav && drag.y >= bottom && drag.y <= bottom + 24) nav = last;
  }
  if (nav) {
    const button = nav.matches(".nav-item") ? nav : nav.querySelector(".nav-item");
    const id = button.dataset.list;
    const element = button.closest(".personal-list-row") || button;
    if (drag.kind === "task") {
      return id === taskById(drag.id)?.list_id ? null : {element,id,placement:"list"};
    }
    if (id === drag.id || listById(id)?.kind === "quick") return null;
    const rect = element.getBoundingClientRect();
    return {element,id,placement:drag.y < rect.top + rect.height / 2 ? "before" : "after"};
  }
  if (drag.kind !== "task") return null;
  let node = hit.closest(".task-node");
  if (!node && hit.closest("#task-tree")) {
    const last = document.querySelector("#task-tree > .task-group > .task-node:last-child");
    const bottom = last?.getBoundingClientRect().bottom;
    if (drag.y >= bottom && drag.y <= bottom + 24) node = last;
  }
  if (!node || !taskById(node.dataset.id) || drag.excluded.has(node.dataset.id)) return null;
  const row = node.firstElementChild;
  const rect = row.getBoundingClientRect();
  const title = row.querySelector(".task-main").getBoundingClientRect();
  const height = Math.min(rect.height, 44);
  const y = drag.y - rect.top;
  const nest = y >= height * .28 && y <= height * .72 && drag.x >= title.left;
  const placement = nest ? "child" : y < height / 2 ? "before" : "after";
  return {element:placement === "child" ? row : node,id:node.dataset.id,placement};
}

function updateDrop(drag) {
  const next = dropAt(drag);
  if (next?.element === drag.drop?.element && next?.placement === drag.drop?.placement) return;
  if (drag.drop) delete drag.drop.element.dataset.drop;
  drag.drop = next;
  if (next) next.element.dataset.drop = next.placement;
  drag.hint.textContent = next ? {before:"放在上方",after:"放在下方",child:"移为子项",list:"移入清单"}[next.placement] : "拖动到目标位置";
}

function dragFrame() {
  const drag = dragSession;
  if (!drag?.active) return;
  const hit = document.elementFromPoint(drag.x,drag.y);
  const pane = hit?.closest(drag.kind === "list" ? "#sidebar nav" : "#document-scroll,#sidebar nav");
  if (pane) {
    const r = pane.getBoundingClientRect();
    const edge = Math.min(40,r.height / 4);
    const distance = drag.y < r.top + edge ? drag.y - r.top - edge : Math.max(0,drag.y - r.bottom + edge);
    if (distance) {
      const top = pane.scrollTop;
      pane.scrollTop += Math.sign(distance) * Math.ceil(Math.abs(distance) / 4);
      if (pane.scrollTop !== top) updateDrop(drag);
    }
  }
  drag.frame = requestAnimationFrame(dragFrame);
}

let suppressDragClick = false;
document.addEventListener("click", event => {
  if (!suppressDragClick || !event.detail) return;
  suppressDragClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
},true);

document.addEventListener("pointerdown", event => {
  if (event.button !== 0 || event.ctrlKey || event.isPrimary === false) return;
  if (dragSession) endDrag();
  suppressDragClick = false;
  const grip = event.target.closest(".task-grip");
  const list = event.target.closest(".personal-list-row .nav-item");
  if (!grip && !list) return;
  if (list && event.pointerType === "touch" && !event.target.closest(".nav-item > .icon")) return;
  const source = grip ? grip.closest(".task-node") : list.closest(".personal-list-row");
  const id = grip ? source.dataset.id : list.dataset.list;
  if (grip && !taskById(id)) return;
  dragSession = {kind:grip ? "task" : "list",id,source,pointer:event.pointerId,
    startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY};
});

document.addEventListener("pointermove", event => {
  const drag = dragSession;
  if (!drag || drag.pointer !== event.pointerId) return;
  drag.x = event.clientX; drag.y = event.clientY;
  if (!drag.active) {
    if (Math.hypot(drag.x - drag.startX,drag.y - drag.startY) < 5) return;
    if (!drag.source.isConnected) { endDrag(); return; }
    closeMenu();
    drag.active = true;
    drag.excluded = drag.kind === "task" ? descendantIds(drag.id) : null;
    drag.source.classList.add("drag-source");
    document.body.classList.add("reordering");
    document.documentElement.setPointerCapture(event.pointerId);
    drag.hint = el("div","drag-hint","拖动到目标位置");
    document.body.append(drag.hint);
    drag.frame = requestAnimationFrame(dragFrame);
  }
  event.preventDefault();
  drag.hint.style.left = Math.max(4,Math.min(innerWidth - drag.hint.offsetWidth - 4,drag.x + 15)) + "px";
  drag.hint.style.top = Math.min(innerHeight - drag.hint.offsetHeight - 4,drag.y + 16) + "px";
  updateDrop(drag);
},{passive:false});

function endDrag() {
  const drag = dragSession;
  dragSession = null;
  if (!drag?.active) return;
  suppressDragClick = true;
  cancelAnimationFrame(drag.frame);
  if (drag.drop) delete drag.drop.element.dataset.drop;
  drag.hint.remove();
  drag.source.classList.remove("drag-source");
  document.body.classList.remove("reordering");
  if (document.documentElement.hasPointerCapture(drag.pointer))
    document.documentElement.releasePointerCapture(drag.pointer);
}

document.addEventListener("pointerup", event => {
  const drag = dragSession;
  if (!drag || event.pointerId !== drag.pointer) return;
  drag.x = event.clientX; drag.y = event.clientY;
  const drop = drag.active && dropAt(drag);
  endDrag();
  if (drop) enqueue(() => moveItem(drag.kind,drag.id,drop.id,drop.placement));
});
document.addEventListener("pointercancel", event => { if (dragSession?.pointer === event.pointerId) endDrag(); });
document.addEventListener("lostpointercapture", event => {
  if (event.target === document.documentElement && dragSession?.pointer === event.pointerId) endDrag();
});
document.addEventListener("keydown", event => {
  if (dragSession && event.key === "Escape") { endDrag(); event.preventDefault(); event.stopImmediatePropagation(); }
},true);
window.addEventListener("blur",endDrag);
