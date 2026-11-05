import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { HealthController } from "../src/health.controller";

describe("HealthController", () => {
  it("reports ok", async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const controller = moduleRef.get(HealthController);
    expect(controller.health()).toEqual({ status: "ok", tickSeconds: 300 });
    await moduleRef.close();
  });
});
