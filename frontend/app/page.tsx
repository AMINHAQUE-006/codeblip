import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { Classroom } from "@/components/Classroom";

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return (
    <Shell user={user}>
      <Classroom user={user} />
    </Shell>
  );
}
