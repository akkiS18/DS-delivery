// A4 die-cut card sheet: puts card-front.html / card-back.html on each cell.
// SHEET holds the cell positions. Measure them on an empty sheet with a ruler (mm) and change only this block.
// 2 columns x 5 rows with the rows touching: seen on the owner's photos (2026-11-28). left/top/gapX are estimates (+-2 mm) from photos, not a ruler.
const SHEET = {
  cols: 2,
  rows: 5,
  cardW: 85.6,  // CR80 bank-card size, measured from the photo of the cut sheet
  cardH: 54,
  left: 14.4,   // sheet left edge -> left edge of the first column
  top: 13.5,    // sheet top edge -> top edge of the first row
  gapX: 10,     // between the two columns
  gapY: 0,      // rows touch: the cards in a column are cut from one band
  radius: 3.2,  // corner rounding of the cut
};

// side: 'front' | 'back'. guides: draw the cut outlines (for a plain-paper test print).
// The back is mirrored left-right so it lines up when the sheet is turned over on its long edge.
function buildSheet(side, guides) {
  const S = SHEET, page = document.getElementById('sheet');
  const BX = 1.2, BY = 1; // extra the card pages carry around the cut (left/right, top/bottom)
  const bx = Math.min(BX, S.gapX / 2), by = Math.min(BY, S.gapY / 2);
  for (let r = 0; r < S.rows; r++) {
    for (let c = 0; c < S.cols; c++) {
      let x = S.left + c * (S.cardW + S.gapX);
      const y = S.top + r * (S.cardH + S.gapY);
      if (side === 'back') x = 210 - x - S.cardW;
      const cell = document.createElement('div');
      cell.className = 'cell';
      Object.assign(cell.style, { left: (x - bx) + 'mm', top: (y - by) + 'mm', width: (S.cardW + 2 * bx) + 'mm', height: (S.cardH + 2 * by) + 'mm' });
      const f = document.createElement('iframe');
      f.src = side === 'back' ? 'card-back.html' : 'card-front.html';
      Object.assign(f.style, { left: (bx - BX) + 'mm', top: (by - BY) + 'mm', width: (S.cardW + 2 * BX) + 'mm', height: (S.cardH + 2 * BY) + 'mm' });
      cell.appendChild(f);
      page.appendChild(cell);
      if (guides) {
        const g = document.createElement('div');
        g.className = 'guide';
        Object.assign(g.style, { left: x + 'mm', top: y + 'mm', width: S.cardW + 'mm', height: S.cardH + 'mm', borderRadius: S.radius + 'mm' });
        page.appendChild(g);
      }
    }
  }
}
