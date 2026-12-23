// What each element and attribute VS Code's HTML data lacks does, and the values an attribute takes. The browser data
// has the names and links only, so these are written from the HTML standard and the drafts it links to

/** What VS Code tells of an attribute that takes no text of the author's. */
export interface AttributeText {
  text: string;
  /** The values it takes, when they are a closed list. */
  values?: readonly string[];
  /** Whether it is on by being there, with no value. */
  isFlag?: boolean;
}

const LOADING = ["lazy", "eager"];
const REFERRER_POLICIES = [
  "no-referrer",
  "no-referrer-when-downgrade",
  "same-origin",
  "origin",
  "strict-origin",
  "origin-when-cross-origin",
  "strict-origin-when-cross-origin",
  "unsafe-url"
];

const ELEMENTS: Readonly<Record<string, string>> = {
  camera: "A button of the browser that asks for the camera and shows its picture in the page.",
  geolocation: "A button of the browser that asks for the user's location and gives it to the page.",
  install: "A button of the browser that installs a web app.",
  microphone: "A button of the browser that asks for the microphone and gives its sound to the page.",
  model: "Shows a 3D model, which the user can turn when stagemode allows it.",
  usermedia: "A button of the browser that asks for the camera and the microphone together."
};

/** By `element attribute` where an element has its own, else by the attribute's name. */
const ATTRIBUTES: Readonly<Record<string, AttributeText | string>> = {
  alpha: {
    text: "Lets the user choose how transparent the color is.",
    isFlag: true
  },
  attributionsourceid: "Numbers the campaign of the link for Safari's private click measurement.",
  autolocate: {
    text: "Locates the user as soon as the element shows, if permission was given before.",
    isFlag: true
  },
  blocking: {
    text: "Holds back what it names until this resource is loaded; render keeps the page from painting before that.",
    values: ["render"]
  },
  closedby: {
    text: "Sets what closes the dialog besides code: a click outside or Esc (any), Esc alone (closerequest), or nothing.",
    values: ["any", "closerequest", "none"]
  },
  colorspace: {
    text: "Sets the color space of the color the user picks.",
    values: ["limited-srgb", "display-p3"]
  },
  command: {
    text: "What the button does to the element commandfor names; a command of your own starts with two hyphens.",
    values: ["show-modal", "close", "request-close", "show-popover", "hide-popover", "toggle-popover"]
  },
  commandfor: "The id of the dialog, popover or other element the button's command goes to.",
  controlslist: {
    text: "Names the controls the browser leaves out of the ones it shows.",
    values: ["nodownload", "nofullscreen", "noremoteplayback"]
  },
  credentialless: {
    text: "Loads the frame without cookies or stored data, so a page with a strict embedder policy can show it.",
    isFlag: true
  },
  disabled: {
    text: "Keeps the stylesheet from being loaded and applied until the attribute is removed.",
    isFlag: true
  },
  disablepictureinpicture: {
    text: "Asks the browser not to offer picture in picture for the video.",
    isFlag: true
  },
  disableremoteplayback: {
    text: "Asks the browser not to offer playing on another device, such as a television.",
    isFlag: true
  },
  elementtiming: "Reports when the element is painted to PerformanceObserver, under the name given.",
  fetchpriority: {
    text: "Tells the browser how important the resource is next to others of its kind.",
    values: ["high", "low", "auto"]
  },
  focusgroup: "Lets the arrow keys move the focus between the elements inside, as in the widget it names.",
  focusgroupstart: {
    text: "Makes the element the first one the Tab key reaches in its focus group.",
    isFlag: true
  },
  "template for": {
    text: "The name of the marker in the page where the template's content goes as the page streams in."
  },
  headingoffset: "Adds a number from 0 to 8 to the level of each heading inside.",
  headingreset: {
    text: "Keeps the heading offsets of the elements around this one from the headings inside.",
    isFlag: true
  },
  height: "The height of the image in pixels, which gives its aspect ratio before it loads.",
  hreftranslate: "The language the browser is asked to translate the linked page to.",
  imagesizes: "The width the preloaded image shows at, for each media condition, as sizes on an image.",
  imagesrcset: "The images to choose the preloaded one from, as srcset on an image.",
  "img controls": {
    text: "Lets the browser show controls over the image, such as one for viewing it full screen.",
    isFlag: true
  },
  interestfor: {
    text: "The id of the element told when the user shows interest in this one, by hover, focus or long press."
  },
  loading: {
    text: "Sets whether to load at once, or only when it comes near the part of the page in view.",
    values: LOADING
  },
  manifest: "The address of the web app manifest to install; the page's own when not given.",
  manifestid: "The id the manifest has to have, so no other app is installed.",
  "model autoplay": {
    text: "Starts the model's animation by itself.",
    isFlag: true
  },
  "model height": "The height the model shows at, in pixels.",
  "model loop": {
    text: "Starts the model's animation again at its end.",
    isFlag: true
  },
  "model src": "The address of the 3D model.",
  "model width": "The width the model shows at, in pixels.",
  playsinline: {
    text: "Plays the video in its place in the page, not full screen at once.",
    isFlag: true
  },
  privatetoken: "The private state token operation, as JSON, that the frame's request carries out.",
  referrerpolicy: {
    text: "Sets how much of this page's address the request for the linked page tells.",
    values: REFERRER_POLICIES
  },
  rel: "What the page the form opens is to this one, such as noopener or noreferrer.",
  shadowrootclonable: {
    text: "Lets cloneNode copy the shadow root with its host.",
    isFlag: true
  },
  shadowrootcustomelementregistry: {
    text: "Leaves the shadow root without a registry of custom elements, so code can give it its own.",
    isFlag: true
  },
  shadowrootdelegatesfocus: {
    text: "Gives the focus to the first element that takes it when the shadow root's host is focused.",
    isFlag: true
  },
  shadowrootmode: {
    text: "Makes the template the shadow root of its parent: open to scripts of the page, or closed.",
    values: ["open", "closed"]
  },
  shadowrootserializable: {
    text: "Lets getHTML write the shadow root out.",
    isFlag: true
  },
  shadowrootslotassignment: {
    text: "Sets whether elements find their slot by name, or scripts assign them.",
    values: ["named", "manual"]
  },
  stagemode: {
    text: "Sets how the user may move the model.",
    values: ["none", "orbit"]
  },
  watch: {
    text: "Gives the location each time it changes, not only once.",
    isFlag: true
  },
  webkitdirectory: {
    text: "Lets the user choose a folder, all of whose files are given.",
    isFlag: true
  },
  width: "The width of the image in pixels, which gives its aspect ratio before it loads.",
  writingsuggestions: {
    text: "Sets whether the browser suggests how to go on while the user types.",
    values: ["true", "false"]
  }
};

function known<Text>({ text, name }: { text: Text | undefined; name: string }) {
  if (text === undefined) {
    throw new Error(`Nothing says what ${name} does: add a sentence to scripts/mirror/custom-data/html-sentences.ts`);
  }

  return text;
}

/** What an element does, in a sentence. */
export function elementSentence(tag: string) {
  return known({
    text: ELEMENTS[tag],
    name: `<${tag}>`
  });
}

/** What an attribute does, in a sentence, and the values it takes. */
export function attributeText({ tag, attribute }: { tag: string | undefined; attribute: string }) {
  const found = known({
    text: ATTRIBUTES[`${tag} ${attribute}`] ?? ATTRIBUTES[attribute],
    name: `the attribute ${attribute}${tag === undefined ? "" : ` of <${tag}>`}`
  });
  return typeof found === "string" ? { text: found } : found;
}
