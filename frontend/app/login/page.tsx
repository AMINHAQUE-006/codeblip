import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { Shell } from "@/components/Shell";
import { AuthForm } from "@/components/AuthForm";

export default async function Login() {
  if (await currentUser()) redirect("/");
  return (
    <Shell>
      <AuthForm mode="login" />
    </Shell>
  );
}
