// What the open document may not load itself, such as a local root or a port added since it loaded, it asks the
// extension host for. It is sent into the page as text: it may use nothing outside itself

/** What the host answers a request with. */
interface HostResponse {
  id: number;
  error?: string;
  status: number;
  headers: [string, string][];
  body: ArrayBuffer;
}

/** Loads through the host what the open document may not load itself. */
export function createProxy({ key, post }: { key: string; post: (message: unknown) => void }) {
  /** Where the addresses the host serves begin */
  let prefixes: string[] = [];

  const waiting = new Map<number, (response: HostResponse) => void>();

  let observer: MutationObserver | undefined;
  let count = 0;
  const direct = globalThis.fetch.bind(globalThis);

  /** The address in full, if the host serves it. */
  function served(address: string) {
    const { href } = new URL(address, document.baseURI);
    return prefixes.some(prefix => href.startsWith(prefix)) ? href : undefined;
  }

  function ask(request: { url: string; method?: string; headers?: [string, string][]; body?: ArrayBuffer }) {
    const id = (count += 1);
    return new Promise((resolve: (response: Response) => void, reject) => {
      waiting.set(id, response => {
        if (response.error) {
          reject(new TypeError(response.error));
          return;
        }

        const isBodiless = [101, 204, 205, 304].includes(response.status);
        resolve(
          new Response(isBodiless ? null : response.body, {
            status: response.status,
            headers: response.headers
          })
        );
      });
      post({
        [key]: {
          id,
          ...request
        }
      });
    });
  }

  globalThis.fetch = async (input, init) => {
    const url = served(input instanceof Request ? input.url : String(input));
    if (url === undefined) {
      return direct(input, init);
    }

    const request = new Request(input, init);
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    return ask({
      url,
      method: request.method,
      headers: [...request.headers],
      ...(hasBody && {
        body: await request.arrayBuffer()
      })
    });
  };

  /** A `blob:` address of what the host serves at `url`, with a stylesheet's own addresses served too. */
  async function blobOf(url: string) {
    const response = await ask({ url });
    const isStyle = response.headers.get("content-type")?.startsWith("text/css");
    if (!isStyle) {
      return URL.createObjectURL(await response.blob());
    }

    let css = await response.text();
    for (const [match, address = ""] of css.matchAll(/url\(\s*["']?(?!data:|blob:)([^"')]+)["']?\s*\)/gu)) {
      const target = served(new URL(address, url).href);
      if (target) {
        css = css.replace(match, `url("${await blobOf(target)}")`);
      }
    }
    return URL.createObjectURL(new Blob([css], { type: "text/css" }));
  }

  /** Points an element at what the host serves. */
  function load(element: Element) {
    const isLink = element.localName === "link";
    const isResource = isLink || /^(?:img|video|audio|source|track|input)$/u.test(element.localName);
    for (const name of isLink ? ["href"] : ["src", "poster"]) {
      const value = element.getAttribute(name);
      const url = isResource && value ? served(value) : undefined;
      if (url) {
        blobOf(url).then(
          blob => element.setAttribute(name, blob),
          error => console.error(error)
        );
      }
    }
  }

  function loadAll(node: Node) {
    if (node instanceof Element) {
      load(node);
      for (const element of node.querySelectorAll("[src], [href], [poster]")) {
        load(element);
      }
    }
  }

  return {
    route(list: string[]) {
      prefixes = list.map(prefix => new URL(prefix).href);
      observer?.disconnect();

      if (prefixes.length === 0) {
        return;
      }

      observer = new MutationObserver(records => {
        for (const record of records) {
          const isChanged = record.type === "attributes" && record.target instanceof Element;
          if (isChanged) {
            load(record.target);
          }

          for (const node of record.addedNodes) {
            loadAll(node);
          }
        }
      });
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributeFilter: ["src", "href", "poster"]
      });
      loadAll(document.documentElement);
    },
    answer(response: HostResponse) {
      waiting.get(response.id)?.(response);
      waiting.delete(response.id);
    }
  };
}
