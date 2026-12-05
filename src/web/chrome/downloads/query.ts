// `chrome.downloads.search`'s selection
import type * as z from "zod";

import type { DownloadItem, downloadQuery } from "./types.ts";

/** Chrome's default `limit`. */
const DEFAULT_LIMIT = 1000;
const EXACT_KEYS = ["id", "url", "filename", "state", "paused"] as const;

function matches({ item, query }: { item: DownloadItem; query: z.output<typeof downloadQuery> }) {
  const { urlRegex, filenameRegex, startedBefore, startedAfter, query: terms = [] } = query;
  const texts = [item.url, item.finalUrl, item.filename].map(text => text.toLowerCase());
  const isEveryTerm = terms.every(term => {
    const isExcluded = term.startsWith("-");
    const needle = (isExcluded ? term.slice(1) : term).toLowerCase();
    return texts.some(text => text.includes(needle)) !== isExcluded;
  });
  return (
    isEveryTerm &&
    EXACT_KEYS.every(key => query[key] === undefined || query[key] === item[key]) &&
    (urlRegex === undefined || new RegExp(urlRegex).test(item.url)) &&
    (filenameRegex === undefined || new RegExp(filenameRegex).test(item.filename)) &&
    (startedBefore === undefined || Date.parse(item.startTime) < Date.parse(startedBefore)) &&
    (startedAfter === undefined || Date.parse(item.startTime) > Date.parse(startedAfter))
  );
}

/** The items a query matches, ordered and limited. */
export function selectItems({ items, query }: { items: DownloadItem[]; query: z.output<typeof downloadQuery> }) {
  const found = items.filter(item =>
    matches({
      item,
      query
    })
  );
  for (const order of (query.orderBy ?? []).toReversed()) {
    const isDescending = order.startsWith("-");
    const key = isDescending ? order.slice(1) : order;
    found.sort((left, right) => {
      const compared = String(Object(left)[key]).localeCompare(String(Object(right)[key]), "en", { numeric: true });
      return isDescending ? -compared : compared;
    });
  }
  const limit = query.limit ?? DEFAULT_LIMIT;
  return limit === 0 ? found : found.slice(0, limit);
}
