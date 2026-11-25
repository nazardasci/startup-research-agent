import "react-native-url-polyfill/auto";
import { createClient } from "@supabase/supabase-js";
import { AppState } from "react-native";
import { env, missingEnv } from "./env";
import { secureStorage } from "./secure-storage";

// Tarayıcıdaki gibi publishable key ile; veriye erişimi RLS sınırlar (kullanıcı
// sadece kendi fikir ve raporlarını görür). Secret key mobilde asla kullanılmaz.
// Ayar eksikse istemci yine oluşur ama kullanılmaz: _layout.tsx uyarı ekranı gösterir.
export const supabase = createClient(
  env.supabaseUrl || "https://missing.supabase.co",
  env.supabaseKey || "missing",
  {
    auth: {
      storage: secureStorage,
      persistSession: true,
      autoRefreshToken: true,
      // Uygulamada e-posta bağlantısı açılmaz (onay bağlantısı web'e gider)
      detectSessionInUrl: false,
    },
  },
);

// Oturum yenileme sadece uygulama ön plandayken çalışsın
if (missingEnv.length === 0) {
  AppState.addEventListener("change", (state) => {
    if (state === "active") supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
