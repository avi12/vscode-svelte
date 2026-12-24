// `Temporal` (ES2027) as a host bundle takes it: by import, so that the globals it shares with other extensions stay as
// they are. The engine's own goes first. Only `Intl.DateTimeFormat` cannot format these objects, since that would take
// a replacement of it; their own `toLocaleString` can
export { Temporal } from "temporal-polyfill/full";
