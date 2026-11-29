import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

/** Minimal A4 layout helper on top of pdf-lib: text, wrapping, rules, simple tables and automatic page breaks. */

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 48;
export const COLORS = {
  text: rgb(0.06, 0.09, 0.16),
  muted: rgb(0.39, 0.45, 0.55),
  border: rgb(0.89, 0.91, 0.94),
  primary: rgb(0.15, 0.39, 0.92),
  soft: rgb(0.97, 0.98, 0.99),
};

type Color = ReturnType<typeof rgb>;
export type Column = { header: string; width: number; align?: "left" | "right" };

export class PdfBuilder {
  doc!: PDFDocument;
  page!: PDFPage;
  regular!: PDFFont;
  bold!: PDFFont;
  y = 0;
  readonly left = MARGIN;
  readonly right = A4.width - MARGIN;
  readonly contentWidth = A4.width - MARGIN * 2;
  private footer: string;
  private safeCache = new Map<string, boolean>();

  private constructor(footer: string) {
    this.footer = footer;
  }

  static async create(title: string, footer: string) {
    const b = new PdfBuilder(footer);
    b.doc = await PDFDocument.create();
    b.doc.setTitle(title);
    b.doc.setProducer("ClinicDesk");
    b.doc.setCreator("ClinicDesk");
    b.regular = await b.doc.embedFont(StandardFonts.Helvetica);
    b.bold = await b.doc.embedFont(StandardFonts.HelveticaBold);
    b.addPage();
    return b;
  }

  addPage() {
    this.page = this.doc.addPage([A4.width, A4.height]);
    this.y = A4.height - MARGIN;
  }

  /** Standard fonts only cover WinAnsi; replace anything else so rendering never throws. */
  safe(text: string): string {
    const t = text
      .replace(/₹/g, "Rs. ")
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/\r?\n/g, " ");
    let out = "";
    for (const ch of t) {
      let ok = this.safeCache.get(ch);
      if (ok === undefined) {
        try {
          this.regular.encodeText(ch);
          ok = true;
        } catch {
          ok = false;
        }
        this.safeCache.set(ch, ok);
      }
      out += ok ? ch : "?";
    }
    return out;
  }

  ensure(height: number) {
    if (this.y - height < MARGIN + 30) this.addPage();
  }

  text(text: string, opts: { x?: number; size?: number; bold?: boolean; color?: Color; align?: "left" | "right" } = {}) {
    const size = opts.size ?? 10;
    const font = opts.bold ? this.bold : this.regular;
    const s = this.safe(text);
    const w = font.widthOfTextAtSize(s, size);
    const x = opts.align === "right" ? (opts.x ?? this.right) - w : (opts.x ?? this.left);
    this.page.drawText(s, { x, y: this.y - size, size, font, color: opts.color ?? COLORS.text });
  }

  /** Splits text into lines that fit maxWidth. Newlines in the source start new lines. */
  wrap(text: string, size: number, maxWidth: number, bold = false): string[] {
    const font = bold ? this.bold : this.regular;
    const lines: string[] = [];
    for (const para of text.split(/\r?\n/)) {
      let line = "";
      for (const word of this.safe(para).split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) line = candidate;
        else {
          if (line) lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  paragraph(text: string, opts: { size?: number; bold?: boolean; color?: Color; x?: number; maxWidth?: number } = {}) {
    const size = opts.size ?? 10;
    for (const line of this.wrap(text, size, opts.maxWidth ?? this.contentWidth, opts.bold)) {
      this.ensure(size + 4);
      this.text(line, { x: opts.x, size, bold: opts.bold, color: opts.color });
      this.y -= size + 4;
    }
  }

  move(dy: number) {
    this.y -= dy;
  }

  rule(color: Color = COLORS.border, thickness = 1) {
    this.page.drawLine({ start: { x: this.left, y: this.y }, end: { x: this.right, y: this.y }, thickness, color });
  }

  label(text: string) {
    this.ensure(28);
    this.text(text.toUpperCase(), { size: 8, bold: true, color: COLORS.muted });
    this.y -= 14;
  }

  /** Key/value pairs laid out in columns. */
  fields(pairs: [string, string][], columns = 3) {
    const colWidth = this.contentWidth / columns;
    for (let i = 0; i < pairs.length; i += columns) {
      this.ensure(30);
      const row = pairs.slice(i, i + columns);
      row.forEach(([k], c) => this.text(k, { x: this.left + c * colWidth, size: 8, color: COLORS.muted }));
      this.y -= 11;
      row.forEach(([, v], c) => this.text(this.wrap(v || "-", 10, colWidth - 8)[0] ?? "-", { x: this.left + c * colWidth, size: 10 }));
      this.y -= 18;
    }
  }

  table(columns: Column[], rows: string[][], opts: { size?: number } = {}) {
    const size = opts.size ?? 9;
    const pad = 5;
    const drawHeader = () => {
      this.ensure(24);
      this.page.drawRectangle({ x: this.left, y: this.y - 18, width: this.contentWidth, height: 18, color: COLORS.soft });
      let x = this.left;
      const saved = this.y;
      this.y -= 5;
      for (const col of columns) {
        const w = col.width * this.contentWidth;
        this.text(col.header, { x: col.align === "right" ? x + w - pad : x + pad, size: 8, bold: true, color: COLORS.muted, align: col.align });
        x += w;
      }
      this.y = saved - 18;
    };
    drawHeader();
    for (const row of rows) {
      const wrapped = row.map((cell, i) => this.wrap(cell || "-", size, columns[i]!.width * this.contentWidth - pad * 2));
      const height = Math.max(...wrapped.map((l) => l.length)) * (size + 3) + 9;
      if (this.y - height < MARGIN + 30) {
        this.addPage();
        drawHeader();
      }
      let x = this.left;
      columns.forEach((col, i) => {
        const w = col.width * this.contentWidth;
        wrapped[i]!.forEach((line, li) => {
          const saved = this.y;
          this.y -= 5 + li * (size + 3);
          this.text(line, { x: col.align === "right" ? x + w - pad : x + pad, size, align: col.align });
          this.y = saved;
        });
        x += w;
      });
      this.y -= height;
      this.rule();
    }
  }

  async finish(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const s = this.safe(`${this.footer}  |  Page ${i + 1} of ${pages.length}`);
      p.drawText(s, { x: MARGIN, y: 28, size: 7.5, font: this.regular, color: COLORS.muted });
    });
    return this.doc.save();
  }
}
