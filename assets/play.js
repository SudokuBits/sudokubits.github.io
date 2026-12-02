(() => {
  // Play here: real puzzles from the app in all four modes, with its rules: three hearts (undo never
  // gives one back), three hints, notes (a correct number clears its notes from its houses and
  // cage), unlimited undo, the same board motion and sounds. Each puzzle keeps its own progress.
  const HEARTS = 3;
  const HINTS = 3;
  const MODES = {
    classic: { name: "Classic", rule: "Each row, column and box holds 1 to 9." },
    diagonal: { name: "Diagonal", rule: "Both long diagonals also hold 1 to 9." },
    killer: { name: "Killer", rule: "Each cage holds different numbers that add up to its sum." },
    samurai: { name: "Samurai", rule: "Five grids; the corner ones share a box with the center." },
  };
  const LEVELS = { easy: "Easy", medium: "Medium", hard: "Hard", very_hard: "Very Hard", expert: "Expert", professional: "Professional" };
  const GRID_NAMES = ["top left", "top right", "center", "bottom left", "bottom right"];
  const CHOICE = "sudokubits-play-choice";

  const root = document.getElementById("play");
  const element = document.getElementById("play-board");
  if (!root || !element || !window.SudokuBoard || !window.Houses || !window.SB_PUZZLES) return;
  root.classList.add("is-ready");

  const { rowOf, colOf, boxCells, wait } = SudokuBoard;
  const board = new SudokuBoard(element, { interactive: true });
  const $ = (id) => document.getElementById(id);
  const pad = $("play-pad");
  const timeOut = $("play-time");
  const heartsOut = $("play-hearts");
  const hintButton = $("play-hint");
  const hintCount = $("play-hint-count");
  const notesButton = $("play-notes");
  const soundButton = $("play-sound");
  const result = $("play-result");
  const live = $("play-live");
  const title = $("game-title");
  const samuraiBar = $("samurai-bar");
  const overviewButton = $("samurai-overview");
  const overview = $("play-overview");
  const map = $("samurai-map");

  let choice = { mode: "classic", level: "easy", pick: 0 };
  let puzzle;
  let houses;
  let given;
  let solution;
  let totals;
  let state;
  let history = [];
  let notesMode = false;
  let selected = null; // a global cell
  let focus = 0; // Samurai: the grid on the board
  let view = []; // view cell -> global cell
  let tickTimer = 0;
  let showingOverview = false;

  // ---------- Sound: the app's own effects, loaded only once the visitor turns sound on ----------

  const sound = {
    on: false,
    ctx: null,
    buffers: new Map(),
    last: new Map(),
    names: ["tap_1", "tap_2", "tap_3", "tap_4", "tap_5", "tap_6", "tap_7", "tap_8", "tap_9", "line", "lines", "number_done", "mistake", "solved", "hint", "erase", "undo", "note", "game_over"],
    async enable() {
      this.ctx ??= new (window.AudioContext || window.webkitAudioContext)();
      await this.ctx.resume();
      await Promise.all(this.names.filter((n) => !this.buffers.has(n)).map(async (name) => {
        try {
          const data = await (await fetch(`assets/sfx/${name}.wav`)).arrayBuffer();
          this.buffers.set(name, await this.ctx.decodeAudioData(data));
        } catch {
          // A sound that fails to load is skipped.
        }
      }));
    },
    play(name) {
      if (!this.on || !this.ctx) return;
      const buffer = this.buffers.get(name);
      const now = performance.now();
      if (!buffer || now - (this.last.get(name) ?? 0) < 40) return;
      this.last.set(name, now);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.ctx.destination);
      source.start();
    },
  };

  soundButton.addEventListener("click", async () => {
    sound.on = !sound.on;
    soundButton.setAttribute("aria-pressed", sound.on);
    if (sound.on) await sound.enable();
  });

  // ---------- Saving ----------

  const store = {
    get(key) {
      try {
        return JSON.parse(localStorage.getItem(key));
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Progress stays for this visit only.
      }
    },
  };

  const storeKey = () => `sudokubits-play-${puzzle.id}`;

  function fresh() {
    return {
      values: [...given],
      wrong: [],
      notes: {},
      hinted: [],
      hearts: HEARTS,
      hints: HINTS,
      elapsed: 0,
      started: false,
      solved: false,
      over: false,
      focus: houses.mode === "samurai" ? 2 : 0,
    };
  }

  function load() {
    const saved = store.get(storeKey());
    if (saved && saved.values?.length === given.length) return { ...fresh(), ...saved };
    return fresh();
  }

  const save = () => puzzle && store.set(storeKey(), state);

  // ---------- Rules ----------

  const isCorrect = (g) => state.values[g] !== 0 && state.values[g] === solution[g];
  const isWrong = (g) => state.wrong.includes(g);
  const notesOf = (g) => state.notes[g] ?? [];
  const remaining = (d) => totals[d] - houses.cells.filter((g) => state.values[g] === d && isCorrect(g)).length;
  const isSolved = () => houses.cells.every(isCorrect);
  const viewOf = (g) => view.indexOf(g);

  // ---------- Drawing ----------

  function label(v) {
    const g = view[v];
    const where = houses.mode === "samurai"
      ? `Grid ${focus + 1}, row ${rowOf(v) + 1}, column ${colOf(v) + 1}`
      : `Row ${rowOf(v) + 1}, column ${colOf(v) + 1}`;
    const cage = houses.cageOf[g];
    const sum = cage ? `, cage of ${cage.sum}` : "";
    const value = state.values[g];
    if (given[g]) return `${where}, ${value}, given${sum}`;
    if (value) return `${where}, ${value}${isWrong(g) ? ", wrong" : ""}${sum}`;
    if (notesOf(g).length) return `${where}, notes ${notesOf(g).join(" ")}${sum}`;
    return `${where}, empty${sum}`;
  }

  function drawCell(v, ink = false) {
    const g = view[v];
    const value = state.values[g];
    if (given[g]) board.setDigit(v, value, { kind: "given", ink: false });
    else if (value) board.setDigit(v, value, { kind: state.hinted.includes(g) ? "hint" : "player", ink });
    else {
      board.setDigit(v, 0);
      board.setNotes(v, new Set(notesOf(g)));
    }
    board.setWrong(v, isWrong(g));
    board.cells[v].setAttribute("aria-label", label(v));
  }

  function drawView() {
    for (let v = 0; v < 81; v++) drawCell(v);
  }

  function drawPad(flip) {
    for (const key of pad.children) {
      const d = Number(key.dataset.digit);
      const left = remaining(d);
      const done = left === 0;
      key.querySelector("small").textContent = left;
      if (done !== key.classList.contains("is-done")) {
        if (flip === d && !SudokuBoard.reduced()) {
          key.classList.remove("flip");
          key.offsetWidth;
          key.classList.add("flip");
          setTimeout(() => key.classList.toggle("is-done", done), 150);
        } else key.classList.toggle("is-done", done);
      }
      key.setAttribute("aria-label", done ? `${d}, all placed` : `${d}, ${left} left`);
    }
  }

  function drawStatus() {
    const s = Math.floor(state.elapsed / 1000);
    timeOut.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    hintCount.textContent = state.hints;
    hintButton.disabled = state.hints === 0 || state.solved || state.over;
    [...heartsOut.children].forEach((heart, k) => heart.classList.toggle("is-empty", k >= state.hearts));
    heartsOut.setAttribute("aria-label", `${state.hearts} of ${HEARTS} hearts left`);
  }

  function region(v) {
    const cells = new Set([...Array.from({ length: 9 }, (_, c) => rowOf(v) * 9 + c), ...Array.from({ length: 9 }, (_, r) => r * 9 + colOf(v)), ...boxCells(SudokuBoard.boxOf(v))]);
    if (houses.mode === "diagonal") {
      for (const house of houses.housesOf[v].slice(3)) house.forEach((k) => cells.add(k));
    }
    return [...cells];
  }

  function highlight() {
    const v = selected === null ? -1 : viewOf(selected);
    if (v < 0) {
      board.select(null);
      board.showSame([], 0);
      return;
    }
    board.select(v, region(v));
    const value = state.values[selected];
    const values = view.map((g) => (isWrong(g) ? 0 : state.values[g]));
    board.showSame(values, value && !isWrong(selected) ? value : 0);
  }

  function say(text) {
    live.textContent = "";
    requestAnimationFrame(() => (live.textContent = text));
  }

  // ---------- Samurai: one grid on the board, a map to switch, and the whole board to look at ----------

  function setFocus(f, { quiet = false } = {}) {
    focus = f;
    state.focus = f;
    view = houses.grids[f];
    const sharedBoxes = new Set();
    if (houses.mode === "samurai") {
      view.forEach((g, v) => houses.gridsOf[g].length > 1 && sharedBoxes.add(v));
      map.querySelectorAll("button").forEach((button, k) => {
        button.setAttribute("aria-pressed", k === f);
      });
      $("samurai-name").textContent = `Grid ${f + 1} of 5 · ${GRID_NAMES[f]}`;
    }
    board.setLayout({
      diagonal: houses.mode === "diagonal",
      shared: houses.mode === "samurai" ? sharedBoxes : null,
      cages: houses.mode === "killer" ? houses.cages : null,
    });
    drawView();
    if (selected === null || viewOf(selected) < 0) selected = view.find((g) => !given[g] && !isCorrect(g)) ?? view[0];
    board.cells.forEach((cell, v) => (cell.tabIndex = view[v] === selected ? 0 : -1));
    highlight();
    if (!quiet) say(`Grid ${f + 1}, ${GRID_NAMES[f]}`);
  }

  function drawOverview() {
    const W = Houses.SAMURAI_WIDTH;
    const u = 20;
    let cells = "";
    let digits = "";
    for (const g of houses.cells) {
      const x = (g % W) * u;
      const y = Math.floor(g / W) * u;
      const shared = houses.gridsOf[g].length > 1;
      cells += `<rect x="${x}" y="${y}" width="${u}" height="${u}" class="${shared ? "ov-shared" : "ov-cell"}"/>`;
      const value = state.values[g];
      if (value) digits += `<text x="${x + u / 2}" y="${y + u * 0.72}" class="${given[g] ? "ov-given" : isWrong(g) ? "ov-wrong" : "ov-player"}">${value}</text>`;
    }
    let lines = "";
    for (const [top, left] of Houses.SAMURAI_CORNERS) {
      for (let k = 1; k < 9; k++) {
        const thick = k % 3 === 0;
        lines += `<path class="${thick ? "ov-thick" : "ov-thin"}" d="M${(left + k) * u} ${top * u}V${(top + 9) * u}M${left * u} ${(top + k) * u}H${(left + 9) * u}"/>`;
      }
      lines += `<rect class="ov-frame" x="${left * u}" y="${top * u}" width="${9 * u}" height="${9 * u}"/>`;
    }
    overview.querySelector("svg").innerHTML = cells + lines + digits;
  }

  function toggleOverview(on = !showingOverview) {
    showingOverview = on;
    overviewButton.setAttribute("aria-pressed", on);
    overview.hidden = !on;
    element.toggleAttribute("inert", on);
    element.classList.toggle("is-hidden", on);
    if (on) drawOverview();
    say(on ? "Overview: the whole board. Pick a grid to play it." : `Grid ${focus + 1}`);
  }

  function buildSamuraiButtons() {
    const make = (container, cls) => {
      container.querySelectorAll("button").forEach((b) => b.remove());
      Houses.SAMURAI_CORNERS.forEach(([top, left], k) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = cls;
        button.style.cssText = `left:${(left / 21) * 100}%;top:${(top / 21) * 100}%`;
        button.setAttribute("aria-label", `Grid ${k + 1}, ${GRID_NAMES[k]}`);
        button.addEventListener("click", () => {
          if (showingOverview) toggleOverview(false);
          setFocus(k);
          board.cells[viewOf(selected)]?.focus({ preventScroll: true });
        });
        container.append(button);
      });
    };
    make(map, "map-grid");
    make(overview, "ov-grid");
  }

  // ---------- Timer ----------

  function tick() {
    clearInterval(tickTimer);
    if (!state.started || state.solved || state.over || document.hidden) return;
    let last = performance.now();
    tickTimer = setInterval(() => {
      const now = performance.now();
      state.elapsed += now - last;
      last = now;
      drawStatus();
    }, 1000);
  }

  document.addEventListener("visibilitychange", () => {
    tick();
    save();
  });

  function begin() {
    if (state.started) return;
    state.started = true;
    tick();
  }

  // ---------- Moves ----------

  function select(g, focusCell = true) {
    selected = g;
    const v = viewOf(g);
    board.cells.forEach((cell, k) => (cell.tabIndex = k === v ? 0 : -1));
    if (focusCell && v >= 0) board.cells[v].focus({ preventScroll: true });
    highlight();
  }

  function rewards(g) {
    const finished = houses.housesOf[g].filter((house) => house.every(isCorrect));
    const d = state.values[g];
    const numberDone = remaining(d) === 0;
    drawPad(numberDone ? d : undefined);
    if (isSolved()) return solve(g);
    const shown = [...new Set(finished.flat())].map(viewOf).filter((v) => v >= 0);
    if (shown.length) board.sweep(viewOf(g), shown);
    if (finished.length > 1) sound.play("lines");
    else if (finished.length) sound.play("line");
    else if (numberDone) sound.play("number_done");
    if (finished.length) say(`${finished.length > 1 ? "Lines" : "Line"} finished`);
  }

  function dropHeart(index) {
    const heart = heartsOut.children[index];
    if (!heart || SudokuBoard.reduced()) return;
    heart.querySelectorAll(".piece").forEach((p) => p.remove());
    ["0 50% 50% 0", "0 0 50% 50%", "50% 50% 0 0", "50% 0 0 50%"].forEach((inset, k) => {
      const piece = document.createElement("span");
      piece.className = "piece";
      piece.style.cssText = `clip-path:inset(${inset});animation-delay:${k * 60}ms`;
      piece.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="assets/icons.svg#i-heart"/></svg>';
      piece.addEventListener("animationend", () => piece.remove(), { once: true });
      heart.append(piece);
    });
  }

  function place(d) {
    const g = selected;
    if (g === null || given[g] || state.solved || state.over || isCorrect(g) || showingOverview) return;
    begin();
    const v = viewOf(g);
    if (notesMode) {
      if (state.values[g]) return;
      const notes = new Set(notesOf(g));
      history.push({ g, value: 0, wrong: false, notes: [...notes], cleared: [] });
      if (notes.has(d)) notes.delete(d);
      else notes.add(d);
      state.notes[g] = [...notes].sort();
      drawCell(v);
      sound.play("note");
      return save();
    }
    if (state.values[g] === d) return;
    const entry = { g, value: state.values[g], wrong: isWrong(g), notes: notesOf(g), cleared: [] };
    history.push(entry);
    state.values[g] = d;
    state.notes[g] = [];
    if (d === solution[g]) {
      state.wrong = state.wrong.filter((k) => k !== g);
      // A correct number clears its notes from the cells it sees.
      for (const peer of houses.peers[g]) {
        if (notesOf(peer).includes(d)) {
          entry.cleared.push(peer);
          state.notes[peer] = notesOf(peer).filter((n) => n !== d);
          const pv = viewOf(peer);
          if (pv >= 0) drawCell(pv);
        }
      }
      drawCell(v, true);
      sound.play(`tap_${d}`);
      highlight();
      rewards(g);
    } else {
      state.wrong = [...state.wrong.filter((k) => k !== g), g];
      state.hearts--;
      drawCell(v, true);
      board.pulse(v);
      dropHeart(state.hearts);
      sound.play("mistake");
      drawStatus();
      highlight();
      say(`${d} doesn't go there. ${state.hearts} ${state.hearts === 1 ? "heart" : "hearts"} left.`);
      if (state.hearts === 0) gameOver(v);
    }
    save();
  }

  function erase() {
    const g = selected;
    if (g === null || given[g] || state.solved || state.over || isCorrect(g) || showingOverview) return;
    if (!state.values[g] && !notesOf(g).length) return;
    history.push({ g, value: state.values[g], wrong: isWrong(g), notes: notesOf(g), cleared: [] });
    state.values[g] = 0;
    state.notes[g] = [];
    state.wrong = state.wrong.filter((k) => k !== g);
    drawCell(viewOf(g));
    highlight();
    sound.play("erase");
    save();
  }

  function undo() {
    if (state.solved || state.over) return;
    const last = history.pop();
    if (!last) return;
    const { g } = last;
    state.values[g] = last.value;
    state.notes[g] = last.notes;
    state.wrong = state.wrong.filter((k) => k !== g);
    if (last.wrong) state.wrong.push(g);
    const placed = solution[g];
    for (const peer of last.cleared) state.notes[peer] = [...notesOf(peer), placed].sort();
    if (houses.mode === "samurai" && viewOf(g) < 0) setFocus(houses.gridsOf[g][0], { quiet: true });
    for (const k of [g, ...last.cleared]) {
      const v = viewOf(k);
      if (v >= 0) drawCell(v);
    }
    drawPad();
    select(g);
    sound.play("undo");
    save();
  }

  function hint() {
    if (state.hints === 0 || state.solved || state.over) return;
    if (showingOverview) toggleOverview(false);
    let g = selected;
    if (g === null || given[g] || isCorrect(g)) {
      let open = view.filter((k) => !isCorrect(k));
      if (!open.length) open = houses.cells.filter((k) => !isCorrect(k));
      g = open[Math.floor(Math.random() * open.length)];
    }
    if (viewOf(g) < 0) setFocus(houses.gridsOf[g][0], { quiet: true });
    begin();
    state.hints--;
    state.values[g] = solution[g];
    state.notes[g] = [];
    state.wrong = state.wrong.filter((k) => k !== g);
    state.hinted = [...state.hinted, g];
    history = history.filter((entry) => entry.g !== g);
    select(g);
    drawCell(viewOf(g), true);
    drawStatus();
    sound.play("hint");
    const v = viewOf(g);
    say(`Hint: ${solution[g]} in row ${rowOf(v) + 1}, column ${colOf(v) + 1}.`);
    highlight();
    rewards(g);
    save();
  }

  async function solve(g) {
    state.solved = true;
    clearInterval(tickTimer);
    save();
    drawStatus();
    sound.play("solved");
    drawChoice();
    await board.finale(viewOf(g));
    showResult(true);
  }

  async function gameOver(v) {
    state.over = true;
    clearInterval(tickTimer);
    save();
    drawStatus();
    await wait(360);
    board.select(null);
    board.grey(true, v);
    sound.play("game_over");
    await wait(560);
    showResult(true);
  }

  // The gold plate, cut into squares on its right edge, with leaf squares following it (G199).
  function plate(time) {
    const squares = [[0, 0.95], [1, 0.55], [0, 0.8], [2, 0.35], [1, 0.75], [0, 0.6], [2, 0.5]];
    const leaf = squares.map(([row, alpha], col) =>
      `<rect class="leaf" x="${236 + col * 14}" y="${12 + row * 28 + (col % 2) * 14}" width="12" height="12" rx="1.5" style="opacity:${alpha};--k:${col}"/>`).join("");
    return `<svg class="plate" viewBox="0 0 340 96" role="img" aria-label="Time ${time}">
      <defs><linearGradient id="plate-gold" gradientTransform="rotate(80 .5 .5)"><stop offset="0" stop-color="var(--gold-light)"/><stop offset=".62" stop-color="var(--gold)"/></linearGradient></defs>
      <path class="plate-face" d="M20 0H204V14H218V28H204V42H218V56H204V70H218V84H204V96H20A20 20 0 0 1 0 76V20A20 20 0 0 1 20 0Z" fill="url(#plate-gold)"/>
      <text class="plate-num" x="22" y="66">${time}</text><text class="plate-unit" x="196" y="66" text-anchor="end">TIME</text>${leaf}</svg>`;
  }

  function showResult(animate) {
    const s = Math.floor(state.elapsed / 1000);
    const time = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    const name = `${MODES[choice.mode].name} · ${LEVELS[choice.level]}`;
    result.classList.toggle("is-over", state.over);
    result.classList.toggle("is-still", !animate);
    result.querySelector("h3").textContent = state.solved ? "Solved" : "Out of hearts";
    result.querySelector(".result-plate").innerHTML = state.solved ? plate(time) : "";
    result.querySelector("p").textContent = state.solved
      ? `${name}, with ${state.hearts} ${state.hearts === 1 ? "heart" : "hearts"} left. The app has hundreds more, in all four modes.`
      : "Every puzzle has one solution, found with logic alone. Try again: the board starts fresh.";
    result.querySelector(".play-again").textContent = state.solved ? "Play again" : "Try again";
    const other = result.querySelector(".play-next");
    other.hidden = !state.solved;
    other.textContent = `Next: #${choice.pick === 0 ? 2 : 1}`;
    result.hidden = false;
    say(state.solved ? `Solved in ${time}.` : "Out of hearts.");
  }

  // ---------- Choosing a puzzle ----------

  function drawChoice() {
    root.querySelectorAll("[data-mode]").forEach((button) => button.setAttribute("aria-checked", button.dataset.mode === choice.mode));
    root.querySelectorAll("[data-level]").forEach((button) => {
      button.setAttribute("aria-checked", button.dataset.level === choice.level);
      const solvedCount = SB_PUZZLES[choice.mode][button.dataset.level].filter((p) => store.get(`sudokubits-play-${p.id}`)?.solved).length;
      button.querySelector(".coat-count").textContent = `${solvedCount} of 2 solved`;
      button.style.setProperty("--done", solvedCount / 2);
    });
    root.querySelectorAll("[data-pick]").forEach((button) => button.setAttribute("aria-checked", Number(button.dataset.pick) === choice.pick));
    root.dataset.mode = choice.mode;
    const switcher = $("mode-switch");
    switcher.style.setProperty("--at", Object.keys(MODES).indexOf(choice.mode));
    $("mode-rule").textContent = MODES[choice.mode].rule;
    title.textContent = `${MODES[choice.mode].name} · ${LEVELS[choice.level]} · #${choice.pick + 1}`;
  }

  function open(next, { announce = true } = {}) {
    if (puzzle) save();
    clearInterval(tickTimer);
    board.stop();
    board.lower();
    board.grey(false);
    choice = { ...choice, ...next };
    store.set(CHOICE, choice);
    puzzle = SB_PUZZLES[choice.mode][choice.level][choice.pick];
    houses = new Houses(choice.mode, puzzle.c ?? []);
    given = [...puzzle.g].map((ch) => (ch === "." ? 0 : Number(ch)));
    solution = [...puzzle.s].map((ch) => (ch === "." ? 0 : Number(ch)));
    totals = [0, ...Array.from({ length: 9 }, (_, k) => houses.cells.filter((g) => solution[g] === k + 1).length)];
    state = load();
    history = [];
    selected = null;
    setNotes(false);
    result.hidden = true;
    samuraiBar.hidden = choice.mode !== "samurai";
    if (showingOverview) toggleOverview(false);
    root.classList.toggle("is-samurai", choice.mode === "samurai");
    setFocus(choice.mode === "samurai" ? state.focus ?? 2 : 0, { quiet: true });
    drawPad();
    drawStatus();
    drawChoice();
    if (state.solved) {
      board.boxes.forEach((box) => box.classList.add("is-lifted"));
      board.el.classList.add("is-gilded");
      board.select(null);
      showResult(false);
    } else if (state.over) {
      board.select(null);
      board.grey(true);
      showResult(false);
    } else tick();
    if (announce) say(`${title.textContent}. ${MODES[choice.mode].rule}`);
  }

  function restart() {
    board.stop();
    board.lower();
    board.grey(false);
    state = { ...fresh(), focus: state.focus };
    history = [];
    setNotes(false);
    result.hidden = true;
    clearInterval(tickTimer);
    save();
    selected = null;
    setFocus(focus, { quiet: true });
    drawPad();
    drawStatus();
    drawChoice();
    say("The board starts fresh.");
  }

  // ---------- Input ----------

  for (let d = 1; d <= 9; d++) {
    const key = document.createElement("button");
    key.type = "button";
    key.className = "key tile";
    key.dataset.digit = d;
    key.innerHTML = `<span class="num">${d}</span><svg class="check" viewBox="0 0 24 24" aria-hidden="true"><use href="assets/icons.svg#i-check"/></svg><small></small>`;
    key.addEventListener("click", () => place(d));
    pad.append(key);
  }

  element.addEventListener("click", (event) => {
    const cell = event.target.closest(".cell");
    if (cell) select(view[Number(cell.dataset.index)]);
  });

  function setNotes(on) {
    notesMode = on;
    notesButton.setAttribute("aria-pressed", on);
    pad.classList.toggle("notes-on", on);
  }

  function toggleNotes() {
    setNotes(!notesMode);
    say(notesMode ? "Notes on" : "Notes off");
  }

  root.querySelector(".game").addEventListener("keydown", (event) => {
    if (event.target.closest("a, .play-result")) return;
    if (selected === null) return;
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (event.key in moves) {
      event.preventDefault();
      const v = Math.max(0, viewOf(selected));
      const [dr, dc] = moves[event.key];
      const next = ((rowOf(v) + dr + 9) % 9) * 9 + ((colOf(v) + dc + 9) % 9);
      return select(view[next]);
    }
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault();
      return place(Number(event.key));
    }
    if (event.key === "Backspace" || event.key === "Delete" || event.key === "0") {
      event.preventDefault();
      return erase();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      return undo();
    }
    if (event.key.toLowerCase() === "n" && !event.ctrlKey && !event.metaKey && !event.altKey) toggleNotes();
  });

  $("play-undo").addEventListener("click", undo);
  $("play-erase").addEventListener("click", erase);
  hintButton.addEventListener("click", hint);
  notesButton.addEventListener("click", toggleNotes);
  $("play-restart").addEventListener("click", restart);
  overviewButton.addEventListener("click", () => toggleOverview());
  result.querySelector(".play-again").addEventListener("click", restart);
  result.querySelector(".play-next").addEventListener("click", () => open({ pick: choice.pick === 0 ? 1 : 0 }));

  // Radio groups: click, or arrow keys move the choice (one tab stop each).
  function radios(selector, read) {
    const group = [...root.querySelectorAll(selector)];
    group.forEach((button, k) => {
      button.addEventListener("click", () => open(read(button)));
      button.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const next = group[(k + step + group.length) % group.length];
        next.focus();
        next.click();
      });
    });
  }
  radios("[data-mode]", (b) => ({ mode: b.dataset.mode, pick: 0 }));
  radios("[data-level]", (b) => ({ level: b.dataset.level, pick: 0 }));
  radios("[data-pick]", (b) => ({ pick: Number(b.dataset.pick) }));

  // Keep one tab stop per radio group on the checked choice.
  const syncTabStops = () => root.querySelectorAll('[role="radio"]').forEach((b) => (b.tabIndex = b.getAttribute("aria-checked") === "true" ? 0 : -1));
  new MutationObserver(syncTabStops).observe(root, { subtree: true, attributeFilter: ["aria-checked"] });

  // ---------- Start ----------

  buildSamuraiButtons();
  const saved = store.get(CHOICE);
  if (saved && MODES[saved.mode] && LEVELS[saved.level] && (saved.pick === 0 || saved.pick === 1)) choice = saved;
  open(choice, { announce: false });
  syncTabStops();
  window.addEventListener("pagehide", save);
})();
