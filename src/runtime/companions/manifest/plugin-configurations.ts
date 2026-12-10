// Under dev, TypeScript server plugins sit behind one proxy plugin, which tsserver knows by its own name only. What
// the extension configures one of them with goes to the proxy, which hands each its own

/** The proxy's name to tsserver, and the plugins behind it, as the last plan has them. */
interface TypeScriptProxy {
  name: string;
  plugins: string[];
}

let proxy: TypeScriptProxy | undefined;

/** Remembers the TypeScript proxy that plugin configurations are forwarded to. */
export function noteTypeScriptProxy(next?: TypeScriptProxy) {
  proxy = next;
}

/**
 * The arguments of `configurePlugin` that reach the plugin `name`. The proxy has one configuration, so it holds that
 * of every plugin behind it, by name.
 */
export function addressed({
  configurations,
  name,
  configuration
}: {
  /** What was sent before, which this adds to */
  configurations: Record<string, unknown>;
  name: string;
  configuration: unknown;
}) {
  if (!proxy?.plugins.includes(name)) {
    return [name, configuration];
  }

  configurations[name] = configuration;
  return [proxy.name, { ...configurations }];
}
