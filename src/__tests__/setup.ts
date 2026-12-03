import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

if (typeof window !== "undefined") {
  afterEach(() => {
    cleanup();
  });

  // jsdom does not implement scrolling. The app calls these on navigation.
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
}
