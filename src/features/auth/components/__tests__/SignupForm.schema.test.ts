import { expect, it } from "vitest";
import { signupSchema } from "../SignupForm.schema";

it("ALT-02 recorta el nombre y rechaza espacios sin texto", () => {
  const entradaSintetica = "a".repeat(16);
  const base = {
    company: "Agencia MX",
    email: "prueba@example.invalid",
    password: entradaSintetica,
    password2: entradaSintetica,
    acceptTerms: true,
  };
  expect(signupSchema.safeParse({ ...base, name: "   " }).success).toBe(false);
  expect(signupSchema.parse({ ...base, name: "  Ana  " }).name).toBe("Ana");
});
