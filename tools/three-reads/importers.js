/**
 * Three Reads Protocol Studio — Client-Side Problem Importers
 *
 * Supports 100% browser-based extraction (no backend required):
 * 1. Clipboard image paste & local image upload (Tesseract.js CDN)
 * 2. Local .txt, .pdf (PDF.js CDN), .docx (Mammoth.js CDN), .pptx (JSZip CDN)
 * 3. Google Drive Picker + REST export/download (Google Identity Services + Picker API)
 *    using the non-sensitive `drive.file` scope and public config in /shared/config.js
 */
(function (global) {
  "use strict";

  const CDN = {
    tesseract: "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js",
    pdfjs: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
    pdfjsWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
    mammoth: "https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js",
    jszip: "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
    gsi: "https://accounts.google.com/gsi/client",
    gapi: "https://apis.google.com/js/api.js"
  };

  const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  const loadedScripts = new Map();
  let cachedDriveToken = null;
  let cachedDriveTokenExpiry = 0;

  function loadScript(src) {
    if (loadedScripts.has(src)) {
      return loadedScripts.get(src);
    }

    const promise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === "true") {
        resolve();
        return;
      }

      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => {
        script.dataset.loaded = "true";
        resolve();
      };
      script.onerror = () => {
        loadedScripts.delete(src);
        reject(new Error(`Could not load library from ${src}. Check your internet connection.`));
      };
      document.head.appendChild(script);
    });

    loadedScripts.set(src, promise);
    return promise;
  }

  /**
   * Clean up OCR or PDF line wraps so wrapped prose sentences flow naturally while
   * keeping deliberate paragraph breaks.
   */
  function normalizeExtractedText(raw) {
    if (!raw) return "";
    return raw
      .replace(/\r\n/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /**
   * Split long multi-paragraph text into selectable sections for the Trim modal.
   */
  function buildParagraphSections(text, labelPrefix) {
    const blocks = normalizeExtractedText(text)
      .split(/\n{2,}/)
      .map((b) => b.replace(/\n/g, " ").replace(/\s{2,}/g, " ").trim())
      .filter((b) => b.length > 0);

    return blocks.map((block, idx) => ({
      label: `${labelPrefix} ${idx + 1}`,
      text: block
    }));
  }

  /**
   * 1. Image OCR via Tesseract.js (supports File, Blob, or pasted screenshot).
   */
  async function extractFromImage(fileOrBlob, onProgress) {
    const report = typeof onProgress === "function" ? onProgress : () => {};
    report(5, "Loading OCR engine…");

    if (!global.Tesseract) {
      await loadScript(CDN.tesseract);
    }

    report(15, "Preparing image for text recognition…");

    const result = await global.Tesseract.recognize(fileOrBlob, "eng", {
      logger: (msg) => {
        if (!msg || !msg.status) return;
        const pct = typeof msg.progress === "number" ? Math.round(msg.progress * 100) : null;
        if (msg.status === "recognizing text" && pct !== null) {
          report(20 + Math.round(pct * 0.78), `Reading text from image (${pct}%)…`);
        } else if (msg.status.includes("loading")) {
          report(18, "Initializing language data…");
        }
      }
    });

    report(100, "Text extracted!");

    const rawText = (result && result.data && result.data.text) || "";
    // Merge single line wraps inside OCR paragraphs into clean sentences
    const cleaned = normalizeExtractedText(rawText)
      .split(/\n{2,}/)
      .map((para) => para.replace(/\n+/g, " ").replace(/\s{2,}/g, " ").trim())
      .filter(Boolean)
      .join("\n\n");

    return {
      text: cleaned,
      sections: buildParagraphSections(cleaned, "Section"),
      sourceLabel: (fileOrBlob && fileOrBlob.name) || "Pasted Screenshot"
    };
  }

  /**
   * 2. Local / Drive PDF extraction via PDF.js.
   */
  async function extractFromPdf(arrayBuffer, sourceName, onProgress) {
    const report = typeof onProgress === "function" ? onProgress : () => {};
    report(10, "Loading PDF reader…");

    if (!global.pdfjsLib) {
      await loadScript(CDN.pdfjs);
    }
    global.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker;

    report(25, "Reading PDF pages…");
    const pdf = await global.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const totalPages = pdf.numPages;
    const sections = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      report(
        25 + Math.round((pageNum / totalPages) * 70),
        `Extracting page ${pageNum} of ${totalPages}…`
      );
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Reconstruct readable lines using Y-coordinate jumps
      let lastY = null;
      let pageLines = [];
      let currentLine = "";

      textContent.items.forEach((item) => {
        const str = item.str || "";
        if (!str) return;
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          if (currentLine.trim()) pageLines.push(currentLine.trim());
          currentLine = str;
        } else {
          currentLine += (currentLine && !currentLine.endsWith(" ") && !str.startsWith(" ") ? " " : "") + str;
        }
        lastY = y;
      });
      if (currentLine.trim()) pageLines.push(currentLine.trim());

      const pageText = normalizeExtractedText(pageLines.join("\n"));
      if (pageText) {
        sections.push({
          label: `Page ${pageNum}`,
          text: pageText
        });
      }
    }

    report(100, "PDF text extracted!");
    const fullText = sections.map((s) => s.text).join("\n\n");

    return {
      text: fullText,
      sections: sections.length > 1 ? sections : buildParagraphSections(fullText, "Paragraph"),
      sourceLabel: sourceName || "PDF Document"
    };
  }

  /**
   * 3. Local .docx extraction via Mammoth.js.
   */
  async function extractFromDocx(arrayBuffer, sourceName, onProgress) {
    const report = typeof onProgress === "function" ? onProgress : () => {};
    report(15, "Loading Word document reader…");

    if (!global.mammoth) {
      await loadScript(CDN.mammoth);
    }

    report(50, "Extracting text from .docx…");
    const result = await global.mammoth.extractRawText({ arrayBuffer });
    const text = normalizeExtractedText((result && result.value) || "");
    report(100, "Document extracted!");

    return {
      text,
      sections: buildParagraphSections(text, "Paragraph"),
      sourceLabel: sourceName || "Word Document"
    };
  }

  /**
   * 4. Local .pptx extraction via JSZip + slide XML parsing.
   */
  async function extractFromPptx(arrayBuffer, sourceName, onProgress) {
    const report = typeof onProgress === "function" ? onProgress : () => {};
    report(15, "Loading PowerPoint reader…");

    if (!global.JSZip) {
      await loadScript(CDN.jszip);
    }

    report(40, "Reading presentation slides…");
    const zip = await global.JSZip.loadAsync(arrayBuffer);
    const slidePaths = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const numA = parseInt(a.match(/slide(\d+)\.xml/i)[1], 10);
        const numB = parseInt(b.match(/slide(\d+)\.xml/i)[1], 10);
        return numA - numB;
      });

    const parser = new DOMParser();
    const sections = [];

    for (let i = 0; i < slidePaths.length; i++) {
      report(
        40 + Math.round(((i + 1) / Math.max(1, slidePaths.length)) * 55),
        `Reading slide ${i + 1} of ${slidePaths.length}…`
      );
      const xmlText = await zip.files[slidePaths[i]].async("string");
      const doc = parser.parseFromString(xmlText, "application/xml");

      // Extract paragraphs (<a:p>) and text runs (<a:t>) across DrawingML namespace
      const paragraphs = Array.from(doc.getElementsByTagName("a:p"));
      const lines = paragraphs
        .map((p) => {
          const runs = Array.from(p.getElementsByTagName("a:t")).map((t) => t.textContent || "");
          return runs.join("").trim();
        })
        .filter(Boolean);

      const slideText = normalizeExtractedText(lines.join("\n"));
      if (slideText) {
        sections.push({
          label: `Slide ${i + 1}`,
          text: slideText
        });
      }
    }

    report(100, "Slides extracted!");
    const fullText = sections.map((s) => s.text).join("\n\n");

    return {
      text: fullText,
      sections,
      sourceLabel: sourceName || "PowerPoint Deck"
    };
  }

  /**
   * Dispatch any local file (.txt, .pdf, .docx, .pptx, or image/*) to the appropriate parser.
   */
  async function extractFromLocalFile(file, onProgress) {
    if (!file) throw new Error("No file selected.");
    const name = file.name || "";
    const lower = name.toLowerCase();
    const type = (file.type || "").toLowerCase();

    if (type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(lower)) {
      return extractFromImage(file, onProgress);
    }

    if (lower.endsWith(".txt") || type === "text/plain") {
      if (onProgress) onProgress(40, "Reading text file…");
      const raw = await file.text();
      const text = normalizeExtractedText(raw);
      if (onProgress) onProgress(100, "Text loaded!");
      return {
        text,
        sections: buildParagraphSections(text, "Paragraph"),
        sourceLabel: name
      };
    }

    if (lower.endsWith(".pdf") || type === "application/pdf") {
      const buffer = await file.arrayBuffer();
      return extractFromPdf(buffer, name, onProgress);
    }

    if (
      lower.endsWith(".docx") ||
      type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      const buffer = await file.arrayBuffer();
      return extractFromDocx(buffer, name, onProgress);
    }

    if (
      lower.endsWith(".pptx") ||
      type === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    ) {
      const buffer = await file.arrayBuffer();
      return extractFromPptx(buffer, name, onProgress);
    }

    throw new Error(
      "Unsupported file type. Please choose a .txt, .pdf, .docx, .pptx, or image file."
    );
  }

  /**
   * 5. Google Drive Picker + REST API (Docs/Slides export as text/plain, PDFs/Images as alt=media).
   */
  function isGoogleDriveConfigured() {
    const cfg = global.SCMATH_CONFIG || {};
    return Boolean(
      typeof cfg.GOOGLE_CLIENT_ID === "string" &&
      cfg.GOOGLE_CLIENT_ID.trim().length > 0 &&
      typeof cfg.GOOGLE_API_KEY === "string" &&
      cfg.GOOGLE_API_KEY.trim().length > 0
    );
  }

  function requestDriveAccessToken(clientId) {
    if (cachedDriveToken && Date.now() < cachedDriveTokenExpiry - 60000) {
      return Promise.resolve(cachedDriveToken);
    }

    return new Promise((resolve, reject) => {
      const tokenClient = global.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        callback: (resp) => {
          if (resp && resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          cachedDriveToken = resp.access_token;
          cachedDriveTokenExpiry = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
          resolve(cachedDriveToken);
        }
      });

      tokenClient.requestAccessToken({ prompt: cachedDriveToken ? "" : "consent" });
    });
  }

  function loadPickerApi() {
    return new Promise((resolve, reject) => {
      global.gapi.load("picker", {
        callback: resolve,
        onerror: () => reject(new Error("Could not load Google Picker API."))
      });
    });
  }

  function openPickerDialog(accessToken, apiKey) {
    return new Promise((resolve) => {
      const view = new global.google.picker.DocsView(global.google.picker.ViewId.DOCS);
      view.setMimeTypes(
        [
          "application/vnd.google-apps.document",
          "application/vnd.google-apps.presentation",
          "application/pdf",
          "image/png",
          "image/jpeg",
          "image/webp"
        ].join(",")
      );

      const picker = new global.google.picker.PickerBuilder()
        .setDeveloperKey(apiKey)
        .setOAuthToken(accessToken)
        .addView(view)
        .setTitle("Select a Google Doc, Slides Deck, PDF, or Image")
        .setCallback((data) => {
          if (data.action === global.google.picker.Action.PICKED) {
            resolve(data.docs && data.docs[0] ? data.docs[0] : null);
          } else if (data.action === global.google.picker.Action.CANCEL) {
            resolve(null);
          }
        })
        .build();

      picker.setVisible(true);
    });
  }

  async function importFromGoogleDrive(onProgress) {
    if (!isGoogleDriveConfigured()) {
      return { setupPending: true };
    }

    const report = typeof onProgress === "function" ? onProgress : () => {};
    const { GOOGLE_CLIENT_ID, GOOGLE_API_KEY } = global.SCMATH_CONFIG;

    report(10, "Connecting to Google Drive…");
    await Promise.all([loadScript(CDN.gsi), loadScript(CDN.gapi)]);
    await loadPickerApi();

    const accessToken = await requestDriveAccessToken(GOOGLE_CLIENT_ID.trim());
    report(25, "Waiting for file selection…");

    const doc = await openPickerDialog(accessToken, GOOGLE_API_KEY.trim());
    if (!doc) {
      return { cancelled: true };
    }

    const fileId = doc.id;
    const mimeType = doc.mimeType || "";
    const fileName = doc.name || "Google Drive File";
    const headers = { Authorization: `Bearer ${accessToken}` };

    if (
      mimeType === "application/vnd.google-apps.document" ||
      mimeType === "application/vnd.google-apps.presentation"
    ) {
      report(55, `Exporting "${fileName}" as text…`);
      const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        fileId
      )}/export?mimeType=text%2Fplain`;
      const res = await fetch(exportUrl, { headers });
      if (!res.ok) {
        throw new Error(`Google Drive export failed (${res.status}). Please try again.`);
      }
      const rawText = await res.text();
      const text = normalizeExtractedText(rawText);
      const label =
        mimeType === "application/vnd.google-apps.presentation" ? "Slide / Block" : "Paragraph";
      report(100, "Imported from Google Drive!");

      return {
        text,
        sections: buildParagraphSections(text, label),
        sourceLabel: fileName
      };
    }

    // Download binary PDF or Image via alt=media
    report(45, `Downloading "${fileName}" from Google Drive…`);
    const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}?alt=media`;
    const res = await fetch(mediaUrl, { headers });
    if (!res.ok) {
      throw new Error(`Google Drive download failed (${res.status}). Please try again.`);
    }

    if (mimeType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf")) {
      const arrayBuffer = await res.arrayBuffer();
      return extractFromPdf(arrayBuffer, fileName, onProgress);
    }

    if (mimeType.startsWith("image/")) {
      const blob = await res.blob();
      return extractFromImage(blob, onProgress);
    }

    throw new Error("Unsupported Google Drive file type. Choose a Doc, Slides, PDF, or image.");
  }

  global.ThreeReadsImporters = Object.freeze({
    extractFromImage,
    extractFromPdf,
    extractFromDocx,
    extractFromPptx,
    extractFromLocalFile,
    importFromGoogleDrive,
    isGoogleDriveConfigured
  });
})(window);
