import { CheckoutForm } from "../../components/CheckoutForm.tsx";

export default function PricingPage() {
  return (
    <>
      <h1>Pricing</h1>
      <p>
        Navigating here from the home page sent a <code>$pageview</code> through the App Router,
        without a full page load.
      </p>

      <section>
        <h2>Track from the server</h2>
        <p>
          Placing an order runs a server action that records <code>order_placed</code> with{" "}
          <code>@hiveit/next/server</code> and flushes before responding, under the same distinct id
          the browser uses.
        </p>
        <CheckoutForm />
      </section>
    </>
  );
}
