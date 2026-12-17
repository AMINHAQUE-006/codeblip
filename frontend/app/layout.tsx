import type { Metadata } from "next";
import { cookies } from "next/headers";
import "@fontsource-variable/dm-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeBlip · Coding classroom",
  description:
    "Create a coding room and open your own coding workspace in the browser.",
};

export default async function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const theme =
    (await cookies()).get("codeblip_theme")?.value === "dark"
      ? "dark"
      : "light";
  return (
    <html lang="en" data-theme={theme}>
      <body>{children}</body>
    </html>
  );
}
