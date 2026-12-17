import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { WorkspaceShell } from "@/components/editor/workspace-shell";
import "./workspace.css";

export default async function EditorPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  if (!(await currentUser())) redirect("/login");
  const { roomId } = await params;
  return <WorkspaceShell key={roomId} room={roomId} />;
}
