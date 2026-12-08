// Which web globals count, and the shape of an area. A global matches an exclusion first, else exactly one area; one
// that matches neither fails the check

/** How VS Code answers a web area. */
export const Counterpart = {
  VSCODE: "VS Code API",
  WEBVIEW: "native in webview",
  HOST: "native in extension host (Node)",
  DEVICE_PAGE: "native in a device page (browser)",
  NONE: "none"
} as const;

type Counterpart = (typeof Counterpart)[keyof typeof Counterpart];

export interface Area {
  title: string;
  /** Matched against the whole name. */
  globals: RegExp;
  counterpart: Counterpart;
  /** Space separated ids of VS Code members. */
  members?: string;
  has?: string;
  inProgress?: boolean;
  note?: string;
}

export const EXCLUSIONS = [
  {
    reason: "Element types and their constructors: markup, which the host has none of and a webview has natively",
    globals: /^(HTML.*|SVG(?!Matrix).*|MathML.*|Audio|Image|Option)$/
  },
  {
    reason: "The DOM tree, its traversal, parsing and selection",
    globals:
      /^(Node|NodeList|NodeIterator|NodeFilter|TreeWalker|Element|ElementInternals|Document|DocumentFragment|DocumentType|XMLDocument|document|Attr|Text|Comment|CharacterData|CDATASection|ProcessingInstruction|ShadowRoot|NamedNodeMap|RadioNodeList|DOMImplementation|DOMParser|DOMStringList|DOMStringMap|DOMTokenList|XMLSerializer|XPath.*|XSLTProcessor|Sanitizer|Range|StaticRange|AbstractRange|Selection|getSelection|CaretPosition|MutationObserver|MutationRecord|CustomElementRegistry|customElements|CustomStateSet|ValidityState|FragmentDirective)$/
  },
  {
    reason: "Style, geometry and fonts of a rendered page",
    globals:
      /^(CSS.*|StyleSheet.*|MediaList|StylePropertyMap.*|DOM(Matrix|Point|Quad|Rect).*|SVGMatrix|WebKitCSSMatrix|Highlight.*|getComputedStyle|ViewTransition.*|FontFace.*|fonts)$/
  },
  {
    reason: "Drawing, animation and GPU: a page's rendering",
    globals:
      /^(WebGL.*|WEBGL_.*|OES_.*|EXT_.*|ANGLE_.*|KHR_.*|OVR_.*|GPU.*|Canvas(?!CaptureMediaStreamTrack).*|OffscreenCanvas.*|ImageBitmap.*|createImageBitmap|ImageData|Path2D|TextMetrics|Animation.*|KeyframeEffect|DocumentTimeline|ScrollTimeline|ViewTimeline|WGSLLanguageFeatures|requestAnimationFrame|cancelAnimationFrame)$/
  },
  {
    reason: "Events of input and of a page's own interface",
    globals:
      /^((Clipboard|Command|Composition|Drag|Focus|Input|Keyboard|Mouse|Pointer|Touch|Transition|UI|Wheel|Toggle|Submit|FormData|Text|Track|ContentVisibilityAutoStateChange|HashChange|PopState|PageReveal|PageSwap|PageTransition|BeforeUnload)Event|Touch|TouchList)$/
  },
  {
    reason: "A browsing window's frame, scrolling, size and history",
    globals:
      /^(BarProp|.*bar|.*bars|inner(Width|Height)|outer(Width|Height)|screen(X|Y|Left|Top)?|Screen.*|scroll.*|page[XY]Offset|devicePixelRatio|visualViewport|VisualViewport|move(By|To)|resize(By|To)|ResizeObserver.*|IntersectionObserver.*|frameElement|frames|parent|top|self|window|Window|opener|length|name|status|closed|close|stop|focus|blur|print|originAgentCluster|orientation|captureEvents|releaseEvents|History|history|Navigation(?!PreloadManager).*|NavigateEvent|navigation|event|requestIdleCallback|cancelIdleCallback|IdleDeadline)$/
  },
  {
    reason: "Obsolete and legacy interfaces",
    globals:
      /^(External|external|Plugin|PluginArray|MimeType|MimeTypeArray|clientInformation|FileSystem(Entry|DirectoryEntry|DirectoryReader|FileEntry)?|toString|webkitURL)$/
  }
] as const;
