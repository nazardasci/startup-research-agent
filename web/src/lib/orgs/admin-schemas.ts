import { z } from "zod";

// Yönetim uçlarının gövdeleri (saf; test edilir). Kotalar ve bütçe negatif olamaz; üst sınırlar
// yazım hatasına karşı (ör. 1e9 tarama).

const quota = z.number().int().min(0).max(100_000);

export const OrgInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  market_region: z.enum(["TR", "US"]),
  monthly_scan_quota: quota,
  monthly_deep_quota: quota,
  monthly_doc_quota: quota,
  monthly_budget_usd: z.number().min(0).max(100_000),
  claude_enabled: z.boolean(),
});
export type OrgInput = z.infer<typeof OrgInputSchema>;

export const OrgPatchSchema = OrgInputSchema.partial().refine((value) => Object.keys(value).length > 0, "empty");

export const InviteInputSchema = z.object({
  email: z.email().max(254).transform((email) => email.trim().toLowerCase()),
  role: z.enum(["owner", "member"]).default("member"),
});
