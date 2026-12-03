import { describe, expect, it } from "vitest";
import { splitLinks } from "./split-links";

describe("splitLinks", () => {
  it("splits text around its links and leaves trailing punctuation outside", () => {
    expect(splitLinks("See http://h/w/a?node=x, then https://h/w/b.")).toEqual([
      { text: "See " },
      { text: "http://h/w/a?node=x", href: "http://h/w/a?node=x" },
      { text: ", then " },
      { text: "https://h/w/b", href: "https://h/w/b" },
      { text: "." },
    ]);
    expect(splitLinks("no links")).toEqual([{ text: "no links" }]);
    expect(splitLinks("")).toEqual([]);
  });
});
