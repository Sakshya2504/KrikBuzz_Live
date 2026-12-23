import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { AppError } from "../lib/app-error.js";
import { UserModel } from "../models/user.model.js";
import { env } from "../config/env.js";

export type UserRole = "fan" | "admin";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

interface AuthResponse {
  token: string;
  user: AuthenticatedUser;
}

const publicUser = (user: {
  _id: unknown;
  name: string;
  email: string;
  role: string;
}): AuthenticatedUser => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role as UserRole,
});

const createToken = (userId: string): string =>
  jwt.sign({ sub: userId }, env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: 60 * 60,
    issuer: "krikbuzz-live",
    audience: "krikbuzz-client",
  });

export async function signup(input: {
  email: string;
  password: string;
  name: string;
}): Promise<AuthResponse> {
  const email = input.email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(input.password, 12);

  try {
    // Role is hard-coded to fan. Request data can never promote its own account.
    const user = await UserModel.create({
      name: input.name.trim(),
      email,
      passwordHash,
      role: "fan",
    });

    return {
      token: createToken(String(user._id)),
      user: publicUser(user),
    };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      throw new AppError(
        409,
        "EMAIL_ALREADY_REGISTERED",
        "An account with this email already exists.",
      );
    }

    throw error;
  }
}

export async function login(input: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  const user = await UserModel.findOne({
    email: input.email.trim().toLowerCase(),
  }).select("+passwordHash");

  // Use the same response for an unknown email and a wrong password.
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new AppError(
      401,
      "INVALID_CREDENTIALS",
      "Email or password is incorrect.",
    );
  }

  return {
    token: createToken(String(user._id)),
    user: publicUser(user),
  };
}

export async function authenticateToken(
  token: string,
): Promise<AuthenticatedUser> {
  let userId: string;

  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "krikbuzz-live",
      audience: "krikbuzz-client",
    });

    if (typeof payload === "string" || typeof payload.sub !== "string") {
      throw new Error("Token subject is invalid.");
    }

    userId = payload.sub;
  } catch {
    throw new AppError(
      401,
      "INVALID_TOKEN",
      "Your session is invalid or has expired.",
    );
  }

  // Read the current role from the database so role changes take effect immediately.
  const user = await UserModel.findById(userId).select("_id name email role");
  if (!user) {
    throw new AppError(
      401,
      "INVALID_TOKEN",
      "Your session is no longer valid.",
    );
  }

  return publicUser(user);
}

export async function bootstrapAdmin(): Promise<void> {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    return;
  }

  const email = env.ADMIN_EMAIL.toLowerCase();
  const existing = await UserModel.findOne({ email });
  const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 12);

  if (existing) {
    if (existing.role !== "admin") {
      // Replace a pre-existing unverified fan password before granting admin access.
      existing.passwordHash = passwordHash;
      existing.role = "admin";
      await existing.save();
    }
    return;
  }

  await UserModel.create({
    name: "KrikBuzz Administrator",
    email,
    passwordHash,
    role: "admin",
  });
}
