// The browser's `matchMedia` as far as the tests ask it: widths, `not` and `and`

const FEATURE = /^(?<not>not )?\((?<bound>min|max)-width: (?<limit>-?\d+)(?:px)?\)$/u;

/** A window of a width, which `resize` changes. */
export function createFakeMedia({ width: initial }: { width: number }) {
  let width = initial;
  const lists = new Set<FakeMediaList>();

  function isMatch(query: string) {
    return query.split(" and ").every(part => {
      const { not, bound, limit } = FEATURE.exec(part)?.groups ?? {};
      const isWithin = bound === "min" ? width >= Number(limit) : width <= Number(limit);
      return isWithin !== (not !== undefined);
    });
  }

  class FakeMediaList extends EventTarget {
    readonly media: string;

    constructor(media: string) {
      super();
      this.media = media;
      lists.add(this);
    }

    get matches() {
      return isMatch(this.media);
    }
  }

  return {
    matchMedia: (query: string) => new FakeMediaList(query),
    /** Changes the width, and tells each list whose answer that changes. */
    resize(next: number) {
      const before = new Map([...lists].map(list => [list, list.matches]));
      width = next;
      for (const [list, hasMatched] of before) {
        if (list.matches !== hasMatched) {
          list.dispatchEvent(new Event("change"));
        }
      }
    }
  };
}
