import { Redirect } from "expo-router";
import { useSession } from "@/lib/session";

// Açılış: oturum varsa Raporlar, yoksa Giriş
export default function Index() {
  const { session } = useSession();
  return <Redirect href={session ? "/reports" : "/login"} />;
}
