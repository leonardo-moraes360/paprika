package server

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/leonardo-moraes360/paprika/server/internal/jsonv"
)

func TestSpriteRigSetPoseGetExportAndBake(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)

	// 1. Create a 10x10 sprite with 3 frames and 2 cutout layers (Torso, Arm)
	created, text := callTool(t, m, "create_sprite", obj(
		"name", "Knight",
		"gridWidth", 10.0,
		"gridHeight", 10.0,
		"palette", []any{"#ff0000", "#0000ff", "#00ff00"},
		"frames", 3.0,
		"layers", []any{"Torso", "Arm"},
	))
	if created == nil {
		t.Fatal(text)
	}
	sc := created.Obj("structuredContent")
	spriteID := sc.Str("spriteId")
	layers := sc.Strings("layerIds")
	torsoID, armID := layers[0], layers[1]

	// 2. Paint rest pose on frame 0
	if r, errText := callTool(t, m, "paint_pixels", obj("id", torsoID, "frame", 0.0, "points", []any{
		[]any{5.0, 5.0, 1.0}, []any{6.0, 5.0, 1.0},
	})); r == nil {
		t.Fatal(errText)
	}
	if r, errText := callTool(t, m, "paint_pixels", obj("id", armID, "frame", 0.0, "points", []any{
		[]any{6.0, 5.0, 2.0}, []any{7.0, 5.0, 3.0},
	})); r == nil {
		t.Fatal(errText)
	}

	// 3. Set rig with parent/child bones and layer bindings
	setRes, errText := callTool(t, m, "set_rig", obj(
		"id", spriteID,
		"bones", []any{
			obj("id", "root", "name", "Root", "parentId", nil, "x", 5.0, "y", 5.0, "rotation", 0.0, "length", 3.0),
			obj("id", "arm", "name", "Arm", "parentId", "root", "x", 1.0, "y", 0.0, "rotation", 0.0, "length", 2.0),
		},
		"bindings", obj(torsoID, "root", armID, "arm"),
	))
	if setRes == nil {
		t.Fatal(errText)
	}
	setSC := setRes.Obj("structuredContent")
	if !setSC.Bool("hasRig") || len(setSC.Arr("bones")) != 2 || setSC.Obj("bindings").Str(armID) != "arm" {
		t.Fatalf("set_rig unexpected: %v", setSC)
	}
	worldRest := setSC.Arr("worldRest")
	if worldRest[1].(*jsonv.Object).Num("x") != 6 || worldRest[1].(*jsonv.Object).Num("tipX") != 8 {
		t.Fatalf("worldRest unexpected: %v", worldRest)
	}

	// 4. Pose frames 1 and 2 in one call, auto-linking cels from frame 0
	poseRes, errText := callTool(t, m, "pose_rig", obj(
		"id", spriteID,
		"poses", obj(
			"1", obj("root", obj("dx", 1.0, "rotation", 90.0)),
			"2", obj("root", obj("dy", -1.0), "arm", obj("rotation", 90.0)),
		),
		"linkCelsFrom", 0.0,
	))
	if poseRes == nil {
		t.Fatal(errText)
	}
	poseSC := poseRes.Obj("structuredContent")
	if poseSC.Num("linkedCels") != 4 {
		t.Fatalf("expected 4 linked cels (2 layers x 2 frames), got %v", poseSC.Num("linkedCels"))
	}

	// 5. Inspect with get_rig on frame 1
	getRes, errText := callTool(t, m, "get_rig", obj("id", armID, "frame", 1.0))
	if getRes == nil {
		t.Fatal(errText)
	}
	getSC := getRes.Obj("structuredContent")
	armWorldF1 := getSC.Arr("worldPose")[1].(*jsonv.Object)
	if armWorldF1.Num("x") != 6 || armWorldF1.Num("y") != 6 || armWorldF1.Num("rotation") != 90 || armWorldF1.Num("tipY") != 8 {
		t.Fatalf("get_rig frame 1 arm worldPose unexpected: %v", armWorldF1)
	}

	// 6. Read composite pixels on frame 0, 1, 2 (live FK raster)
	liveRows := make([][]string, 3)
	for f := range 3 {
		liveRows[f] = pixelRows(t, m, spriteID, "frame", float64(f))
	}
	if liveRows[0][5] != ".....012.." {
		t.Fatalf("frame 0 row 5 = %q", liveRows[0][5])
	}
	if liveRows[1][5] != ".....0...." || liveRows[1][6] != ".....1...." || liveRows[1][7] != ".....2...." {
		t.Fatalf("frame 1 posed rows wrong: %v", liveRows[1][5:8])
	}

	// 7. Export sprite sheet and check rig metadata in paprika JSON
	expRes, errText := callTool(t, m, "export_sprite", obj("id", spriteID, "format", "sheet", "json", "paprika"))
	if expRes == nil {
		t.Fatal(errText)
	}
	var jsonBlock string
	for _, item := range expRes.Arr("content") {
		c := item.(*jsonv.Object)
		if c.Str("type") == "text" && strings.Contains(c.Str("text"), `"rig"`) {
			jsonBlock = c.Str("text")
			break
		}
	}
	if jsonBlock == "" {
		t.Fatalf("expected rig metadata in paprika sheet JSON")
	}
	var sheetMeta struct {
		Rig struct {
			Bones    []struct{ ID string } `json:"bones"`
			Bindings map[string]string     `json:"bindings"`
			Poses    map[string]any        `json:"poses"`
		} `json:"rig"`
	}
	if err := json.Unmarshal([]byte(jsonBlock), &sheetMeta); err != nil {
		t.Fatal(err)
	}
	if len(sheetMeta.Rig.Bones) != 2 || sheetMeta.Rig.Bindings[torsoID] != "root" || len(sheetMeta.Rig.Poses) != 2 {
		t.Fatalf("sheet rig meta unexpected: %+v", sheetMeta.Rig)
	}

	// 8. Bake all frames to editable cels and verify exact pixel-for-pixel match + rig cleared
	bakeRes, errText := callTool(t, m, "bake_rig", obj("id", spriteID))
	if bakeRes == nil {
		t.Fatal(errText)
	}
	bakeSC := bakeRes.Obj("structuredContent")
	if !bakeSC.Bool("rigCleared") || len(bakeSC.Arr("bakedFrames")) != 3 || len(bakeSC.Strings("bakedLayers")) != 2 {
		t.Fatalf("bake_rig unexpected: %v", bakeSC)
	}
	afterGet, _ := callTool(t, m, "get_rig", obj("id", spriteID))
	if afterGet.Obj("structuredContent").Bool("hasRig") {
		t.Fatalf("rig should be cleared after full bake")
	}
	for f := range 3 {
		bakedRows := pixelRows(t, m, spriteID, "frame", float64(f))
		if !slices.Equal(bakedRows, liveRows[f]) {
			t.Fatalf("baked frame %d differs:\ngot:  %v\nwant: %v", f, bakedRows, liveRows[f])
		}
	}

	// 9. Undo bake restores rig and poses
	if r, errText := callTool(t, m, "undo", obj()); r == nil {
		t.Fatal(errText)
	}
	restoredGet, _ := callTool(t, m, "get_rig", obj("id", spriteID))
	if !restoredGet.Obj("structuredContent").Bool("hasRig") {
		t.Fatalf("undo should restore rig")
	}

	// 10. Clear rig explicitly
	clrRes, errText := callTool(t, m, "set_rig", obj("id", spriteID, "clear", true))
	if clrRes == nil {
		t.Fatal(errText)
	}
	if clrRes.Obj("structuredContent").Bool("hasRig") {
		t.Fatalf("set_rig clear should remove rig")
	}
}

func TestSpriteRigToolErrorsAndSingleFramePose(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	sc := newSprite(t, m)
	id := sc.Str("spriteId")
	layerID := sc.Strings("layerIds")[0]

	if r, text := callTool(t, m, "pose_rig", obj("id", id, "bones", obj("root", obj("dx", 1.0)))); r != nil || !strings.Contains(text, "has no rig") {
		t.Fatalf("pose without rig: r=%v text=%q", r, text)
	}
	if r, text := callTool(t, m, "set_rig", obj("id", id, "clear", true, "bones", []any{})); r != nil || !strings.Contains(text, "cannot be combined") {
		t.Fatalf("clear+bones: r=%v text=%q", r, text)
	}
	if r, text := callTool(t, m, "set_rig", obj("id", id, "bindings", obj("not-a-layer", "root"))); r != nil || !strings.Contains(text, "not a sprite_layer") {
		t.Fatalf("bad binding: r=%v text=%q", r, text)
	}

	// Define rig, then pose single frame, merge, replace, and reset bone to null
	if r, text := callTool(t, m, "set_rig", obj(
		"id", id,
		"bones", []any{obj("id", "b1", "name", "B1", "x", 2.0, "y", 2.0)},
		"bindings", obj(layerID, "b1"),
	)); r == nil {
		t.Fatal(text)
	}
	if r, text := callTool(t, m, "pose_rig", obj("id", id, "frame", 1.0, "bones", obj("b1", obj("dx", 2.0)))); r == nil {
		t.Fatal(text)
	}
	// Merge rotation without losing dx
	if r, text := callTool(t, m, "pose_rig", obj("id", id, "frame", 1.0, "bones", obj("b1", obj("rotation", 45.0)))); r == nil {
		t.Fatal(text)
	}
	g, _ := callTool(t, m, "get_rig", obj("id", id))
	b1Pose := g.Obj("structuredContent").Obj("poses").Obj("1").Obj("b1")
	if b1Pose.Num("dx") != 2 || b1Pose.Num("rotation") != 45 {
		t.Fatalf("merge failed: %v", b1Pose)
	}
	// Reset bone with null clears frame 1 pose entry completely
	if r, text := callTool(t, m, "pose_rig", obj("id", id, "frame", 1.0, "bones", obj("b1", nil))); r == nil {
		t.Fatal(text)
	}
	g2, _ := callTool(t, m, "get_rig", obj("id", id))
	if g2.Obj("structuredContent").Obj("poses").Has("1") {
		t.Fatalf("expected frame 1 pose cleared, got %v", g2.Obj("structuredContent").Obj("poses"))
	}
}

func TestInterpolateRigMCP(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	sc := newSprite(t, m,
		"name", "Walker",
		"gridWidth", 12.0,
		"gridHeight", 12.0,
		"frames", 6.0,
		"layers", []any{"Torso", "Head"},
		"tags", []any{obj("name", "walk", "from", 0.0, "to", 5.0, "direction", "forward")},
	)
	id := sc.Str("spriteId")
	torsoID, headID := sc.Strings("layerIds")[0], sc.Strings("layerIds")[1]
	callTool(t, m, "paint_pixels", obj("id", torsoID, "frame", 0.0, "points", []any{[]any{5.0, 6.0, 1.0}}))
	callTool(t, m, "paint_pixels", obj("id", headID, "frame", 0.0, "points", []any{[]any{5.0, 3.0, 2.0}}))
	callTool(t, m, "set_rig", obj(
		"id", id,
		"bones", []any{
			obj("id", "torso", "name", "Torso", "parentId", nil, "x", 6.0, "y", 7.0, "rotation", 0.0, "length", 3.0),
			obj("id", "head", "name", "Head", "parentId", "torso", "x", 0.0, "y", -3.0, "rotation", 0.0, "length", 2.0),
		},
		"bindings", obj(torsoID, "torso", headID, "head"),
	))

	res, text := callTool(t, m, "interpolate_rig", obj(
		"id", id,
		"tag", "walk",
		"keyframes", obj(
			"0", obj("torso", obj("rotation", 0.0)),
			"3", obj("torso", obj("dy", -3.0, "rotation", 30.0)),
		),
		"easing", "linear",
		"loop", true,
		"lockBones", []any{"head"},
		"linkCelsFrom", 0.0,
	))
	if res == nil {
		t.Fatal(text)
	}
	got := res.Obj("structuredContent")
	if len(got.Arr("interpolatedFrames")) != 4 || got.Num("linkedCels") != 10 {
		t.Fatalf("unexpected interpolate_rig result: %v", got)
	}
	// Verify head world rotation stays 0° on frame 3 while torso is rotated 30°
	world3 := got.Obj("worldPoses").Arr("3")
	head3 := world3[1].(*jsonv.Object)
	if head3.Str("id") != "head" || head3.Num("rotation") != 0 {
		t.Fatalf("expected locked head world rotation 0, got %v", head3)
	}
	// Verify frame 5 wrapped smoothly back toward frame 0 (torso rot 10°)
	g, _ := callTool(t, m, "get_rig", obj("id", id))
	f5Torso := g.Obj("structuredContent").Obj("poses").Obj("5").Obj("torso")
	if f5Torso.Num("rotation") != 10 || f5Torso.Num("dy") != -1 {
		t.Fatalf("unexpected frame 5 loop pose: %v", f5Torso)
	}
}

func TestRotSpriteAndBakePostProcessMCP(t *testing.T) {
	s, _ := openTemp(t)
	m := NewMCP(s, "agent:test", nil)
	sc := newSprite(t, m,
		"name", "Sword",
		"gridWidth", 16.0,
		"gridHeight", 16.0,
		"palette", []any{"#111111", "#e53935", "#ffd54f"},
		"frames", 3.0,
		"layers", []any{"Blade"},
	)
	id := sc.Str("spriteId")
	bladeID := sc.Strings("layerIds")[0]
	// Paint a 6x2 horizontal blade plus an isolated speck at (5,6)
	pts := []any{[]any{5.0, 6.0, 2.0}}
	for y := 7; y <= 8; y++ {
		for x := 8; x <= 13; x++ {
			pts = append(pts, []any{float64(x), float64(y), 2.0})
		}
	}
	if r, text := callTool(t, m, "paint_pixels", obj("id", bladeID, "frame", 0.0, "points", pts)); r == nil {
		t.Fatal(text)
	}
	// Set rig with rotationFilter: "rotsprite"
	setRes, text := callTool(t, m, "set_rig", obj(
		"id", id,
		"bones", []any{
			obj("id", "blade", "name", "Blade", "parentId", nil, "x", 8.0, "y", 8.0, "rotation", 0.0, "length", 6.0),
		},
		"bindings", obj(bladeID, "blade"),
		"rotationFilter", "rotsprite",
	))
	if setRes == nil {
		t.Fatal(text)
	}
	if setRes.Obj("structuredContent").Str("rotationFilter") != "rotsprite" {
		t.Fatalf("expected rotationFilter=rotsprite, got %v", setRes.Obj("structuredContent"))
	}
	if r, text := callTool(t, m, "pose_rig", obj(
		"id", id,
		"poses", obj(
			"1", obj("blade", obj("rotation", -45.0)),
			"2", obj("blade", obj("rotation", 45.0)),
		),
		"linkCelsFrom", 0.0,
	)); r == nil {
		t.Fatal(text)
	}
	// Verify pose_rig preserved rotationFilter
	g, _ := callTool(t, m, "get_rig", obj("id", id))
	if g.Obj("structuredContent").Str("rotationFilter") != "rotsprite" {
		t.Fatalf("pose_rig dropped rotationFilter: %v", g.Obj("structuredContent"))
	}
	// Capture live rotsprite rows before baking
	liveRows1 := pixelRows(t, m, id, "frame", 1.0)
	liveRows2 := pixelRows(t, m, id, "frame", 2.0)

	// Pure bake with rotsprite matches live raster pixel-for-pixel
	bakePure, text := callTool(t, m, "bake_rig", obj("id", id))
	if bakePure == nil {
		t.Fatal(text)
	}
	if !slices.Equal(pixelRows(t, m, id, "frame", 1.0), liveRows1) || !slices.Equal(pixelRows(t, m, id, "frame", 2.0), liveRows2) {
		t.Fatalf("pure rotsprite bake differed from live raster")
	}
	if r, text := callTool(t, m, "undo", obj()); r == nil {
		t.Fatal(text)
	}

	// Bake with cleanupOrphans + postOutline + smear
	bakePost, text := callTool(t, m, "bake_rig", obj(
		"id", id,
		"cleanupOrphans", true,
		"postOutline", obj("color", "#111111", "connectivity", 4.0),
		"smear", []any{obj("boneId", "blade", "color", "#ffd54f", "thickness", 1.0, "frames", []any{2.0})},
	))
	if bakePost == nil {
		t.Fatal(text)
	}
	postSC := bakePost.Obj("structuredContent")
	if postSC.Num("orphansRemoved") < 1 {
		t.Fatalf("expected orphansRemoved >= 1, got %v", postSC)
	}
	if postSC.Str("outlineLayerId") == "" || postSC.Str("smearLayerId") == "" {
		t.Fatalf("expected outlineLayerId and smearLayerId, got %v", postSC)
	}
	// Single undo removes both Outline and Smear layers and restores rig
	if r, text := callTool(t, m, "undo", obj()); r == nil {
		t.Fatal(text)
	}
	gAfter, _ := callTool(t, m, "get_rig", obj("id", id))
	if !gAfter.Obj("structuredContent").Bool("hasRig") || gAfter.Obj("structuredContent").Str("rotationFilter") != "rotsprite" {
		t.Fatalf("undo should restore rig and rotationFilter: %v", gAfter.Obj("structuredContent"))
	}
}
