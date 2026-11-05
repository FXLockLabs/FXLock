import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { HealthController } from "../src/health.controller";

describe("HealthController", () => {
  it("reports ok", () => {
    expect(new HealthController().health()).toEqual({ status: "ok", tickSeconds: 300 });
  });
});
