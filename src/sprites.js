// Pictures drawn once and stamped many times. They share a few big sheets, because a canvas can stamp thousands
// of pictures a frame only when they come from the same few images.
const SHEET = 1024, MAX_SHEETS = 32, GUTTER = 1, SHELF = 8;

export class Sprites {
  constructor() { this.clear(); }
  clear() { this.sheets = []; this.shelves = new Map(); this.pictures = new Map(); this.queue = []; }

  // Call before each frame. Pictures are sized for one scale, so a new scale starts over.
  begin(ctx, cellSize) {
    const { a, e, f } = ctx.getTransform(), cell = a * cellSize;
    if (cell !== this.cell) this.clear();
    Object.assign(this, { ctx, cell, x: e, y: f });
  }

  // Finds room for a picture on a shelf of its height, opening another shelf or sheet when they are full.
  place(w, h) {
    const tall = Math.ceil((h + GUTTER) / SHELF) * SHELF, wide = w + GUTTER;
    let shelf = this.shelves.get(tall);
    if (!shelf || shelf.x + wide > shelf.sheet.canvas.width) {
      let sheet = this.sheets.at(-1);
      if (!sheet || sheet.used + tall > sheet.canvas.height || wide > sheet.canvas.width) {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(SHEET, wide); canvas.height = Math.max(SHEET, tall);
        this.sheets.push(sheet = { canvas, ctx: canvas.getContext('2d'), used: 0 });
      }
      this.shelves.set(tall, shelf = { sheet, x: 0, y: sheet.used });
      sheet.used += tall;
    }
    const spot = { sheet: shelf.sheet, x: shelf.x, y: shelf.y, w, h };
    shelf.x += wide; return spot;
  }

  // Stamps the picture called `key` over `box`, in cells. A `still` box lines up with the canvas's pixels. `draw` makes
  // the picture the first time, given a canvas and the page's corner on it. `warp` turns or stretches it about a point,
  // with the first four numbers of a canvas transform.
  add(key, box, draw, warp) {
    const { cell } = this;
    let picture = this.pictures.get(key);
    if (!picture) {
      picture = this.place(Math.ceil(box.w * cell), Math.ceil(box.h * cell));
      const { sheet: { ctx }, x, y, w, h } = picture;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      draw(ctx, x - box.x * cell, y - box.y * cell); ctx.restore();
      this.pictures.set(key, picture);
    }
    const x = this.x + box.x * cell, y = this.y + box.y * cell;
    this.queue.push({ picture, x: box.still ? Math.round(x) : x, y: box.still ? Math.round(y) : y, alpha: this.ctx.globalAlpha, warp,
      ...(warp && { left: (box.x - warp.x) * cell, top: (box.y - warp.y) * cell }) });
  }

  // Everything waits here, so new pictures are finished before any sheet is read.
  flush() {
    const { ctx, queue } = this;
    if (!queue.length) return;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const { picture: { sheet, x: sx, y: sy, w, h }, x, y, alpha, warp, left, top } of queue) {
      ctx.globalAlpha = alpha;
      if (warp) {
        ctx.setTransform(...warp.by, x - left, y - top);
        ctx.drawImage(sheet.canvas, sx, sy, w, h, left, top, w, h);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      } else ctx.drawImage(sheet.canvas, sx, sy, w, h, x, y, w, h);
    }
    ctx.restore(); queue.length = 0;
    while (this.sheets.length > MAX_SHEETS) {
      const oldest = this.sheets.shift();
      for (const [key, { sheet }] of this.pictures) if (sheet === oldest) this.pictures.delete(key);
      for (const [tall, { sheet }] of this.shelves) if (sheet === oldest) this.shelves.delete(tall);
    }
  }
}
