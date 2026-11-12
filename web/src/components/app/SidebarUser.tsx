import { getProfile } from "@/lib/data/profile";

// Menünün altındaki kullanıcı adı (yoksa e-posta). <Suspense> içinde kullanılır.
export default async function SidebarUser() {
  const profile = await getProfile();
  if (!profile) return null;

  const primary = profile.name ?? profile.email;
  return (
    <div className="min-w-0 px-2.5">
      <p className="truncate text-sm font-medium text-foreground">{primary}</p>
      {profile.name && profile.email && (
        <p className="truncate text-xs text-muted-foreground">{profile.email}</p>
      )}
    </div>
  );
}
