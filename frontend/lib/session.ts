import { cookies } from "next/headers";
import type { User } from "./api";

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get("codeblip_session")?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const response = await fetch(
    (process.env.API_URL || "http://127.0.0.1:5000") + "/api/auth/me",
    {
      headers: { Cookie: "codeblip_session=" + token },
      cache: "no-store",
    },
  );
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Unable to load your session.");
  return (await response.json()).user;
}
