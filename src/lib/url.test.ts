import { afterAll, describe, expect, test } from "bun:test";
import { targetUrl } from "./url";

const originalLocation = Object.getOwnPropertyDescriptor(globalThis, "location");

function setPage(href: string) {
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: new URL(href),
  });
}

afterAll(() => {
  if (originalLocation) {
    Object.defineProperty(globalThis, "location", originalLocation);
  } else {
    delete (globalThis as { location?: unknown }).location;
  }
});

describe("targetUrl", () => {
  test("forwards a hash-only query", () => {
    setPage("http://host:5173/#/?token=abc&x=1");
    expect(targetUrl(4680)).toBe("http://host:4680/?token=abc&x=1");
  });

  test("merges search and hash queries", () => {
    setPage("http://host:5173/?a=1#/route?b=2");
    expect(targetUrl(4680)).toBe("http://host:4680/?a=1&b=2");
  });

  test("keeps duplicate hash keys", () => {
    setPage("http://host:5173/#/route?tag=a&tag=b&tag=a");
    expect(targetUrl(4680)).toBe("http://host:4680/?tag=a&tag=b&tag=a");
  });

  test("drops a hash route with no query", () => {
    setPage("http://host:5173/#/route");
    expect(targetUrl(4680)).toBe("http://host:4680/");
  });

  test("leaves a plain URL alone", () => {
    setPage("http://host:5173/");
    expect(targetUrl(4680)).toBe("http://host:4680/");
  });

  test("preserves percent-encoded params", () => {
    setPage("http://host:5173/?q=a%20b#/route?next=%2Fhome%3Ftab%3D2");
    expect(targetUrl(4680)).toBe("http://host:4680/?q=a%20b&next=%2Fhome%3Ftab%3D2");
  });

  test("adds no extra ampersand when search ends with one", () => {
    setPage("http://host:5173/?a=1&#/route?b=2");
    expect(targetUrl(4680)).toBe("http://host:4680/?a=1&b=2");
  });
});
