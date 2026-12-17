// Vercel function: every request that is not a file in build/client lands here (see vercel.json)
// and React Router answers it, as server.js does on the Docker server.
import express from "express";
import { createRequestHandler } from "@react-router/express";

// The settings the workflow wrote ("Inject env from GitHub Secrets"). `vercel build` sees this
// reference and copies the file into the function. Variables set in the Vercel dashboard win,
// because loadEnvFile never overwrites.
try {
  process.loadEnvFile(new URL("../.env.production", import.meta.url));
} catch {
  // No file (e.g. a local `vercel build` without it): the dashboard's variables only.
}

const app = express();
app.disable("x-powered-by");
// Vercel's edge sets X-Forwarded-Proto/Host, so the app sees the https URL the browser used.
// React Router compares that URL with the Origin header before running any form action.
app.set("trust proxy", true);
app.all(
  "/{*splat}",
  createRequestHandler({ build: () => import("../build/server/index.js"), mode: process.env.NODE_ENV }),
);

export default app;
