export type Person = {
  id: string;
  name: string;
  role: "owner" | "participant";
  online: boolean;
};
export type Environment = "html-css-js" | "react" | "nodejs";
export type Context = {
  room: { id: string; name: string; environment: Environment; code?: string };
  userId: string;
  role: Person["role"];
  participants: Person[];
};
export type Entry = { name: string; type: "file" | "directory" };
export type StoredFile = { content: string; version: string };
export type Announcement = { id: string; text: string; createdAt: string };
export class WorkspaceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function workspaceRequest<T>(
  room: string,
  route: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(
    "/api/rooms/" + encodeURIComponent(room) + "/ide/" + route,
    {
      method,
      cache: "no-store",
      headers: {
        "X-CodeBlip-Request": "1",
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new WorkspaceError(
      response.status,
      data.error || "Classroom request failed.",
    );
  }
  return response.status === 204 ||
    response.headers.get("content-type")?.includes("json") !== true
    ? (undefined as T)
    : response.json();
}
export function fileQuery(userId: string, path?: string) {
  return new URLSearchParams({ userId, ...(path && { path }) }).toString();
}
