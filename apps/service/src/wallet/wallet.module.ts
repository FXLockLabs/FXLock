import {
  ArgumentsHost,
  BadRequestException,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
} from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { SimulationFailed } from "@fxlock/sdk";
import { parseUnits, requireAccount, WalletService, type QuoteJson } from "./wallet.service";

const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

/** Turns a failed simulation into `400 { error: "<ContractError>", message }`. */
@Catch(SimulationFailed)
export class SimulationFailedFilter implements ExceptionFilter {
  catch(e: SimulationFailed, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<{ status(code: number): { json(body: unknown): void } }>()
      .status(400)
      .json({ statusCode: 400, error: e.decoded?.name ?? "SimulationFailed", message: e.message });
  }
}

@Controller()
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get("account/:address")
  account(@Param("address") address: string) {
    return this.wallet.account(requireAccount(address));
  }

  @Get("token")
  token() {
    return this.wallet.usdc();
  }

  // ---- unsigned transactions (base64 XDR) for Freighter

  @Post("tx/open")
  async open(@Body() b: { quote: QuoteJson; sig: string }) {
    return { xdr: await this.wallet.prepareOpen(b?.quote, b?.sig) };
  }

  @Post("tx/lp-deposit")
  async deposit(@Body() b: { lp: string; amount: string }) {
    return { xdr: await this.wallet.prepareDeposit(requireAccount(b?.lp), parseUnits(b?.amount, "amount")) };
  }

  @Post("tx/lp-withdraw")
  async withdraw(@Body() b: { lp: string; shares: string }) {
    if (typeof b?.shares !== "string" || !/^\d+$/.test(b.shares) || BigInt(b.shares) <= 0n) {
      throw new BadRequestException("shares must be a positive integer string");
    }
    return { xdr: await this.wallet.prepareWithdraw(requireAccount(b.lp), BigInt(b.shares)) };
  }

  @Post("tx/trustline")
  async trustline(@Body() b: { account: string }) {
    return { xdr: await this.wallet.prepareTrustline(requireAccount(b?.account)) };
  }

  @Post("tx/submit")
  @HttpCode(200)
  async submit(@Body() b: { xdr: string }) {
    return json(await this.wallet.submit(b?.xdr));
  }

  // ---- faucet

  @Post("faucet/xlm")
  @HttpCode(200)
  xlm(@Body() b: { address: string }) {
    return this.wallet.faucetXlm(requireAccount(b?.address));
  }

  @Post("faucet/usdc")
  @HttpCode(200)
  usdc(@Body() b: { address: string }) {
    return this.wallet.faucetUsdc(requireAccount(b?.address));
  }
}

@Module({
  controllers: [WalletController],
  providers: [WalletService, { provide: APP_FILTER, useClass: SimulationFailedFilter }],
})
export class WalletModule {}
