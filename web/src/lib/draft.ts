// Ana paneldeki "Yeni bir fikir yaz" taslağını /ideas/new sayfasına taşır.
// Sadece bu tarayıcı sekmesinde (sessionStorage) tutulur; sunucuya gitmez.
// Gizli sekmede veya depolama kapalıysa sessizce çalışmaz (try/catch).

const DRAFT_KEY = "sra:idea-draft";

export function saveDraft(text: string) {
  try {
    sessionStorage.setItem(DRAFT_KEY, text);
  } catch {
    // depolama kullanılamıyor: taslak taşınmaz, sorun değil
  }
}

export function readDraft(): string {
  try {
    return sessionStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}
