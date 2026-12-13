// One documentation page from several: what a symbol's other providers already wrote and what is written here are
// joined with no text twice and each link once, the links in one row at the end

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/gu;
const LINK_ROW = /^\[[^\]]+\]\([^)\s]+\)(?:\s*\|\s*\[[^\]]+\]\([^)\s]+\))*$/u;
const PARAGRAPH_BREAK = /\n{2,}/u;
const RULE = /^-{3,}$/u;
const LINK_SEPARATOR = " | ";
const TRAILING_SLASH = /\/$/u;
/** What a paragraph is compared by: letters and digits only, so markup and spacing do not make a repeat look new. */
const MIN_SENTENCE = 20;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

function urlKey(url: string) {
  return url.replace(TRAILING_SLASH, "");
}

function shapeOf(paragraph: string) {
  return paragraph.toLowerCase().replaceAll(NOT_WORD, "");
}

/** Reads a markdown page as its text paragraphs and its links, whichever row the links were in. */
function pageOf(markdown: string) {
  const paragraphs: string[] = [];
  const links = new Map<string, string>();
  for (const block of markdown.split(PARAGRAPH_BREAK)) {
    const paragraph = block.trim();
    if (paragraph === "" || RULE.test(paragraph)) {
      continue;
    }

    if (!LINK_ROW.test(paragraph)) {
      paragraphs.push(paragraph);
      continue;
    }

    for (const [, label = "", url = ""] of paragraph.matchAll(LINK)) {
      if (!links.has(urlKey(url))) {
        links.set(urlKey(url), `[${label}](${url})`);
      }
    }
  }

  return {
    paragraphs,
    links
  };
}

function isRepeat({ paragraph, known }: { paragraph: string; known: readonly string[] }) {
  const shape = shapeOf(paragraph);
  return (
    shape === "" ||
    known.some(other => {
      const seen = shapeOf(other);
      // A short line, such as a signature or a name, is never a sentence said again
      const isSentence = Math.min(seen.length, shape.length) >= MIN_SENTENCE;
      return isSentence && (seen.includes(shape) || shape.includes(seen));
    })
  );
}

/**
 * What a page adds to the pages already shown: its paragraphs none of them says, its links none of them has.
 * An empty answer means the page adds nothing.
 */
export function novelty({ known, page }: { known: readonly string[]; page: string }) {
  const shown = known.map(pageOf);
  const seenText = shown.flatMap(({ paragraphs }) => paragraphs);
  const seenLinks = new Set(shown.flatMap(({ links }) => [...links.keys()]));
  const added = pageOf(page);
  const text: string[] = [];
  for (const paragraph of added.paragraphs) {
    if (
      !isRepeat({
        paragraph,
        known: [...seenText, ...text]
      })
    ) {
      text.push(paragraph);
    }
  }

  const links = [...added.links].filter(([url]) => !seenLinks.has(url)).map(([, link]) => link);
  return [...text, links.join(LINK_SEPARATOR)].filter(part => part !== "").join("\n\n");
}

/** The pages as one: the text of each in order with nothing said twice, then every link once in one row. */
export function mergePages(pages: readonly string[]) {
  const parts: string[] = [];
  const links = new Map<string, string>();
  const text: string[] = [];
  for (const page of pages) {
    const { paragraphs, links: found } = pageOf(page);
    for (const paragraph of paragraphs) {
      if (
        !isRepeat({
          paragraph,
          known: text
        })
      ) {
        text.push(paragraph);
      }
    }

    for (const [url, link] of found) {
      if (!links.has(url)) {
        links.set(url, link);
      }
    }
  }

  parts.push(...text);

  if (links.size > 0) {
    parts.push([...links.values()].join(LINK_SEPARATOR));
  }

  return parts.join("\n\n");
}
