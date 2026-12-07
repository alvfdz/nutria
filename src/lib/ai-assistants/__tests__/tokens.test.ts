import { createHash } from "node:crypto";

import { describe, expect, test } from "vitest";

import { InvalidAccessTokenError } from "@/lib/ai-assistants/errors";
import { hashToken, parseBearerToken } from "@/lib/ai-assistants/tokens";

/**
 * Runs `parseBearerToken` and returns the reason it refused the header.
 *
 * @param header The `Authorization` value to parse.
 */
function refusal(header: string | null) {
  try {
    parseBearerToken(header);
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidAccessTokenError);
    return (error as InvalidAccessTokenError).reason;
  }
  throw new Error("expected the header to be refused");
}

describe("hashToken", () => {
  test("hashes with SHA-256, base64url-encoded", () => {
    expect(hashToken("abc")).toBe(
      createHash("sha256").update("abc").digest("base64url"),
    );
  });

  test("never returns the token itself", () => {
    expect(hashToken("AbCdEf")).not.toContain("AbCdEf");
  });
});

describe("parseBearerToken", () => {
  test("reads the token from a Bearer header", () => {
    expect(parseBearerToken("Bearer AbCdEf")).toBe("AbCdEf");
  });

  test("matches the scheme case-insensitively and trims spaces", () => {
    expect(parseBearerToken("  bearer   AbC-._~+/= ")).toBe("AbC-._~+/=");
  });

  test.each([
    ["no header", null],
    ["an empty header", ""],
    ["another scheme", "Basic dXNlcjpwYXNz"],
    ["a scheme glued to the token", "BearerAbCdEf"],
  ])("refuses %s as missing", (_, header) => {
    expect(refusal(header)).toBe("missing");
  });

  test.each([
    ["no token", "Bearer"],
    ["only spaces after the scheme", "Bearer    "],
    ["a token with spaces", "Bearer abc def"],
    ["a token with other characters", "Bearer abc<def>"],
    ["a token past the length bound", `Bearer ${"a".repeat(513)}`],
  ])("refuses %s as malformed", (_, header) => {
    expect(refusal(header)).toBe("malformed");
  });
});
