import IdeaFlow from "@/components/ideas/IdeaFlow";
import { getCurrentUser } from "@/lib/auth/user";
import { membershipOf } from "@/lib/orgs/server";

/** Fikir akışı; kurum üyesinde varsayılan pazar bölgesi kurumunki (Suspense içinde kullanılır) */
export default async function OrgIdeaFlow() {
  const user = await getCurrentUser();
  const membership = await membershipOf(user?.id);
  return <IdeaFlow defaultRegion={membership?.org.market_region} />;
}
