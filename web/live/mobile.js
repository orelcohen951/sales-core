// Phone layout helper (layout only, no content changes): on narrow screens, wide tables are shown as one card
// per row. Each cell gets its column title from the table header as a label; narrower tables keep scrolling
// sideways with the first column pinned.
export function mobileTables() {
  const mq = window.matchMedia("(max-width:560px)");
  let queued = false;
  const apply = () => {
    queued = false;
    document.querySelectorAll(".tbl-wrap").forEach((w) => {
      const t = w.querySelector("table");
      if (!t) return;
      const heads = [...t.querySelectorAll("thead th")].map((th) => th.textContent.trim());
      if (!mq.matches) { w.classList.remove("m-cards", "m-pin"); return; }
      if (heads.length >= 5) {
        w.classList.add("m-cards"); w.classList.remove("m-pin");
        t.querySelectorAll("tbody tr").forEach((tr) => {
          [...tr.children].forEach((td, i) => {
            if (i === 0 || !heads[i]) td.removeAttribute("data-th");
            else if (td.getAttribute("data-th") !== heads[i]) td.setAttribute("data-th", heads[i]);
            // long or multi-part cells take the full card width, short ones sit two per line
            const wide = i === 0 || !!td.querySelector("select,textarea,.st-col,.mini-open") || td.textContent.trim().length > 22;
            td.classList.toggle("m-wide", wide);
          });
        });
      } else {
        w.classList.remove("m-cards");
        w.classList.toggle("m-pin", t.scrollWidth > w.clientWidth + 4);
      }
    });
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(apply); } };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  mq.addEventListener ? mq.addEventListener("change", queue) : mq.addListener(queue);
  window.addEventListener("resize", queue);
  queue();
}
