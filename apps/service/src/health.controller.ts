import { Controller, Get } from "@nestjs/common";
import { TICK_SECONDS } from "@fxlock/sdk";

@Controller("health")
export class HealthController {
  @Get()
  health(): { status: "ok"; tickSeconds: number } {
    return { status: "ok", tickSeconds: TICK_SECONDS };
  }
}
