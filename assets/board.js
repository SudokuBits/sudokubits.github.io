// The sudoku board, drawn and moving like the app's (SudokuGrid.kt, IDENTITY §33, MOTION-AND-SOUND §7).
// Layers, bottom to top: tints (resting diagonal/shared tints, the row-column-box region, same
// numbers, the gold seam), the selected cell's piece of cut shell, the boxes of cells with their
// 1px lines and digits, Killer's dashed cages, then the 2px box lines and frame (G157).
// Always a 9 x 9 view: Samurai shows one of its five grids at a time, as the app does.
(() => {
  const SWEEP = 650;
  const WAVE = 950;
  const STAGGER = 50;
  const GLOW_WIDTH = 2.5;
  const LIFT_ORDER = [4, 1, 2, 5, 8, 7, 6, 3, 0];
  const LIFT_START = 620;
  const CELL = 100; // cage drawing units per cell
  const CAGE_INSET = 8; // 3dp of a ~39dp cell
  const SHELL = ["0,0 38,0 24,46 0,60", "38,0 70,0 60,40 24,46", "70,0 100,0 100,44 60,40",
    "0,60 24,46 42,100 0,100", "24,46 60,40 78,100 42,100", "60,40 100,44 100,100 78,100"];

  const rowOf = (i) => Math.floor(i / 9);
  const colOf = (i) => i % 9;
  const boxOf = (i) => Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);
  const rowCells = (r) => Array.from({ length: 9 }, (_, c) => r * 9 + c);
  const colCells = (c) => Array.from({ length: 9 }, (_, r) => r * 9 + c);
  const boxCells = (b) => {
    const top = Math.floor(b / 3) * 3;
    const left = (b % 3) * 3;
    return Array.from({ length: 9 }, (_, k) => (top + Math.floor(k / 3)) * 9 + left + (k % 3));
  };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, reduced() ? 0 : ms));
  const svgNS = "http://www.w3.org/2000/svg";

  function shellSvg(className) {
    return `<svg class="${className}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">` +
      SHELL.map((points, k) => `<polygon points="${points}" class="f${k + 1}"/>`).join("") + "</svg>";
  }

  // The inset outline of a cage, as merged straight runs (so the dashes flow along each side).
  function cageRuns(cells) {
    const inCage = new Set(cells);
    const has = (r, c) => r >= 0 && r < 9 && c >= 0 && c < 9 && inCage.has(r * 9 + c);
    const d = CAGE_INSET;
    const h = [];
    const v = [];
    for (const i of cells) {
      const r = rowOf(i);
      const c = colOf(i);
      const x0 = c * CELL;
      const y0 = r * CELL;
      const x1 = x0 + CELL;
      const y1 = y0 + CELL;
      // Where a side's end goes: past a turn inward, to the cell's edge on a straight run, or in.
      const end = (sideNeighbor, diagonal, edge, sign) => (sideNeighbor ? (diagonal ? edge - sign * d : edge) : edge + sign * d);
      if (!has(r - 1, c)) h.push([y0 + d, end(has(r, c - 1), has(r - 1, c - 1), x0, 1), end(has(r, c + 1), has(r - 1, c + 1), x1, -1)]);
      if (!has(r + 1, c)) h.push([y1 - d, end(has(r, c - 1), has(r + 1, c - 1), x0, 1), end(has(r, c + 1), has(r + 1, c + 1), x1, -1)]);
      if (!has(r, c - 1)) v.push([x0 + d, end(has(r - 1, c), has(r - 1, c - 1), y0, 1), end(has(r + 1, c), has(r + 1, c - 1), y1, -1)]);
      if (!has(r, c + 1)) v.push([x1 - d, end(has(r - 1, c), has(r - 1, c + 1), y0, 1), end(has(r + 1, c), has(r + 1, c + 1), y1, -1)]);
    }
    const merge = (runs) => {
      runs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const out = [];
      for (const run of runs) {
        const last = out.at(-1);
        if (last && last[0] === run[0] && Math.abs(last[2] - run[1]) < 0.01) last[2] = run[2];
        else out.push([...run]);
      }
      return out;
    };
    return [
      ...merge(h).map(([y, a, b]) => `M${a} ${y}H${b}`),
      ...merge(v).map(([x, a, b]) => `M${x} ${a}V${b}`),
    ].join("");
  }

  class SudokuBoard {
    constructor(element, { interactive = false } = {}) {
      this.el = element;
      this.el.classList.add("board");
      this.el.replaceChildren();
      this.interactive = interactive;
      this.glows = [];
      this.frame = 0;
      this.timers = [];
      this.selected = null;

      const tints = document.createElement("div");
      tints.className = "board-tints";
      tints.setAttribute("aria-hidden", "true");
      this.tints = Array.from({ length: 81 }, () => tints.appendChild(document.createElement("span")));

      const sel = document.createElement("div");
      sel.className = "board-sel";
      sel.setAttribute("aria-hidden", "true");
      sel.innerHTML = shellSvg("shell");
      this.sel = sel;

      const boxes = document.createElement("div");
      boxes.className = "board-boxes";
      this.boxes = [];
      this.cells = new Array(81);
      for (let b = 0; b < 9; b++) {
        const box = document.createElement("div");
        box.className = "box";
        for (const i of boxCells(b)) {
          const cell = document.createElement(interactive ? "button" : "span");
          cell.className = "cell";
          cell.dataset.index = i;
          if (interactive) {
            cell.type = "button";
            cell.tabIndex = -1;
          }
          box.append(cell);
          this.cells[i] = cell;
        }
        boxes.append(box);
        this.boxes.push(box);
      }

      this.cageLayer = document.createElementNS(svgNS, "svg");
      this.cageLayer.setAttribute("class", "board-cages");
      this.cageLayer.setAttribute("viewBox", `0 0 ${9 * CELL} ${9 * CELL}`);
      this.cageLayer.setAttribute("aria-hidden", "true");

      const lines = document.createElement("div");
      lines.className = "board-lines";
      lines.setAttribute("aria-hidden", "true");

      const under = document.createElement("div");
      under.className = "board-under";
      under.append(tints, sel);
      this.el.append(under, boxes, this.cageLayer, lines);
    }

    // ---- Layout: the mode's resting tints and Killer's cages ----

    /** [diagonal]: tint both long diagonals; [shared]: view cells tinted as a shared Samurai box; [cages]: [{sum, cells}] in view cells. */
    setLayout({ diagonal = false, shared = null, cages = null } = {}) {
      this.el.classList.toggle("is-killer", !!cages);
      this.tints.forEach((tint, i) => {
        tint.classList.toggle("is-diag", diagonal && (rowOf(i) === colOf(i) || rowOf(i) + colOf(i) === 8));
        tint.classList.toggle("is-shared", !!shared && shared.has(i));
      });
      this.cageLayer.replaceChildren();
      if (!cages) return;
      const mask = document.createElementNS(svgNS, "mask");
      mask.id = `cage-notch-${Math.random().toString(36).slice(2, 8)}`;
      mask.innerHTML = `<rect width="${9 * CELL}" height="${9 * CELL}" fill="#fff"/>`;
      const paths = document.createElementNS(svgNS, "path");
      paths.setAttribute("class", "cage-line");
      paths.setAttribute("mask", `url(#${mask.id})`);
      let d = "";
      const labels = document.createElementNS(svgNS, "g");
      labels.setAttribute("class", "cage-sums");
      for (const cage of cages) {
        d += cageRuns(cage.cells);
        const first = Math.min(...cage.cells);
        const x = colOf(first) * CELL + 3;
        const y = rowOf(first) * CELL + 1;
        const text = String(cage.sum);
        const width = text.length * 13.6 + 3;
        mask.insertAdjacentHTML("beforeend", `<rect x="${x - 1}" y="${y}" width="${width + 1}" height="25" fill="#000"/>`);
        labels.insertAdjacentHTML("beforeend", `<text x="${x}" y="${y + 19.5}">${text}</text>`);
      }
      paths.setAttribute("d", d);
      const defs = document.createElementNS(svgNS, "defs");
      defs.append(mask);
      this.cageLayer.append(defs, paths, labels);
    }

    // ---- Digits ----

    setDigit(i, digit, { kind = "player", ink = true } = {}) {
      const cell = this.cells[i];
      cell.querySelector(".notes")?.remove();
      cell.querySelector(".digit")?.remove();
      cell.querySelector(".glint")?.remove();
      cell.classList.remove("is-player", "is-hint", "is-given", "is-wrong");
      if (!digit) return;
      const span = document.createElement("span");
      span.className = "digit";
      span.textContent = digit;
      cell.classList.add(`is-${kind}`);
      cell.prepend(span);
      if (ink && !reduced()) {
        span.classList.add("ink");
        // A shell glint under the digit, fading as it settles (the app's number-placed glint).
        cell.insertAdjacentHTML("afterbegin", shellSvg("glint"));
        cell.querySelector(".glint").addEventListener("animationend", (event) => event.target.remove(), { once: true });
      }
    }

    clearDigit(i, { unink = false } = {}) {
      const digit = this.cells[i].querySelector(".digit");
      const done = () => this.setDigit(i, 0);
      if (!digit) return done();
      if (unink && !reduced()) {
        digit.classList.remove("ink");
        digit.classList.add("unink");
        digit.addEventListener("animationend", done, { once: true });
      } else done();
    }

    setNotes(i, notes) {
      const cell = this.cells[i];
      cell.querySelector(".notes")?.remove();
      if (!notes || !notes.size) return;
      const grid = document.createElement("span");
      grid.className = "notes";
      grid.setAttribute("aria-hidden", "true");
      for (let d = 1; d <= 9; d++) {
        const mark = document.createElement("span");
        if (notes.has(d)) mark.textContent = d;
        grid.append(mark);
      }
      cell.append(grid);
    }

    setWrong(i, wrong) {
      this.cells[i].classList.toggle("is-wrong", wrong);
    }

    /** One red ring growing out and a 1.06x beat around the wrong number: never a shake. */
    pulse(i) {
      const cell = this.cells[i];
      const digit = cell.querySelector(".digit");
      digit?.classList.remove("ink");
      if (reduced()) return;
      digit?.classList.add("beat");
      const ring = document.createElement("span");
      ring.className = "ring";
      ring.setAttribute("aria-hidden", "true");
      ring.addEventListener("animationend", () => ring.remove(), { once: true });
      cell.append(ring);
    }

    // ---- Highlights ----

    /** The cut shell glides to [i]; [region] (view cells) is tinted, by default its row, column and box. */
    select(i, region) {
      this.selected = i ?? null;
      if (i === null || i === undefined) {
        this.el.classList.remove("has-selection");
        this.tints.forEach((tint) => tint.classList.remove("is-region"));
        this.cells.forEach((cell) => cell.classList.remove("is-selected"));
        return;
      }
      const first = !this.el.classList.contains("has-selection");
      if (first) this.sel.style.transition = "none";
      this.sel.style.setProperty("--r", rowOf(i));
      this.sel.style.setProperty("--c", colOf(i));
      if (first) {
        this.sel.offsetWidth;
        this.sel.style.transition = "";
      }
      const lit = new Set(region ?? [...rowCells(rowOf(i)), ...colCells(colOf(i)), ...boxCells(boxOf(i))]);
      this.tints.forEach((tint, k) => tint.classList.toggle("is-region", lit.has(k)));
      this.el.classList.add("has-selection");
      this.cells.forEach((cell, k) => cell.classList.toggle("is-selected", k === i));
    }

    /** Cells holding [digit] are tinted (they fade in). */
    showSame(values, digit) {
      this.tints.forEach((tint, k) => tint.classList.toggle("is-same", !!digit && values[k] === digit));
    }

    // ---- Gold ----

    /** Classic's finished units through [i]: the cells of every row, column and box [isDone] says are complete. */
    static finishedUnits(i, isDone) {
      const units = [rowCells(rowOf(i)), colCells(colOf(i)), boxCells(boxOf(i))];
      return units.filter((unit) => unit.every(isDone));
    }

    /** The gold seam over [cells], running out from [origin]. */
    sweep(origin, cells, duration = SWEEP) {
      if (reduced() || !cells.length) return Promise.resolve();
      let maxDistance = 0;
      const distances = new Map();
      for (const cell of cells) {
        const d = Math.max(Math.abs(rowOf(cell) - rowOf(origin)), Math.abs(colOf(cell) - colOf(origin)));
        distances.set(cell, d);
        maxDistance = Math.max(maxDistance, d);
      }
      return new Promise((resolve) => {
        this.glows.push({ distances, maxDistance, duration, start: performance.now(), resolve });
        if (!this.frame) this.frame = requestAnimationFrame((t) => this.tick(t));
      });
    }

    tick(now) {
      const levels = new Float32Array(81);
      this.glows = this.glows.filter((glow) => {
        const p = Math.min(1, (now - glow.start) / glow.duration);
        for (const [cell, d] of glow.distances) {
          const behind = p * (glow.maxDistance + GLOW_WIDTH) - d;
          if (behind > 0 && behind < GLOW_WIDTH) levels[cell] = Math.max(levels[cell], Math.sin((Math.PI * behind) / GLOW_WIDTH));
        }
        if (p >= 1) glow.resolve();
        return p < 1;
      });
      this.tints.forEach((tint, k) => tint.style.setProperty("--glow", levels[k].toFixed(3)));
      this.frame = this.glows.length ? requestAnimationFrame((t) => this.tick(t)) : 0;
    }

    /** Solved: the gold wave from [origin]; at 0.62 s the boxes lift on gold, the center first, and the frame turns gold. */
    async finale(origin = 40) {
      this.select(null);
      this.showSame([], 0);
      const wave = this.sweep(origin, Array.from({ length: 81 }, (_, k) => k), WAVE);
      LIFT_ORDER.forEach((box, step) => {
        this.later(() => this.boxes[box].classList.add("is-lifted"), reduced() ? 0 : LIFT_START + step * STAGGER);
      });
      this.later(() => this.el.classList.add("is-gilded"), reduced() ? 0 : LIFT_START + LIFT_ORDER.length * STAGGER);
      await wave;
      await wait(LIFT_START + LIFT_ORDER.length * STAGGER + 300 - WAVE);
    }

    lower() {
      this.boxes.forEach((box) => box.classList.remove("is-lifted"));
      this.el.classList.remove("is-gilded");
    }

    /** Game over: the grey spreads out from [origin] as a circle, then a veil settles. */
    grey(on, origin) {
      if (on && origin !== undefined && origin !== null) {
        this.el.style.setProperty("--gx", `${((colOf(origin) + 0.5) / 9) * 100}%`);
        this.el.style.setProperty("--gy", `${((rowOf(origin) + 0.5) / 9) * 100}%`);
      }
      this.el.classList.toggle("is-grey", on);
    }

    later(fn, ms) {
      this.timers.push(setTimeout(fn, ms));
    }

    stop() {
      this.timers.forEach(clearTimeout);
      this.timers = [];
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.glows.forEach((glow) => glow.resolve());
      this.glows = [];
      this.tints.forEach((tint) => tint.style.setProperty("--glow", 0));
    }
  }

  SudokuBoard.rowOf = rowOf;
  SudokuBoard.colOf = colOf;
  SudokuBoard.boxOf = boxOf;
  SudokuBoard.boxCells = boxCells;
  SudokuBoard.wait = wait;
  SudokuBoard.reduced = reduced;
  SudokuBoard.shellSvg = shellSvg;
  window.SudokuBoard = SudokuBoard;
})();
