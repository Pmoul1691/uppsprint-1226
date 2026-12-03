import { ServerRouter } from "react-router";
import { renderToReadableStream } from "react-dom/server";

// Used at BUILD TIME only (ssr:false + prerender) to render each public route
// to static HTML. No runtime server process ships to production.
//
// MUST use a streaming renderer (not renderToString): React Router serializes
// the client hydration payload into `window.__reactRouterContext.stream` via
// React's streaming script injection. renderToString cannot emit those chunks,
// so the stream is opened but never fed/closed and HydratedRouter hangs forever
// (page renders but never becomes interactive). `await body.allReady` waits for
// the full render so the closing stream scripts land in the static HTML.
export default async function handleRequest(
  request,
  responseStatusCode,
  responseHeaders,
  routerContext,
) {
  const body = await renderToReadableStream(
    <ServerRouter context={routerContext} url={request.url} />,
    {
      onError(error) {
        responseStatusCode = 500;
        console.error(error);
      },
    },
  );

  await body.allReady;

  responseHeaders.set("Content-Type", "text/html");
  return new Response(body, {
    status: responseStatusCode,
    headers: responseHeaders,
  });
}
