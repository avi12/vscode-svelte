// Areas of the platform that run code and move data
import { Counterpart } from "./areas.ts";
import type { Area } from "./areas.ts";

export const PLATFORM_AREAS: readonly Area[] = [
  {
    title: "Events and cancellation",
    globals:
      /^(Event|EventTarget|CustomEvent|AbortController|AbortSignal|addEventListener|removeEventListener|dispatchEvent|ErrorEvent|PromiseRejectionEvent|ProgressEvent|reportError|DOMException)$/,
    counterpart: Counterpart.HOST,
    members: "EventEmitter CancellationTokenSource CancellationError Disposable"
  },
  {
    title: "Timers, encoding and basics",
    globals:
      /^(setTimeout|clearTimeout|setInterval|clearInterval|queueMicrotask|structuredClone|atob|btoa|console|TextEncoder|TextDecoder|TextEncoderStream|TextDecoderStream|performance|Performance|EventCounts)$/,
    counterpart: Counterpart.HOST,
    members: "workspace.encode workspace.decode"
  },
  {
    title: "Task scheduling",
    globals: /^(Scheduler|scheduler|TaskController|TaskPriorityChangeEvent|TaskSignal)$/,
    counterpart: Counterpart.WEBVIEW,
    note: "Node has no global scheduler"
  },
  {
    title: "Streams and compression",
    globals:
      /^(Readable.*|Writable.*|TransformStream.*|ByteLengthQueuingStrategy|CountQueuingStrategy|CompressionStream|DecompressionStream)$/,
    counterpart: Counterpart.HOST
  },
  {
    title: "URLs, blobs and files in memory",
    globals: /^(URL|URLPattern|URLSearchParams|Blob|File|FileList|FileReader|FileReaderSync)$/,
    counterpart: Counterpart.HOST,
    members: "Uri",
    note: "FileReader is in webviews, not in Node"
  },
  {
    title: "HTTP and sockets",
    globals: /^(fetch|Request|Response|Headers|FormData|WebSocket|CloseEvent|EventSource|MessageEvent)$/,
    counterpart: Counterpart.HOST,
    note: "A webview's content security policy limits what it can reach"
  },
  {
    title: "XMLHttpRequest",
    globals: /^XMLHttpRequest.*$/,
    counterpart: Counterpart.WEBVIEW
  },
  {
    title: "WebTransport and WebRTC",
    globals: /^(WebTransport.*|RTC.*|onrtctransform)$/,
    counterpart: Counterpart.WEBVIEW,
    note: "Unverified in a webview"
  },
  {
    title: "Cryptography",
    globals: /^(crypto|Crypto|CryptoKey|SubtleCrypto)$/,
    counterpart: Counterpart.HOST
  },
  {
    title: "WebAssembly",
    globals: /^WebAssembly$/,
    counterpart: Counterpart.HOST
  },
  {
    title: "Message channels and workers",
    globals:
      /^(MessageChannel|MessagePort|BroadcastChannel|Worker|SharedWorker|postMessage|importScripts|Worklet|(DedicatedWorker|SharedWorker|Worker)GlobalScope|WorkerLocation|WorkerNavigator)$/,
    counterpart: Counterpart.HOST,
    members: "Webview.postMessage Webview.onDidReceiveMessage",
    note: "Node has channels and worker_threads, not the web's Worker"
  },
  {
    title: "Service worker, caches and push",
    globals:
      /^(ServiceWorker.*|Client|Clients|WindowClient|Cache|CacheStorage|caches|Extendable(Event|MessageEvent)|FetchEvent|Push.*|NavigationPreloadManager|NotificationEvent)$/,
    counterpart: Counterpart.NONE,
    note: "VS Code uses a webview's service worker itself"
  },
  {
    title: "Page state, reporting and observation",
    globals:
      /^(Report|ReportBody|ReportingObserver|CSPViolationReportBody|SecurityPolicyViolationEvent|Performance.+|LargestContentfulPaint|isSecureContext|crossOriginIsolated|origin|location|Location|matchMedia|MediaQueryList.*|DeviceMotionEvent|DeviceOrientationEvent|UserActivation)$/,
    counterpart: Counterpart.WEBVIEW,
    members: "window.activeColorTheme",
    note: "Motion and orientation sensors are refused by the device page"
  }
];
