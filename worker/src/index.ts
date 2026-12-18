import { createProxy, type Env } from "./proxy.ts";

const handle = createProxy({ fetch: (input, init) => fetch(input, init), now: () => Date.now() });

export default {
  fetch: (request, env) => handle(request, env),
} satisfies ExportedHandler<Env>;
