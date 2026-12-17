import express, { type ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { auth } from "./auth.js";
import { rooms } from "./rooms.js";
import { HttpError } from "./http.js";
import { appOrigins } from "./config.js";
import { webIde, legacyIde } from "./ide.js";

export const app = express();
app.disable("x-powered-by");
app.use("/api", (_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  next();
});
app.use("/api", (req, _res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    if (req.path.startsWith("/ide/") && req.get("authorization")?.startsWith("Bearer ")) return next();
    const origin = req.get("origin");
    if (
      req.get("x-codeblip-request") !== "1" ||
      (origin && !appOrigins.has(origin))
    ) {
      throw new HttpError(
        403,
        "Open CodeBlip on its configured local address.",
      );
    }
    if (!req.is("application/json"))
      throw new HttpError(415, "Send a JSON request.");
  }
  next();
});
app.use(express.json({ limit: "1mb" }));
app.use("/api/auth", auth);
app.use("/api/rooms", rooms);
app.use("/api/rooms/:roomId/ide", webIde);
app.use("/api/ide", legacyIde);
app.use((_req, res) => {
  res.status(404).json({ error: "Endpoint not found." });
});

const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res
      .status(400)
      .json({ error: error.issues[0]?.message || "Check the entered values." });
  } else if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message });
  } else if (
    error.type === "entity.parse.failed" ||
    error.type === "entity.too.large"
  ) {
    res
      .status(error.status)
      .json({ error: "The request body is invalid or too large." });
  } else if (["EEXIST", "ENOTEMPTY"].includes(error.code)) {
    res.status(409).json({ error: "Destination already exists or folder is not empty." });
  } else if (error.code === "ENOENT") {
    res.status(404).json({ error: "File or folder not found." });
  } else {
    console.error("CodeBlip request failed:", error.name, error.code || "");
    res
      .status(500)
      .json({ error: "Unable to finish the request. Please try again." });
  }
};
app.use(errors);
