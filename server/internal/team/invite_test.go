package team

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/leonardo-moraes360/paprika/server/internal/core"
	"github.com/leonardo-moraes360/paprika/server/internal/server"
)

func TestJoinByInviteThenSync(t *testing.T) {
	a, b := newInstance(t, "Ana"), newInstance(t, "Bruno")
	call(t, a, map[string]any{"t": "team.create", "name": "Estúdio Norte"})
	var inv struct {
		Link string `json:"link"`
	}
	_ = json.Unmarshal(call(t, a, map[string]any{"t": "invite.create", "ttlSecs": 600}), &inv)
	if !strings.HasPrefix(inv.Link, "paprika://join/") {
		t.Fatalf("link: %q", inv.Link)
	}
	call(t, b, map[string]any{"t": "join", "link": inv.Link})

	if _, err := a.store.Apply(ops(t, `[{"op":"create","node":{"type":"frame","id":"card","width":120,"height":80,"fill":"#ffffff"}}]`), "agent:claude-code", "card"); err != nil {
		t.Fatal(err)
	}
	if err := a.team.Share(""); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B gets the shared workspace", func() bool { return core.GetNode(b.store.Doc(), "card") != nil })
	if _, err := a.store.Apply(ops(t, `[{"op":"update","id":"card","props":{"fill":"#e04a2b"}}]`), "agent:claude-code", "cor"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B gets the agent's edit", func() bool { return b.store.Doc().Obj("nodes").Obj("card").Str("fill") == "#e04a2b" })

	var st struct {
		Team struct {
			Name    string `json:"name"`
			Members []struct {
				Name   string   `json:"name"`
				Agents []string `json:"agents"`
			} `json:"members"`
		} `json:"team"`
	}
	eventually(t, "B sees Ana's agent in the team", func() bool {
		_ = json.Unmarshal(call(t, b, map[string]any{"t": "status"}), &st)
		for _, m := range st.Team.Members {
			if m.Name == "Ana" && len(m.Agents) == 1 && m.Agents[0] == "claude-code" {
				return true
			}
		}
		return false
	})
	if st.Team.Name != "Estúdio Norte" || len(st.Team.Members) != 2 {
		t.Fatalf("team on B: %+v", st.Team)
	}

	c := newInstance(t, "Carla")
	ctx := t.Context()
	if _, err := c.team.Sidecar().Call(ctx, map[string]any{"t": "join", "link": inv.Link}); err == nil || !strings.Contains(err.Error(), "already used") {
		t.Fatalf("reused invite: %v", err)
	}
}

func TestMemberLeavesOnTheirOwn(t *testing.T) {
	a, b := newInstance(t, "Ana"), newInstance(t, "Bruno")
	call(t, a, map[string]any{"t": "team.create", "name": "T"})
	var inv struct {
		Link string `json:"link"`
	}
	_ = json.Unmarshal(call(t, a, map[string]any{"t": "invite.create", "ttlSecs": 600}), &inv)
	call(t, b, map[string]any{"t": "join", "link": inv.Link})
	if err := a.team.Share(""); err != nil {
		t.Fatal(err)
	}
	if _, err := a.store.Apply(ops(t, `[{"op":"create","node":{"type":"frame","id":"card","width":80,"height":40}}]`), "user", "card"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B gets the card", func() bool { return core.GetNode(b.store.Doc(), "card") != nil })
	ctx := t.Context()
	if _, err := a.team.Sidecar().Call(ctx, map[string]any{"t": "member.leave"}); err == nil || !strings.Contains(err.Error(), "founder") {
		t.Fatalf("founder leave: %v", err)
	}
	call(t, b, map[string]any{"t": "member.leave"})
	eventually(t, "Bruno left", func() bool {
		var st struct {
			Team struct {
				Member  bool `json:"member"`
				Members []struct {
					Name string `json:"name"`
				} `json:"members"`
			} `json:"team"`
		}
		_ = json.Unmarshal(call(t, a, map[string]any{"t": "status"}), &st)
		if len(st.Team.Members) != 1 || st.Team.Members[0].Name != "Ana" {
			return false
		}
		_ = json.Unmarshal(call(t, b, map[string]any{"t": "status"}), &st)
		return !st.Team.Member
	})
	if _, err := a.store.Apply(ops(t, `[{"op":"update","id":"card","props":{"fill":"#00ff00"}}]`), "user", "verde"); err != nil {
		t.Fatal(err)
	}
	if _, err := b.store.Apply(ops(t, `[{"op":"update","id":"card","props":{"fill":"#000000"}}]`), "user", "fora"); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if a.store.Doc().Obj("nodes").Obj("card").Str("fill") == "#000000" {
			t.Fatal("an edit from someone who left got in")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

func TestRemoveMemberAndRotateKey(t *testing.T) {
	a, b, c := newInstance(t, "Ana"), newInstance(t, "Bruno"), newInstance(t, "Carla")
	call(t, a, map[string]any{"t": "team.create", "name": "T"})
	for _, who := range []*instance{b, c} {
		var inv struct {
			Link string `json:"link"`
		}
		_ = json.Unmarshal(call(t, a, map[string]any{"t": "invite.create", "ttlSecs": 600}), &inv)
		call(t, who, map[string]any{"t": "join", "link": inv.Link})
	}
	if err := a.team.Share(""); err != nil {
		t.Fatal(err)
	}
	if _, err := a.store.Apply(ops(t, `[{"op":"create","node":{"type":"frame","id":"card","width":120,"height":80,"fill":"#ffffff"}}]`), "user", "card"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B and C get the card", func() bool {
		return core.GetNode(b.store.Doc(), "card") != nil && core.GetNode(c.store.Doc(), "card") != nil
	})

	call(t, a, map[string]any{"t": "member.remove", "key": b.team.Sidecar().ID})
	eventually(t, "B knows it left", func() bool {
		var st struct {
			Team struct{ Member bool } `json:"team"`
		}
		_ = json.Unmarshal(call(t, b, map[string]any{"t": "status"}), &st)
		return !st.Team.Member
	})
	if _, err := b.store.Apply(ops(t, `[{"op":"update","id":"card","props":{"fill":"#000000"}}]`), "user", "fora"); err != nil {
		t.Fatal(err)
	}

	old := c.team.Sidecar().ID
	res, err := c.team.RotateKey(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if c.team.Sidecar().ID == old || !strings.Contains(string(res), c.team.Sidecar().ID) {
		t.Fatalf("rotation: %s, id %s → %s", res, old, c.team.Sidecar().ID)
	}
	if _, err := c.store.Apply(ops(t, `[{"op":"update","id":"card","props":{"fill":"#e04a2b"}}]`), "user", "nova chave"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "A gets Carla's edit signed by the new key", func() bool {
		return a.store.Doc().Obj("nodes").Obj("card").Str("fill") == "#e04a2b"
	})
	if a.store.Doc().Obj("nodes").Obj("card").Str("fill") == "#000000" || c.store.Doc().Obj("nodes").Obj("card").Str("fill") == "#000000" {
		t.Fatal("an edit of the removed member got in")
	}
}

func TestRolesDecideWhoWritesAndTheFounderHandsOver(t *testing.T) {
	a, b := newInstance(t, "Ana"), newInstance(t, "Bruno")
	call(t, a, map[string]any{"t": "team.create", "name": "T"})
	var inv struct {
		Link string `json:"link"`
		Role string `json:"role"`
	}
	_ = json.Unmarshal(call(t, a, map[string]any{"t": "invite.create", "ttlSecs": 600, "role": "viewer"}), &inv)
	if inv.Role != "viewer" {
		t.Fatalf("invite role %q", inv.Role)
	}
	call(t, b, map[string]any{"t": "join", "link": inv.Link})
	if err := a.team.Share(""); err != nil {
		t.Fatal(err)
	}
	if _, err := a.store.Apply(ops(t, `[{"op":"create","node":{"type":"frame","id":"card","width":80,"height":40}}]`), "user", "card"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "B gets the card", func() bool { return core.GetNode(b.store.Doc(), "card") != nil })
	paint := ops(t, `[{"op":"update","id":"card","props":{"fill":"#000000"}}]`)
	eventually(t, "B is read only", func() bool {
		_, err := b.store.Apply(paint, "user", "leitor")
		return errors.Is(err, server.ErrReadOnly)
	})
	if _, err := b.store.CreatePin("", server.NewPin{Text: "olha"}, "user"); !errors.Is(err, server.ErrReadOnly) {
		t.Fatalf("viewer pin: %v", err)
	}
	if a.store.Doc().Obj("nodes").Obj("card").Str("fill") == "#000000" {
		t.Fatal("a viewer's edit got in")
	}
	var me struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(call(t, b, map[string]any{"t": "status"}), &me)
	ctx := t.Context()
	if _, err := b.team.Sidecar().Call(ctx, map[string]any{"t": "invite.create", "ttlSecs": 600}); err == nil || !strings.Contains(err.Error(), "only an admin") {
		t.Fatalf("viewer invite: %v", err)
	}
	call(t, a, map[string]any{"t": "member.role", "key": me.ID, "role": "commenter"})
	eventually(t, "Bruno comments", func() bool {
		_, err := b.store.CreatePin("", server.NewPin{Text: "olha"}, "user")
		return err == nil
	})
	if _, err := b.store.Apply(paint, "user", "comentarista"); !errors.Is(err, server.ErrReadOnly) || !strings.Contains(err.Error(), "commenter") {
		t.Fatalf("commenter edit: %v", err)
	}
	eventually(t, "A sees Bruno's comment", func() bool {
		pins, _ := a.store.ListPins(server.PinFilter{Status: "all"})
		for _, p := range pins {
			if p.Text == "olha" {
				return true
			}
		}
		return false
	})
	call(t, a, map[string]any{"t": "agents.cap", "role": "commenter"})
	eventually(t, "Ana's agents only comment", func() bool {
		_, err := a.store.Apply(paint, "agent:codex", "agente")
		return errors.Is(err, server.ErrReadOnly) && strings.Contains(err.Error(), "capped")
	})
	if _, err := a.store.CreatePin("", server.NewPin{Text: "do agente"}, "agent:codex"); err != nil {
		t.Fatalf("capped agent pin: %v", err)
	}
	if _, err := a.store.Apply(ops(t, `[{"op":"update","id":"card","props":{"fill":"#111111"}}]`), "user", "Ana"); err != nil {
		t.Fatalf("the member is not capped: %v", err)
	}
	call(t, a, map[string]any{"t": "agents.cap"})
	call(t, a, map[string]any{"t": "member.role", "key": me.ID, "role": "admin"})
	eventually(t, "Bruno is admin", func() bool {
		var st struct {
			Team struct {
				Role string `json:"role"`
			} `json:"team"`
		}
		_ = json.Unmarshal(call(t, b, map[string]any{"t": "status"}), &st)
		return st.Team.Role == "admin"
	})
	call(t, a, map[string]any{"t": "team.handover", "key": me.ID})
	call(t, a, map[string]any{"t": "member.leave"})
	eventually(t, "Ana left and Bruno founds", func() bool {
		var st struct {
			Team struct {
				Members []struct {
					Name    string `json:"name"`
					Founder bool   `json:"founder"`
				} `json:"members"`
			} `json:"team"`
		}
		_ = json.Unmarshal(call(t, b, map[string]any{"t": "status"}), &st)
		return len(st.Team.Members) == 1 && st.Team.Members[0].Name == "Bruno" && st.Team.Members[0].Founder
	})
}
