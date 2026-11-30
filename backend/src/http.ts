import { z } from "zod";

export class HttpError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export const nameField = z.string().trim().min(1, "Enter a name.").max(80, "Use up to 80 characters.");
export const emailField = z.string().trim().toLowerCase().max(254).email("Enter a valid email address.");

export function isDuplicate(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}
