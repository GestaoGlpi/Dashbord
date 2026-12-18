import { describe, expect, it } from "vitest";
import { firstError, resetSchema, signUpSchema } from "./auth-schema";

describe("validação de usuários", () => {
  it("cadastro válido", () =>
    expect(
      signUpSchema.safeParse({ name: " Ana ", email: "ana@x.com", password: "12345678" }).success,
    ).toBe(true));
  it("nome 1–120", () => {
    expect(
      firstError(signUpSchema.safeParse({ name: "  ", email: "a@x.com", password: "12345678" })),
    ).toMatch(/nome/i);
    expect(
      signUpSchema.safeParse({ name: "a".repeat(121), email: "a@x.com", password: "12345678" })
        .success,
    ).toBe(false);
  });
  it("e-mail válido até 254", () => {
    expect(signUpSchema.safeParse({ name: "A", email: "x", password: "12345678" }).success).toBe(
      false,
    );
    expect(
      signUpSchema.safeParse({ name: "A", email: `${"a".repeat(250)}@x.com`, password: "12345678" })
        .success,
    ).toBe(false);
  });
  it("senha 8–128", () => {
    expect(
      signUpSchema.safeParse({ name: "A", email: "a@x.com", password: "1234567" }).success,
    ).toBe(false);
    expect(
      signUpSchema.safeParse({ name: "A", email: "a@x.com", password: "a".repeat(129) }).success,
    ).toBe(false);
  });
  it("confirmação igual", () => {
    expect(
      firstError(resetSchema.safeParse({ password: "12345678", confirm: "12345679" })),
    ).toMatch(/conferem/);
  });
});
