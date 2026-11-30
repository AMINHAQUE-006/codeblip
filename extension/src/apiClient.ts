export type Session = { token: string; apiUrl: string; roomId: string; userId: string };
export type Person = { id: string; name: string; role: "owner" | "participant"; online: boolean };
export type Context = { room: { id: string; name: string; environment: string; code?: string }; userId: string; role: "owner" | "participant"; participants: Person[] };
export type Entry = { name: string; type: "file" | "directory" };
export type Announcement = { id: string; text: string; createdAt: string };

export class ApiClient {
  constructor(readonly session: Session) {}
  async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const response = await fetch(new URL(`/api/ide${path}`, this.session.apiUrl), {
      method, headers: { Authorization: `Bearer ${this.session.token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return undefined as T;
    const result = await response.json().catch(() => ({})) as T & { error?: string };
    if (!response.ok) throw new ApiError(response.status, result.error || `Classroom request failed (${response.status}).`);
    return result;
  }
  query(path: string, values: Record<string, string>) { return path + "?" + new URLSearchParams(values).toString(); }
}
export class ApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }
