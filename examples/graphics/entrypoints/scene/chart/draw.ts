// Draws the bar chart into a 2D context, from the bars' current heights

const GAP = 8;
const LABEL_SPACE = 18;
const EASE = 0.12;
/** How close a bar must come to its value to stop moving. */
const SETTLED = 0.01;
/** The labels' baseline, above the bottom edge. */
const LABEL_BASELINE = 4;

export interface Bar {
  label: string;
  /** Where the bar stands now, eased toward its value frame by frame. */
  shown: number;
  value: number;
}

/** Eases each bar a step toward its value; true while one still moves. */
export function easeBars(bars: Bar[]) {
  let isMoving = false;
  for (const bar of bars) {
    bar.shown += (bar.value - bar.shown) * EASE;
    isMoving ||= Math.abs(bar.value - bar.shown) > SETTLED;
  }

  return isMoving;
}

export function drawBars({
  context,
  bars,
  maximum
}: {
  context: CanvasRenderingContext2D;
  bars: Bar[];
  maximum: number;
}) {
  const { width, height } = context.canvas;
  const style = getComputedStyle(context.canvas);
  context.clearRect(0, 0, width, height);
  const across = (width - GAP * (bars.length + 1)) / bars.length;
  const tall = height - LABEL_SPACE;
  context.font = `12px ${style.fontFamily}`;
  context.textAlign = "center";
  for (const [index, bar] of bars.entries()) {
    const left = GAP + index * (across + GAP);
    const rise = (Math.min(bar.shown, maximum) / maximum) * tall;
    context.fillStyle = style.getPropertyValue("--vscode-charts-blue") || "steelblue";
    context.fillRect(left, tall - rise, across, rise);
    context.fillStyle = style.color;
    context.fillText(bar.label, left + across / 2, height - LABEL_BASELINE);
  }
}
