import { handleReminderRequest } from "./worker.ts";

// Keep the scheduler token and email API credentials exclusively in Edge Function
// secrets. The server never reads a recipient or account ID from the request body.
Deno.serve((request) => handleReminderRequest(request, {
  get: (key) => Deno.env.get(key),
  fetch: globalThis.fetch.bind(globalThis),
}));
