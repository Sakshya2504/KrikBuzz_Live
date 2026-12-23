import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const projectRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

const withinBcryptLimit = (value: string): boolean =>
  new TextEncoder().encode(value).byteLength <= 72;

loadEnv({
  path: resolve(projectRoot, ".env"),
});

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CORS_ORIGINS: z.string().default("http://localhost:5173"),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
    REDIS_URL: z.string().trim().default(""),
    MONGO_URI: z
      .string()
      .min(1)
      .default("mongodb://127.0.0.1:27018/krikbuzz?replicaSet=rs0"),
    JWT_SECRET: z
      .string()
      .min(32)
      .default("development-only-secret-change-before-deploy-2026"),
    ADMIN_EMAIL: z.string().email().or(z.literal("")).default(""),
    ADMIN_PASSWORD: z
      .string()
      .min(12)
      .max(72)
      .refine(
        withinBcryptLimit,
        "ADMIN_PASSWORD must be at most 72 UTF-8 bytes.",
      )
      .or(z.literal(""))
      .default(""),
    GEMINI_API_KEY: z.string().default(""),
    GEMINI_MODEL: z.string().trim().default(""),
    CRICKET_API_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    CRICKET_API_KEY: z.string().trim().default(""),
    CRICKET_API_BASE_URL: z
      .string()
      .url()
      .default("https://api.cricapi.com/v1"),
    CRICKET_API_CACHE_TTL_MS: z.coerce
      .number()
      .int()
      .min(60_000)
      .max(86_400_000)
      .default(1_200_000),
    CRICKET_FANTASY_API_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    CRICKET_FANTASY_API_ACKNOWLEDGED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    CRICKET_FANTASY_BALLS_ENDPOINT: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]*$/)
      .default(""),
  })
  .superRefine((values, context) => {
    if (Boolean(values.ADMIN_EMAIL) !== Boolean(values.ADMIN_PASSWORD)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ADMIN_PASSWORD"],
        message: "ADMIN_EMAIL and ADMIN_PASSWORD must be configured together.",
      });
    }

    if (values.CRICKET_API_ENABLED && !values.CRICKET_API_KEY) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CRICKET_API_KEY"],
        message: "CRICKET_API_KEY is required when CRICKET_API_ENABLED=true.",
      });
    }

    if (
      values.CRICKET_FANTASY_API_ENABLED &&
      !values.CRICKET_FANTASY_API_ACKNOWLEDGED
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CRICKET_FANTASY_API_ACKNOWLEDGED"],
        message:
          "Explicit acknowledgement of Fantasy API billing is required before enabling paid ball-by-ball calls.",
      });
    }

    if (values.CRICKET_FANTASY_API_ENABLED && !values.CRICKET_API_KEY) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["CRICKET_API_KEY"],
        message:
          "CRICKET_API_KEY is required when CRICKET_FANTASY_API_ENABLED=true.",
      });
    }

    if (values.NODE_ENV === "production") {
      if (
        values.JWT_SECRET ===
        "development-only-secret-change-before-deploy-2026"
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["JWT_SECRET"],
          message: "A unique production JWT_SECRET is required.",
        });
      }

      if (
        !values.MONGO_URI.startsWith("mongodb+srv://") &&
        !values.MONGO_URI.includes("tls=true")
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["MONGO_URI"],
          message: "Production MongoDB connections must use TLS.",
        });
      }

      if (!values.REDIS_URL.startsWith("rediss://")) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["REDIS_URL"],
          message:
            "Production Redis connections must use TLS with a rediss:// URL.",
        });
      }

      if (!values.GEMINI_API_KEY || !values.GEMINI_MODEL) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["GEMINI_API_KEY"],
          message:
            "Gemini credentials are required for production chat moderation.",
        });
      }
    }
  });

const parsedEnvironment = environmentSchema.safeParse(process.env);

if (!parsedEnvironment.success) {
  console.error(
    "Invalid environment configuration:",
    parsedEnvironment.error.flatten().fieldErrors,
  );
  throw new Error("The API environment configuration is invalid.");
}

export const env = {
  ...parsedEnvironment.data,
  corsOrigins: parsedEnvironment.data.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  isProduction: parsedEnvironment.data.NODE_ENV === "production",
};
