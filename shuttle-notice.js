(() => {
  "use strict";

  const notice = document.getElementById("shuttle-notice");
  const dismissalKey = "wedding-sub.shuttle-notice.2026-12-11";
  if (typeof notice.showModal !== "function") return;
  try {
    if (sessionStorage.getItem(dismissalKey)) return;
  } catch {
    if (history.state?.[dismissalKey]) return;
  }

  const content = window.WEDDING_CONTENT;
  const ceremony = document.getElementById("shuttle-ceremony");
  const eventDate = new Date(content.eventDate);
  if (ceremony && content.eventDate && Number.isFinite(eventDate.getTime())) {
    const formatter = new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short",
      hour: "numeric", minute: "2-digit", hourCycle: "h23"
    });
    const { month, day, weekday, hour, minute } = Object.fromEntries(
      formatter.formatToParts(eventDate).map(({ type, value }) => [type, value])
    );
    ceremony.dateTime = content.eventDate;
    ceremony.querySelector("span").textContent = `${month}월 ${day}일(${weekday})`;
    ceremony.querySelector("strong").textContent = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}시 ${Number(minute)}분`;
    ceremony.hidden = false;
  }
  document.getElementById("shuttle-boarding").textContent = content.shuttleBoarding;
  document.getElementById("shuttle-address").textContent = `${content.venue} · ${content.shuttleAddress}`;
  const shortcuts = document.getElementById("shuttle-map-links");
  for (const link of shortcuts.querySelectorAll("[data-map-url]")) {
    let url;
    try { url = new URL(content[link.dataset.mapUrl]); }
    catch { continue; }
    if (url.protocol !== "https:") continue;
    link.href = url.href;
    link.hidden = false;
    shortcuts.hidden = false;
  }

  notice.addEventListener("close", () => {
    document.documentElement.classList.remove("shuttle-notice-open");
    try {
      sessionStorage.setItem(dismissalKey, "1");
    } catch {
      // Some in-app browsers only allow per-entry history state.
      try { history.replaceState({ ...history.state, [dismissalKey]: true }, ""); } catch {}
    }
  }, { once: true });
  document.documentElement.classList.add("shuttle-notice-open");
  notice.showModal();
})();
