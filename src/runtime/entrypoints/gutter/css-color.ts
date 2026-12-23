// Tells a CSS colour from the id of a theme colour. An extension may contribute an id without a dot, so an id has no
// mark of its own: what is not CSS is an id

/** The colours with a name, and `transparent`. */
const NAMED = `
  aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
  cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod
  darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon
  darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray
  dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green
  greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon
  lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon
  lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen
  magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy
  oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip
  peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
  thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent`;
/** The system colours, those CSS keeps for old pages after them. */
const SYSTEM = `
  accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext field fieldtext
  graytext highlight highlighttext linktext mark marktext selecteditem selecteditemtext visitedtext activeborder
  activecaption appworkspace background buttonhighlight buttonshadow captiontext inactiveborder inactivecaption
  inactivecaptiontext infobackground infotext menu menutext scrollbar threeddarkshadow threedface
  threedhighlight threedlightshadow threedshadow window windowframe windowtext`;
/** Every colour CSS writes as one word, in lower case. */
const WORDS = new Set(["currentcolor", ...`${NAMED} ${SYSTEM}`.trim().split(/\s+/u)]);
/** A hex colour, or a colour function such as `color-mix()` or `var()`. */
const HEX_OR_CALL = /[#(]/u;

/** Whether `color` is written in CSS; anything else is the id of a theme colour. */
export function isCssColor(color: string) {
  return HEX_OR_CALL.test(color) || WORDS.has(color.trim().toLowerCase());
}
