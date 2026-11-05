import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { AppConfig } from "./config/app-config";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.enableCors({ origin: app.get(AppConfig).corsOrigins });
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  Logger.log(`FXLock service listening on :${port}`, "Bootstrap");
}

void bootstrap();
