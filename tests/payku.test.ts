import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanAccountNumberForPayku,
  cleanRutForPayku,
  computePaykuSignature,
  normalizePaykuStatus,
  phpUrlEncode,
  toPaykuAccountType,
  toPaykuSbifCode,
} from "../src/lib/payku";

test("Payku helpers: PHP urlencode, firma HMAC-SHA256, SBIF 4 dígitos y normalización", () => {
  // Espacios deben codificarse como '+' para compatibilidad con firma Payku
  assert.equal(phpUrlEncode("Ferreteria del Sur SpA"), "Ferreteria+del+Sur+SpA");

  // Firma determinística y ordenada alfabéticamente (excluyendo objetos)
  const sig1 = computePaykuSignature(
    "/api/wallet/payout",
    { b: "hola mundo", a: 1000, extra: { ignored: true } },
    "secret-key"
  );
  const sig2 = computePaykuSignature(
    "/api/wallet/payout",
    { a: 1000, b: "hola mundo" },
    "secret-key"
  );
  assert.equal(sig1, sig2);
  assert.equal(sig1.length, 64);

  // Mapeos bancarios Chile
  assert.equal(toPaykuSbifCode("BancoEstado"), "0012");
  assert.equal(toPaykuSbifCode("Banco de Chile"), "0001");
  assert.equal(toPaykuAccountType("Cuenta Corriente"), "1");
  assert.equal(toPaykuAccountType("Cuenta Vista / RUT"), "2");
  assert.equal(toPaykuAccountType("Cuenta de Ahorro"), "3");
  assert.equal(cleanRutForPayku("76.539.813-k"), "76539813K");
  assert.equal(cleanAccountNumberForPayku("12-3456-7890-1234", "0012"), "123456789012");

  // Normalización de estados Payku
  assert.equal(normalizePaykuStatus("success"), "SUCCESS");
  assert.equal(normalizePaykuStatus("banking_error"), "FAILED");
  assert.equal(normalizePaykuStatus("pending"), "PENDING");
});
