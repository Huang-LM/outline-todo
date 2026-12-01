"use strict";

const searchDialog = $("#search-dialog");
const searchQuery = $("#search-query");
const searchResults = $("#search-results");
const searchArchived = $("#search-archived");
const searchStatus = $("#search-status");
let searchCatalog = [];
let searchMatches = [];
let searchCursor = -1;
let searchSession = 0;
let searchLoading = false;

const foldSearch = value => String(value || "").normalize("NFKC").toLowerCase().trim();

function searchTerms(value) {
  const query=foldSearch(value);
  return query.split(/\s+/).map(term=>term.replace(/^[#!](?=\d)/,"")).filter(Boolean);
}

function indexSearch(data) {
  const groups = new Map();
  for (const task of data.tasks) {
    const group = task.parent_id || task.list_id;
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group).push(task);
  }
  const entries = [];
  function add(list,task,path) {
    const title = task?.title || list.name;
    const notes = task?.notes ?? list.notes;
    const text = foldSearch(title);
    const note = foldSearch(notes);
    const review = /\b(cr|mr)\b|merge_requests?\/|code\s*review|代码评审|合并请求/i.test(text+" "+note);
    entries.push({list,task,path,title,notes,text,note,review,location:foldSearch(path.join(" "))});
  }
  for (const list of data.lists) {
    add(list,null,[]);
    const stack = [];
    function pushChildren(parent,path) {
      const children = groups.get(parent) || [];
      for (let i=children.length-1;i>=0;i--) stack.push({task:children[i],path});
    }
    pushChildren(list.id,[list.name]);
    while (stack.length) {
      const {task,path} = stack.pop();
      add(list,task,path);
      pushChildren(task.id,[...path,task.title]);
    }
  }
  return entries;
}

function searchScore(entry,terms,query) {
  let score = 0;
  for (const token of terms) {
    if (entry.text === token) score += 90;
    else if (entry.text.includes(token)) score += 65;
    else if (entry.note.includes(token)) score += 35;
    else if (entry.review && ["cr","mr","代码评审"].includes(token)) score += 25;
    else if (entry.location.includes(token)) score += 12;
    else return -1;
  }
  return score + (entry.text === query ? 15 : 0);
}

function noteExcerpt(entry,terms) {
  const term = terms.find(t => entry.note.includes(t) && !entry.text.includes(t));
  if (!term) return "";
  const line = entry.notes.split(/\r?\n/).find(text => foldSearch(text).includes(term)) || "";
  const at = foldSearch(line).indexOf(term);
  const start = Math.max(0,at-32);
  return (start ? "…" : "") + line.trim().slice(start,start+118) + (line.trim().length > start+118 ? "…" : "");
}

function chooseSearchIndex(index,scroll) {
  searchResults.children[searchCursor]?.setAttribute("aria-selected","false");
  searchCursor = index;
  const option = searchResults.children[index];
  if (!option) { searchQuery.removeAttribute("aria-activedescendant"); return; }
  option.setAttribute("aria-selected","true");
  searchQuery.setAttribute("aria-activedescendant",option.id);
  if (scroll) option.scrollIntoView({block:"nearest"});
}

function renderSearchResults() {
  const terms = searchTerms(searchQuery.value);
  const query = terms.join(" ");
  searchMatches = [];
  if (terms.length && !searchLoading) {
    const ranked = [];
    for (const entry of searchCatalog) {
      if (entry.list.archived && !searchArchived.checked) continue;
      const score = searchScore(entry,terms,query);
      if (score>=0) ranked.push({entry,score});
    }
    ranked.sort((a,b)=>b.score-a.score || a.entry.list.archived-b.entry.list.archived);
    searchMatches = ranked.map(match=>match.entry);
  }
  const fragment = document.createDocumentFragment();
  searchMatches.forEach((entry,i)=>{
    const option = el("div","search-option");
    option.id = "search-option-"+i;
    option.dataset.index = i;
    option.setAttribute("role","option");
    option.setAttribute("aria-selected","false");
    const copy = el("div","search-copy");
    const headline = el("div","search-headline");
    headline.append(el("strong","",entry.title));
    copy.append(headline,el("div","search-path",entry.task ? entry.path.join(" › ") : "清单"));
    const note = noteExcerpt(entry,terms);
    if (note) copy.append(el("div","search-note",note));
    option.append(icon(entry.task ? entry.task.done ? "check" : "indent" : "list"),copy);
    if (entry.list.archived) option.append(el("span","search-archived-label","已归档"));
    fragment.append(option);
  });
  searchResults.replaceChildren(fragment);
  searchResults.scrollTop=0;
  chooseSearchIndex(searchMatches.length ? 0 : -1,false);
  searchStatus.textContent = searchLoading ? "正在读取本地清单…" : !terms.length ? "输入关键词开始搜索" :
    searchMatches.length ? searchMatches.length+" 个结果" : "没有找到匹配的清单或事项";
}

function openTaskSearch() {
  if (document.querySelector("dialog[open]:not(#search-dialog)") || dragSession || editing?.composing) return;
  if (searchDialog.open) { searchQuery.focus({preventScroll:true}); searchQuery.select(); return; }
  closeMenu();
  const session=++searchSession;
  searchLoading=true;
  searchCatalog=[];
  searchQuery.value="";
  searchArchived.checked=false;
  renderSearchResults();
  searchDialog.showModal();
  searchQuery.focus({preventScroll:true});
  enqueue(async()=>{
    try {
      await saveText(editing);
      const data=await api("/api/search-index");
      if (!searchDialog.open || session!==searchSession) return;
      searchCatalog=indexSearch(data);
      searchLoading=false;
      renderSearchResults();
    } catch (error) {
      if (session===searchSession && searchDialog.open) {
        searchLoading=false;
        searchStatus.textContent=error.message;
      }
    }
  });
}
window.openTaskSearch=openTaskSearch;

function locateSearchRow(row,focusTarget) {
  if (!row) return;
  focusTarget.focus({preventScroll:true});
  row.scrollIntoView({block:"nearest",inline:"nearest",behavior:"auto"});
  row.classList.add("search-landed");
  setTimeout(()=>row.classList.remove("search-landed"),2100);
}

function openArchivedLocation(entry,catalog) {
  const outline=el("div","search-outline");
  let target;
  if (entry.list.notes) outline.append(el("p","detail-text",entry.list.notes));
  for (const item of catalog) {
    if (item.list.id!==entry.list.id || !item.task) continue;
    const row=el("div","archive-outline-row");
    row.style.setProperty("--level",item.path.length-1);
    row.append(icon(item.task.done ? "check" : "indent"),el("span","",item.title));
    outline.append(row);
    if (item.task.id===entry.task?.id) {
      target=row;
      if (item.notes) {
        const details=el("div","archive-outline-detail");
        details.append(el("div","detail-text",item.notes));
        row.append(details);
      }
    }
  }
  if (!outline.childElementCount) outline.append(el("p","archive-empty","这份清单没有事项"));
  showDialog("已归档 · "+entry.list.name,outline,null,"关闭");
  if (target) {target.tabIndex=-1;locateSearchRow(target,target);}
}

function jumpToSearchMatch(index) {
  const entry=searchMatches[index];
  if (!entry || searchDialog.dataset.jumping) return;
  const session=searchSession;
  const stillOpen=()=>session===searchSession && searchDialog.open;
  searchDialog.dataset.jumping="true";
  enqueue(async()=>{
    try {
      if (!stillOpen()) return;
      // Recheck the stable item ID in case it moved, was archived, or was removed while searching.
      const current=await api("/api/state");
      if (!stillOpen()) return;
      const task=entry.task && current.tasks.find(item=>item.id===entry.task.id);
      const list=current.lists.find(item=>item.id===(task ? task.list_id : entry.list.id));
      if ((!entry.task || task) && list) {
        await finishEdit();
        if (!stillOpen()) return;
        state=current;
        if (task) {
          openAncestors(taskById(task.parent_id));
          if (noteExcerpt(entry,searchTerms(searchQuery.value))) expandedDetails.add(task.id);
        }
        searchDialog.close();
        await selectList(list.id, task ? filterForTask(task) : undefined);
        if (task) {
          const row=$(rowSelector(task.id));
          if (row) locateSearchRow(row,row.querySelector(".task-title"));
        } else {
          const heading=$("#list-title");heading.tabIndex=-1;
          $("#document-scroll").scrollTop=0;
          heading.focus({preventScroll:true});
        }
      } else {
        const catalog=indexSearch(await api("/api/search-index"));
        if (!stillOpen()) return;
        const now=catalog.find(item=>entry.task ? item.task?.id===entry.task.id : !item.task && item.list.id===entry.list.id);
        if (now?.list.archived && (searchArchived.checked || entry.list.archived)) {
          searchDialog.close();
          openArchivedLocation(now,catalog);
        } else {
          searchCatalog=catalog;renderSearchResults();
          searchStatus.textContent=now?.list.archived ? "这项结果已归档，可勾选「包括已归档」查看。" : "清单已更新，请重新选择结果。";
        }
      }
    } catch (error) {
      if (stillOpen()) searchStatus.textContent=error.message;
      else toast(error.message);
    } finally {
      if (session===searchSession) delete searchDialog.dataset.jumping;
    }
  });
}

$("#search-trigger").addEventListener("click",openTaskSearch);
$("#search-close").addEventListener("click",()=>searchDialog.close());
searchDialog.addEventListener("close",()=>{
  if (searchDialog.open) return;
  ++searchSession;
  delete searchDialog.dataset.jumping;
  searchCatalog=[];searchMatches=[];searchResults.replaceChildren();
});
searchQuery.addEventListener("input",renderSearchResults);
searchArchived.addEventListener("change",()=>{renderSearchResults();searchQuery.focus({preventScroll:true});});
searchResults.addEventListener("click",event=>{
  const option=event.target.closest("[data-index]");
  if (option) jumpToSearchMatch(Number(option.dataset.index));
});
searchQuery.addEventListener("keydown",event=>{
  if (event.isComposing || event.keyCode===229) return;
  if (event.key==="Enter") { event.preventDefault();jumpToSearchMatch(searchCursor);return; }
  if (!["ArrowDown","ArrowUp"].includes(event.key) || !searchMatches.length) return;
  event.preventDefault();
  const last=searchMatches.length-1;
  chooseSearchIndex(Math.max(0,Math.min(last,searchCursor+(event.key==="ArrowDown"?1:-1))),true);
});
document.addEventListener("keydown",event=>{
  if (!event.isComposing && event.keyCode!==229 && event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.key.toLowerCase()==="k") {
    event.preventDefault();
    openTaskSearch();
  }
},true);
