import { IdentityPanel } from "../components/IdentityPanel.tsx";
import { TrackButton } from "../components/TrackButton.tsx";

export default function HomePage() {
  return (
    <>
      <h1>hiveit with Next.js</h1>
      <p>
        Every page load and navigation sends a <code>$pageview</code>, every click on a button or
        link sends an <code>$autocapture_click</code>, and the buttons below send explicit events.
        Open the dashboard at <code>http://localhost:3000</code> to watch them arrive.
      </p>

      <section>
        <h2>Track an event</h2>
        <p>
          <code>useAnalytics().track(name, properties)</code> from a client component.
        </p>
        <div className="row">
          <TrackButton event="cta_clicked" properties={{ placement: "hero" }}>
            Track cta_clicked
          </TrackButton>
          <TrackButton event="docs_opened" properties={{ section: "sdk" }} secondary>
            Track docs_opened
          </TrackButton>
        </div>
      </section>

      <section>
        <h2>Identify the user</h2>
        <p>
          Events sent before sign-in belong to an anonymous id. <code>identify</code> merges that
          history into the user, so <code>unique_users</code> counts the person once.
        </p>
        <IdentityPanel />
      </section>
    </>
  );
}
