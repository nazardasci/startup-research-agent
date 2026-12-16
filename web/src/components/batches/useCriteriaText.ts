"use client";

import { useTranslations } from "next-intl";
import type { CriterionColumn } from "@/lib/batches/table";

// Kriter sütunlarının metinleri (tablo başlığı, CSV, formül notu). Hazır kriterin
// adı çeviriden, özel kriterin adı kullanıcının yazdığı metinden gelir (React ve
// csvCell kaçışlar; ham HTML olarak basılmaz).

export function useCriteriaText() {
  const t = useTranslations("Batches");

  const name = (column: CriterionColumn) => column.custom?.name ?? t(`table.criteria.${column.key as "market"}`);

  /** "Pazar · önem 5"; eski grupta "Pazar · %20" */
  const header = (column: CriterionColumn) =>
    column.importance !== null
      ? t("criteria.header", { name: name(column), importance: column.importance })
      : t("criteria.headerLegacy", { name: name(column), weight: column.legacyWeightPct ?? 0 });

  const level = (importance: number) => t(`criteria.levels.${importance as 1 | 2 | 3 | 4 | 5}`);

  /** Grubun kriter seti ve formülü, tek cümle */
  const formulaNote = (columns: readonly CriterionColumn[]) => {
    if (columns.every((c) => c.importance === null)) {
      return t("criteria.legacyNote", {
        list: columns.map((c) => t("criteria.legacyItem", { name: name(c), weight: c.legacyWeightPct ?? 0 })).join(", "),
      });
    }
    return t("criteria.formulaNote", {
      list: columns
        .map((c) => t("criteria.setItem", { name: name(c), importance: c.importance ?? 0, level: level(c.importance ?? 3) }))
        .join(", "),
    });
  };

  return { name, header, level, formulaNote };
}
