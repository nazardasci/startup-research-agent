import type { InviteError } from "./invitations.ts";

// Davet hatası -> Auth.errors.* anahtarı (saf; test edilir). Davetin neden geçersiz olduğu
// (yok / süresi geçmiş / kullanılmış / iptal) ayrı ayrı söylenmez: token tahminine ipucu vermez.

export function inviteErrorKey(error: InviteError): string {
  switch (error) {
    case "emailMismatch":
      return "inviteEmailMismatch";
    case "emailExists":
      return "inviteEmailExists";
    case "alreadyMember":
      return "alreadyMember";
    case "failed":
      return "unknown";
    default:
      return "inviteInvalid";
  }
}
