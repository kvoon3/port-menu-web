import { afterAll, describe, expect, test } from "bun:test";
import { forwardedQuery, forwardedRoute, targetPath, targetUrl } from "./url";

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

describe("forwardedQuery", () => {
  test("merges the search and the hash query in order", () => {
    expect(forwardedQuery("?t=123", "#/?query=12341234")).toBe("?t=123&query=12341234");
  });

  test("keeps raw encoding and duplicate keys", () => {
    expect(forwardedQuery("?a=1", "#/route?tag=a&tag=b&next=%2Fhome")).toBe(
      "?a=1&tag=a&tag=b&next=%2Fhome",
    );
  });

  test("adds no extra ampersand when the search ends with one", () => {
    expect(forwardedQuery("?a=1&", "#/?b=2")).toBe("?a=1&b=2");
  });

  test("returns the search alone without a hash query", () => {
    expect(forwardedQuery("?a=1", "#/route")).toBe("?a=1");
    expect(forwardedQuery("", "#/route")).toBe("");
  });
});

describe("targetPath", () => {
  test("joins a base path and a route", () => {
    expect(targetPath("/", "/devices/fence")).toBe("/devices/fence");
    expect(targetPath("/app/", "/devices/fence")).toBe("/app/devices/fence");
    expect(targetPath("/app", "/devices/fence")).toBe("/app/devices/fence");
  });

  test("keeps a base path without a route", () => {
    expect(targetPath("/", "")).toBe("/");
    expect(targetPath("/app/", "")).toBe("/app/");
  });

  test("keeps a trailing slash on the route", () => {
    expect(targetPath("/", "/subroute/")).toBe("/subroute/");
  });
});

describe("targetUrl hash mode", () => {
  test("swaps only the port and keeps mixed params", () => {
    setPage("http://host:5173/?t=123#/?query=12341234");
    expect(targetUrl(5174, "hash")).toBe("http://host:5174/?t=123#/?query=12341234");
  });

  test("keeps a nested hash route and its query", () => {
    setPage("http://host:5173/#/devices/fence?hardware-id=441&markers=114.0668,22.6305");
    expect(targetUrl(5174, "hash")).toBe(
      "http://host:5174/#/devices/fence?hardware-id=441&markers=114.0668,22.6305",
    );
  });

  test("keeps a deployment base path", () => {
    setPage("http://host:5173/vois-app-webview-next/?t=123#/?query=12341234");
    expect(targetUrl(5174, "hash")).toBe(
      "http://host:5174/vois-app-webview-next/?t=123#/?query=12341234",
    );
  });

  test("keeps duplicate hash keys and percent encoding", () => {
    setPage("http://host:5173/?q=a%20b#/route?tag=a&tag=b&next=%2Fhome%3Ftab%3D2");
    expect(targetUrl(4680, "hash")).toBe(
      "http://host:4680/?q=a%20b#/route?tag=a&tag=b&next=%2Fhome%3Ftab%3D2",
    );
  });

  test("keeps a plain fragment", () => {
    setPage("http://host:5173/#section");
    expect(targetUrl(4680, "hash")).toBe("http://host:4680/#section");
  });

  test("leaves a plain URL alone", () => {
    setPage("http://host:5173/");
    expect(targetUrl(4680, "hash")).toBe("http://host:4680/");
  });
});

describe("targetUrl history mode", () => {
  test("turns the hash route into a path", () => {
    setPage("http://host:5173/#/devices/fence?hardware-id=441");
    expect(targetUrl(5174, "history")).toBe("http://host:5174/devices/fence?hardware-id=441");
  });

  test("merges the outer and hash queries into the search", () => {
    setPage("http://host:5173/?t=123#/?query=12341234");
    expect(targetUrl(5174, "history")).toBe("http://host:5174/?t=123&query=12341234");
  });

  test("joins a base path and a route", () => {
    setPage("http://host:5173/app/?t=1#/devices/fence?x=2");
    expect(targetUrl(5174, "history")).toBe("http://host:5174/app/devices/fence?t=1&x=2");
  });

  test("drops the hash and its plain fragments", () => {
    setPage("http://host:5173/#section");
    expect(targetUrl(4680, "history")).toBe("http://host:4680/");
  });

  test("keeps a bare query", () => {
    setPage("http://host:5173/?token=abc&x=1");
    expect(targetUrl(4680, "history")).toBe("http://host:4680/?token=abc&x=1");
  });

  test("keeps duplicate hash keys", () => {
    setPage("http://host:5173/#/route?tag=a&tag=b&tag=a");
    expect(targetUrl(4680, "history")).toBe("http://host:4680/route?tag=a&tag=b&tag=a");
  });

  test("keeps a trailing slash on the route", () => {
    setPage("http://host:5173/#/subroute/");
    expect(targetUrl(4680, "history")).toBe("http://host:4680/subroute/");
  });

  test("keeps percent-encoded route segments", () => {
    setPage("http://host:5173/#/a%2Fb/c");
    expect(targetUrl(4680, "history")).toBe("http://host:4680/a%2Fb/c");
  });

  test("adds no extra ampersand when the search ends with one", () => {
    setPage("http://host:5173/?a=1&#/?b=2");
    expect(targetUrl(4680, "history")).toBe("http://host:4680/?a=1&b=2");
  });
});
