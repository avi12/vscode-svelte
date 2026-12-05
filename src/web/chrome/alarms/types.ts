import type { Channel } from "#web/core/channel.ts";

/** Chrome's `Alarm`. */
export interface Alarm {
  name: string;
  scheduledTime: number;
  periodInMinutes?: number;
}

/** Chrome's `AlarmCreateInfo`. */
export interface AlarmCreateInfo {
  when?: number;
  delayInMinutes?: number;
  periodInMinutes?: number;
}

/** The alarms kept across hot swaps. */
export interface AlarmState {
  entries: Map<
    string,
    {
      alarm: Alarm;
      timer: NodeJS.Timeout | undefined;
    }
  >;
  fired: Channel<[alarm: Alarm]>;
}
