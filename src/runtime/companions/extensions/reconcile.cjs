// @ts-check
// Makes VS Code hold the companions the plan lists, which `vscode-dev` writes: removes those of earlier contents,
// then adds the new ones, each step verified by what VS Code then lists. No window reloads, and the running
// extension is not touched.
"use strict";
const { Route, RouteError } = require("../route-failure.cjs");

/** How long VS Code may take to follow its list, and how often it is asked. */
const TIMEOUT_MILLISECONDS = 15_000;
const POLL_MILLISECONDS = 50;
/** How long VS Code is left to see a dropped companion gone from its list before the list names it again. */
const REAPPEAR_MILLISECONDS = 1000;
/** How many polls apart the list is written again, should the change be missing from it. */
const REWRITE_POLLS = 20;
/** The setting the restyle companion gives a default to, and the key in it. */
const COLOR_SECTION = "workbench";
const COLOR_SETTING = "colorCustomizations";
const RESTYLE_SCOPE = "[vscode-svelte-restyle]";

/** @param {number} milliseconds @returns {Promise<void>} */
function delay(milliseconds) {
  return new Promise(resolve => {
    setTimeout(resolve, milliseconds);
  });
}

/** @typedef {import("./extensions-list.cjs").Entry} Entry */
/**
 * What reaches the files, which a web extension host asks the dev server for.
 * @typedef {object} CompanionIo
 * @property {() => Promise<Entry[]>} readList The installed extensions now
 * @property {(change: (list: Entry[]) => Entry[]) => Promise<unknown>} changeList Writes the list changed
 * @property {(files: string[]) => Promise<unknown>} touch Sets each file's change time to now
 * @property {(location: string) => string} locate A companion's folder as `Uri.file` takes it
 * @property {(plan: Plan) => Promise<unknown>} [markSeeded] Notes that the plan's companions are listed
 * @property {() => Promise<unknown>} [refreshListing] Has the Extensions view read the installed manifest again
 * @property {(successor: Successor) => Promise<boolean>} [handOver] Puts a renamed extension's successor in its place
 * @property {boolean} [isInstalling] `false` in a host that installs no extensions
 * @property {number} [followMilliseconds] How long VS Code is given to follow its list, in a host whose
 *   `getExtension` cannot see companions, so that nothing can be verified
 */
/**
 * @typedef {object} Companion
 * @property {string} id  The companion's extension id, new for each content
 * @property {string} version  As the list names it
 * @property {string} location  Its folder
 * @property {string[]} views  The views it contributes
 * @property {string[]} [containers]  The view containers it defines
 * @property {string[]} [viewContainers]  The view containers its views join
 * @property {string[]} [kinds]  The contribution points it holds
 * @property {string[]} touch  Theme files VS Code reads again once touched
 * @property {boolean} isAfterOthers  Added once the others took effect
 * @property {boolean} [isBuiltin]  VS Code ranks it as built in, so it drops it as a window loads
 */
/**
 * @typedef {object} Plan
 * @property {string} prefix  What every companion's id begins with
 * @property {string[]} overlapping  What the ids of the companions added before their old ones are removed begin with
 * @property {string[]} [legacy]  What the ids of the companions an older version wrote begin with
 * @property {Record<string, Companion>} [keepalives]  By view container, the companion that holds a view there
 *   while its last one is swapped
 * @property {Record<string, unknown>} contributes  The source manifest's contributions
 * @property {Companion[]} extensions  The companions wanted
 * @property {Record<string, unknown>} [manifest]  The other entries of the source manifest
 * @property {Record<string, Record<string, unknown>>} [translations]  The manifest's messages by locale
 * @property {string} [presentation]  A hash of what the Extensions view shows
 * @property {Successor} [successor]  After a rename: the extension that runs these sources now
 */
/** @typedef {{ id: string, version: string, location: string }} Successor */

/**
 * @param {object} parts
 * @param {typeof import("vscode")} parts.vscode
 * @param {CompanionIo} parts.io
 * @param {() => string[]} parts.visibleViews  The ids of the contributed views on screen
 * @param {number} [parts.timeout]
 */
function createReconciler({ vscode, io, visibleViews, timeout = TIMEOUT_MILLISECONDS }) {
  /**
   * Waits for VS Code to do what is expected, doing `again` meanwhile, which VS Code's own writes may have undone.
   * @param {object} parts
   * @param {import("../route-failure.cjs").RouteName} parts.route
   * @param {string} parts.expected
   * @param {() => boolean} parts.isDone
   * @param {() => Promise<void>} [parts.again]
   * @param {boolean} [parts.isUnseen] Whether a host that sees no companion can only wait
   */
  async function verify({ route, expected, isDone, again, isUnseen = false }) {
    const isUnverifiable = isUnseen && io.followMilliseconds !== undefined;
    if (isUnverifiable) {
      await delay(Number(io.followMilliseconds));
      return;
    }

    const deadline = Date.now() + timeout;
    let polls = 0;
    while (!isDone()) {
      polls += 1;

      if (polls % REWRITE_POLLS === 0) {
        await again?.();
      }

      if (Date.now() > deadline) {
        throw new RouteError(route, `VS Code did not ${expected}`);
      }

      await delay(POLL_MILLISECONDS);
    }
  }

  /** @param {string} id */
  function isListed(id) {
    return vscode.extensions.getExtension(id) !== undefined;
  }

  /** @param {Companion[]} companions */
  async function add(companions) {
    if (companions.length === 0) {
      return;
    }

    const entries = companions.map(({ id, version, location }) => ({
      identifier: {
        id
      },
      version,
      location: vscode.Uri.file(io.locate(location)).toJSON()
    }));
    const ids = new Set(companions.map(({ id }) => id));
    async function write() {
      await io.changeList(list => {
        const held = new Set(list.map(entry => entry.identifier.id));
        return [...list, ...entries.filter(entry => !held.has(entry.identifier.id))];
      });
    }
    await write();
    await verify({
      again: write,
      route: Route.CONTRIBUTIONS,
      isUnseen: true,
      expected: `add ${[...ids].join(", ")}`,
      isDone: () => [...ids].every(isListed)
    });

    if (companions.some(({ isAfterOthers }) => isAfterOthers)) {
      await verify({
        route: Route.COLORS,
        expected: "take the default that has it apply the theme again",
        isDone: () =>
          Object(vscode.workspace.getConfiguration(COLOR_SECTION).inspect(COLOR_SETTING)?.defaultValue)[
            RESTYLE_SCOPE
          ] !== undefined
      });
    }
  }

  /** @param {string[]} ids */
  async function remove(ids) {
    if (ids.length === 0) {
      return;
    }

    const removed = new Set(ids);
    async function write() {
      await io.changeList(list => list.filter(entry => !removed.has(entry.identifier.id)));
    }
    await write();
    await verify({
      again: write,
      route: Route.CONTRIBUTIONS,
      isUnseen: true,
      expected: `remove ${ids.join(", ")}`,
      isDone: () => !ids.some(isListed)
    });
  }

  /** @param {string[]} views */
  async function showAgain(views) {
    for (const view of views) {
      try {
        await vscode.commands.executeCommand(`${view}.focus`, { preserveFocus: true });
      } catch (error) {
        throw new RouteError(Route.VIEWS, `${view}: ${Object(error).message}`);
      }
    }
  }

  /**
   * Lists again each built-in companion the list holds but VS Code does not run: as a window loads it skips a built-in
   * extension that no system extension matches, and its list still names it. Taken off the list and put back, which is
   * what adds it while the window runs, it is added again with what it carries.
   * @param {{ wanted: Companion[], held: Set<string> }} parts  The plan's companions, and the ids the list names
   * @returns {Promise<Companion[]>} The companions that were added again
   */
  async function restoreDropped({ wanted, held }) {
    const isUnverifiable = io.followMilliseconds !== undefined;
    const dropped = isUnverifiable
      ? []
      : wanted.filter(({ id, isBuiltin }) => isBuiltin && held.has(id) && !isListed(id));
    if (dropped.length === 0) {
      return [];
    }

    await remove(dropped.map(({ id }) => id));
    await delay(REAPPEAR_MILLISECONDS);
    await add(dropped);
    return dropped;
  }

  /**
   * What a companion VS Code runs holds of views and containers, read off its manifest: a companion the plan no
   * longer lists is known by nothing else. A host that sees no companion reads none, and swaps one at a time.
   * @param {string} id
   * @returns {{ views: Set<string>, containers: Set<string>, viewContainers: Set<string> }}
   */
  function holdsOf(id) {
    const contributes = Object(Object(vscode.extensions.getExtension(id)?.packageJSON).contributes);
    const places = Object(contributes.views);
    /** @param {unknown} list */
    function ids(list) {
      return (Array.isArray(list) ? list : []).map(entry => String(Object(entry).id));
    }

    return {
      views: new Set(Object.values(places).flatMap(ids)),
      viewContainers: new Set(Object.keys(places)),
      containers: new Set(Object.values(Object(contributes.viewsContainers)).flatMap(ids))
    };
  }

  /**
   * Which of the companions to add can be added before the removal, and which view containers a companion must
   * hold a view in meanwhile.
   * A view or container id cannot be registered twice, so a companion whose ids an old one holds waits for its
   * removal; any other goes first, so what is open in a container stays. A container whose last view is swapped
   * would be closed by VS Code, so its keepalive is added for that moment.
   * @param {{ plan: Plan, added: Companion[], removed: string[], held: string[] }} parts
   * @returns {{ early: Companion[], keepalives: Companion[] }}
   */
  function stepsAhead({ plan, added, removed, held }) {
    const gone = removed.map(holdsOf);
    const taken = new Set(gone.flatMap(({ views, containers }) => [...views, ...containers]));
    const early = added.filter(({ id, views, containers = [] }) => {
      const ids = [...views, ...containers];
      const isOverlapping = plan.overlapping.some(start => id.startsWith(start));
      return isOverlapping || (ids.length > 0 && !ids.some(known => taken.has(known)));
    });
    const kept = held.filter(id => !removed.includes(id)).map(holdsOf);
    const joined = new Set([
      ...kept.filter(({ views }) => views.size > 0).flatMap(({ viewContainers }) => [...viewContainers]),
      ...early.filter(({ views }) => views.length > 0).flatMap(({ viewContainers = [] }) => viewContainers)
    ]);
    const emptied = new Set(
      gone.filter(({ views }) => views.size > 0).flatMap(({ viewContainers }) => [...viewContainers])
    );
    const redefined = new Set(gone.flatMap(({ containers }) => [...containers]));
    const keepalives = [...emptied]
      .filter(container => !joined.has(container) && !redefined.has(container))
      .flatMap(container => plan.keepalives?.[container] ?? []);
    return {
      early,
      keepalives
    };
  }

  /**
   * Brings what VS Code holds to the plan.
   * @param {Plan} plan
   * @returns {Promise<{ added: Companion[], removed: string[] }>}
   * @throws {RouteError} When VS Code does not follow.
   */
  async function reconcile(plan) {
    const held = (await io.readList()).map(entry => entry.identifier.id).filter(id => id.startsWith(plan.prefix));
    const wanted = new Set(plan.extensions.map(({ id }) => id));
    const gone = held.filter(id => !wanted.has(id));
    // VS Code leaves the views of a container it drops behind, so they join the new one only as they are added again
    const redefined = new Set(gone.flatMap(id => [...holdsOf(id).containers]));
    const orphans = plan.extensions.filter(
      ({ id, viewContainers = [] }) =>
        held.includes(id) && wanted.has(id) && viewContainers.some(container => redefined.has(container))
    );
    const removed = [...gone, ...orphans.map(({ id }) => id)];
    const added = [...plan.extensions.filter(({ id }) => !held.includes(id)), ...orphans];
    const isUnchanged = removed.length === 0 && added.length === 0;
    if (isUnchanged) {
      return {
        added: await restoreDropped({
          wanted: plan.extensions,
          held: new Set(held)
        }),
        removed
      };
    }

    // Asked before the removal hides them
    const shown = visibleViews();
    const { early, keepalives } = stepsAhead({
      plan,
      added,
      removed,
      held
    });
    await add([...early, ...keepalives]);
    await remove(removed);
    await add(added.filter(companion => !early.includes(companion) && !companion.isAfterOthers));
    await add(added.filter(({ isAfterOthers }) => isAfterOthers));
    await remove(keepalives.map(({ id }) => id));
    const restored = await restoreDropped({
      wanted: plan.extensions,
      held: new Set(held)
    });
    // A product icon theme added anew may keep the one before it applied until its file is read again
    await io.touch(added.flatMap(({ touch }) => touch));
    await showAgain(added.flatMap(({ views }) => views).filter(view => shown.includes(view)));
    return {
      added: [...added, ...restored],
      removed
    };
  }

  return { reconcile };
}

module.exports = { createReconciler };
