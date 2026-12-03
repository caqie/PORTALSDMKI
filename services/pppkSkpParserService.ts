import { ensurePdfJsLoaded } from '../pdfParserUtils';
import { PPPKRhkItem, PPPKBuktiDukung } from '../types';

export interface ParsedSkpRhkCandidate {
  id: string;
  selected: boolean;
  no: number;
  rhkAtasan: string;
  rencanaHasilKerja: string;
  aspek: string;
  indikatorKinerja: string;
  targetTeks: string;
  target: number;
  satuan: string;
  realisasiTeks: string;
  realisasi: number;
  umpanBalik: string;
}

export interface ParsedSkpResult {
  sumberEkstraksi: 'PDF_TEXT' | 'VISION_AI';
  items: ParsedSkpRhkCandidate[];
}

// In-memory Blob URL registry so preview/download links remain valid across tab switches without bloating localStorage
const sessionBlobUrlMap = new Map<string, string>();

export function registerSkpBlobUrl(key: string, file: File): string {
  const existing = sessionBlobUrlMap.get(key);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {}
  }
  const url = URL.createObjectURL(file);
  sessionBlobUrlMap.set(key, url);
  return url;
}

export function resolveBuktiUrl(id?: string, fallbackUrl?: string): string {
  if (id) {
    if (sessionBlobUrlMap.has(id)) {
      return sessionBlobUrlMap.get(id)!;
    }
    const baseKey = id.replace(/-\d+$/, '');
    if (sessionBlobUrlMap.has(baseKey)) {
      return sessionBlobUrlMap.get(baseKey)!;
    }
  }
  return fallbackUrl || '';
}

function parseNumericAndUnit(rawText: string | undefined, fallbackNum?: number, fallbackUnit?: string): { num: number; unit: string; display: string } {
  const text = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) {
    return {
      num: typeof fallbackNum === 'number' && !Number.isNaN(fallbackNum) ? fallbackNum : 100,
      unit: fallbackUnit || '%',
      display: fallbackNum !== undefined ? `${fallbackNum}${fallbackUnit ? ` ${fallbackUnit}` : ''}` : '100%'
    };
  }

  // Match patterns like "100%", "100 %", "12 Laporan", "1-2 Dokumen", "95,5%"
  const rangeMatch = text.match(/(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(.*)/);
  if (rangeMatch) {
    const num = parseFloat(rangeMatch[2].replace(',', '.'));
    const unit = (rangeMatch[3] || fallbackUnit || '%').trim() || '%';
    return { num: Number.isNaN(num) ? 1 : num, unit, display: text };
  }

  const numMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(.*)/);
  if (numMatch) {
    const num = parseFloat(numMatch[1].replace(',', '.'));
    const restUnit = (numMatch[2] || '').trim();
    const unit = restUnit || fallbackUnit || (text.includes('%') ? '%' : 'Dokumen');
    return { num: Number.isNaN(num) ? (fallbackNum ?? 1) : num, unit, display: text };
  }

  return {
    num: typeof fallbackNum === 'number' && !Number.isNaN(fallbackNum) ? fallbackNum : 100,
    unit: fallbackUnit || '%',
    display: text
  };
}

function normalizeTextKey(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function aspectPriorityScore(item: ParsedSkpRhkCandidate): number {
  const asp = (item.aspek || '').toLowerCase();
  const sat = (item.satuan || '').toLowerCase();
  if (asp.includes('kuantitas')) return 4;
  if (asp.includes('kualitas') || sat === '%') return 3;
  if (asp.includes('biaya')) return 2;
  if (asp.includes('waktu') || sat.includes('bulan') || sat.includes('hari')) return 1;
  return 2;
}

function deduplicateRhkCandidates(list: ParsedSkpRhkCandidate[]): ParsedSkpRhkCandidate[] {
  const map = new Map<string, ParsedSkpRhkCandidate>();

  list.forEach((item) => {
    const cleanRhk = (item.rencanaHasilKerja || '').trim();
    if (!cleanRhk || cleanRhk.length < 4 || /^[-–—]+$/.test(cleanRhk)) return;
    // Deduplicate by RHK text itself so Kualitas & Waktu sub-rows collapse into 1 clean RHK item
    const key = normalizeTextKey(cleanRhk);

    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
    } else {
      const pickNewPrimary = aspectPriorityScore(item) > aspectPriorityScore(existing);
      const primary = pickNewPrimary ? item : existing;
      const secondary = pickNewPrimary ? existing : item;

      map.set(key, {
        ...primary,
        rhkAtasan: primary.rhkAtasan || secondary.rhkAtasan,
        aspek: primary.aspek || secondary.aspek,
        indikatorKinerja: primary.indikatorKinerja || secondary.indikatorKinerja,
        target: primary.target || secondary.target,
        targetTeks: primary.targetTeks || secondary.targetTeks,
        satuan: primary.satuan || secondary.satuan,
        realisasi: primary.realisasi > 0 ? primary.realisasi : secondary.realisasi,
        realisasiTeks: primary.realisasiTeks || secondary.realisasiTeks,
        umpanBalik: primary.umpanBalik || secondary.umpanBalik
      });
    }
  });

  return Array.from(map.values()).map((it, idx) => ({
    ...it,
    no: idx + 1
  }));
}

interface PositionedItem {
  str: string;
  x: number;
  y: number;
}

/**
 * Extract text lines with X/Y coordinates from PDF using PDF.js
 */
async function extractPdfLinesWithPositions(file: File): Promise<{ pageTexts: string[]; pageRows: PositionedItem[][][]; totalChars: number }> {
  const pdfjsLib = await ensurePdfJsLoaded();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

  const pageTexts: string[] = [];
  const pageRows: PositionedItem[][][] = [];
  let totalChars = 0;

  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      try {
        const textContent = await page.getTextContent();
        const items = (textContent.items || []) as any[];
        const rowsMap: Record<number, PositionedItem[]> = {};

        items.forEach((it) => {
          const s = String(it.str || '').trim();
          if (!s) return;
          totalChars += s.length;
          const x = it.transform?.[4] ?? 0;
          const y = Math.round((it.transform?.[5] ?? 0) * 2) / 2;
          const matchY = Object.keys(rowsMap).find((ey) => Math.abs(Number(ey) - y) < 4);
          const posItem: PositionedItem = { str: s, x, y };
          if (matchY) {
            rowsMap[Number(matchY)].push(posItem);
          } else {
            rowsMap[y] = [posItem];
          }
        });

        const sortedYs = Object.keys(rowsMap).map(Number).sort((a, b) => b - a);
        const rowsForPage: PositionedItem[][] = [];
        const lines: string[] = [];

        sortedYs.forEach((y) => {
          const lineItems = rowsMap[y].sort((a, b) => a.x - b.x);
          rowsForPage.push(lineItems);
          lines.push(lineItems.map((i) => i.str).join(' '));
        });

        pageRows.push(rowsForPage);
        pageTexts.push(lines.join('\n'));
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }
  } finally {
    if (typeof pdf.destroy === 'function') {
      await pdf.destroy().catch(() => {});
    }
  }

  return { pageTexts, pageRows, totalChars };
}

/**
 * Column-aware PDF.js table parser for Excel / e-Kinerja SKP exports with merged cells & multiple Aspek sub-rows.
 */
function parseSkpFromColumnRows(pageRows: PositionedItem[][][]): ParsedSkpResult | null {
  const candidates: ParsedSkpRhkCandidate[] = [];

  for (const rows of pageRows) {
    // Flatten items to locate table header row containing ASPEK + TARGET
    const flatItems: PositionedItem[] = [];
    rows.forEach((r) => r.forEach((it) => flatItems.push(it)));

    const aspekHeader = flatItems.find((it) => /^ASPEK$/i.test(it.str.trim()));
    const targetHeader = flatItems.find(
      (it) => /^TARGET$/i.test(it.str.trim()) && (!aspekHeader || it.x > aspekHeader.x)
    );
    if (!aspekHeader || !targetHeader) continue;

    const headerY = aspekHeader.y;

    // Collect header items in the header vertical band
    const headerBand = flatItems.filter((it) => Math.abs(it.y - headerY) <= 26);

    const indHeader = headerBand.find((it) => /INDIKATOR/i.test(it.str) && it.x > aspekHeader.x);
    const realHeader = headerBand.find((it) => /REALISASI/i.test(it.str) && it.x > targetHeader.x);
    const umpanHeader = headerBand.find((it) => /UMPAN/i.test(it.str) && it.x > (realHeader?.x ?? targetHeader.x));

    // Find "RENCANA HASIL KERJA PIMPINAN YANG DIINTERVENSI" vs "RENCANA HASIL KERJA"
    const pimpinanAnchorItems = headerBand.filter(
      (it) => /(PIMPINAN|DIINTERVENSI)/i.test(it.str) && it.x < aspekHeader.x
    );
    const pimAvgX =
      pimpinanAnchorItems.length > 0
        ? pimpinanAnchorItems.reduce((s, it) => s + it.x, 0) / pimpinanAnchorItems.length
        : 0;

    // Exclude ALL header lines belonging to the Pimpinan column (e.g. "RENCANA HASIL" / "KERJA" above "PIMPINAN")
    const rhkHeaderItems = headerBand.filter(
      (it) =>
        /(RENCANA|HASIL|KERJA)/i.test(it.str) &&
        !/(PIMPINAN|DIINTERVENSI)/i.test(it.str) &&
        it.x < aspekHeader.x &&
        (pimpinanAnchorItems.length === 0 || it.x > pimAvgX + 42)
    );

    if (rhkHeaderItems.length === 0) continue;

    // Use real ASPEK cells below header to determine exact left boundary of ASPEK column
    const stopItem = flatItems.find(
      (it) =>
        it.y < headerY - 20 &&
        /^(RATING\s+HASIL\s+KERJA|PERILAKU\s+KERJA)/i.test(it.str.trim())
    );
    const bottomBoundaryY = stopItem ? stopItem.y + 4 : -99999;

    const bodyItems = flatItems.filter((it) => it.y < headerY - 14 && it.y > bottomBoundaryY);
    const aspekValues = bodyItems.filter(
      (it) =>
        /^(Kualitas|Kuantitas|Waktu|Biaya)$/i.test(it.str.trim()) &&
        Math.abs(it.x - aspekHeader.x) <= 45
    );

    if (aspekValues.length === 0) continue;

    const aspekLeftX = Math.min(...aspekValues.map((a) => a.x)) - 12;
    const indLeftX = indHeader ? Math.max(aspekLeftX + 32, indHeader.x - 16) : aspekLeftX + 42;
    const targetLeftX = targetHeader.x - 16;
    const realLeftX = realHeader ? realHeader.x - 16 : targetHeader.x + 48;
    const umpanLeftX = umpanHeader ? umpanHeader.x - 18 : realLeftX + 55;

    // Determine RHK column left boundary strictly after Pimpinan column
    const rhkAnchorX = Math.min(...rhkHeaderItems.map((i) => i.x));
    const minValidRhkX = pimpinanAnchorItems.length > 0 ? pimAvgX + 42 : 65;

    let rhkLeftX = Math.max(minValidRhkX, Math.min(rhkAnchorX - 80, (minValidRhkX + aspekLeftX) / 2 - 40));

    // Refine rhkLeftX using leftmost x of actual body items inside [minValidRhkX, aspekLeftX)
    const candidateLeftXs = bodyItems
      .filter(
        (it) =>
          it.x >= minValidRhkX &&
          it.x < aspekLeftX - 20 &&
          !/^(A\.|B\.|KINERJA|-)$/i.test(it.str.trim())
      )
      .map((it) => it.x);
    if (candidateLeftXs.length > 0) {
      rhkLeftX = Math.min(...candidateLeftXs) - 4;
    }

    // Group RHK column lines into distinct RHK blocks separated by vertical gaps
    const rhkColItems = bodyItems
      .filter(
        (it) =>
          it.x >= rhkLeftX &&
          it.x < aspekLeftX - 4 &&
          !/^(A\.\s*KINERJA|B\.\s*KINERJA|KINERJA\s+UTAMA|KINERJA\s+TAMBAHAN|-)$/i.test(it.str.trim())
      )
      .sort((a, b) => b.y - a.y || a.x - b.x);

    // Merge items on same Y line inside RHK column
    const rhkLines: Array<{ y: number; text: string }> = [];
    rhkColItems.forEach((it) => {
      const last = rhkLines[rhkLines.length - 1];
      if (last && Math.abs(last.y - it.y) <= 4) {
        last.text = `${last.text} ${it.str}`.replace(/\s+/g, ' ').trim();
      } else {
        rhkLines.push({ y: it.y, text: it.str.trim() });
      }
    });

    const rhkBlocks: Array<{ yTop: number; yBottom: number; text: string }> = [];
    rhkLines.forEach((ln) => {
      const prev = rhkBlocks[rhkBlocks.length - 1];
      if (prev && prev.yBottom - ln.y <= 15) {
        prev.text = `${prev.text} ${ln.text}`.replace(/\s+/g, ' ').trim();
        prev.yBottom = ln.y;
      } else {
        rhkBlocks.push({ yTop: ln.y, yBottom: ln.y, text: ln.text });
      }
    });

    if (rhkBlocks.length === 0) continue;

    // Pair each RHK block with its Aspek / Target / Realisasi / Indikator / Umpan sub-rows
    rhkBlocks.forEach((block, bIdx) => {
      const cleanText = block.text.trim();
      if (cleanText.length < 8 || /^[-–—]+$/.test(cleanText)) return;

      const nextBlockTop = bIdx + 1 < rhkBlocks.length ? rhkBlocks[bIdx + 1].yTop : bottomBoundaryY;
      const bandTopY = block.yTop + 14;
      const bandBottomY = nextBlockTop + 6;

      const bandAspeks = aspekValues
        .filter((a) => a.y <= bandTopY && a.y > bandBottomY)
        .sort((a, b) => b.y - a.y);

      // Prefer Kuantitas / Kualitas row over Waktu row
      const sortedSubRows = [...bandAspeks].sort((a, b) => {
        const score = (s: string) =>
          /kuantitas/i.test(s) ? 4 : /kualitas/i.test(s) ? 3 : /biaya/i.test(s) ? 2 : 1;
        return score(b.str) - score(a.str);
      });

      const chosenAspek = sortedSubRows[0];
      const subY = chosenAspek ? chosenAspek.y : block.yTop;
      const subIdx = chosenAspek ? bandAspeks.findIndex((a) => a === chosenAspek) : -1;
      const nextSubY =
        subIdx >= 0 && subIdx + 1 < bandAspeks.length ? bandAspeks[subIdx + 1].y + 4 : bandBottomY;

      const collectColText = (minX: number, maxX: number) =>
        bodyItems
          .filter(
            (it) =>
              it.x >= minX &&
              it.x < maxX &&
              it.y <= subY + 12 &&
              it.y > nextSubY &&
              !/^[-–—]+$/.test(it.str.trim())
          )
          .sort((a, b) => b.y - a.y || a.x - b.x)
          .map((it) => it.str.trim())
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

      const indikatorText = collectColText(indLeftX, targetLeftX);
      const targetRaw = collectColText(targetLeftX, realLeftX);
      const realisasiRaw = collectColText(realLeftX, umpanLeftX);
      const umpanRaw = collectColText(umpanLeftX, 99999);

      const parsedTarget = parseNumericAndUnit(targetRaw, 100, '%');
      const parsedReal = parseNumericAndUnit(realisasiRaw, parsedTarget.num, parsedTarget.unit);

      candidates.push({
        id: `SKP-RHK-${Date.now()}-${candidates.length + 1}`,
        selected: true,
        no: candidates.length + 1,
        rhkAtasan: '',
        rencanaHasilKerja: cleanText,
        aspek: chosenAspek ? chosenAspek.str.trim() : 'Kualitas',
        indikatorKinerja: indikatorText,
        targetTeks: parsedTarget.display,
        target: parsedTarget.num,
        satuan: parsedTarget.unit,
        realisasiTeks: parsedReal.display,
        realisasi: parsedReal.num,
        umpanBalik: umpanRaw
      });
    });
  }

  const deduped = deduplicateRhkCandidates(candidates);
  if (deduped.length === 0) return null;

  return {
    sumberEkstraksi: 'PDF_TEXT',
    items: deduped
  };
}

/**
 * Deterministic native PDF text parser for e-Kinerja BKN / Kemenkumham SKP PDFs
 */
function parseSkpFromNativeText(pageTexts: string[]): ParsedSkpResult | null {
  const fullText = pageTexts.join('\n');
  const upperText = fullText.toUpperCase();

  // Excel / BKN multi-column SKP tables with merged cells (e.g. RHK Pimpinan + multiple RHKs + Kualitas/Waktu)
  // are far more accurately parsed via the multimodal layout parser than flat line regexes.
  if (
    upperText.includes('RENCANA HASIL KERJA PIMPINAN') ||
    upperText.includes('REKAMAN INFORMASI UMPAN BALIK') ||
    upperText.includes('INDIKATOR KINERJA INDIVIDU')
  ) {
    return null;
  }

  if (
    !upperText.includes('RENCANA HASIL KERJA') &&
    !upperText.includes('SASARAN KINERJA PEGAWAI') &&
    !upperText.includes('EVALUASI KINERJA PEGAWAI')
  ) {
    return null;
  }

  const lines = fullText.split('\n').map((l) => l.trim()).filter(Boolean);

  // Extract RHK rows inside HASIL KERJA sections (only RHK is taken from SKP)
  const candidates: ParsedSkpRhkCandidate[] = [];
  let inHasilKerjaSection = false;
  let currentBlock: string[] = [];

  const flushBlock = (blockLines: string[]) => {
    if (blockLines.length === 0) return;
    const joined = blockLines.join(' ').replace(/\s+/g, ' ').trim();
    const noMatch = joined.match(/^(\d{1,2})\s+(.+)/);
    if (!noMatch) return;
    const no = parseInt(noMatch[1], 10);
    const body = noMatch[2].trim();
    if (body.length < 10) return;

    // Look for Aspek marker (Kualitas | Kuantitas | Waktu | Biaya)
    const aspekMatch = body.match(/\b(Kualitas|Kuantitas|Waktu|Biaya)\b/i);
    let aspek = aspekMatch ? aspekMatch[1] : 'Kualitas';
    let rhkPart = body;
    let tailPart = '';

    if (aspekMatch && typeof aspekMatch.index === 'number') {
      rhkPart = body.slice(0, aspekMatch.index).trim();
      tailPart = body.slice(aspekMatch.index + aspekMatch[0].length).trim();
    }

    // Try extracting target / realisasi numbers (e.g., 100% 100% UMPAN BALIK)
    const targetNums = tailPart.match(/(\d+(?:[.,]\d+)?\s*(?:%|Laporan|Dokumen|Berkas|Kegiatan|Hari|Bulan|Paket|Unit))/gi) || [];
    const targetRaw = targetNums[0] || '';
    const realisasiRaw = targetNums[1] || targetRaw;

    let indikator = tailPart;
    if (targetRaw) {
      const idx = tailPart.indexOf(targetRaw);
      if (idx > 0) indikator = tailPart.slice(0, idx).trim();
    }

    let umpanBalik = '';
    if (targetNums.length >= 2) {
      const lastToken = targetNums[targetNums.length - 1];
      const lastIdx = tailPart.lastIndexOf(lastToken);
      if (lastIdx >= 0) {
        umpanBalik = tailPart.slice(lastIdx + lastToken.length).trim();
      }
    }

    const parsedTarget = parseNumericAndUnit(targetRaw, 100, '%');
    const parsedReal = parseNumericAndUnit(realisasiRaw, parsedTarget.num, parsedTarget.unit);

    candidates.push({
      id: `SKP-RHK-${Date.now()}-${candidates.length + 1}`,
      selected: true,
      no,
      rhkAtasan: '',
      rencanaHasilKerja: rhkPart || body,
      aspek,
      indikatorKinerja: indikator,
      targetTeks: parsedTarget.display,
      target: parsedTarget.num,
      satuan: parsedTarget.unit,
      realisasiTeks: parsedReal.display,
      realisasi: parsedReal.num,
      umpanBalik
    });
  };

  lines.forEach((line) => {
    const up = line.toUpperCase();
    if (up.includes('HASIL KERJA') || up.includes('A. UTAMA') || up.includes('A. KINERJA UTAMA')) {
      inHasilKerjaSection = true;
      return;
    }
    if (
      inHasilKerjaSection &&
      (up.startsWith('PERILAKU KERJA') ||
        up.startsWith('RATING HASIL KERJA') ||
        up.startsWith('CORE VALUES') ||
        up.startsWith('LAMPIRAN SASARAN'))
    ) {
      flushBlock(currentBlock);
      currentBlock = [];
      inHasilKerjaSection = false;
      return;
    }

    if (!inHasilKerjaSection) return;
    if (
      up.includes('RENCANA HASIL KERJA') ||
      up.includes('INDIKATOR KINERJA') ||
      up.includes('(1)') ||
      up.includes('(BERSAMBUNG') ||
      up.startsWith('A. UTAMA') ||
      up.startsWith('A. KINERJA') ||
      up.startsWith('B. TAMBAHAN')
    ) {
      return;
    }

    if (/^\d{1,2}\s+[A-Za-z]/.test(line)) {
      flushBlock(currentBlock);
      currentBlock = [line];
    } else if (currentBlock.length > 0) {
      currentBlock.push(line);
    }
  });
  flushBlock(currentBlock);

  const deduped = deduplicateRhkCandidates(candidates);
  if (deduped.length === 0) return null;

  return {
    sumberEkstraksi: 'PDF_TEXT',
    items: deduped
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(binary);
}

/**
 * Render PDF pages to compact JPEGs when PDF file is too large to send raw
 */
async function renderPdfPagesToJpegs(file: File, maxPages = 10): Promise<Array<{ mimeType: string; data: string }>> {
  const pdfjsLib = await ensurePdfJsLoaded();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const images: Array<{ mimeType: string; data: string }> = [];

  try {
    const count = Math.min(pdf.numPages, maxPages);
    for (let p = 1; p <= count; p++) {
      const page = await pdf.getPage(p);
      try {
        const viewport = page.getViewport({ scale: 1.4 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport }).promise;
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          const base64 = dataUrl.split(',')[1];
          if (base64) {
            images.push({ mimeType: 'image/jpeg', data: base64 });
          }
        }
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }
  } finally {
    if (typeof pdf.destroy === 'function') {
      await pdf.destroy().catch(() => {});
    }
  }

  return images;
}

/**
 * Parse uploaded SKP file (PDF or Image) into structured metadata & RHK rows.
 * Uses fast deterministic PDF text extraction first; falls back to server-side
 * multimodal Vision API when the PDF is scanned / image-based (like jsPDF image exports).
 */
export async function parseSkpDocumentFile(file: File): Promise<ParsedSkpResult> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isPdf = file.type === 'application/pdf' || ext === 'pdf';
  const isImage = file.type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp'].includes(ext);

  if (!isPdf && !isImage) {
    throw new Error('Format file SKP harus berupa PDF atau gambar (PNG/JPG).');
  }

  // Step 1: Deterministic PDF column/text check (zero API cost if native PDF text is present)
  if (isPdf) {
    try {
      const { pageTexts, pageRows, totalChars } = await extractPdfLinesWithPositions(file);
      if (totalChars >= 120) {
        const colParsed = parseSkpFromColumnRows(pageRows);
        if (colParsed && colParsed.items.length > 0) {
          return colParsed;
        }
        const nativeParsed = parseSkpFromNativeText(pageTexts);
        if (nativeParsed && nativeParsed.items.length > 0) {
          return nativeParsed;
        }
      }
    } catch (pdfErr) {
      console.warn('PDF.js text extraction note:', pdfErr);
    }
  }

  // Step 2: Multimodal extraction for scanned / rasterized SKP PDFs or images via server-side endpoint
  let payloadFiles: Array<{ mimeType: string; data: string }> = [];

  if (isPdf) {
    if (file.size <= 14 * 1024 * 1024) {
      const ab = await file.arrayBuffer();
      payloadFiles = [{ mimeType: 'application/pdf', data: arrayBufferToBase64(ab) }];
    } else {
      payloadFiles = await renderPdfPagesToJpegs(file, 10);
    }
  } else {
    const ab = await file.arrayBuffer();
    const mime = file.type || (ext === 'png' ? 'image/png' : 'image/jpeg');
    payloadFiles = [{ mimeType: mime, data: arrayBufferToBase64(ab) }];
  }

  const response = await fetch('/api/pppk/parse-skp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      files: payloadFiles
    })
  });

  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json?.success) {
    throw new Error(json?.error || `Gagal mengekstrak butir RHK dari dokumen SKP (HTTP ${response.status}).`);
  }

  const raw = json.data || {};
  const rawItems = Array.isArray(raw.items) ? raw.items : [];

  const mapped: ParsedSkpRhkCandidate[] = rawItems.map((it: any, idx: number) => {
    const targetParsed = parseNumericAndUnit(it.targetTeks, Number(it.targetAngka), it.satuan);
    const realParsed = parseNumericAndUnit(
      it.realisasiTeks,
      typeof it.realisasiAngka === 'number' ? Number(it.realisasiAngka) : targetParsed.num,
      targetParsed.unit
    );
    return {
      id: `SKP-RHK-${Date.now()}-${idx + 1}`,
      selected: true,
      no: Number(it.no) || idx + 1,
      rhkAtasan: String(it.rhkAtasan || '').trim(),
      rencanaHasilKerja: String(it.rencanaHasilKerja || '').trim(),
      aspek: String(it.aspek || 'Kualitas').trim(),
      indikatorKinerja: String(it.indikatorKinerja || '').trim(),
      targetTeks: targetParsed.display,
      target: targetParsed.num,
      satuan: targetParsed.unit,
      realisasiTeks: realParsed.display,
      realisasi: realParsed.num,
      umpanBalik: String(it.umpanBalik || '').trim()
    };
  });

  const deduped = deduplicateRhkCandidates(mapped);

  return {
    sumberEkstraksi: 'VISION_AI',
    items: deduped
  };
}

export function buildRhkItemsFromSkpCandidates(
  candidates: ParsedSkpRhkCandidate[],
  skpBukti: PPPKBuktiDukung
): PPPKRhkItem[] {
  return candidates
    .filter((c) => c.selected && c.rencanaHasilKerja.trim().length > 0)
    .map((c, idx) => {
      const ratingOtomatis: PPPKRhkItem['ratingOtomatis'] =
        c.realisasi > c.target
          ? 'DIATAS EKSPEKTASI'
          : c.realisasi === c.target
          ? 'SESUAI EKSPEKTASI'
          : 'DIBAWAH EKSPEKTASI';

      return {
        id: `RHK-${Date.now()}-${idx + 1}`,
        no: idx + 1,
        rencanaHasilKerja: c.rencanaHasilKerja.trim(),
        rhkAtasan: c.rhkAtasan.trim() || undefined,
        aspek: c.aspek.trim() || 'Kualitas',
        indikatorKinerja: c.indikatorKinerja.trim() || undefined,
        target: Number(c.target) || 0,
        targetTeks: c.targetTeks || undefined,
        satuan: c.satuan.trim() || '%',
        realisasi: Number(c.realisasi) ?? 0,
        realisasiTeks: c.realisasiTeks || undefined,
        satuanRealisasi: c.satuan.trim() || '%',
        buktiDukung: [{ ...skpBukti, id: `${skpBukti.id}-${idx + 1}` }],
        ratingOtomatis,
        umpanBalikPenilai: c.umpanBalik.trim() || ''
      };
    });
}
