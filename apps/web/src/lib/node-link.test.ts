import { describe, expect, it } from "vitest";
import {
  linkNodeIds,
  nodeLinkPath,
  nodeLinkUrl,
  parseLinkSearch,
  parseNodeLink,
  componentPathTarget,
  returnOf,
  returnSearch,
  searchWithReturn,
} from "./node-link";

describe("node links", () => {
  it("writes the page and the nodes", () => {
    expect(nodeLinkPath("ws1", "p1", ["a"])).toBe("/w/ws1?page=p1&node=a");
    expect(nodeLinkPath("ws1", "p1", ["a", "b"])).toBe(
      "/w/ws1?page=p1&node=a,b",
    );
    expect(nodeLinkPath("ws1", "p1")).toBe("/w/ws1?page=p1");
    expect(nodeLinkPath("ws1", null, ["a"])).toBe("/w/ws1?node=a");
    expect(nodeLinkPath("ws1", null)).toBe("/w/ws1");
  });

  it("puts the origin in front without a double slash", () => {
    expect(nodeLinkUrl("http://127.0.0.1:4777/", "ws1", "p1", ["a"])).toBe(
      "http://127.0.0.1:4777/w/ws1?page=p1&node=a",
    );
  });

  it("escapes what a URL cannot hold", () => {
    expect(nodeLinkPath("w s", "p&1", ["a,b"])).toBe(
      "/w/w%20s?page=p%261&node=a%2Cb",
    );
  });

  it("reads the search the router hands over", () => {
    expect(parseLinkSearch({ page: "p1", node: "a,b" })).toEqual({
      page: "p1",
      node: "a,b",
    });
    expect(parseLinkSearch({ page: 12, node: "  " })).toEqual({ page: "12" });
    expect(parseLinkSearch({ page: { x: 1 }, other: "y" })).toEqual({});
  });

  it("reads where Back to returns, only with a workspace to return to", () => {
    const search = parseLinkSearch({ node: "k", from: "ws1", fromPage: "p1", fromNode: "a,b" });
    expect(returnOf(search)).toEqual({ workspaceId: "ws1", page: "p1", node: "a,b" });
    expect(returnSearch(search)).toEqual({ from: "ws1", fromPage: "p1", fromNode: "a,b" });
    expect(parseLinkSearch({ fromPage: "p1", fromNode: "a" })).toEqual({});
    expect(returnOf(parseLinkSearch({ node: "k" }))).toBeNull();
    expect(returnSearch({ node: "k" })).toEqual({});
    expect(searchWithReturn("k", { workspaceId: "ws1" })).toEqual({ node: "k", from: "ws1" });
    expect(searchWithReturn("k", { workspaceId: "ws1", page: "p1", node: "a" })).toEqual({ node: "k", from: "ws1", fromPage: "p1", fromNode: "a" });
  });

  it("reads the component link the server writes in a refusal", () => {
    expect(componentPathTarget("/w/lib%201?page=p9&node=btn")).toEqual({ workspaceId: "lib 1", node: "btn" });
    expect(componentPathTarget("/w/lib1?page=p9")).toBeNull();
    expect(componentPathTarget("/x/lib1?node=btn")).toBeNull();
    expect(componentPathTarget("/w/%E0?node=btn")).toBeNull();
  });

  it("splits the ids, drops blanks and repeats, and keeps at most 64", () => {
    expect(linkNodeIds("a, b,,a ,c")).toEqual(["a", "b", "c"]);
    expect(linkNodeIds(undefined)).toEqual([]);
    expect(
      linkNodeIds(Array.from({ length: 80 }, (_, i) => `n${i}`).join(",")),
    ).toHaveLength(64);
  });
});

describe("links in text", () => {
  it("reads a link to a workspace, its page and its nodes", () => {
    expect(
      parseNodeLink("http://127.0.0.1:4777/w/ws1?page=p1&node=a,b"),
    ).toEqual({ workspaceId: "ws1", page: "p1", node: "a,b" });
    expect(parseNodeLink("https://team.example/w/ws%201/")).toEqual({
      workspaceId: "ws 1",
    });
    expect(parseNodeLink("http://127.0.0.1:4777/")).toBeNull();
    expect(parseNodeLink("http://127.0.0.1:4777/w/ws1/extra")).toBeNull();
    expect(parseNodeLink("ftp://host/w/ws1")).toBeNull();
    expect(parseNodeLink("not a url")).toBeNull();
  });
});
