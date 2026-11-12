"use client";

import type { ComponentProps } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type AuthFieldProps = ComponentProps<typeof Input> & {
  name: string;
  label: string;
  error?: string; // zaten çevrilmiş hata metni
  hint?: string;
};

// Etiket + giriş kutusu + açıklama / hata metni (shadcn Field bileşenleriyle)
export default function AuthField({ name, label, error, hint, ...inputProps }: AuthFieldProps) {
  const errorId = `${name}-error`;
  const hintId = `${name}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input
        id={name}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="h-10 bg-surface px-3 text-base sm:text-sm"
        {...inputProps}
      />
      {error ? (
        <FieldError id={errorId}>{error}</FieldError>
      ) : (
        hint && <FieldDescription id={hintId}>{hint}</FieldDescription>
      )}
    </Field>
  );
}
