import { afterAll, describe, expect, test } from "bun:test";
import { forwardedRoute, targetUrl } from "./url";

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

describe("forwardedRoute", () => {
  test("reads a nested hash route", () => {
    expect(forwardedRoute("#/subroute/subroute2")).toBe("/subroute/subroute2");
  });

  test("stops the route at the hash query", () => {
    expect(forwardedRoute("#/subroute/subroute2?tab=1")).toBe("/subroute/subroute2");
  });

  test("treats the root route as no route", () => {
    expect(forwardedRoute("#/")).toBe("");
    expect(forwardedRoute("#/?token=abc")).toBe("");
  });

  test("ignores a plain fragment", () => {
    expect(forwardedRoute("")).toBe("");
    expect(forwardedRoute("#section")).toBe("");
  });
});

describe("targetUrl", () => {
  test("forwards a hash-only query", () => {
    setPage("http://host:5173/#/?token=abc&x=1");
    expect(targetUrl(4680)).toBe("http://host:4680/?token=abc&x=1");
  });

  test("merges search and hash queries", () => {
    setPage("http://host:5173/?a=1#/route?b=2");
    expect(targetUrl(4680)).toBe("http://host:4680/?a=1&b=2#/route");
  });

  test("keeps duplicate hash keys", () => {
    setPage("http://host:5173/#/route?tag=a&tag=b&tag=a");
    expect(targetUrl(4680)).toBe("http://host:4680/?tag=a&tag=b&tag=a#/route");
  });

  test("forwards a hash route with no query", () => {
    setPage("http://host:5173/#/route");
    expect(targetUrl(4680)).toBe("http://host:4680/#/route");
  });

  test("forwards nested hash sub-routes", () => {
    setPage("http://host:5173/#/subroute/subroute2");
    expect(targetUrl(4680)).toBe("http://host:4680/#/subroute/subroute2");
  });

  test("forwards nested sub-routes with query params", () => {
    setPage("http://host:5173/#/subroute/subroute2?tab=2");
    expect(targetUrl(4680)).toBe("http://host:4680/?tab=2#/subroute/subroute2");
  });

  test("keeps a trailing slash on the route", () => {
    setPage("http://host:5173/#/subroute/");
    expect(targetUrl(4680)).toBe("http://host:4680/#/subroute/");
  });

  test("leaves a plain URL alone", () => {
    setPage("http://host:5173/");
    expect(targetUrl(4680)).toBe("http://host:4680/");
  });

  test("does not treat a plain fragment as a route", () => {
    setPage("http://host:5173/#section");
    expect(targetUrl(4680)).toBe("http://host:4680/");
  });

  test("preserves percent-encoded params", () => {
    setPage("http://host:5173/?q=a%20b#/route?next=%2Fhome%3Ftab%3D2");
    expect(targetUrl(4680)).toBe("http://host:4680/?q=a%20b&next=%2Fhome%3Ftab%3D2#/route");
  });

  test("preserves percent-encoded route segments", () => {
    setPage("http://host:5173/#/a%2Fb/c");
    expect(targetUrl(4680)).toBe("http://host:4680/#/a%2Fb/c");
  });

  test("adds no extra ampersand when search ends with one", () => {
    setPage("http://host:5173/?a=1&#/route?b=2");
    expect(targetUrl(4680)).toBe("http://host:4680/?a=1&b=2#/route");
  });
});
