const HTML = 'http://www.w3.org/1999/xhtml';
const PDF = 'resource://zotero/reader/pdf/';
const CHUNK_BYTES = 64 * 1024;
const LONG_EDGE = 576;
const MAX_RENDER_MS = 15_000;

declare const Promise: PromiseConstructor & {
  withResolvers<T>(): { promise: Promise<T>; reject(reason: unknown): void };
};

// PDF.js's ChunkedStream reserves a typed array the size of the attachment,
// even though only the chunks needed for page 1 are read from the filesystem.
export const MAX_PDF_BYTES = 512 * 1024 * 1024;

export interface PageRangeIO {
  read(path: string, options: { offset?: number; maxBytes: number }): Promise<Uint8Array>;
}

interface RangeTransport {
  requestDataRange(begin: number, end: number): void;
  onDataRange(begin: number, bytes: Uint8Array): void;
  abort(): void;
}

interface LoadingTask {
  readonly promise: Promise<{ getPage(page: number): Promise<PDFPage> }>;
  destroy(): Promise<void>;
}

interface Viewport {
  width: number;
  height: number;
}

interface PDFPage {
  getViewport(options: { scale: number }): Viewport;
  render(options: {
    canvasContext: CanvasRenderingContext2D;
    viewport: Viewport;
    intent: 'print';
    annotationMode: number;
  }): RenderTask;
}

interface RenderTask {
  readonly promise: Promise<void>;
  cancel(): void;
}

interface PDFWorkerHandle {
  destroy(): void;
}

interface BundledPdfJs {
  readonly PDFWorker: { create(options: { port: Worker }): PDFWorkerHandle };
  readonly PDFDataRangeTransport: new (size: number, initialData: Uint8Array) => RangeTransport;
  readonly AnnotationMode: { readonly DISABLE: number };
  getDocument(options: {
    range: RangeTransport;
    rangeChunkSize: number;
    worker: PDFWorkerHandle;
    disableAutoFetch: true;
    disableStream: true;
    ownerDocument: Document;
    cMapUrl: string;
    standardFontDataUrl: string;
    wasmUrl: string;
    useWorkerFetch: false;
    canvasMaxAreaInBytes: number;
    verbosity: number;
  }): LoadingTask;
}

type RenderWindow = Window & {
  readonly ChromeUtils: {
    importESModule(url: string, options: { global: 'current' }): BundledPdfJs;
  };
  readonly IOUtils: PageRangeIO;
  readonly Worker: typeof Worker;
};

export class PageRenderer {
  #frame?: HTMLIFrameElement;
  #active = 0;
  #disposed = false;

  constructor(private readonly owner: Document) {}

  async render(path: string, size: number, signal: AbortSignal): Promise<Uint8Array | undefined> {
    if (this.#disposed) return;
    signal.throwIfAborted();
    if (!this.#frame) {
      // Zotero's main document is XUL. The bundled renderer creates some HTML
      // elements by name and needs a body for SVG filters. An initial about:blank
      // iframe supplies an HTML document with the owning chrome principal.
      const frame = this.owner.createElementNS(HTML, 'iframe') as HTMLIFrameElement;
      frame.className = 'zb-page-cache-frame';
      frame.hidden = true;
      frame.setAttribute('aria-hidden', 'true');
      this.owner.documentElement.append(frame);
      this.#frame = frame;
    }
    const doc = this.#frame.contentDocument;
    if (!doc) return;
    this.#active++;
    try {
      return await renderFirstPage(doc, path, size, signal);
    } finally {
      if (--this.#active === 0 && this.#disposed) this.#removeFrame();
    }
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#active === 0) this.#removeFrame();
  }

  #removeFrame(): void {
    this.#frame?.remove();
    this.#frame = undefined;
  }
}

async function renderFirstPage(
  doc: Document,
  path: string,
  size: number,
  signal: AbortSignal,
): Promise<Uint8Array | undefined> {
  const win = doc.defaultView as RenderWindow | null;
  if (!win) return;

  const initialLength = Math.min(size, CHUNK_BYTES);
  const initial = await win.IOUtils.read(path, { offset: 0, maxBytes: initialLength });
  signal.throwIfAborted();
  if (initial.length !== initialLength) return;

  // PDF.js needs the window's DOMMatrix, canvas, font and fetch/XHR APIs. Do not
  // import it into the shared Gecko system global or change its worker settings.
  const pdf = win.ChromeUtils.importESModule(`${PDF}build/pdf.mjs`, { global: 'current' });
  signal.throwIfAborted();
  const worker = new win.Worker(`${PDF}build/pdf.worker.mjs`, { type: 'module' });
  let stopped = false;
  let stage = 'load document';
  const { promise: interrupted, reject } = Promise.withResolvers<never>();
  const cancel = () => {
    if (stopped) return;
    stopped = true;
    reject(new Error(`Thumbnail rendering stopped: ${stage}`));
  };
  const onWorkerError = (event: ErrorEvent) => {
    event.preventDefault();
    cancel();
  };
  signal.addEventListener('abort', cancel, { once: true });
  worker.addEventListener('error', onWorkerError);
  const timer = win.setTimeout(cancel, MAX_RENDER_MS);
  let pdfWorker: PDFWorkerHandle | undefined;
  let task: LoadingTask | undefined;
  let rendering: RenderTask | undefined;
  let canvas: HTMLCanvasElement | undefined;

  try {
    return await Promise.race([
      interrupted,
      (async () => {
        const range = new pdf.PDFDataRangeTransport(size, initial);
        let reading = true;
        range.abort = () => {
          reading = false;
        };
        range.requestDataRange = (begin, end) => {
          if (!reading || stopped) return;
          void win.IOUtils.read(path, { offset: begin, maxBytes: end - begin })
            .then((chunk) => {
              if (!reading || stopped) return;
              if (chunk.length !== end - begin) cancel();
              else range.onDataRange(begin, chunk);
            })
            .catch(cancel);
        };
        pdfWorker = pdf.PDFWorker.create({ port: worker });
        task = pdf.getDocument({
          range,
          rangeChunkSize: CHUNK_BYTES,
          worker: pdfWorker,
          disableAutoFetch: true,
          disableStream: true,
          ownerDocument: doc,
          cMapUrl: `${PDF}web/cmaps/`,
          standardFontDataUrl: `${PDF}web/standard_fonts/`,
          wasmUrl: `${PDF}web/wasm/`,
          useWorkerFetch: false,
          canvasMaxAreaInBytes: 32 * 1024 * 1024,
          verbosity: 0,
        });
        const document = await task.promise;
        if (stopped) return;
        stage = 'load first page';
        const page = await document.getPage(1);
        if (stopped) return;
        const base = page.getViewport({ scale: 1 });
        const edge = Math.max(base.width, base.height);
        if (!Number.isFinite(edge) || edge <= 0 || base.width <= 0 || base.height <= 0) return;
        const viewport = page.getViewport({ scale: LONG_EDGE / edge });
        const target = doc.createElementNS(HTML, 'canvas') as HTMLCanvasElement;
        canvas = target;
        target.width = Math.max(1, Math.round(viewport.width));
        target.height = Math.max(1, Math.round(viewport.height));
        const context = target.getContext('2d', { alpha: false });
        if (!context) return;
        stage = 'draw first page';
        rendering = page.render({
          canvasContext: context,
          viewport,
          // Display intent schedules work on rAF, which a hidden frame never receives.
          intent: 'print',
          annotationMode: pdf.AnnotationMode.DISABLE,
        });
        await rendering.promise;
        rendering = undefined;
        stage = 'encode thumbnail';
        if (stopped) return;
        const blob = await new Promise<Blob | null>((resolve) =>
          target.toBlob(resolve, 'image/jpeg', 0.82),
        );
        if (blob && !stopped) return new Uint8Array(await blob.arrayBuffer());
      })(),
    ]);
  } finally {
    stopped = true;
    win.clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    try {
      rendering?.cancel();
      if (canvas) canvas.width = canvas.height = 0;
      // The supplied PDFWorker is ours, not the loading task's. Give the task
      // its termination handshake first (PDF.js bounds it for external ports).
      await task?.destroy();
    } finally {
      worker.removeEventListener('error', onWorkerError);
      pdfWorker?.destroy();
      worker.terminate();
    }
  }
}
