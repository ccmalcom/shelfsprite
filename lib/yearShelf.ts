/**
 * Where every book stands on the year page.
 *
 * The page keeps one set of books on screen and rearranges them from step to step, so each
 * arrangement here is a pure function from (books, width, height) to one box per book, in the
 * order the books were given. The page animates between boxes with CSS; the share image draws
 * the same boxes on a canvas.
 */
import type { YearBook } from './yearReview';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  /** Printed title: up the spine, along a lying book, or none when there is no room. */
  title: 'up' | 'along' | null;
  /** Shows the cover instead of the spine. */
  cover?: boolean;
  /** Degrees, about the bottom left corner. */
  lean?: number;
}

export interface Board {
  x: number;
  y: number;
  w: number;
}

export interface Tag {
  x: number;
  y: number;
  w: number;
  text: string;
  align: 'left' | 'center' | 'right';
  strong?: boolean;
}

export interface ShelfLayout {
  boxes: Box[];
  boards: Board[];
  tags: Tag[];
}

export interface Group {
  label: string;
  ids: number[];
  strong?: boolean;
}

const BOARD = 6;
const ROW_GAP = 12;
const TITLE_MIN_W = 13;
const TITLE_MIN_H = 64;

/** A steady pseudo-random number in [0, 1) per book, so heights and offsets never reshuffle. */
export function jitter(id: number, salt = 0): number {
  const x = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function typicalPages(books: YearBook[]): number {
  const known = books.flatMap((b) => (b.pages ? [b.pages] : [])).sort((a, b) => a - b);
  return known.length ? known[Math.floor(known.length / 2)] : 320;
}

/** Spine width as a share of spine height. Unknown lengths take the year's typical one. */
function thickness(book: YearBook, typical: number): number {
  const pages = Math.min(1200, Math.max(80, book.pages ?? typical));
  return 0.07 + pages / 3200;
}

const gone = (w: number): Box => ({ x: w / 2, y: 0, w: 10, h: 60, opacity: 0, title: null });

/** Off the top edge, waiting to drop in. */
export function aboveLayout(books: YearBook[], width: number, height: number): ShelfLayout {
  const placed = shelfLayout(books, width, height);
  return {
    ...placed,
    boxes: placed.boxes.map((b) => ({ ...b, y: b.y - height * 0.6, opacity: 0, lean: 0 })),
    tags: [],
  };
}

/** Which books go on which shelf when the shelves are `width` wide. */
function fillShelves(widths: number[], width: number): number[][] {
  const lines: number[][] = [[]];
  let used = 0;
  widths.forEach((w, i) => {
    if (used + w > width && lines[lines.length - 1].length > 0) {
      lines.push([]);
      used = 0;
    }
    lines[lines.length - 1].push(i);
    used += w;
  });
  return lines;
}

/** Upright in the order given, at the largest size that fits. */
export function shelfLayout(books: YearBook[], width: number, height: number): ShelfLayout {
  const TALLEST = 220;
  const SHORTEST = 10;
  const typical = typicalPages(books);
  const attempt = (spineH: number) => {
    const widths = books.map((b) => Math.min(width, Math.max(2, thickness(b, typical) * spineH)));
    return { spineH, widths, lines: fillShelves(widths, width) };
  };
  let fit = attempt(Math.max(SHORTEST, Math.min(TALLEST, height - BOARD)));
  while (
    fit.spineH > SHORTEST &&
    fit.lines.length * (fit.spineH + BOARD + ROW_GAP) - ROW_GAP > height
  ) {
    fit = attempt(Math.max(SHORTEST, fit.spineH * 0.97));
  }
  // One or two books alone on the last shelf look like a mistake. Slightly smaller books may
  // fit one shelf fewer or bring them company.
  const alone = (f: typeof fit) => f.lines.length > 1 && f.lines[f.lines.length - 1].length < 3;
  for (let h = fit.spineH, least = h * 0.75; alone(fit) && h > least; h *= 0.97) {
    const next = attempt(h);
    if (!alone(next)) fit = next;
  }
  const { spineH, widths, lines } = fit;
  const rowH = spineH + BOARD + ROW_GAP;
  const top = Math.max(0, (height - (rowH * lines.length - ROW_GAP)) / 2);
  const boxes: Box[] = new Array(books.length);
  const boards: Board[] = [];
  lines.forEach((line, row) => {
    const floor = top + rowH * row + spineH;
    boards.push({ x: 0, y: floor, w: width });
    let x = 0;
    line.forEach((i, at) => {
      const h = spineH * (0.8 + 0.2 * jitter(books[i].id));
      const w = widths[i];
      const box: Box = {
        x,
        y: floor - h,
        w,
        h,
        opacity: 1,
        title: w >= TITLE_MIN_W && h >= TITLE_MIN_H ? 'up' : null,
      };
      // The last book on a shelf with room to spare leans on its neighbor.
      const isEnd = row === lines.length - 1 && at === line.length - 1 && at > 0;
      const reach = h * Math.sin((8 * Math.PI) / 180);
      if (isEnd && x + reach + w < width - 4) {
        box.x = x + reach;
        box.lean = -8;
      }
      boxes[i] = box;
      x += w;
    });
  });
  return { boxes, boards, tags: [] };
}

/** Lying flat in columns, so the piles make a bar chart. Books in no group fade out. */
export function columnsLayout(
  books: YearBook[],
  groups: Group[],
  width: number,
  height: number
): ShelfLayout {
  const LABEL = 22;
  const COUNT = 18;
  const col = Math.min(width / Math.max(1, groups.length), 84);
  const left = (width - col * groups.length) / 2;
  const most = Math.max(1, ...groups.map((g) => g.ids.length));
  const floor = height - LABEL - BOARD;
  const step = Math.min(30, (floor - COUNT) / most);
  const gap = step > 6 ? 2 : step > 3 ? 1 : 0;
  const at = new Map(books.map((b, i) => [b.id, i]));
  const boxes = books.map(() => gone(width));
  const tags: Tag[] = [];
  groups.forEach((g, c) => {
    const x = left + c * col;
    g.ids.forEach((id, n) => {
      const i = at.get(id);
      if (i === undefined) return;
      const w = col - 6 - 4 * jitter(id);
      boxes[i] = {
        x: x + (col - w) / 2,
        y: floor - step * (n + 1) + gap,
        w,
        h: Math.max(1, step - gap),
        opacity: 1,
        title: w >= 78 && step >= 14 ? 'along' : null,
      };
    });
    tags.push({
      x,
      y: floor + BOARD + 4,
      w: col,
      text: g.label,
      align: 'center',
      strong: g.strong,
    });
    if (g.ids.length > 0) {
      tags.push({
        x,
        y: floor - step * g.ids.length - COUNT,
        w: col,
        text: String(g.ids.length),
        align: 'center',
        strong: g.strong,
      });
    }
  });
  return { boxes, boards: [{ x: 0, y: floor, w: width }], tags };
}

/** One pile (a few in a very big year), thickest at the bottom. Unknown lengths fade out. */
export function pileLayout(books: YearBook[], width: number, height: number): ShelfLayout {
  const known = books
    .map((b, i) => ({ i, id: b.id, pages: b.pages ?? 0 }))
    .filter((b) => b.pages > 0)
    .sort((a, b) => b.pages - a.pages || a.id - b.id);
  const boxes = books.map(() => gone(width));
  if (known.length === 0) return { boxes, boards: [], tags: [] };

  const floor = height - BOARD;
  const piles = Math.min(4, Math.max(1, Math.ceil((known.length * 7) / floor)));
  const room = piles === 1 ? Math.min(width * 0.6, 280) : width / piles - 10;
  // Deal the books out so the piles come out level.
  const stacks = Array.from({ length: piles }, () => ({ pages: 0, books: [] as typeof known }));
  for (const b of known) {
    const lightest = stacks.reduce((a, s) => (s.pages < a.pages ? s : a));
    lightest.books.push(b);
    lightest.pages += b.pages;
  }
  const tallest = Math.max(...stacks.map((s) => s.pages));
  const perPage = Math.min((floor - 4) / tallest, 44 / known[0].pages);

  stacks.forEach((stack, p) => {
    const left = piles === 1 ? 0 : p * (width / piles) + 5;
    // In a very big year the thinnest books are drawn thicker than scale, so the pile can overshoot.
    const natural = stack.books.reduce((sum, b) => sum + Math.max(1.5, b.pages * perPage), 0);
    const squeeze = Math.min(1, floor / natural);
    let y = floor;
    for (const b of stack.books) {
      const h = Math.max(1.5, b.pages * perPage) * squeeze;
      const w = room * (0.86 + 0.1 * jitter(b.id, 1));
      y -= h;
      boxes[b.i] = {
        x: left + (room - w) * jitter(b.id, 2),
        y,
        w,
        h: Math.max(1, h - (h > 4 ? 1.5 : 0.5)),
        opacity: 1,
        title: h >= 13 && w >= 90 ? 'along' : null,
      };
    }
  });

  const tags: Tag[] = [];
  if (piles === 1 && known.length > 1) {
    const tag = (b: (typeof known)[number]) => {
      const box = boxes[b.i];
      tags.push({
        x: room + 8,
        y: Math.min(floor - 16, Math.max(0, box.y + box.h / 2 - 8)),
        w: width - room - 8,
        text: `${b.pages} pages`,
        align: 'left',
      });
    };
    tag(known[0]);
    tag(known[known.length - 1]);
    // Two books of a thin pile can sit close enough for their labels to collide.
    if (Math.abs(tags[0].y - tags[1].y) < 18) tags.length = 0;
  }
  return { boxes, boards: [{ x: 0, y: floor, w: width }], tags };
}

/** One shelf per group, with the group's name above it. */
export function groupedLayout(
  books: YearBook[],
  groups: Group[],
  width: number,
  height: number
): ShelfLayout {
  const LABEL = 20;
  const typical = typicalPages(books);
  const at = new Map(books.map((b, i) => [b.id, i]));
  const boxes = books.map(() => gone(width));
  const rowH = Math.min(height / Math.max(1, groups.length), 130);
  const spineH = rowH - LABEL - BOARD - 8;
  const top = Math.max(0, (height - rowH * groups.length) / 2);
  const natural = (id: number) => thickness(books[at.get(id)!], typical) * spineH;
  const widest = Math.max(
    1,
    ...groups.map((g) => g.ids.filter((id) => at.has(id)).reduce((s, id) => s + natural(id), 0))
  );
  // Stretched until the longest shelf is full, so the shelves compare like bars.
  const scale = Math.min(3, width / widest);
  const boards: Board[] = [];
  const tags: Tag[] = [];
  groups.forEach((g, row) => {
    const floor = top + rowH * (row + 1) - BOARD - 4;
    boards.push({ x: 0, y: floor, w: width });
    tags.push({
      x: 0,
      y: floor - spineH - LABEL,
      w: width,
      text: `${g.label}, ${g.ids.length}`,
      align: 'left',
      strong: g.strong,
    });
    let x = 0;
    for (const id of g.ids) {
      const i = at.get(id);
      if (i === undefined) continue;
      const w = natural(id) * scale;
      const h = spineH * (0.82 + 0.18 * jitter(id));
      boxes[i] = {
        x,
        y: floor - h,
        w: Math.max(1.5, w - 0.5),
        h,
        opacity: 1,
        title: null,
      };
      x += w;
    }
  });
  return { boxes, boards, tags };
}

/** A few covers faced out, with the rest of the year on a low shelf underneath. */
export function facingLayout(
  books: YearBook[],
  ids: number[],
  width: number,
  height: number
): ShelfLayout {
  const chosen = ids.filter((id) => books.some((b) => b.id === id)).slice(0, 6);
  const rest = books.filter((b) => !chosen.includes(b.id));
  const lowH = rest.length > 0 ? Math.min(54, height * 0.16) : 0;
  const area = height - lowH - (rest.length > 0 ? 26 : 0) - BOARD;
  const rows = chosen.length > 3 ? 2 : 1;
  const perRow = Math.ceil(chosen.length / rows);
  const GAP = 14;
  const h = Math.min(
    (area - GAP * (rows - 1)) / rows,
    300,
    ((width - GAP * (perRow - 1)) / perRow) * 1.5
  );
  const w = h / 1.5;
  const block = h * rows + GAP * (rows - 1);
  const top = (area - block) / 2;
  const boxes = books.map(() => gone(width));
  const at = new Map(books.map((b, i) => [b.id, i]));
  chosen.forEach((id, n) => {
    const row = Math.floor(n / perRow);
    const inRow = Math.min(perRow, chosen.length - row * perRow);
    const left = (width - (w * inRow + GAP * (inRow - 1))) / 2;
    boxes[at.get(id)!] = {
      x: left + (n - row * perRow) * (w + GAP),
      y: top + row * (h + GAP),
      w,
      h,
      opacity: 1,
      title: null,
      cover: true,
    };
  });

  const boards: Board[] = [];
  if (rest.length > 0) {
    const floor = height - BOARD;
    const typical = typicalPages(books);
    const natural = rest.map((b) => thickness(b, typical) * lowH);
    const scale = Math.min(1, width / natural.reduce((s, x) => s + x, 0));
    const used = natural.reduce((s, x) => s + x * scale, 0);
    let x = (width - used) / 2;
    rest.forEach((b, n) => {
      const spineH = lowH * (0.8 + 0.2 * jitter(b.id));
      boxes[at.get(b.id)!] = {
        x,
        y: floor - spineH,
        w: natural[n] * scale,
        h: spineH,
        opacity: 0.45,
        title: null,
      };
      x += natural[n] * scale;
    });
    boards.push({ x: 0, y: floor, w: width });
  }
  return { boxes, boards, tags: [] };
}

/** Everything off stage, for steps that bring their own picture. */
export function clearedLayout(books: YearBook[], width: number, height: number): ShelfLayout {
  const placed = shelfLayout(books, width, height);
  return {
    // Up, not down: below the stage they would give the page something to scroll to.
    boxes: placed.boxes.map((b) => ({ ...b, y: b.y - height * 0.25, opacity: 0, lean: 0 })),
    boards: [],
    tags: [],
  };
}
