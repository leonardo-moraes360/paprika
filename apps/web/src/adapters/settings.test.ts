import { describe, expect, it } from "vitest";
import { toTeamSummary } from "./settings";

describe("toTeamSummary", () => {
  it("tells unknown, no team mode and no team apart", () => {
    expect(toTeamSummary(undefined)).toBeUndefined();
    expect(toTeamSummary(null)).toBeNull();
    expect(toTeamSummary({ name: "laptop", fingerprint: "ab", peers: [] })).toEqual({ team: null });
  });

  it("counts the members, the connected ones and your role", () => {
    const raw = {
      name: "laptop",
      fingerprint: "ab",
      peers: [
        { id: "k2", state: "direct" },
        { id: "k3", state: "offline" },
      ],
      team: {
        id: "t1",
        name: "Estúdio Leo",
        role: "admin",
        agentCap: "commenter",
        members: [
          { key: "k1", name: "Leo", you: true, founder: true, role: "admin" },
          { key: "k2", name: "Ana", role: "editor" },
          { key: "k3", name: "Bia", role: "viewer" },
        ],
      },
    };
    expect(toTeamSummary(raw)).toEqual({ team: { name: "Estúdio Leo", founder: true, role: "admin", members: 3, online: 2, agentCap: "commenter" } });
  });
});
