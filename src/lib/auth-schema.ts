import { z } from "zod";

/** Validação compartilhada entre navegador e servidor. */
export const nameSchema = z
  .string()
  .trim()
  .min(1, "Informe o nome.")
  .max(120, "O nome deve ter até 120 caracteres.");

export const emailSchema = z
  .string()
  .trim()
  .max(254, "O e-mail deve ter até 254 caracteres.")
  .email("Informe um e-mail válido.");

export const passwordSchema = z
  .string()
  .min(8, "A senha deve ter ao menos 8 caracteres.")
  .max(128, "A senha deve ter até 128 caracteres.");

export const signUpSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Informe a senha.").max(128),
});
export const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    message: "As senhas não conferem.",
    path: ["confirm"],
  });

export function firstError(result: { success: boolean; error?: z.ZodError }): string | null {
  if (result.success || !result.error) return null;
  return result.error.issues[0]?.message ?? "Dados inválidos.";
}

/** Domínio do e-mail permitido? (lista vem do servidor) */
export function emailInDomains(email: string, domains: string[]): boolean {
  const d = email.trim().toLowerCase().split("@")[1] ?? "";
  return domains.includes(d);
}
