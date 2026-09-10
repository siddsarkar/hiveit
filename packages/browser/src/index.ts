export { HiveitError, type Properties } from "@hiveit/core";
export {
  type CapturedElement,
  describeClick,
  NO_CAPTURE_ATTRIBUTE,
} from "./autocapture.ts";
export { type BrowserAnalytics, type BrowserOptions, hiveit, type Scope } from "./client.ts";
export { type BrowserScope, collectContext, LIB_NAME, stripUrl } from "./context.ts";
export {
  AUTOCAPTURE_CLICK_EVENT,
  PAGELEAVE_EVENT,
  PAGEVIEW_EVENT,
  type WindowLike,
} from "./events.ts";
export { BrowserStorage, type KeyValueStorage } from "./storage.ts";
export { VERSION } from "./version.ts";
