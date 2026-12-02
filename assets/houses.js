// Which cells must differ in each mode: a port of the app's domain/modes/Houses.kt (T30, spec §4.1).
// Cells are squares of a width x width grid, row by row, as puzzles store them: 9 x 9, or 21 x 21
// for Samurai, whose 72 squares outside the five grids are not cells.
(() => {
  const SIZE = 9;
  const SAMURAI_WIDTH = 21;
  // Each Samurai grid's top-left square (row, column), in reading order.
  const SAMURAI_CORNERS = [[0, 0], [0, 12], [6, 6], [12, 0], [12, 12]];

  function gridHouses(width, top, left) {
    const at = (r, c) => (top + r) * width + left + c;
    const range = Array.from({ length: SIZE }, (_, k) => k);
    const rows = range.map((r) => range.map((c) => at(r, c)));
    const cols = range.map((c) => range.map((r) => at(r, c)));
    const boxes = range.map((b) => range.map((i) => at(Math.floor(b / 3) * 3 + Math.floor(i / 3), (b % 3) * 3 + (i % 3))));
    return [...rows, ...cols, ...boxes];
  }

  class Houses {
    constructor(mode, cages = []) {
      this.mode = mode;
      this.cages = cages.map(([sum, cells]) => ({ sum, cells }));
      if (mode === "samurai") {
        this.width = SAMURAI_WIDTH;
        this.grids = SAMURAI_CORNERS.map(([top, left]) =>
          Array.from({ length: 81 }, (_, k) => (top + Math.floor(k / 9)) * SAMURAI_WIDTH + left + (k % 9)));
        // A shared box is one house: the copy is dropped.
        const seen = new Set();
        this.houses = SAMURAI_CORNERS.flatMap(([top, left]) => gridHouses(SAMURAI_WIDTH, top, left)).filter((house) => {
          const key = house.join(",");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        this.cells = [...new Set(this.grids.flat())].sort((a, b) => a - b);
      } else {
        this.width = SIZE;
        const grid = Array.from({ length: 81 }, (_, k) => k);
        this.grids = [grid];
        this.cells = grid;
        this.houses = gridHouses(SIZE, 0, 0);
        if (mode === "diagonal") {
          this.houses.push(grid.filter((k) => Math.floor(k / 9) === k % 9));
          this.houses.push(grid.filter((k) => Math.floor(k / 9) + (k % 9) === 8));
        }
      }
      const squares = this.width * this.width;
      this.active = new Array(squares).fill(false);
      this.cells.forEach((k) => (this.active[k] = true));
      this.housesOf = Array.from({ length: squares }, () => []);
      this.houses.forEach((house) => house.forEach((k) => this.housesOf[k].push(house)));
      this.cageOf = new Array(squares).fill(null);
      this.cages.forEach((cage) => cage.cells.forEach((k) => (this.cageOf[k] = cage)));
      this.gridsOf = Array.from({ length: squares }, () => []);
      this.grids.forEach((grid, g) => grid.forEach((k) => this.gridsOf[k].push(g)));
      // House mates, and cage mates in Killer: the cells that may not hold the same digit.
      this.peers = Array.from({ length: squares }, (_, k) => {
        const mates = new Set();
        this.housesOf[k].forEach((house) => house.forEach((m) => mates.add(m)));
        this.cageOf[k]?.cells.forEach((m) => mates.add(m));
        mates.delete(k);
        return [...mates];
      });
    }

    isCell(k) {
      return k >= 0 && k < this.active.length && this.active[k];
    }
  }

  Houses.SAMURAI_CORNERS = SAMURAI_CORNERS;
  Houses.SAMURAI_WIDTH = SAMURAI_WIDTH;
  window.Houses = Houses;
})();
