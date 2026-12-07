# Reviewer guide: try FXLock in your browser

This guide is for reviewers who don't write code. You need only a web browser and the free
Freighter wallet extension. There is no installing software, no terminal and no real money:
everything runs on the **Stellar Testnet** with test tokens.

**Web app:** <https://fxlockweb-production.up.railway.app>

It takes about **25 minutes**, most of it waiting for your forward contract to mature.

> Technical reviewers who want to run the tests or deploy their own copy: see the
> [README quickstart](../README.md#quickstart).

---

## What FXLock does, in one minute

A company knows it must **pay €100,000 to a supplier in three months**. If the euro gets more
expensive in the meantime, the payment costs more dollars. FXLock lets the company **lock
today's exchange rate**.

- The company (the *hedger*) and a liquidity pool (the *vault*) each put a deposit into a
  smart contract. The deposit is only a fraction of the amount, for example 10%.
- On the maturity date, the contract reads the official EUR/USD price from an oracle
  (Reflector) and pays the difference in USDC:
  - **The euro went up:** the company receives money from the vault. That covers the more
    expensive euros.
  - **The euro went down:** the company pays the vault. It still buys its euros cheaper.
- Each side's maximum loss is its deposit. Nobody is ever asked for more money, and no one
  can be liquidated.

---

## Before you start (5 minutes)

1. Install **Freighter** from <https://www.freighter.app/> (Chrome, Brave, Firefox or Edge).
2. Create a new wallet in Freighter and save the recovery phrase. It is only a test wallet.
3. In Freighter, open the network menu at the top and choose **Testnet**.
   If you forget, the web app shows a yellow banner: *"Freighter is not on Testnet"*.

---

## Part 1: Get test funds (3 minutes)

1. Open the web app and click **Connect Freighter** in the top-right corner. Approve in the
   Freighter pop-up.
2. A bar with three steps appears under the header. Do them in order:

| Step | Click | What happens |
| --- | --- | --- |
| 1. Fund with testnet XLM | **Go** | You receive 10,000 test XLM to pay network fees. |
| 2. Add USDC trustline | **Sign**, then approve in Freighter | Your wallet can now hold test USDC. |
| 3. Get 10,000 test USDC | **Go** | You receive 10,000 test USDC. |

While balances load you will see grey placeholder bars. The test network can take 5–10
seconds, so this is normal.

✅ **Check:** the bar shows your XLM and USDC balances (USDC = 10,000).

---

## Part 2: Lock an exchange rate (5 minutes)

Stay on the **Hedge** tab.

1. **Look at the market card.** It shows the live EUR/USD price from the oracle, a 20-hour
   chart, and how long it was since the last price update.
2. **Fill in "Lock a rate":**
   - **I will…:** *Pay EUR later*. This protects you if the euro rises.
   - **Amount:** type **10000** (€10,000). Your deposit will be around 1,100 USDC, which fits
     your test balance.
   - **Maturity:** **15m**. A real company would pick months; 15 minutes lets you see the
     whole cycle today.
   - **Protection cap:** **10%**.
3. **Read the payoff chart.** Move your mouse over it. It shows how much you would gain or lose
   at each possible price on the maturity date. Both sides flatten at the cap: that is the most
   either side can win or lose.
4. Click **Get quote**. You get a signed offer with:
   - the **locked rate** (today's price plus a small 0.2% spread),
   - the exact **maturity** time,
   - your **deposit** and the **fee**,
   - a **2-minute countdown**. If it runs out, click **Refresh quote**.
5. Click **Lock rate · … USDC** and approve in Freighter.

✅ **Check:**
- A green message confirms the transaction.
- A new card appears under **My positions** with the status **Open** and a countdown
  ("matures in …").
- Your USDC balance went down by the deposit plus the fee.

**See it on the blockchain:** on the card, click **open**. The public explorer Stellar Expert
opens. You can see the transfer of your deposit and fee into the FXLock contract, and an
`opened` event with the amount, rate and maturity you chose.

---

## Part 3: The liquidity provider's side (5 minutes)

While your position matures, open the **Liquidity** tab. This is the view of the people who
provide the money on the other side of every contract.

1. **Vault health:**
   - **Utilized** ring: the share of the pool locked as deposits for open contracts. Yours is
     now part of it.
   - **Locked / Free:** the money backing open contracts, and the money still available.
   - **Net EUR exposure:** how much euro risk the pool carries overall. Contracts in opposite
     directions cancel out, and the pool refuses new contracts past ±€500,000.
2. **Deposit:** choose *Deposit*, type **1000** and click **Deposit**. Approve in Freighter.

   ✅ **Check:** "Your position" now shows about 1,000 USDC and the number of shares you own.
3. **Try to take out more than is free:** choose *Withdraw* and type an amount larger than the
   **Free** figure.

   ✅ **Check:** the app refuses: *"Only … USDC is free; the rest backs open positions."*
   The smart contract enforces the same rule on chain (see Part 5).
4. **Withdraw normally:** click **Max**, then **Withdraw**, and approve in Freighter. Your USDC
   comes back.

---

## Part 4: Maturity and automatic settlement (wait about 15 minutes)

Go back to the **Hedge** tab. You don't have to do anything: you can leave the page open, or
close it and come back later.

1. When the countdown reaches zero, the card shows **"keeper settling…"**.
   About 2 minutes after maturity, an automatic service (the *keeper*) asks the contract to
   settle. Anyone could do this; the keeper just saves you the trouble.
2. The card changes to **Settled** and shows:
   - **settled at:** the final price. It is the average of the 6 oracle prices of the last 30
     minutes before maturity, so one odd price cannot move the result.
   - your **gain or loss** in USDC (▲ green = gain, ▼ = loss).

✅ **Check:**
- Your USDC balance grew by your deposit plus or minus the gain or loss.
- Click **settle** on the card. On Stellar Expert you see one transfer from the contract to
  your wallet, and a `settled` event with the price, the number of prices used (`ticks: 6`),
  the P&L and what each side received.

> **Why is my result almost zero?** The test network's EUR price sometimes stays the same for
> hours. Then your result is only the small spread you paid. On the main network the price
> moves normally.

The **Activity** tab lists every contract opened by every user, with its status.

---

## Part 5: Safety checks recorded on the blockchain (5 minutes)

Some protections can't be triggered safely from the web app. We triggered them on purpose and
the network recorded each refusal. Open each link and check that the status is **Failed** and
that the error matches.

| What we tried | Expected refusal | Link |
| --- | --- | --- |
| Settle a contract before its maturity | `TooEarly` (error #17) | [view](https://stellar.expert/explorer/testnet/tx/12f4a7b91db8d4637a6c1b84059d79f17dc0fe3bf64c0bff6106ff846153785f) |
| Liquidity provider withdraws money that backs open contracts | `InsufficientFreeLiquidity` (#14) | [view](https://stellar.expert/explorer/testnet/tx/140660e35ba4f6d7522da3bebc9c8a118f423475b41b26e26f357a6f3fa1a382) |
| Open €600,000, above the pool's €500,000 risk limit | `ExposureLimit` (#13) | [view](https://stellar.expert/explorer/testnet/tx/4624110489ef9d40be3edb8aa5ad104bda9278537eba0d339a17aa03fab85a3d) |
| Open a contract that matures after the oracle's price feed ends | `FeedExpiresBeforeMaturity` (#9) | [view](https://stellar.expert/explorer/testnet/tx/c30afed67b96a17cc31c8f7f225b7fb1737fa93b27856cb212d8321a76fba71c) |
| Settle when the oracle has no price for the maturity date | `InsufficientTicks` (#18) | [view](https://stellar.expert/explorer/testnet/tx/efe58a30555959fbf853c60b20cf02070757bda741f05dd3a5773d54df03462c) |

And what happens after that last case: when no price is available, after a 12-hour grace period
anyone can **refund** the contract, and both sides get their deposits back. Nobody's money stays
stuck. [View the refund](https://stellar.expert/explorer/testnet/tx/814c4a246a630a038f648ef979af500ba9a25672f839f6a52d3410efb8ec5bfc).

Every other transaction is listed in [`deployments.md`](../deployments.md).

---

## Checklist

- [ ] Received test XLM and USDC
- [ ] Got a quote and locked a rate, and saw the position on Stellar Expert
- [ ] Deposited to and withdrew from the liquidity vault; the app refused a withdrawal above the free amount
- [ ] Saw the position settle automatically after maturity, with the final price and P&L
- [ ] Opened the 5 refused transactions and the refund on Stellar Expert

---

## If something goes wrong

| What you see | What to do |
| --- | --- |
| Yellow banner *"Freighter is not on Testnet"* | Switch the network in Freighter to **Testnet** and reload the page. |
| *"Freighter is not installed"* | Install it from freighter.app and reload the page. |
| *"The quote expired"* | Click **Refresh quote**, then **Lock rate** again within 2 minutes. |
| *"Not enough USDC"* | Use a smaller amount, or click **+ 10,000 test USDC** (up to 50,000 per day). |
| Grey placeholders for a long time | The test network is slow at times. Wait 10–20 seconds or reload. |
| *"The FXLock service is not reachable"* | The demo server may be restarting. Try again in a minute. |
| The card stays on "keeper settling…" for more than 5 minutes | The oracle publishes prices with a short delay. Wait a few more minutes, then reload. |

**Note:** the "USDC" here is a test token issued by FXLock for this demo, not real USDC. It has
no value.
