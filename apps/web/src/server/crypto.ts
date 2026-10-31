import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"

// Clé de chiffrement dérivée du secret de l'application. Si BETTER_AUTH_SECRET change,
// les mots de passe SMTP enregistrés devront être saisis à nouveau.
const key = () => createHash("sha256").update(`flowproodz-secrets:${process.env.BETTER_AUTH_SECRET ?? ""}`).digest()

export function encryptSecret(plain: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv)
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64")
}

export function decryptSecret(payload: string) {
  const buf = Buffer.from(payload, "base64")
  const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12))
  decipher.setAuthTag(buf.subarray(12, 28))
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8")
}

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex")
export const randomToken = (bytes = 24) => randomBytes(bytes).toString("hex")
export const hmacHex = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex")

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
