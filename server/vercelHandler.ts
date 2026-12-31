import type { IncomingMessage, ServerResponse } from "node:http";
import { getServerlessApp } from "../server.ts";

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const app = await getServerlessApp();
  await new Promise<void>((resolve, reject) => {
    res.once("finish", () => resolve());
    res.once("close", () => resolve());
    res.once("error", reject);
    app(req as any, res as any);
  });
}
