import mongoose from "mongoose";
import { app } from "./app.js";
import { ideBindAddress, port } from "./config.js";
import { connectDatabase } from "./models.js";
import { attachRealtime } from "./realtime.js";

try {
  await connectDatabase();
  const server = app.listen(port, "127.0.0.1", () =>
    console.log(`CodeBlip API listening on http://127.0.0.1:${port}`),
  );
  attachRealtime(server);
  const ideServer =
    ideBindAddress && ideBindAddress !== "127.0.0.1"
      ? app.listen(port, ideBindAddress, () =>
          console.log(
            `CodeBlip IDE API listening on http://${ideBindAddress}:${port}`,
          ),
        )
      : undefined;
  if (ideServer) attachRealtime(ideServer);
  const stop = () => {
    server.close();
    ideServer?.close();
    void mongoose.disconnect();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
} catch (error) {
  console.error(
    "API startup failed. Check the MongoDB connection and local configuration.",
    error instanceof Error ? error.name : "",
  );
  await mongoose.disconnect();
  process.exitCode = 1;
}
