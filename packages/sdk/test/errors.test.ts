import { xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { decodeErrorText } from "../src/errors.js";
import { decodeDiagnostics, sourceAccountAuth, usedQuoteKey } from "../src/tx.js";

const SIM_ERROR = `HostError: Error(Contract, #23)

Event log (newest first):
   0: [Diagnostic Event] contract:CDMB..., topics:[error, Error(Contract, #23)], data:"escalating"`;

describe("decodeErrorText", () => {
  it("decodes contract errors by name", () => {
    expect(decodeErrorText(SIM_ERROR)).toEqual({ type: "Contract", code: 23, name: "InsufficientShares" });
    expect(decodeErrorText("Error(Contract, #17)")?.name).toBe("TooEarly");
    expect(decodeErrorText("Error(Contract, #13)")?.name).toBe("ExposureLimit");
  });

  it("maps the host crypto trap of a bad quote signature to InvalidSignature", () => {
    expect(decodeErrorText("HostError: Error(Crypto, InvalidInput)")?.name).toBe("InvalidSignature");
  });

  it("keeps unknown errors readable", () => {
    expect(decodeErrorText("Error(Auth, InvalidAction)")?.name).toBe("Auth:InvalidAction");
    expect(decodeErrorText("no error here")).toBeUndefined();
  });
});

function diagnostic(topic: xdr.ScVal): xdr.DiagnosticEvent {
  return xdr.DiagnosticEvent.fromXDR(
    new xdr.DiagnosticEvent({
      inSuccessfulContractCall: false,
      event: new xdr.ContractEvent({
        ext: xdr.ExtensionPoint.v0(),
        contractId: null,
        type: xdr.ContractEventType.diagnostic,
        body: xdr.ContractEventBody.v0(
          new xdr.ContractEventV0({ topics: [xdr.ScVal.scvSymbol("error"), topic], data: xdr.ScVal.scvVoid() }),
        ),
      }),
    }).toXDR(),
  );
}

describe("decodeDiagnostics", () => {
  it("finds a contract error in diagnostic topics", () => {
    const ev = diagnostic(xdr.ScVal.scvError(xdr.ScError.sceContract(18)));
    expect(decodeDiagnostics([ev])?.name).toBe("InsufficientTicks");
  });

  it("returns undefined when there is no error topic", () => {
    expect(decodeDiagnostics([])).toBeUndefined();
    expect(decodeDiagnostics(undefined)).toBeUndefined();
  });
});

describe("evidence helpers", () => {
  const C = "CDMBJM7SVVQXGYHBI6TDJ2FTH6VY3XHA6RU4YICCBEEA2THFMFIAU5SS";

  it("builds a source-account auth entry for the root call", () => {
    const e = sourceAccountAuth({ contract: C, method: "settle", args: [xdr.ScVal.scvU64(1n)] });
    expect(e.credentials.type).toBe("sorobanCredentialsSourceAccount");
  });

  it("builds the temporary UsedQuote ledger key", () => {
    const k = usedQuoteKey(C, Buffer.alloc(32, 1));
    expect(k.toXDR("base64").length).toBeGreaterThan(0);
  });
});
