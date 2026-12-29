import { Link } from "react-router-dom"
import PageShell from "./PageShell"
import styles from "./Privacy.module.css"

const Terms = () => (
  <PageShell title="Terms of Use" small>
    <article className={styles.policy} lang="en">
      <header className={styles.intro}>
        <p>
          These terms cover Burrito Wallet and Web Swap, provided by Burrito
          Labs Ltd., Canada. You control your wallet and decide whether to sign.
          Read these terms before using the service. If you disagree, do not
          proceed.
        </p>
      </header>

      <section id="swap-fees">
        <h2>How the swap fee works</h2>
        <p>
          For swaps that show a Burrito platform fee, the standard rate is
          <strong> 0.5% of your input amount</strong>. Earlier versions may
          still quote <strong>0.2%</strong>. Only one rate applies per swap.
          The fee comes out of the amount you enter, not on top of it.
        </p>
        <p>
          For example, on an input of 1,000 LUNC at 0.5%, the fee is 5 LUNC
          and 995 LUNC goes toward the swap, before any separate network or
          pool charges. The calculation rounds down to the smallest whole unit
          of the input asset.
        </p>
        <p>
          Check the fee rate, fee amount and estimated amount you will receive
          in your quote. Compare them with the transaction in your wallet.
          If the quote expires, terms change or the numbers do not match,
          do not sign. Request a new quote and review it again before confirming.
        </p>
      </section>

      <section>
        <h2>Where the fee goes</h2>
        <p>
          For LUNC or USTC on Terra Classic and LUNA on Terra, three shares
          of 5% of the platform fee go to burning, the community pool and
          network rewards. Each share rounds down. The Burrito fee address
          gets the remainder, usually 85% of the fee, before any chain tax.
        </p>
        <p>
          Terra Classic sends the rewards share to its oracle pool. On Terra,
          the rewards share counts toward the network fee rather than being
          added to it a second time. For CW20 tokens and other supported inputs
          outside this split, the full platform fee goes to the Burrito fee
          address.
        </p>
      </section>

      <section>
        <h2>Quotes, network costs and slippage</h2>
        <p>
          Burrito compares supported routes and prepares the transaction.
          Third-party liquidity pools and smart contracts execute the swap.
          Routes may use multiple pools. We do not guarantee the best price,
          liquidity or execution. Other providers may have their own terms.
        </p>
        <ul>
          <li>
            Pool fees and the effect of your trade on the pool price can
            reduce the quoted output. They are not the Burrito platform fee.
          </li>
          <li>
            Network fees and applicable chain taxes can affect what you pay
            or receive. A failed transaction can still cost network fees.
            You are responsible for your own tax and reporting obligations.
          </li>
          <li>
            Slippage is the difference between the quoted and executed price,
            not another fee. Some contracts check price spread rather than a
            minimum amount received. An estimate is not a guaranteed payout.
          </li>
        </ul>
      </section>

      <section>
        <h2>Your wallet and signatures</h2>
        <p>
          Burrito is non-custodial. You keep control of your keys. Keep an
          offline backup of your recovery phrase and never share it or your
          private key, including with support. We cannot recover a lost phrase
          or reverse a confirmed blockchain transaction.
        </p>
        <p>
          Connecting a site does not by itself authorize spending. Check the
          network, recipient, token contract, amounts and permissions before
          signing any transaction or message. A token approval may allow a
          contract to move funds later. A signed transaction can be broadcast
          to the network for execution.
        </p>
        <p>
          If the result is unknown, check History and look up the transaction
          hash on the correct network before trying again. A timeout does not
          mean failure. Signing again could send funds twice.
        </p>
      </section>

      <section>
        <h2>Risk and availability</h2>
        <p>
          Tokens can lose their entire value. Price changes, thin liquidity,
          malicious tokens, contract faults and network interruptions can cause
          losses. A listing or quote is not an endorsement or investment advice.
        </p>
        <p>
          Use only wallets you are authorized to control. You must be legally
          able to use the service and comply with applicable laws and sanctions.
          Features may be restricted by location, provider or asset. Do not
          bypass restrictions or use the service for unlawful activity.
          Downloading the app does not make every feature available to you.
        </p>
      </section>

      <section>
        <h2>Privacy, changes and your rights</h2>
        <p>
          Blockchain transactions are public and may be permanent. Our{" "}
          <Link to="/privacy">Privacy Policy</Link> explains how we process
          wallet data, network requests and optional diagnostics.
        </p>
        <p>
          We may change or discontinue routes, fees or features. Check the
          terms and current quote before making a new transaction. Changes do
          not alter fees on completed swaps. Nothing in these terms limits
          rights or remedies that cannot be waived under applicable law.
        </p>
        <p>
          For questions or complaints, contact Burrito Labs Ltd. at{" "}
          <a href="mailto:hello@burritolabs.ca">hello@burritolabs.ca</a>.
        </p>
      </section>
    </article>
  </PageShell>
)

export default Terms
