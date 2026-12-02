(() => {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  document.addEventListener("DOMContentLoaded", () => {
    const header = document.querySelector(".site-header");

    // ---- Header: a hairline and soft shadow once the page scrolls. ----
    if (header) {
      const sentinel = document.createElement("div");
      sentinel.setAttribute("aria-hidden", "true");
      sentinel.style.cssText = "position:absolute;top:0;height:1px;width:1px;";
      document.body.prepend(sentinel);
      new IntersectionObserver(([entry]) => {
        header.classList.toggle("is-scrolled", !entry.isIntersecting);
      }).observe(sentinel);
    }

    // ---- Mobile menu ----
    const menuButton = document.querySelector(".menu-toggle");
    const nav = document.getElementById("site-nav");
    if (menuButton && nav) {
      menuButton.hidden = false;
      const setOpen = (open, focusButton = false) => {
        nav.classList.toggle("is-open", open);
        menuButton.setAttribute("aria-expanded", open);
        menuButton.setAttribute("aria-label", open ? menuButton.dataset.close : menuButton.dataset.open);
        if (open) nav.querySelector("a")?.focus();
        else if (focusButton) menuButton.focus();
      };
      menuButton.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
      nav.addEventListener("click", (event) => {
        if (event.target.closest("a")) setOpen(false);
      });
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && nav.classList.contains("is-open")) setOpen(false, true);
      });
      document.addEventListener("click", (event) => {
        if (nav.classList.contains("is-open") && !header.contains(event.target)) setOpen(false);
      });
      matchMedia("(min-width: 54.01rem)").addEventListener("change", ({ matches }) => {
        if (matches) setOpen(false);
      });
    }

    // ---- On the home page, the in-page links show which section you are in. ----
    const sectionLinks = [...document.querySelectorAll('.site-nav a[href^="#"]')];
    if (sectionLinks.length) {
      const sections = sectionLinks.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean);
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const link = sectionLinks.find((item) => item.getAttribute("href") === `#${entry.target.id}`);
          if (!link) continue;
          if (entry.isIntersecting) link.setAttribute("aria-current", "location");
          else link.removeAttribute("aria-current");
        }
      }, { rootMargin: "-45% 0px -50% 0px" });
      sections.forEach((section) => observer.observe(section));
    }

    // ---- Help and FAQ: a link to a question (faq.html#wood) opens it. ----
    const openLinkedQuestion = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      const target = id && document.getElementById(id);
      if (target instanceof HTMLDetailsElement) target.open = true;
    };
    openLinkedQuestion();
    addEventListener("hashchange", openLinkedQuestion);

    // ---- The press (TileButtons): the facets nearest the finger catch the light; the size never changes. ----
    const FACETS = [
      ["0,0 38,0 24,46 0,60", 15.5, 26.5],
      ["38,0 70,0 60,40 24,46", 48, 21.5],
      ["70,0 100,0 100,44 60,40", 82.5, 21],
      ["0,60 24,46 42,100 0,100", 16.5, 76.5],
      ["24,46 60,40 78,100 42,100", 51, 71.5],
      ["60,40 100,44 100,100 78,100", 84.5, 71],
    ];
    const pressLayer = (tile) => {
      let svg = tile.querySelector(":scope > .press");
      if (svg) return svg;
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "press");
      svg.setAttribute("viewBox", "0 0 100 100");
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = FACETS.map(([points]) => `<polygon points="${points}"/>`).join("");
      tile.prepend(svg);
      return svg;
    };
    const light = (tile, x, y) => {
      const polygons = pressLayer(tile).children;
      tile.classList.add("is-pressing");
      FACETS.forEach(([, cx, cy], k) => {
        const d = Math.hypot((x - cx) / 100, (y - cy) / 100);
        polygons[k].style.opacity = Math.max(0, Math.min(0.9, 1.1 - d * 1.6)).toFixed(2);
      });
    };
    const release = (tile) => {
      if (!tile) return;
      tile.classList.remove("is-pressing");
      tile.querySelectorAll(":scope > .press polygon").forEach((polygon) => (polygon.style.opacity = ""));
    };
    let pressed = null;
    document.addEventListener("pointerdown", (event) => {
      const tile = event.target.closest(".tile");
      if (!tile || tile.disabled) return;
      const box = tile.getBoundingClientRect();
      pressed = tile;
      light(tile, ((event.clientX - box.left) / box.width) * 100, ((event.clientY - box.top) / box.height) * 100);
    });
    ["pointerup", "pointercancel", "dragstart"].forEach((type) => document.addEventListener(type, () => {
      release(pressed);
      pressed = null;
    }));
    document.addEventListener("keydown", (event) => {
      const tile = event.target.closest?.(".tile");
      if (tile && !event.repeat && (event.key === " " || event.key === "Enter")) light(tile, 50, 50);
    });
    document.addEventListener("keyup", (event) => release(event.target.closest?.(".tile")));
    document.addEventListener("focusout", (event) => release(event.target.closest?.(".tile")));

    // ---- Sections are set down once as they scroll into view. ----
    const pieces = document.querySelectorAll("[data-reveal]");
    if (!("IntersectionObserver" in window) || reducedMotion.matches) {
      pieces.forEach((piece) => piece.classList.add("is-in"));
    } else {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        }
      }, { rootMargin: "0px 0px -8% 0px" });
      pieces.forEach((piece) => observer.observe(piece));
    }
  });
})();
