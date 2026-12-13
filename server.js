// Production server: serves the build behind the nginx proxies (see DEPLOYMENT.md).
//
// It trusts X-Forwarded-Proto from the private network, so the app sees the https URL the
// browser used. React Router compares that URL with the Origin header before running any
// form action; without it every POST would be rejected as cross-site.
import compression from "compression";
import express from "express";
import morgan from "morgan";
import { createRequestHandler } from "@react-router/express";

const port = Number(process.env.PORT) || 3000;
const build = await import("./build/server/index.js");

const app = express();
app.disable("x-powered-by");
// Requests reach the app only through the proxy container on the Docker network.
app.set("trust proxy", "loopback, linklocal, uniquelocal");
app.use(compression());
app.use("/assets", express.static("build/client/assets", { immutable: true, maxAge: "1y" }));
app.use(express.static("build/client", { maxAge: "1h" }));
app.use(morgan("tiny"));
app.all("/{*splat}", createRequestHandler({ build, mode: process.env.NODE_ENV }));

const server = app.listen(port, () => console.log(`Lenden listening on http://localhost:${port}`));
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => server.close((error) => error && console.error(error)));
}
