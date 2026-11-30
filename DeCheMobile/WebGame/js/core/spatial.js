/**
 * Fast O(N) Spatial Hash Grid for mobile 60 FPS collision, targeting, and touch picking.
 * Avoids O(N^2) scans when 200+ units clash in 8-nation battles.
 */
export class SpatialHash {
  constructor(mapSize, cellSize = 4) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(mapSize / cellSize) + 1;
    this.cells = new Array(this.cols * this.cols);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
    this._usedCells = [];
  }

  clear() {
    for (let i = 0; i < this._usedCells.length; i++) {
      this._usedCells[i].length = 0;
    }
    this._usedCells.length = 0;
  }

  insert(entity) {
    const cx = Math.max(0, Math.min(this.cols - 1, (entity.tx / this.cellSize) | 0));
    const cy = Math.max(0, Math.min(this.cols - 1, (entity.ty / this.cellSize) | 0));
    const bucket = this.cells[cy * this.cols + cx];
    if (bucket.length === 0) this._usedCells.push(bucket);
    bucket.push(entity);
  }

  /** Calls fn(entity) for every entity in cells intersecting circle (tx, ty, radius) */
  forEachInRadius(tx, ty, radius, fn) {
    const cs = this.cellSize;
    const x0 = Math.max(0, ((tx - radius) / cs) | 0);
    const x1 = Math.min(this.cols - 1, ((tx + radius) / cs) | 0);
    const y0 = Math.max(0, ((ty - radius) / cs) | 0);
    const y1 = Math.min(this.cols - 1, ((ty + radius) / cs) | 0);
    const r2 = radius * radius;
    for (let cy = y0; cy <= y1; cy++) {
      const rowOff = cy * this.cols;
      for (let cx = x0; cx <= x1; cx++) {
        const bucket = this.cells[rowOff + cx];
        for (let i = 0; i < bucket.length; i++) {
          const e = bucket[i];
          const dx = e.tx - tx, dy = e.ty - ty;
          if (dx * dx + dy * dy <= r2) {
            if (fn(e) === false) return;
          }
        }
      }
    }
  }
}
