import { test } from "node:test";
import assert from "node:assert/strict";
import type { DefineAnswer } from "@sra/agents";
import { flattenAnswers, setRoundAnswers, type AnswersByRound } from "./answers.ts";

// ÖRNEK cevaplar
const a = (field: DefineAnswer["field"], answer: string): DefineAnswer => ({ field, question: `${field}?`, answer });

const round1 = [a("problem", "Su israfı"), a("target_customer", "Çiftçiler"), a("stage", "Fikir")];

test("aynı tur tekrar gönderilince cevaplar eklenmez, değiştirilir (5 -> 11 -> 16 hatası)", () => {
  let state: AnswersByRound = {};
  for (let i = 0; i < 4; i++) state = setRoundAnswers(state, 1, round1);
  assert.equal(flattenAnswers(state).length, 3);
});

test("2. turda 1. turun cevapları bir kez gönderilir", () => {
  let state = setRoundAnswers({}, 1, round1);
  state = setRoundAnswers(state, 2, [a("geography", "Türkiye")]);
  state = setRoundAnswers(state, 2, [a("geography", "Türkiye")]); // tekrar gönderim
  assert.deepEqual(
    flattenAnswers(state).map((x) => x.field),
    ["problem", "target_customer", "stage", "geography"],
  );
});

test("aynı alan sonraki turda cevaplanırsa son cevap geçerli", () => {
  let state = setRoundAnswers({}, 1, round1);
  state = setRoundAnswers(state, 2, [a("stage", "Prototip")]);
  const answers = flattenAnswers(state);
  assert.equal(answers.length, 3);
  assert.equal(answers.find((x) => x.field === "stage")?.answer, "Prototip");
});

test("önceki bir tura dönülürse sonraki turların cevapları silinir", () => {
  let state = setRoundAnswers({}, 1, round1);
  state = setRoundAnswers(state, 2, [a("geography", "Türkiye")]);
  state = setRoundAnswers(state, 1, [a("problem", "Yeni problem")]);
  assert.deepEqual(flattenAnswers(state), [a("problem", "Yeni problem")]);
});
