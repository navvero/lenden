import { isbot } from "isbot";
import { renderToReadableStream } from "react-dom/server";
import { ServerRouter, type EntryContext } from "react-router";

/**
 * Server rendering with web streams, which both the Node server (Docker) and Cloudflare Workers
 * run. Bots and SPA mode get the whole page at once; everyone else gets it streamed.
 */
export const streamTimeout = 5_000;

export default async function handleRequest(request: Request, responseStatusCode: number, responseHeaders: Headers, routerContext: EntryContext) {
  let shellRendered = false;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), streamTimeout + 1_000);
  const body = await renderToReadableStream(<ServerRouter context={routerContext} url={request.url} />, {
    signal: abort.signal,
    onError(error: unknown) {
      responseStatusCode = 500;
      // Errors before the shell is ready reject renderToReadableStream and reach React Router.
      if (shellRendered) console.error(error);
    },
  });
  shellRendered = true;
  const userAgent = request.headers.get("user-agent");
  if ((userAgent && isbot(userAgent)) || routerContext.isSpaMode) await body.allReady;
  void body.allReady.finally(() => clearTimeout(timer));
  responseHeaders.set("Content-Type", "text/html");
  return new Response(body, { headers: responseHeaders, status: responseStatusCode });
}
