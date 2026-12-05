// `chrome.alarms` over timers. The alarms live as long as the extension host, and each generation re-arms them
import * as z from "zod";

import { publish } from "#web/core/channel.ts";
import { channelEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import { parseOrThrow } from "#web/core/parse.ts";

import type { AlarmCreateInfo, AlarmState } from "./types.ts";

const MS_PER_MINUTE = 60_000;
/** Chrome's shortest delay and period; a shorter one is raised to it. */
const MIN_MINUTES = 0.5;
/** The longest delay a timer takes; a later alarm is armed again on the way. */
const MAX_TIMER_MS = 2_147_483_647;

const createInfo = z
  .strictObject({
    when: z.number().optional(),
    delayInMinutes: z.number().optional(),
    periodInMinutes: z.number().positive().optional()
  })
  .refine(info => info.when === undefined || info.delayInMinutes === undefined, "give when or delayInMinutes, not both")
  .refine(
    info => Object.values(info).some(value => value !== undefined),
    "give when, delayInMinutes or periodInMinutes"
  );

function arm({ state, name }: { state: AlarmState; name: string }) {
  const entry = state.entries.get(name);
  if (entry === undefined) {
    return;
  }

  clearTimeout(entry.timer);
  const remaining = Math.max(0, entry.alarm.scheduledTime - Date.now());
  const handle = remaining > MAX_TIMER_MS ? arm : fire;
  entry.timer = setTimeout(
    () =>
      handle({
        state,
        name
      }),
    Math.min(remaining, MAX_TIMER_MS)
  );
}

function fire({ state, name }: { state: AlarmState; name: string }) {
  const entry = state.entries.get(name);
  if (entry === undefined) {
    return;
  }

  const fired = { ...entry.alarm };
  const { periodInMinutes } = entry.alarm;
  if (periodInMinutes === undefined) {
    state.entries.delete(name);
  } else {
    entry.alarm.scheduledTime = Date.now() + periodInMinutes * MS_PER_MINUTE;
    arm({
      state,
      name
    });
  }

  publish({
    channel: state.fired,
    args: [fired]
  });
}

/** `chrome.alarms` for one generation. */
export function createAlarms({ disposal, state }: { disposal: Disposal; state: AlarmState }) {
  // The timers an earlier generation set run its code: this one takes them over
  for (const name of state.entries.keys()) {
    arm({
      state,
      name
    });
  }

  function remove(name: string) {
    clearTimeout(state.entries.get(name)?.timer);
    return state.entries.delete(name);
  }

  return {
    /** `create(info)` or `create(name, info)`. */
    // Positional, as Chrome's is
    async create(...args: [info: AlarmCreateInfo] | [name: string, info: AlarmCreateInfo]) {
      const [name, given] = args.length === 1 ? ["", args[0]] : args;
      const info = parseOrThrow({
        schema: createInfo,
        input: given
      });
      const period = info.periodInMinutes === undefined ? undefined : Math.max(MIN_MINUTES, info.periodInMinutes);
      const delay = Math.max(MIN_MINUTES, info.delayInMinutes ?? period ?? 0);
      remove(name);
      state.entries.set(name, {
        alarm: {
          name,
          scheduledTime: info.when ?? Date.now() + delay * MS_PER_MINUTE,
          ...(period !== undefined && {
            periodInMinutes: period
          })
        },
        timer: undefined
      });
      arm({
        state,
        name
      });
    },
    async get(name = "") {
      const alarm = state.entries.get(name)?.alarm;
      return (
        alarm && {
          ...alarm
        }
      );
    },
    async getAll() {
      return [...state.entries.values()].map(({ alarm }) => ({ ...alarm }));
    },
    async clear(name = "") {
      return remove(name);
    },
    async clearAll() {
      const names = [...state.entries.keys()];
      for (const name of names) {
        remove(name);
      }
      return names.length > 0;
    },
    onAlarm: channelEvent({
      disposal,
      channel: state.fired
    })
  };
}
