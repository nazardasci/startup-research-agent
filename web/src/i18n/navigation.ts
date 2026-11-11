import { createNavigation } from "next-intl/navigation";
import { routing } from "./routing";

// Dil ayarını bilen Link, redirect vb. yardımcılar
export const { Link, redirect, usePathname, useRouter, getPathname } =
  createNavigation(routing);
