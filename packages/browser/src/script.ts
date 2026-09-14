import { type BrowserAnalytics, type BrowserOptions, hiveit } from "./client.ts";

/**
 * Entry point for the `<script>` build. Reads its configuration from the tag's
 * own data attributes and initialises immediately, so a page needs one line:
 *
 *   <script src="/hiveit.js" data-endpoint="/api/hiveit/e" data-autocapture></script>
 *
 * The resulting global is the same object `hiveit()` returns, plus `init` for
 * pages that would rather configure it themselves.
 */

interface ScriptElement {
  readonly dataset?: Record<string, string | undefined>;
}

function readConfig(): BrowserOptions | null {
  const document = (globalThis as { document?: { currentScript?: ScriptElement | null } }).document;
  const dataset = document?.currentScript?.dataset;
  const endpoint = dataset?.endpoint;
  if (dataset === undefined || endpoint === undefined || endpoint.length === 0) {
    return null;
  }
  const options: BrowserOptions = {
    endpoint,
    // Attributes are strings; presence alone means on, "false" means off.
    autocapture: dataset.autocapture !== undefined && dataset.autocapture !== "false",
    pageviews: dataset.pageviews !== "false",
  };
  return dataset.apiKey === undefined ? options : { ...options, apiKey: dataset.apiKey };
}

type ScriptGlobal = BrowserAnalytics & { init: (options: BrowserOptions) => BrowserAnalytics };

let instance: BrowserAnalytics | null =
  readConfig() === null ? null : hiveit(readConfig() as BrowserOptions);

function require(): BrowserAnalytics {
  if (instance === null) {
    throw new Error(
      "hiveit is not initialised: add data-endpoint to the script tag, or call hiveit.init({ endpoint }).",
    );
  }
  return instance;
}

const api: ScriptGlobal = {
  init(options) {
    instance = hiveit(options);
    return instance;
  },
  get distinctId() {
    return require().distinctId;
  },
  get anonymousId() {
    return require().anonymousId;
  },
  get isIdentified() {
    return require().isIdentified;
  },
  track: (event, properties) => require().track(event, properties),
  page: (properties) => require().page(properties),
  identify: (distinctId, properties) => require().identify(distinctId, properties),
  alias: (alias) => require().alias(alias),
  reset: () => require().reset(),
  flush: () => require().flush(),
  start: () => require().start(),
  stop: () => require().stop(),
  shutdown: () => require().shutdown(),
};

export default api;
