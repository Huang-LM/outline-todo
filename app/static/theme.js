"use strict";

function setupThemePicker() {
  const themes = {sage:"鼠尾草", tide:"海盐蓝", apricot:"杏仁茶", midnight:"夜航"};
  const root = document.documentElement;
  const control = $("#theme-control");
  const trigger = $("#theme-trigger");
  const picker = $("#theme-picker");
  const options = $("#theme-options");
  let saved = root.dataset.theme;
  let revision = 0;

  for (const [key, name] of Object.entries(themes)) {
    const card = el("label","theme-card");
    const radio = el("input","theme-choice");
    radio.type = "radio";
    radio.name = "workspace-theme";
    radio.value = key;
    const preview = el("span","theme-preview");
    preview.dataset.palette = key;
    preview.setAttribute("aria-hidden","true");
    preview.append(el("span","preview-rail"),el("span","preview-rows"));
    const caption = el("span","theme-caption", name);
    caption.append(icon("check"));
    card.append(radio,preview,caption);
    options.append(card);
  }

  function apply(key) {
    root.dataset.theme = key;
    options.querySelector('input[value="' + key + '"]').checked = true;
    trigger.title = "切换主题，当前为" + themes[key];
    // The macOS shell matches its title bar to the sidebar canvas.
    const style = getComputedStyle(root);
    window.webkit?.messageHandlers?.colorScheme?.postMessage({
      scheme: style.colorScheme, background: style.getPropertyValue("--rail").trim()
    });
  }

  function close(restoreFocus = false) {
    picker.hidden = true;
    trigger.setAttribute("aria-expanded","false");
    if (restoreFocus) trigger.focus({preventScroll:true});
  }

  apply(saved);
  trigger.addEventListener("click", () => {
    if (!picker.hidden) { close(true); return; }
    closeMenu();
    picker.hidden = false;
    trigger.setAttribute("aria-expanded","true");
    options.querySelector("input:checked").focus({preventScroll:true});
  });
  options.addEventListener("change", event => {
    const choice = event.target.value;
    const version = ++revision;
    apply(choice);
    enqueue(async () => {
      try {
        await api("/api/preferences/theme", "PATCH", {theme:choice});
        saved = choice;
      } catch (error) {
        if (version === revision) { apply(saved); throw error; }
      }
    });
  });
  control.addEventListener("keydown", event => {
    if (event.key === "Escape" && !picker.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  });
  control.addEventListener("focusout", event => {
    if (event.relatedTarget && !control.contains(event.relatedTarget)) close();
  });
  document.addEventListener("pointerdown", event => {
    if (!picker.hidden && !control.contains(event.target)) close();
  });
}
setupThemePicker();
