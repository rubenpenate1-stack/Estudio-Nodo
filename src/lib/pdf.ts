import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BriefingRecord,
  PaymentInstallment,
  QuoteRecord,
  ReceiptRecord,
  StudioSettings,
} from '../types';
import {
  formatCurrency,
  formatDateLongSpanish,
  formatDateShortNoDot,
  formatDateSlash,
  sanitizeFilenamePart,
} from './format';

const MARGIN_X = 13; // mm left/right
const MARGIN_Y = 10; // mm top/bottom
const PAGE_WIDTH = 215.9; // Carta (Letter) width in mm
const PAGE_HEIGHT = 279.4; // Carta (Letter) height in mm
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

// Logo PNG dimensions: 1288 x 538 px (ratio ~2.394)
// 45 mm wide so "POWERED BY RUBEN PEÑATE" is clearly readable
const LOGO_WIDTH_MM = 45;
const LOGO_HEIGHT_MM = LOGO_WIDTH_MM * (538 / 1288);

const COLORS = {
  azulNoche: [0, 10, 41] as [number, number, number], // #000a29
  petroleo: [0, 116, 145] as [number, number, number], // #007491
  naranja: [216, 112, 67] as [number, number, number], // #d87043
  gris: [178, 177, 182] as [number, number, number], // #b2b1b6
  bordeTabla: [217, 220, 225] as [number, number, number], // #d9dce1
  crema: [234, 229, 224] as [number, number, number], // #eae5e0
  incluyeBg: [244, 245, 247] as [number, number, number], // #f4f5f7
  clienteBg: [233, 234, 238] as [number, number, number], // #e9eaee
  texto: [59, 64, 76] as [number, number, number], // #3b404c
  textoSec: [122, 127, 138] as [number, number, number], // #7a7f8a
  negro: [0, 0, 0] as [number, number, number],
  blanco: [255, 255, 255] as [number, number, number],
  petroleoBg: [224, 242, 247] as [number, number, number],
  naranjaBg: [252, 239, 232] as [number, number, number],
  grisBg: [244, 245, 247] as [number, number, number],
};

interface FontCache {
  regular: string;
  semibold: string;
  bold: string;
}

let cachedFonts: FontCache | null = null;
let cachedLogoDataUrl: string | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function loadArimoFonts(): Promise<FontCache | null> {
  if (cachedFonts) return cachedFonts;
  try {
    const [regRes, semiRes, boldRes] = await Promise.all([
      fetch('/fonts/Arimo-Regular.ttf'),
      fetch('/fonts/Arimo-SemiBold.ttf'),
      fetch('/fonts/Arimo-Bold.ttf'),
    ]);
    if (!regRes.ok || !semiRes.ok || !boldRes.ok) {
      return null;
    }
    const [regBuf, semiBuf, boldBuf] = await Promise.all([
      regRes.arrayBuffer(),
      semiRes.arrayBuffer(),
      boldRes.arrayBuffer(),
    ]);
    cachedFonts = {
      regular: arrayBufferToBase64(regBuf),
      semibold: arrayBufferToBase64(semiBuf),
      bold: arrayBufferToBase64(boldBuf),
    };
    return cachedFonts;
  } catch {
    return null;
  }
}

async function loadNodoLogo(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const res = await fetch('/assets/aistudio/logo-nodo_bc304bc2.png');
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    cachedLogoDataUrl = `data:image/png;base64,${arrayBufferToBase64(buf)}`;
    return cachedLogoDataUrl;
  } catch {
    return null;
  }
}

async function createLetterDoc(): Promise<{
  doc: jsPDF;
  fontFamily: string;
  logoDataUrl: string | null;
}> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
  });

  const [fonts, logoDataUrl] = await Promise.all([
    loadArimoFonts(),
    loadNodoLogo(),
  ]);

  if (fonts) {
    doc.addFileToVFS('Arimo-Regular.ttf', fonts.regular);
    doc.addFont('Arimo-Regular.ttf', 'Arimo', 'normal');

    doc.addFileToVFS('Arimo-SemiBold.ttf', fonts.semibold);
    doc.addFont('Arimo-SemiBold.ttf', 'Arimo', 'medium');

    doc.addFileToVFS('Arimo-Bold.ttf', fonts.bold);
    doc.addFont('Arimo-Bold.ttf', 'Arimo', 'bold');

    doc.setFont('Arimo', 'normal');
    return { doc, fontFamily: 'Arimo', logoDataUrl };
  }

  doc.setFont('helvetica', 'normal');
  return { doc, fontFamily: 'helvetica', logoDataUrl };
}

function cleanPdfText(value: string): string {
  return (value || '')
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/«/g, '"')
    .replace(/»/g, '"')
    .replace(/^\s*[-*]\s+/gm, '• ');
}

function getTrackedWidth(
  doc: jsPDF,
  text: string,
  charSpaceMm: number
): number {
  if (!text) return 0;
  const chars = Array.from(text);
  return (
    chars.reduce((acc, ch) => acc + doc.getTextWidth(ch), 0) +
    Math.max(0, chars.length - 1) * charSpaceMm
  );
}

function drawTrackedText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  charSpaceMm: number,
  align: 'left' | 'right' = 'left'
): void {
  if (!text) return;
  const chars = Array.from(text);
  const totalWidth = getTrackedWidth(doc, text, charSpaceMm);
  let cursorX = align === 'right' ? x - totalWidth : x;
  for (const ch of chars) {
    doc.text(ch, cursorX, y);
    cursorX += doc.getTextWidth(ch) + charSpaceMm;
  }
}

function drawTrackedLabelValueRight(
  doc: jsPDF,
  fontFamily: string,
  label: string,
  value: string,
  rightX: number,
  y: number,
  charSpaceMm: number,
  fontSize: number
): void {
  const cleanLabel = cleanPdfText(label).toUpperCase();
  const cleanValue = cleanPdfText(value).toUpperCase();
  const gapMm = 1.6;

  doc.setFontSize(fontSize);

  doc.setFont(fontFamily, 'normal');
  const valWidth = getTrackedWidth(doc, cleanValue, charSpaceMm);

  doc.setFont(fontFamily, 'bold');
  const lblWidth = getTrackedWidth(doc, cleanLabel, charSpaceMm);

  const labelStartX = rightX - valWidth - gapMm - lblWidth;
  const valueStartX = rightX - valWidth;

  doc.setFont(fontFamily, 'bold');
  doc.setTextColor(...COLORS.azulNoche);
  drawTrackedText(doc, cleanLabel, labelStartX, y, charSpaceMm, 'left');

  doc.setFont(fontFamily, 'normal');
  doc.setTextColor(...COLORS.textoSec);
  drawTrackedText(doc, cleanValue, valueStartX, y, charSpaceMm, 'left');
}

function ensureSpace(doc: jsPDF, currentY: number, neededHeight: number): number {
  if (currentY + neededHeight > PAGE_HEIGHT - 19) {
    doc.addPage();
    return MARGIN_Y + 3;
  }
  return currentY;
}

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function drawNodoHeader(
  doc: jsPDF,
  fontFamily: string,
  logoDataUrl: string | null,
  options: {
    metaItems: Array<{ label: string; value: string }>;
    docTitle: string;
    projectSubtitle?: string;
    clientLabel: string;
    clientName: string;
    clientDetails?: string[];
  }
): number {
  const topY = MARGIN_Y;

  // Left: NODO Logo (~45 mm wide, preserving aspect ratio)
  if (logoDataUrl) {
    doc.addImage(
      logoDataUrl,
      'PNG',
      MARGIN_X,
      topY,
      LOGO_WIDTH_MM,
      LOGO_HEIGHT_MM
    );
  } else {
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...COLORS.azulNoche);
    doc.text('NODO', MARGIN_X, topY + 10);
  }

  // Right: Labels in bold azul noche, values in gray, uppercase & wide tracking
  const rightX = PAGE_WIDTH - MARGIN_X;
  let metaY = topY + 4.2;
  for (const item of options.metaItems) {
    drawTrackedLabelValueRight(
      doc,
      fontFamily,
      item.label,
      item.value,
      rightX,
      metaY,
      0.42,
      7.6
    );
    metaY += 4.5;
  }

  let y =
    topY +
    Math.max(LOGO_HEIGHT_MM, options.metaItems.length * 4.5 + 1) +
    4;

  // Main document title: large uppercase black bold with letter spacing
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(17.5);
  doc.setTextColor(...COLORS.negro);
  drawTrackedText(
    doc,
    cleanPdfText(options.docTitle).toUpperCase(),
    MARGIN_X,
    y,
    1.05,
    'left'
  );
  y += 4.8;

  // Subtitle: small uppercase gray with project name
  if (options.projectSubtitle && options.projectSubtitle.trim()) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.textoSec);
    drawTrackedText(
      doc,
      cleanPdfText(options.projectSubtitle.trim()).toUpperCase(),
      MARGIN_X,
      y,
      0.55,
      'left'
    );
    y += 4.4;
  } else {
    y += 1.2;
  }

  // Subtle horizontal divider
  doc.setDrawColor(...COLORS.gris);
  doc.setLineWidth(0.25);
  doc.line(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y);
  y += 4.2;

  // Client label + Client Name in bold azul noche
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.textoSec);
  doc.text(cleanPdfText(options.clientLabel), MARGIN_X, y);
  y += 4.2;

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...COLORS.azulNoche);
  doc.text(cleanPdfText(options.clientName), MARGIN_X, y);
  y += 4.0;

  if (options.clientDetails && options.clientDetails.length > 0) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...COLORS.textoSec);
    doc.text(
      cleanPdfText(options.clientDetails.join('  ·  ')),
      MARGIN_X,
      y
    );
    y += 4.0;
  }

  return y + 2.2;
}

function drawSectionTitle(
  doc: jsPDF,
  fontFamily: string,
  title: string,
  y: number,
  options?: { bold?: boolean; fontSize?: number }
): number {
  doc.setFont(fontFamily, options?.bold ? 'bold' : 'normal');
  doc.setFontSize(options?.fontSize ?? 9.5);
  doc.setTextColor(...COLORS.azulNoche);
  drawTrackedText(
    doc,
    cleanPdfText(title).toUpperCase(),
    MARGIN_X,
    y,
    options?.bold ? 0.45 : 0.55,
    'left'
  );
  return y + 3.8;
}

function measureNoticeBoxHeight(
  doc: jsPDF,
  fontFamily: string,
  text: string,
  fontSize = 7.4
): number {
  const clean = cleanPdfText(text).trim();
  if (!clean) return 0;
  const lineH = fontSize <= 7.5 ? 3.5 : 4.0;
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(fontSize);
  const lines = doc.splitTextToSize(clean, CONTENT_WIDTH - 10) as string[];
  return Math.max(8.5, lines.length * lineH + 4.4);
}

function drawCreamNoticeBox(
  doc: jsPDF,
  fontFamily: string,
  text: string,
  y: number,
  skipEnsureSpace = false,
  fontSize = 7.3
): number {
  const clean = cleanPdfText(text).trim();
  if (!clean) return y;

  const lineH = fontSize <= 7.5 ? 3.5 : 4.0;
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(fontSize);
  const lines = doc.splitTextToSize(clean, CONTENT_WIDTH - 10) as string[];
  const boxH = Math.max(8.5, lines.length * lineH + 4.4);

  const nextY = skipEnsureSpace ? y : ensureSpace(doc, y, boxH + 2.5);
  doc.setFillColor(...COLORS.crema);
  doc.rect(MARGIN_X, nextY, CONTENT_WIDTH, boxH, 'F');

  // 3 px (~0.9 mm) NODO orange left border
  doc.setFillColor(...COLORS.naranja);
  doc.rect(MARGIN_X, nextY, 0.9, boxH, 'F');

  doc.setTextColor(...COLORS.texto);
  doc.text(lines, MARGIN_X + 4.5, nextY + 4.5);

  return nextY + boxH + 2.8;
}

function parseBulletLines(raw: string): string[] {
  return (raw || '')
    .split('\n')
    .map((line) => line.replace(/^\s*[•\-*]\s*/, '').trim())
    .filter((line) => line.length > 0);
}

function drawBulletListInColumn(
  doc: jsPDF,
  fontFamily: string,
  items: string[],
  x: number,
  startY: number,
  colWidth: number,
  fontSize: number,
  lineHeight: number
): number {
  let y = startY;
  for (const item of items) {
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(fontSize);
    doc.setTextColor(...COLORS.naranja);
    doc.text('•', x, y);

    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(...COLORS.texto);
    const wrapped = doc.splitTextToSize(
      cleanPdfText(item),
      colWidth - 4.5
    ) as string[];
    doc.text(wrapped, x + 4, y);
    y += wrapped.length * lineHeight + 1.4;
  }
  return y;
}

function drawNodoFooterOnAllPages(
  doc: jsPDF,
  fontFamily: string,
  settings: StudioSettings,
  legalNote?: string
): void {
  const totalPages = doc.getNumberOfPages();
  const brandPart = cleanPdfText(settings.brand || 'NODO LATAM');
  const restParts = [
    settings.name || 'Rubén Peñate',
    settings.phone,
    settings.email,
    settings.instagram,
    settings.website,
  ].filter((p) => p && p.trim().length > 0);
  const restText =
    restParts.length > 0 ? cleanPdfText(`  ·  ${restParts.join('  ·  ')}`) : '';

  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    const lineY = PAGE_HEIGHT - (legalNote ? 16 : 13);

    doc.setDrawColor(...COLORS.gris);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, lineY, PAGE_WIDTH - MARGIN_X, lineY);

    if (legalNote) {
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.textoSec);
      doc.text(cleanPdfText(legalNote), MARGIN_X, lineY + 4);
    }

    const rowY = lineY + (legalNote ? 8.2 : 4.6);
    const pageLabel = totalPages > 1 ? `Pág. ${page}/${totalPages}` : '';

    let footerFontSize = 7.6;
    const maxLineW = pageLabel ? CONTENT_WIDTH - 18 : CONTENT_WIDTH;

    const measureCombined = (sz: number) => {
      doc.setFontSize(sz);
      doc.setFont(fontFamily, 'bold');
      const bw = doc.getTextWidth(brandPart);
      doc.setFont(fontFamily, 'normal');
      const rw = doc.getTextWidth(restText);
      return { bw, total: bw + rw };
    };

    let measured = measureCombined(footerFontSize);
    while (measured.total > maxLineW && footerFontSize > 6) {
      footerFontSize -= 0.3;
      measured = measureCombined(footerFontSize);
    }

    doc.setFontSize(footerFontSize);
    doc.setFont(fontFamily, 'bold');
    doc.setTextColor(...COLORS.azulNoche);
    doc.text(brandPart, MARGIN_X, rowY);

    if (restText) {
      doc.setFont(fontFamily, 'normal');
      doc.setTextColor(...COLORS.textoSec);
      doc.text(restText, MARGIN_X + measured.bw, rowY);
    }

    if (pageLabel) {
      doc.setFont(fontFamily, 'normal');
      doc.setTextColor(...COLORS.textoSec);
      doc.text(pageLabel, PAGE_WIDTH - MARGIN_X, rowY, { align: 'right' });
    }
  }
}

export async function generateQuotePDF(
  quote: QuoteRecord,
  settings: StudioSettings
): Promise<void> {
  const { doc, fontFamily, logoDataUrl } = await createLetterDoc();

  const clientDetails = [quote.company, quote.clientEmail].filter(
    (v) => v && v.trim().length > 0
  );

  let y = drawNodoHeader(doc, fontFamily, logoDataUrl, {
    metaItems: [
      { label: 'COTIZACIÓN N.º:', value: quote.number },
      { label: 'FECHA:', value: formatDateSlash(quote.createdAt) },
      { label: 'VÁLIDA HASTA:', value: formatDateSlash(quote.validUntil) },
    ],
    docTitle: 'COTIZACIÓN',
    projectSubtitle: quote.projectName || quote.company || '',
    clientLabel: 'Preparada para',
    clientName: quote.clientName,
    clientDetails,
  });

  // Párrafo introductorio (si existe)
  if (quote.introParagraph.trim()) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.texto);
    const introLines = doc.splitTextToSize(
      cleanPdfText(quote.introParagraph),
      CONTENT_WIDTH
    ) as string[];
    doc.text(introLines, MARGIN_X, y);
    y += introLines.length * 3.9 + 3.5;
  }

  y = ensureSpace(doc, y, 22);
  y = drawSectionTitle(doc, fontFamily, 'DETALLE DE SERVICIOS', y);

  // Tabla de servicios
  type QuoteCell =
    | string
    | {
        content: string;
        colSpan?: number;
        styles?: Record<string, unknown>;
      };

  const tableRows: QuoteCell[][] = quote.items.map((item) => {
    const title = cleanPdfText(item.serviceName || item.description || 'Servicio');
    const detailParts: string[] = [];

    if (item.serviceName && item.description.trim()) {
      detailParts.push(cleanPdfText(item.description.trim()));
    }
    if (item.isAdManagement) {
      const budgetText = formatCurrency(item.adBudget ?? 0, quote.currency);
      if (item.useFixedAmount) {
        detailParts.push(`Presupuesto de pauta: ${budgetText} · Monto fijo`);
      } else {
        detailParts.push(
          `Presupuesto de pauta: ${budgetText} · Comisión: ${item.commissionRate ?? 0}%`
        );
      }
    } else if (item.isPercentageMode) {
      detailParts.push(
        `Monto base: ${formatCurrency(item.baseAmount ?? 0, quote.currency)} · ${
          item.commissionRate ?? 0
        }%`
      );
    } else if (item.quantity > 1 && item.unitPrice !== null) {
      detailParts.push(
        `Cantidad: ${item.quantity} (${formatCurrency(
          item.unitPrice,
          quote.currency
        )} c/u)`
      );
    }

    return [
      {
        content: title,
        styles: {
          fontStyle: 'bold',
          textColor: COLORS.azulNoche,
        },
      },
      {
        content: detailParts.join('\n') || '—',
        styles: {
          textColor: COLORS.texto,
        },
      },
      {
        content: formatCurrency(item.subtotal, quote.currency),
        styles: {
          halign: 'center',
          fontStyle: 'bold',
          textColor: COLORS.azulNoche,
        },
      },
    ];
  });

  // Fila TOTAL DEL PROYECTO con fondo crema y texto azul noche en negrita
  tableRows.push([
    {
      content: 'TOTAL DEL PROYECTO',
      colSpan: 2,
      styles: {
        fillColor: COLORS.crema,
        textColor: COLORS.azulNoche,
        fontStyle: 'bold',
        halign: 'right',
        fontSize: 8.8,
      },
    },
    {
      content: formatCurrency(quote.total, quote.currency),
      styles: {
        fillColor: COLORS.crema,
        textColor: COLORS.azulNoche,
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 8.8,
      },
    },
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN_X, right: MARGIN_X, bottom: 18 },
    head: [['SERVICIO', 'DESCRIPCIÓN O ENTREGABLES', `PRECIO (${quote.currency})`]],
    body: tableRows as never,
    theme: 'grid',
    styles: {
      font: fontFamily,
      fontSize: 8.0,
      textColor: COLORS.texto,
      cellPadding: { top: 2.0, right: 3.0, bottom: 2.0, left: 3.0 },
      lineColor: COLORS.bordeTabla,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      fillColor: COLORS.azulNoche,
      textColor: COLORS.blanco,
      fontStyle: 'bold',
      fontSize: 7.6,
      halign: 'center',
    },
    bodyStyles: {
      fillColor: COLORS.blanco,
    },
    columnStyles: {
      0: { cellWidth: 48, halign: 'left' },
      1: { cellWidth: 'auto', halign: 'left' },
      2: { cellWidth: 34, halign: 'center', fontStyle: 'bold' },
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y + 20;
  y = finalY + 3.2;

  // Nota de moneda debajo de la tabla alineada a la derecha
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.textoSec);
  doc.text(
    `Precios en ${quote.currency}. No incluyen IVA ni otros impuestos aplicables.`,
    PAGE_WIDTH - MARGIN_X,
    y,
    { align: 'right' }
  );
  y += 4.2;

  // Segunda tabla opcional: ADICIONALES OPCIONALES (solo si existen adicionales válidos)
  const validOptionals = (quote.optionalItems ?? []).filter(
    (opt) => opt.name.trim().length > 0 && (Number(opt.price) || 0) > 0
  );
  if (validOptionals.length > 0) {
    y = ensureSpace(doc, y, 22);
    y = drawSectionTitle(doc, fontFamily, 'ADICIONALES OPCIONALES', y);

    const optRows: QuoteCell[][] = validOptionals.map((opt) => [
      {
        content: cleanPdfText(opt.name.trim()),
        styles: {
          fontStyle: 'bold',
          textColor: COLORS.azulNoche,
        },
      },
      {
        content: formatCurrency(Number(opt.price) || 0, quote.currency),
        styles: {
          halign: 'center',
          fontStyle: 'bold',
          textColor: COLORS.azulNoche,
        },
      },
    ]);

    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN_X, right: MARGIN_X, bottom: 18 },
      head: [['ADICIONAL', `PRECIO (${quote.currency})`]],
      body: optRows as never,
      theme: 'grid',
      styles: {
        font: fontFamily,
        fontSize: 8.0,
        textColor: COLORS.texto,
        cellPadding: { top: 1.8, right: 3.0, bottom: 1.8, left: 3.0 },
        lineColor: COLORS.bordeTabla,
        lineWidth: 0.25,
        valign: 'middle',
      },
      headStyles: {
        fillColor: COLORS.azulNoche,
        textColor: COLORS.blanco,
        fontStyle: 'bold',
        fontSize: 7.6,
        halign: 'center',
      },
      bodyStyles: {
        fillColor: COLORS.blanco,
      },
      columnStyles: {
        0: { cellWidth: 'auto', halign: 'left' },
        1: { cellWidth: 34, halign: 'center', fontStyle: 'bold' },
      },
    });

    const optEndY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
        ?.finalY ?? y + 14;
    y = optEndY + 4;
  }

  // Avisos en caja crema con borde izquierdo naranja de 3 px (1 pt menos en la nota)
  const adItems = quote.items.filter(
    (i) => i.isAdManagement && (i.adBudget ?? 0) > 0
  );
  let drewNoticeBox = false;
  for (const adItem of adItems) {
    const budgetFormatted = formatCurrency(adItem.adBudget ?? 0, quote.currency);
    y = drawCreamNoticeBox(
      doc,
      fontFamily,
      `El presupuesto publicitario de ${budgetFormatted} lo paga el cliente directamente a la plataforma y no está incluido en este total.`,
      y,
      false,
      7.3
    );
    drewNoticeBox = true;
  }

  if (quote.notes.trim()) {
    y = drawCreamNoticeBox(doc, fontFamily, quote.notes.trim(), y, false, 7.3);
    drewNoticeBox = true;
  }

  // Sección de dos columnas: INCLUYE y × A CARGO DE [CLIENTE] (si tienen contenido)
  const includesItems = parseBulletLines(quote.includesList ?? '');
  const clientItems = parseBulletLines(quote.clientProvidesList ?? '');
  if (includesItems.length > 0 || clientItems.length > 0) {
    const colGap = 4;
    const colW = (CONTENT_WIDTH - colGap) / 2;

    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.7);
    const measureColHeight = (items: string[]) => {
      if (items.length === 0) return 12;
      let h = 8.5;
      for (const it of items) {
        const lines = doc.splitTextToSize(cleanPdfText(it), colW - 12) as string[];
        h += lines.length * 3.4 + 1.2;
      }
      return h + 2;
    };

    const boxH = Math.max(
      measureColHeight(includesItems),
      measureColHeight(clientItems)
    );
    y = ensureSpace(doc, y, boxH + 3);

    // Left column: INCLUYE (#f4f5f7)
    doc.setFillColor(...COLORS.incluyeBg);
    doc.rect(MARGIN_X, y, colW, boxH, 'F');
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(7.9);
    doc.setTextColor(...COLORS.azulNoche);
    doc.text('INCLUYE', MARGIN_X + 4, y + 5.2);
    if (includesItems.length > 0) {
      drawBulletListInColumn(
        doc,
        fontFamily,
        includesItems,
        MARGIN_X + 4,
        y + 9.4,
        colW - 8,
        7.7,
        3.4
      );
    } else {
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...COLORS.textoSec);
      doc.text('—', MARGIN_X + 4, y + 9.4);
    }

    // Right column: × A CARGO DE [CLIENTE] (#e9eaee)
    const rightColX = MARGIN_X + colW + colGap;
    doc.setFillColor(...COLORS.clienteBg);
    doc.rect(rightColX, y, colW, boxH, 'F');

    const rawClientLabel = cleanPdfText(
      (quote.clientName || quote.company || '').trim()
    ).toUpperCase();
    const clientColTitle = rawClientLabel
      ? `× A CARGO DE ${rawClientLabel}`
      : '× A CARGO DEL CLIENTE';
    let titleFontSize = 7.9;
    doc.setFont(fontFamily, 'bold');
    doc.setFontSize(titleFontSize);
    while (doc.getTextWidth(clientColTitle) > colW - 8 && titleFontSize > 6.4) {
      titleFontSize -= 0.3;
      doc.setFontSize(titleFontSize);
    }
    doc.setTextColor(...COLORS.azulNoche);
    doc.text(clientColTitle, rightColX + 4, y + 5.2);
    if (clientItems.length > 0) {
      drawBulletListInColumn(
        doc,
        fontFamily,
        clientItems,
        rightColX + 4,
        y + 9.4,
        colW - 8,
        7.7,
        3.4
      );
    } else {
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...COLORS.textoSec);
      doc.text('—', rightColX + 4, y + 9.4);
    }

    y += boxH + 4.5;
  } else if (drewNoticeBox) {
    // Mayor espacio respirable entre caja de aviso y TÉRMINOS Y CONDICIONES COMERCIALES
    y += 3.5;
  }

  // TÉRMINOS Y CONDICIONES COMERCIALES en dos columnas de texto pequeño con viñetas naranja
  let termItems = parseBulletLines(quote.paymentTerms);
  if (termItems.length === 1 && termItems[0].includes('. ')) {
    const splitSentences = termItems[0]
      .split(/(?<=\.)\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (splitSentences.length > 1) {
      termItems = splitSentences;
    }
  }

  if (quote.validUntil) {
    const validitySentence = `Esta cotización es válida hasta el ${formatDateLongSpanish(
      quote.validUntil
    )}.`;
    if (
      !termItems.some(
        (t) => t.toLowerCase() === validitySentence.toLowerCase()
      )
    ) {
      termItems.push(validitySentence);
    }
  }

  if (termItems.length > 0) {
    const half = Math.ceil(termItems.length / 2);
    const leftTerms = termItems.slice(0, half);
    const rightTerms = termItems.slice(half);
    const colGap = 8;
    const colW = (CONTENT_WIDTH - colGap) / 2;

    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.4);
    const calcTermsH = (items: string[]) =>
      items.reduce((acc, it) => {
        const lines = doc.splitTextToSize(cleanPdfText(it), colW - 4.5) as string[];
        return acc + lines.length * 3.3 + 1.2;
      }, 0);

    const neededH = 8 + Math.max(calcTermsH(leftTerms), calcTermsH(rightTerms));
    y = ensureSpace(doc, y, neededH);
    y = drawSectionTitle(
      doc,
      fontFamily,
      'TÉRMINOS Y CONDICIONES COMERCIALES',
      y,
      { bold: true, fontSize: 8.2 }
    );

    const leftEndY = drawBulletListInColumn(
      doc,
      fontFamily,
      leftTerms,
      MARGIN_X,
      y,
      colW,
      7.4,
      3.3
    );
    const rightEndY = drawBulletListInColumn(
      doc,
      fontFamily,
      rightTerms,
      MARGIN_X + colW + colGap,
      y,
      colW,
      7.4,
      3.3
    );
    y = Math.max(leftEndY, rightEndY) + 3;
  }

  drawNodoFooterOnAllPages(doc, fontFamily, settings);

  const fileName = `${quote.number}_${sanitizeFilenamePart(quote.clientName)}.pdf`;
  doc.save(fileName);
}

export async function generateBriefingPDF(
  briefing: BriefingRecord,
  settings: StudioSettings
): Promise<void> {
  const { doc, fontFamily, logoDataUrl } = await createLetterDoc();

  let y = drawNodoHeader(doc, fontFamily, logoDataUrl, {
    metaItems: [
      { label: 'DOCUMENTO:', value: 'BRIEFING' },
      { label: 'FECHA:', value: formatDateSlash(briefing.updatedAt) },
      { label: 'MARCA:', value: briefing.clientName },
    ],
    docTitle: 'BRIEFING ESTRATÉGICO',
    projectSubtitle: briefing.answers.businessActivity
      ? briefing.answers.businessActivity.slice(0, 75)
      : 'GUÍA ESTRATÉGICA DE REDES SOCIALES',
    clientLabel: 'Preparada para',
    clientName: briefing.clientName,
    clientDetails: briefing.answers.monthlyBudget
      ? [`Presupuesto mensual: ${briefing.answers.monthlyBudget}`]
      : undefined,
  });

  const sectionItems: Array<{ title: string; content: string }> = [
    { title: '1. RESUMEN DEL NEGOCIO', content: briefing.sections.resumenNegocio },
    { title: '2. PÚBLICO OBJETIVO', content: briefing.sections.publicoObjetivo },
    { title: '3. COMPETENCIA', content: briefing.sections.competencia },
    { title: '4. OBJETIVOS EN REDES', content: briefing.sections.objetivos },
    { title: '5. TONO Y ESTILO SUGERIDOS', content: briefing.sections.tonoEstilo },
    { title: '6. TEMAS PROHIBIDOS', content: briefing.sections.temasProhibidos },
    {
      title: '7. PILARES DE CONTENIDO RECOMENDADOS',
      content: briefing.sections.pilaresContenido,
    },
    { title: '8. SIGUIENTES PASOS', content: briefing.sections.siguientesPasos },
  ];

  for (const sec of sectionItems) {
    const body = cleanPdfText(sec.content || 'Sin definir.');
    const lines = doc.splitTextToSize(body, CONTENT_WIDTH) as string[];
    const needed = 10 + lines.length * 4.4 + 4;
    y = ensureSpace(doc, y, Math.min(needed, 40));

    y = drawSectionTitle(doc, fontFamily, sec.title, y);

    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(...COLORS.texto);

    for (const line of lines) {
      y = ensureSpace(doc, y, 6);
      doc.text(line, MARGIN_X, y);
      y += 4.4;
    }

    y += 4;
  }

  const pendingConfirmRaw = (briefing.sections.datosPorConfirmar ?? '').trim();
  if (pendingConfirmRaw) {
    const bulletItems = parseBulletLines(pendingConfirmRaw);
    if (bulletItems.length > 0) {
      doc.setFont(fontFamily, 'normal');
      doc.setFontSize(8.4);
      const innerWidth = CONTENT_WIDTH - 14;
      let listHeight = 0;
      for (const item of bulletItems) {
        const wrapped = doc.splitTextToSize(
          cleanPdfText(item),
          innerWidth
        ) as string[];
        listHeight += wrapped.length * 4.1 + 1.5;
      }
      const boxH = Math.max(12, listHeight + 6);
      y = ensureSpace(doc, y, 6 + boxH + 4);
      y = drawSectionTitle(
        doc,
        fontFamily,
        'DATOS POR CONFIRMAR CON EL CLIENTE',
        y
      );

      doc.setFillColor(...COLORS.crema);
      doc.rect(MARGIN_X, y, CONTENT_WIDTH, boxH, 'F');
      doc.setFillColor(...COLORS.naranja);
      doc.rect(MARGIN_X, y, 0.9, boxH, 'F');

      drawBulletListInColumn(
        doc,
        fontFamily,
        bulletItems,
        MARGIN_X + 5,
        y + 5.4,
        CONTENT_WIDTH - 9,
        8.4,
        4.1
      );
      y += boxH + 4;
    } else {
      const boxH = measureNoticeBoxHeight(doc, fontFamily, pendingConfirmRaw);
      y = ensureSpace(doc, y, 6 + boxH + 4);
      y = drawSectionTitle(
        doc,
        fontFamily,
        'DATOS POR CONFIRMAR CON EL CLIENTE',
        y
      );
      y = drawCreamNoticeBox(doc, fontFamily, pendingConfirmRaw, y, true);
    }
  }

  drawNodoFooterOnAllPages(doc, fontFamily, settings);
  const fileName = `Briefing_${sanitizeFilenamePart(briefing.clientName)}.pdf`;
  doc.save(fileName);
}

function resolveReceiptPayments(receipt: ReceiptRecord): PaymentInstallment[] {
  if (Array.isArray(receipt.payments) && receipt.payments.length > 0) {
    return receipt.payments.filter((p) => (Number(p.amount) || 0) > 0);
  }
  if ((receipt.advancePaid || 0) > 0) {
    return [
      {
        id: 'legacy',
        date: receipt.lastPaymentDate || receipt.issuedAt,
        amount: receipt.advancePaid,
        method: receipt.paymentMethod || 'Transferencia',
      },
    ];
  }
  return [];
}

function capTextToMaxLines(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = cleanPdfText(text).trim();
  if (!clean || maxLines <= 0) return [];
  const lines = doc.splitTextToSize(clean, maxWidth) as string[];
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1].replace(/[.,;:\s]+$/, '');
  while (last.length > 3 && doc.getTextWidth(`${last}...`) > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  kept[maxLines - 1] = `${last}...`;
  return kept;
}

export async function generateReceiptPDF(
  receipt: ReceiptRecord,
  settings: StudioSettings
): Promise<void> {
  const { doc, fontFamily, logoDataUrl } = await createLetterDoc();

  const clientDetails = [
    receipt.company,
    receipt.relatedQuoteNumber ? `Cotización ref. ${receipt.relatedQuoteNumber}` : '',
  ].filter((v) => v && v.trim().length > 0);

  let y = drawNodoHeader(doc, fontFamily, logoDataUrl, {
    metaItems: [
      { label: 'COMPROBANTE N.º:', value: receipt.number },
      { label: 'FECHA:', value: formatDateSlash(receipt.issuedAt) },
    ],
    docTitle: 'COMPROBANTE DE ENTREGA',
    projectSubtitle: receipt.projectPeriod || 'ENTREGA DE SERVICIOS',
    clientLabel: 'Entregado a',
    clientName: receipt.clientName,
    clientDetails,
  });

  // Párrafo resumen (si existe)
  if (receipt.summaryParagraph.trim()) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(...COLORS.texto);
    const summaryLines = doc.splitTextToSize(
      cleanPdfText(receipt.summaryParagraph),
      CONTENT_WIDTH
    ) as string[];
    doc.text(summaryLines, MARGIN_X, y);
    y += summaryLines.length * 3.8 + 3;
  }

  y = ensureSpace(doc, y, 22);
  y = drawSectionTitle(doc, fontFamily, 'DETALLE DE ENTREGABLES', y);

  const linkUrls = receipt.items.map((item) => normalizeUrl(item.deliveryLink));
  type ReceiptCell =
    | string
    | {
        content: string;
        colSpan?: number;
        styles?: Record<string, unknown>;
      };

  const descColInnerW = 51;
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.8);

  const rows: ReceiptCell[][] = receipt.items.map((item) => {
    const qty = Number(item.quantity) > 0 ? Number(item.quantity) : 1;
    const unitPrice =
      item.unitPrice !== null && item.unitPrice !== undefined
        ? Number(item.unitPrice)
        : qty > 0 && typeof item.subtotal === 'number'
        ? item.subtotal / qty
        : 0;
    const subtotal =
      typeof item.subtotal === 'number'
        ? item.subtotal
        : Math.round(qty * unitPrice * 100) / 100;

    const svcName = cleanPdfText(item.serviceName || item.description || 'Servicio');
    const metaLine = [
      item.platformFormat.trim() ? cleanPdfText(item.platformFormat.trim()) : '',
      item.deliveryDate ? `Fecha: ${formatDateSlash(item.deliveryDate)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    let cellLines: string[] = [];
    if (item.serviceName && item.description.trim()) {
      const maxDescLines = metaLine ? 2 : 3;
      const descLines = capTextToMaxLines(
        doc,
        item.description.trim(),
        descColInnerW,
        maxDescLines
      );
      cellLines = [...descLines];
      if (metaLine && cellLines.length < 3) {
        const metaCapped = capTextToMaxLines(
          doc,
          metaLine,
          descColInnerW,
          3 - cellLines.length
        );
        cellLines.push(...metaCapped);
      }
    } else if (metaLine) {
      cellLines = capTextToMaxLines(doc, metaLine, descColInnerW, 3);
    } else {
      cellLines = ['Estándar'];
    }

    return [
      {
        content: svcName,
        styles: {
          fontStyle: 'bold',
          textColor: COLORS.azulNoche,
        },
      },
      {
        content: cellLines.slice(0, 3).join('\n'),
        styles: {
          textColor: COLORS.texto,
        },
      },
      {
        content: String(qty),
        styles: { halign: 'center', textColor: COLORS.texto },
      },
      {
        content: formatCurrency(unitPrice, settings.currency),
        styles: { halign: 'center', textColor: COLORS.texto },
      },
      {
        content: item.deliveryLink.trim() ? 'Ver' : '—',
        styles: { halign: 'center' },
      },
      {
        content: formatCurrency(subtotal, settings.currency),
        styles: {
          halign: 'center',
          fontStyle: 'bold',
          textColor: COLORS.azulNoche,
        },
      },
    ];
  });

  // Fila TOTAL con fondo crema y texto azul noche en negrita
  rows.push([
    {
      content: 'TOTAL',
      colSpan: 5,
      styles: {
        fillColor: COLORS.crema,
        textColor: COLORS.azulNoche,
        fontStyle: 'bold',
        halign: 'right',
        fontSize: 8.6,
      },
    },
    {
      content: formatCurrency(receipt.total, settings.currency),
      styles: {
        fillColor: COLORS.crema,
        textColor: COLORS.azulNoche,
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 8.6,
      },
    },
  ]);

  const totalRowIdx = rows.length - 1;

  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN_X, right: MARGIN_X, bottom: 20 },
    head: [
      [
        'SERVICIO / ENTREGABLE',
        'DESCRIPCIÓN / FORMATO',
        'CANT.',
        'PRECIO UNIT.',
        'LINK',
        'SUBTOTAL',
      ],
    ],
    body: rows as never,
    theme: 'grid',
    styles: {
      font: fontFamily,
      fontSize: 7.8,
      textColor: COLORS.texto,
      cellPadding: { top: 1.8, right: 2.2, bottom: 1.8, left: 2.2 },
      lineColor: COLORS.bordeTabla,
      lineWidth: 0.25,
      valign: 'middle',
    },
    headStyles: {
      fillColor: COLORS.azulNoche,
      textColor: COLORS.blanco,
      fontStyle: 'bold',
      fontSize: 7.3,
      halign: 'center',
    },
    bodyStyles: {
      fillColor: COLORS.blanco,
    },
    columnStyles: {
      0: { cellWidth: 44, halign: 'left' },
      1: { cellWidth: 'auto', halign: 'left' },
      2: { cellWidth: 13, halign: 'center' },
      3: { cellWidth: 24, halign: 'center' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 28, halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (
        data.section === 'body' &&
        data.row.index < totalRowIdx &&
        data.column.index === 4
      ) {
        const url = linkUrls[data.row.index];
        if (url) {
          data.cell.text = [''];
        } else {
          data.cell.styles.textColor = COLORS.textoSec;
        }
      }
    },
    didDrawCell: (data) => {
      if (
        data.section === 'body' &&
        data.row.index < totalRowIdx &&
        data.column.index === 4
      ) {
        const url = linkUrls[data.row.index];
        if (url) {
          const centerX = data.cell.x + data.cell.width / 2;
          const baselineY = data.cell.y + data.cell.height / 2 + 1.0;

          doc.setFont(fontFamily, 'bold');
          doc.setFontSize(7.8);
          doc.setTextColor(...COLORS.petroleo);
          doc.text('Ver', centerX, baselineY, { align: 'center' });

          const textWidth = doc.getTextWidth('Ver');
          const lineStartX = centerX - textWidth / 2;
          const lineY = baselineY + 0.9;
          doc.setDrawColor(...COLORS.petroleo);
          doc.setLineWidth(0.25);
          doc.line(lineStartX, lineY, lineStartX + textWidth, lineY);

          doc.link(
            data.cell.x + 1,
            data.cell.y + 1,
            data.cell.width - 2,
            data.cell.height - 2,
            { url }
          );
        }
      }
    },
  });

  const tableEndY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? y + 20;
  y = tableEndY + 3;

  // Nota de moneda debajo de la tabla alineada a la derecha
  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...COLORS.textoSec);
  doc.text(
    `Precios en ${settings.currency}. No incluyen IVA ni otros impuestos aplicables.`,
    PAGE_WIDTH - MARGIN_X,
    y,
    { align: 'right' }
  );
  y += 3.8;

  // Calcular altura combinada de RESUMEN DE PAGO + OBSERVACIONES + FIRMAS para que no se separen entre páginas
  const payments = resolveReceiptPayments(receipt);
  const installmentRowsCount = Math.max(1, payments.length);
  const payBoxH = Math.max(25, 19 + installmentRowsCount * 4.0 + 3);
  const hasObs = receipt.observations.trim().length > 0;
  const obsBoxH = hasObs
    ? 4 + measureNoticeBoxHeight(doc, fontFamily, receipt.observations.trim(), 7.4) + 3
    : 0;
  const signaturesBlockH = 18;
  const totalClosingBlockH = 4 + payBoxH + 3.5 + obsBoxH + signaturesBlockH;

  // Si todo el cierre cabe en una página pero no en la actual, pasa completo a la siguiente
  if (totalClosingBlockH <= PAGE_HEIGHT - MARGIN_Y - 19) {
    y = ensureSpace(doc, y, totalClosingBlockH);
  } else {
    y = ensureSpace(doc, y, 4 + payBoxH + 5);
  }

  y = drawSectionTitle(doc, fontFamily, 'RESUMEN DE PAGO', y);

  doc.setFillColor(...COLORS.crema);
  doc.setDrawColor(...COLORS.bordeTabla);
  doc.setLineWidth(0.3);
  doc.rect(MARGIN_X, y, CONTENT_WIDTH, payBoxH, 'FD');

  // Sello visual de estado con colores NODO
  let stampBg = COLORS.grisBg;
  let stampFg = COLORS.textoSec;
  if (receipt.paymentStatus === 'Pagado') {
    stampBg = COLORS.petroleoBg;
    stampFg = COLORS.petroleo;
  } else if (receipt.paymentStatus === 'Anticipo recibido') {
    stampBg = COLORS.naranjaBg;
    stampFg = COLORS.naranja;
  }

  const stampText = receipt.paymentStatus.toUpperCase();
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.8);
  const stampWidth = Math.max(32, doc.getTextWidth(stampText) + 9);
  const stampX = MARGIN_X + 5;
  const stampY = y + 4;
  doc.setFillColor(...stampBg);
  doc.setDrawColor(...stampFg);
  doc.setLineWidth(0.45);
  doc.roundedRect(stampX, stampY, stampWidth, 7.2, 1.5, 1.5, 'FD');
  doc.setTextColor(...stampFg);
  doc.text(stampText, stampX + stampWidth / 2, stampY + 4.8, { align: 'center' });

  const effectiveLastPay =
    payments.length > 0
      ? payments.map((p) => p.date).filter(Boolean).sort().pop() ||
        receipt.lastPaymentDate
      : receipt.lastPaymentDate;

  if (receipt.paymentStatus === 'Pagado' && effectiveLastPay) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...COLORS.petroleo);
    doc.text(
      `Pagado el ${formatDateShortNoDot(effectiveLastPay)}`,
      stampX + stampWidth + 3.5,
      stampY + 4.8
    );
  }

  // Columna izquierda debajo del sello: lista de abonos ("09/12/2026 · Transferencia · $230.00")
  let payLineY = y + 15.5;
  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLORS.azulNoche);
  doc.text('Abonos recibidos:', MARGIN_X + 5, payLineY);
  payLineY += 4.0;

  if (payments.length > 0) {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.texto);
    for (const p of payments) {
      const lineStr = `${formatDateSlash(p.date)} · ${p.method} · ${formatCurrency(
        p.amount,
        settings.currency
      )}`;
      doc.text(cleanPdfText(lineStr), MARGIN_X + 5, payLineY);
      payLineY += 4.0;
    }
  } else {
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.textoSec);
    doc.text('Sin abonos registrados', MARGIN_X + 5, payLineY);
  }

  // Totales numéricos a la derecha
  const labelX = PAGE_WIDTH - MARGIN_X - 42;
  const valX = PAGE_WIDTH - MARGIN_X - 5;

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.texto);
  doc.text('Total del periodo:', labelX, y + 6.5, { align: 'right' });
  doc.setFont(fontFamily, 'bold');
  doc.setTextColor(...COLORS.azulNoche);
  doc.text(formatCurrency(receipt.total, settings.currency), valX, y + 6.5, {
    align: 'right',
  });

  doc.setFont(fontFamily, 'normal');
  doc.setTextColor(...COLORS.texto);
  doc.text('Total recibido:', labelX, y + 11.8, { align: 'right' });
  doc.text(
    formatCurrency(receipt.advancePaid, settings.currency),
    valX,
    y + 11.8,
    { align: 'right' }
  );

  doc.setDrawColor(...COLORS.gris);
  doc.line(labelX - 24, y + 14.2, valX, y + 14.2);

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(...COLORS.azulNoche);
  doc.text('Saldo pendiente:', labelX, y + 19.5, { align: 'right' });
  doc.text(
    `${formatCurrency(receipt.balanceDue, settings.currency)} ${settings.currency}`,
    valX,
    y + 19.5,
    { align: 'right' }
  );

  y += payBoxH + 3.5;

  // Observaciones en caja crema con borde izquierdo naranja de 3 px
  if (hasObs) {
    y = drawSectionTitle(doc, fontFamily, 'OBSERVACIONES', y);
    y = drawCreamNoticeBox(doc, fontFamily, receipt.observations.trim(), y, true, 7.4);
  }

  // Espacio compacto para firmas (siempre junto con el resumen si cupo, o protegido por ensureSpace)
  y = ensureSpace(doc, y, signaturesBlockH);
  y += 1.5;
  const sigWidth = (CONTENT_WIDTH - 20) / 2;
  const sigLeftX = MARGIN_X;
  const sigRightX = MARGIN_X + sigWidth + 20;

  doc.setDrawColor(...COLORS.gris);
  doc.setLineWidth(0.35);
  doc.line(sigLeftX, y + 6.5, sigLeftX + sigWidth, y + 6.5);
  doc.line(sigRightX, y + 6.5, sigRightX + sigWidth, y + 6.5);

  doc.setFont(fontFamily, 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(...COLORS.azulNoche);
  doc.text('Entregado por', sigLeftX + sigWidth / 2, y + 10.5, {
    align: 'center',
  });
  doc.text('Recibido por', sigRightX + sigWidth / 2, y + 10.5, {
    align: 'center',
  });

  doc.setFont(fontFamily, 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...COLORS.textoSec);
  doc.text(
    cleanPdfText(settings.name || 'Rubén Peñate'),
    sigLeftX + sigWidth / 2,
    y + 14.3,
    { align: 'center' }
  );
  doc.text(cleanPdfText(receipt.clientName), sigRightX + sigWidth / 2, y + 14.3, {
    align: 'center',
  });

  drawNodoFooterOnAllPages(
    doc,
    fontFamily,
    settings,
    'Este documento es un comprobante de entrega de servicios y no sustituye una factura fiscal.'
  );

  const fileName = `${receipt.number}_${sanitizeFilenamePart(receipt.clientName)}.pdf`;
  doc.save(fileName);
}
